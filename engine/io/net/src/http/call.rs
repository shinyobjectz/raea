//! A request to a service or a download host: `call` (any method and body, the answer whatever its status, in memory
//! or into a file) and `download` (a GET that fails on an HTTP error, tried again, its file whole or not there; `get` is
//! one with no headers or progress). An error never shows a key: it names the URL without its query (`redact`) and no
//! header. TLS trusts the roots built in (webpki), not the system's store.

use std::io::{Cursor, Read, Write};
use std::path::Path;
use std::time::Duration;

use serde_json::Value as J;

/// What came back: the status, the content type and the body (empty when it went to a file).
pub struct Reply {
    pub code: u16,
    pub mime: String,
    pub body: Vec<u8>,
}

impl Reply {
    pub fn ok(&self) -> bool {
        (200..300).contains(&self.code)
    }

    pub fn json(&self) -> Result<J, String> {
        serde_json::from_slice(&self.body).map_err(|e| format!("not JSON ({e}): {}", self.text(200)))
    }

    pub fn text(&self, n: usize) -> String {
        String::from_utf8_lossy(&self.body).chars().take(n).collect()
    }
}

/// What to send: a JSON body, a file's bytes (PUT uploads), or nothing.
pub enum Body<'a> {
    None,
    Json(&'a J),
    File(&'a Path),
    /// multipart form fields, a value `@PATH` being that file (ComfyUI's /upload/image)
    Form(&'a [(String, String)]),
}

/// A URL as an error may show it: no query (signed links carry their signature there).
pub fn redact(url: &str) -> &str {
    url.split('?').next().unwrap_or(url)
}

/// Why no answer came, without the URL ureq's own message starts with.
fn why(e: &ureq::Transport) -> String {
    let parts = [e.message().map(str::to_string), std::error::Error::source(e).map(|s| s.to_string())];
    std::iter::once(e.kind().to_string()).chain(parts.into_iter().flatten()).collect::<Vec<_>>().join(": ")
}

/// Whether the environment's proxy is passed by for `host`: this machine, or one NO_PROXY's `list` names (itself, a
/// domain it ends with, or `*`).
fn direct(list: &str, host: &str) -> bool {
    list.split(',').chain(["localhost", "127.0.0.1"]).map(|s| s.trim().trim_start_matches('.')).any(|s| s == "*" || (!s.is_empty() && (host == s || host.ends_with(&format!(".{s}")))))
}

/// A file to send, and its length.
fn open(p: &Path) -> Result<(std::fs::File, u64), String> {
    let f = std::fs::File::open(p).and_then(|f| Ok((f.metadata()?.len(), f)));
    f.map(|(len, f)| (f, len)).map_err(|e| format!("{}: {e}", p.display()))
}

/// A multipart body under `BOUNDARY` and its length: a file is read as it is sent, never held whole.
fn form(fields: &[(String, String)]) -> Result<(Box<dyn Read>, u64), String> {
    let (mut body, mut len): (Box<dyn Read>, u64) = (Box::new(std::io::empty()), 0);
    for (k, v) in fields {
        let head = format!("--{BOUNDARY}\r\nContent-Disposition: form-data; name=\"{k}\"");
        let (head, value, n): (String, Box<dyn Read>, u64) = match v.strip_prefix('@').map(Path::new) {
            Some(p) => {
                let (name, (f, n)) = (p.file_name().unwrap_or_default().to_string_lossy().replace('"', "%22"), open(p)?);
                (format!("{head}; filename=\"{name}\"\r\nContent-Type: application/octet-stream\r\n\r\n"), Box::new(f), n)
            }
            None => (format!("{head}\r\n\r\n"), Box::new(Cursor::new(v.clone())), v.len() as u64),
        };
        len += head.len() as u64 + n + 2;
        body = Box::new(body.chain(Cursor::new(head)).chain(value).chain(&b"\r\n"[..]));
    }
    let tail = format!("--{BOUNDARY}--\r\n");
    Ok((Box::new(body.chain(Cursor::new(tail.clone()))), len + tail.len() as u64))
}
const BOUNDARY: &str = "raea-form-5f1c9a7e03b24d68";

/// One request; any status is an answer. `headers` are `Name: value` lines. `out` takes a 2xx answer's body
/// (downloads); any other comes back in the reply, and no file is made. `secs` bounds the whole request (0: only how
/// long it may go without a byte, a minute). The proxy is the environment's (ALL_PROXY, HTTPS_PROXY, HTTP_PROXY; not
/// for a NO_PROXY host). Redirects are followed as curl -L does: a 301, 302 or 303 by a GET, a 307 or 308 as it was
/// sent, and an Authorization header only to the host it was meant for.
pub fn call(method: &str, url: &str, headers: &[String], body: Body, out: Option<&Path>, secs: u32) -> Result<Reply, String> {
    send(method, url, headers, &body, out, secs, &mut |_| {})
}

fn send(method: &str, url: &str, headers: &[String], body: &Body, out: Option<&Path>, secs: u32, progress: &mut dyn FnMut(u64)) -> Result<Reply, String> {
    let err = |e: String| format!("{method} {}: {e}", redact(url));
    let home = url::Url::parse(url).map_err(|e| err(e.to_string()))?;
    let direct = direct(&["NO_PROXY", "no_proxy"].iter().find_map(|k| std::env::var(k).ok()).unwrap_or_default(), home.host_str().unwrap_or(""));
    let agent = ureq::AgentBuilder::new().redirects(20).redirect_auth_headers(ureq::RedirectAuthHeaders::SameHost).try_proxy_from_env(!direct);
    let agent = if secs > 0 { agent.timeout(Duration::from_secs(secs as u64)) } else { agent.timeout_read(Duration::from_secs(60)) }.build();
    let (mut at, mut hops) = (home.clone(), 0);
    let resp = loop {
        let mut req = agent.request(method, at.as_str());
        let mine = |k: &str| at.host_str() == home.host_str() || !k.eq_ignore_ascii_case("authorization");
        for (k, v) in headers.iter().filter_map(|h| h.split_once(':')).filter(|(k, _)| mine(k.trim())) {
            req = req.set(k.trim(), v.trim());
        }
        let sent = match body {
            Body::None => req.call(),
            Body::Json(j) => req.set("Content-Type", "application/json").send_bytes(j.to_string().as_bytes()),
            Body::File(p) => open(p).map(|(f, len)| req.set("Content-Length", &len.to_string()).send(f))?,
            Body::Form(fields) => {
                let (parts, len) = form(fields)?;
                req.set("Content-Type", &format!("multipart/form-data; boundary={BOUNDARY}")).set("Content-Length", &len.to_string()).send(parts)
            }
        };
        let resp = match sent {
            Ok(r) | Err(ureq::Error::Status(_, r)) => r,
            Err(ureq::Error::Transport(t)) => return Err(err(why(&t))),
        };
        // ureq follows a 307 or 308 only when nothing was sent: a body goes again, to where the answer points
        match resp.header("location").map(|to| at.join(to)) {
            Some(Ok(to)) if matches!(resp.status(), 307 | 308) && hops < 20 => (at, hops) = (to, hops + 1),
            _ => break resp,
        }
    };
    let (code, mime) = (resp.status(), resp.header("content-type").unwrap_or("").to_string());
    let (mut body, mut from) = (Vec::new(), resp.into_reader());
    let Some(p) = out.filter(|_| (200..300).contains(&code)) else {
        from.read_to_end(&mut body).map_err(|e| err(e.to_string()))?;
        return Ok(Reply { code, mime, body });
    };
    // a 206 answers a `download` that asked for the rest of its file: it goes on the end
    let file = |e: std::io::Error| format!("{}: {e}", p.display());
    let mut f = std::fs::OpenOptions::new().create(true).write(true).append(code == 206).truncate(code != 206).open(p).map_err(file)?;
    let (mut buf, mut total) = (vec![0u8; 1 << 16], f.metadata().map_err(file)?.len());
    loop {
        let n = from.read(&mut buf).map_err(|e| err(e.to_string()))?;
        if n == 0 {
            return Ok(Reply { code, mime, body });
        }
        f.write_all(&buf[..n]).map_err(file)?;
        total += n as u64;
        progress(total);
    }
}

/// The wait before another try (a download's, a look at a vendor's job): `secs` seconds, one more each time up to `most`.
pub fn nap(secs: &mut u64, most: u64) {
    std::thread::sleep(Duration::from_secs(*secs));
    *secs = (*secs + 1).min(most);
}

/// A GET that fails on an HTTP error (curl -fL), tried again up to `retries` times, after a longer wait each time, when
/// the failure may pass: no answer, or 408, 429 and 5xx. `out` is the whole file or isn't made: the bytes arrive in
/// `<out>.part`, a later try asking only for those the tries before didn't bring, and a failure leaves neither.
/// `headers` go with it (after raea's User-Agent); `progress` hears the bytes written so far.
pub fn download(url: &str, headers: &[String], out: Option<&Path>, retries: u32, progress: &mut dyn FnMut(u64)) -> Result<Reply, String> {
    let part = out.map(|p| p.with_file_name(format!("{}.part", p.file_name().unwrap_or_default().to_string_lossy())));
    let (mut left, mut wait, mut have) = (retries, 1, 0);
    loop {
        // the file's own bytes, not a server's gzip of them (ureq would ask for one, and undo it)
        let mut h = vec!["User-Agent: raea".to_string(), "Accept-Encoding: identity".to_string()];
        h.extend(headers.iter().cloned().chain((have > 0).then(|| format!("Range: bytes={have}-"))));
        let (e, again) = match send("GET", url, &h, &Body::None, part.as_deref(), 0, &mut |n| {
            have = n;
            progress(n)
        }) {
            Ok(r) if r.ok() => {
                if let (Some(p), Some(o)) = (&part, out) {
                    std::fs::rename(p, o).map_err(|e| format!("{}: {e}", o.display()))?;
                }
                return Ok(r);
            }
            Ok(r) => (format!("{}: HTTP {}", redact(url), r.code), matches!(r.code, 408 | 429 | 500..=599)),
            Err(e) => (e, true),
        };
        if left == 0 || !again {
            if let Some(p) = &part {
                let _ = std::fs::remove_file(p);
            }
            return Err(e);
        }
        left -= 1;
        nap(&mut wait, 8);
    }
}

/// `download` with no headers of its own and nobody watching.
pub fn get(url: &str, out: Option<&Path>, retries: u32) -> Result<Reply, String> {
    download(url, &[], out, retries, &mut |_| {})
}

/// `get` into `out`, which must then have the SHA-256 (64 hex digits) or SHA-512 (128) `sum`; one that hasn't stays
/// there to be looked at.
pub fn pinned(url: &str, out: &Path, retries: u32, sum: &str) -> Result<(), String> {
    get(url, Some(out), retries)?;
    let bits = sum.len() as u32 * 4;
    if raea_io_home::sha_file(out, bits)?.eq_ignore_ascii_case(sum) { Ok(()) } else { Err(format!("{} doesn't match its SHA-{bits}; nothing installed (it's in {})", redact(url), out.display())) }
}

/// Text for an error: data URIs cut to their head, the whole kept under 600 characters.
pub fn clip(s: &str) -> String {
    let mut out = String::new();
    let mut rest = s;
    while let Some(i) = rest.find("data:") {
        out += &rest[..i];
        let tail = &rest[i..];
        let end = tail.find(['"', ' ', '\'']).unwrap_or(tail.len());
        out += &format!("{}…", &tail[..end.min(40)]);
        rest = &tail[end..];
    }
    out += rest;
    out.chars().take(600).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, Write};

    /// A server on a free port that answers one connection per entry of `answers`; its URL and what each request sent.
    fn serve(answers: &'static [&'static str]) -> (String, std::thread::JoinHandle<Vec<String>>) {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}", l.local_addr().unwrap());
        let seen = move |a: &&str| {
            let (mut s, _) = l.accept().unwrap();
            let mut r = std::io::BufReader::new(s.try_clone().unwrap());
            let mut head = String::new();
            while !head.ends_with("\r\n\r\n") {
                r.read_line(&mut head).unwrap();
            }
            let len = head.lines().find_map(|l| l.to_ascii_lowercase().strip_prefix("content-length: ").map(|n| n.parse().unwrap())).unwrap_or(0);
            let mut body = vec![0; len];
            r.read_exact(&mut body).unwrap();
            s.write_all(format!("HTTP/1.1 {a}\r\nContent-Type: text/plain\r\nContent-Length: 5\r\nConnection: close\r\n\r\nhello").as_bytes()).unwrap();
            head + &String::from_utf8_lossy(&body)
        };
        (url, std::thread::spawn(move || answers.iter().map(seen).collect()))
    }

    #[test]
    fn real_requests_take_any_status_retry_and_keep_keys_out_of_errors() {
        let file = std::env::temp_dir().join(format!("raea-net-call-{}", std::process::id()));
        let part = file.with_file_name(format!("{}.part", file.file_name().unwrap().to_str().unwrap()));
        // a download cut short (9 bytes promised, 5 sent) is carried on from where it stopped, after a wait
        let (url, sent) = serve(&["503 Busy", "200 OK\r\nContent-Length: 9", "206 Partial Content", "500 Oops", "404 Not Found", "404 Not Found", "404 Not Found", "307 Temporary Redirect\r\nLocation: /there", "200 OK"]);
        let t = std::time::Instant::now();
        let (sum, f) = ("d7a3f6c0f0a8ef6ad2ecdcabb7a8c7a1e2e9d0b5f1c3a4b5c6d7e8f901234567", format!("{url}/f?sig=SECRET"));
        assert_eq!(pinned(&f, &file, 2, sum).err().unwrap(), format!("{url}/f doesn't match its SHA-256; nothing installed (it's in {})", file.display()));
        assert!(t.elapsed() >= Duration::from_secs(3), "a wait before each retry: {:?}", t.elapsed());
        assert_eq!((std::fs::read(&file).unwrap(), part.exists()), (b"hellohello".to_vec(), false));
                let fields = [("image".to_string(), format!("@{}", file.display())), ("overwrite".to_string(), "true".to_string())];
        let r = call("POST", &format!("{url}/upload"), &["Authorization: Key K".to_string()], Body::Form(&fields), None, 30).unwrap();
        assert_eq!((r.code, r.mime.as_str(), r.text(9).as_str()), (500, "text/plain", "hello"));
        assert_eq!(get(&format!("{url}/gone?sig=SECRET"), None, 0).err().unwrap(), format!("{url}/gone: HTTP 404"));
        // a download that fails leaves no file and no part, and its answer is said
        let none = file.with_extension("none");
        assert_eq!(get(&format!("{url}/gone"), Some(&none), 3).err().unwrap(), format!("{url}/gone: HTTP 404"));
        assert!(!none.exists() && !none.with_extension("none.part").exists());
        assert_eq!(call("GET", &format!("{url}/gone"), &[], Body::None, Some(&none), 5).unwrap().text(9), "hello");
        assert!(!none.exists());
        // a POST answered 307 is sent again, body and key, to where it points
        let j = serde_json::json!({"a": 1});
        assert_eq!(call("POST", &format!("{url}/here"), &["Authorization: Key K".to_string()], Body::Json(&j), None, 30).unwrap().code, 200);
        let sent = sent.join().unwrap();
        assert!(sent[2].contains("Range: bytes=5-\r\n") && sent[1].contains("Accept-Encoding: identity\r\n") && !sent[1].contains("Range"), "{sent:?}");
        assert!(sent[8].starts_with("POST /there HTTP/1.1\r\n") && sent[8].contains("Authorization: Key K\r\n") && sent[8].ends_with("{\"a\":1}"), "{}", sent[8]);
        let sent = &sent[3];
        assert!(sent.starts_with("POST /upload HTTP/1.1\r\n") && sent.contains("Authorization: Key K\r\n"), "{sent}");
        let name = file.file_name().unwrap().to_str().unwrap();
        assert!(sent.contains(&format!("name=\"image\"; filename=\"{name}\"\r\nContent-Type: application/octet-stream\r\n\r\nhellohello\r\n--")), "{sent}");
        assert!(sent.contains("name=\"overwrite\"\r\n\r\ntrue\r\n") && sent.ends_with("--\r\n"), "{sent}");
        // the server is gone: no answer
        let e = call("GET", &format!("{url}/x?sig=SECRET"), &["Authorization: Bearer SECRET".to_string()], Body::None, None, 5).err().unwrap();
        assert!(e.starts_with(&format!("GET {url}/x: ")) && !e.contains("SECRET"), "{e}");
        std::fs::remove_file(&file).unwrap();
    }

    #[test]
    fn no_proxy_names_a_host_a_domain_or_all() {
        assert_eq!(["localhost", "a.internal.example", "example.com"].map(|h| direct("localhost, .internal.example", h)), [true, true, false]);
        assert!(direct("*", "example.com") && !direct("", "example.com") && direct("", "127.0.0.1"));
    }
}
