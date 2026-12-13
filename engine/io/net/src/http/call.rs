//! A request to a service or a download host: `call` (any method and body, the answer whatever its status, in memory
//! or into a file) and `get` (a GET that fails on an HTTP error). An error never shows a key: it names the URL without
//! its query (`redact`) and no header.

use std::io::Read;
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

/// A multipart body (the files read into it) under `BOUNDARY`.
fn form(fields: &[(String, String)]) -> Result<Vec<u8>, String> {
    let mut body = Vec::new();
    for (k, v) in fields {
        body.extend(format!("--{BOUNDARY}\r\nContent-Disposition: form-data; name=\"{k}\"").bytes());
        match v.strip_prefix('@').map(Path::new) {
            Some(p) => {
                let name = p.file_name().unwrap_or_default().to_string_lossy().replace('"', "%22");
                body.extend(format!("; filename=\"{name}\"\r\nContent-Type: application/octet-stream\r\n\r\n").bytes());
                body.extend(std::fs::read(p).map_err(|e| format!("{}: {e}", p.display()))?);
            }
            None => body.extend(format!("\r\n\r\n{v}").bytes()),
        }
        body.extend(b"\r\n");
    }
    body.extend(format!("--{BOUNDARY}--\r\n").bytes());
    Ok(body)
}
const BOUNDARY: &str = "raea-form-5f1c9a7e03b24d68";

/// One request; any status is an answer. `headers` are `Name: value` lines. `out` takes the body when given
/// (downloads); otherwise it comes back in the reply. `secs` bounds the whole request (0: no bound). Redirects are
/// followed as curl -L does: a key header goes with one only to the same host.
pub fn call(method: &str, url: &str, headers: &[String], body: Body, out: Option<&Path>, secs: u32) -> Result<Reply, String> {
    let err = |e: String| format!("{method} {}: {e}", redact(url));
    let agent = ureq::AgentBuilder::new().redirects(20).redirect_auth_headers(ureq::RedirectAuthHeaders::SameHost).try_proxy_from_env(true);
    let mut req = if secs > 0 { agent.timeout(Duration::from_secs(secs as u64)) } else { agent }.build().request(method, url);
    for (k, v) in headers.iter().filter_map(|h| h.split_once(':')) {
        req = req.set(k.trim(), v.trim());
    }
    let sent = match body {
        Body::None => req.call(),
        Body::Json(j) => req.set("Content-Type", "application/json").send_bytes(j.to_string().as_bytes()),
        Body::File(p) => {
            let f = std::fs::File::open(p).map_err(|e| format!("{}: {e}", p.display()))?;
            let len = f.metadata().map_err(|e| format!("{}: {e}", p.display()))?.len();
            req.set("Content-Length", &len.to_string()).send(f)
        }
        Body::Form(fields) => req.set("Content-Type", &format!("multipart/form-data; boundary={BOUNDARY}")).send_bytes(&form(fields)?),
    };
    let resp = match sent {
        Ok(r) | Err(ureq::Error::Status(_, r)) => r,
        Err(ureq::Error::Transport(t)) => return Err(err(why(&t))),
    };
    let (code, mime) = (resp.status(), resp.header("content-type").unwrap_or("").to_string());
    let (mut body, mut from) = (Vec::new(), resp.into_reader());
    match out {
        Some(p) => std::fs::File::create(p).and_then(|mut f| std::io::copy(&mut from, &mut f)).map(drop),
        None => from.read_to_end(&mut body).map(drop),
    }
    .map_err(|e| err(e.to_string()))?;
    Ok(Reply { code, mime, body })
}

/// A GET that fails on an HTTP error (curl -fL; `out` then holds the error's body), tried again up to `retries` times
/// when the failure may pass: no answer, or 408, 429 and 5xx.
pub fn get(url: &str, out: Option<&Path>, retries: u32) -> Result<Reply, String> {
    let mut left = retries;
    loop {
        match call("GET", url, &["User-Agent: raea".to_string()], Body::None, out, 0) {
            Ok(r) if r.ok() => return Ok(r),
            Ok(r) if left == 0 || !matches!(r.code, 408 | 429 | 500..=599) => return Err(format!("{}: HTTP {}", redact(url), r.code)),
            Err(e) if left == 0 => return Err(e),
            _ => left -= 1,
        }
    }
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
        let (url, sent) = serve(&["503 Busy", "200 OK", "500 Oops", "404 Not Found"]);
        assert_eq!(get(&format!("{url}/f?sig=SECRET"), Some(&file), 1).unwrap().body, b"");
        assert_eq!(std::fs::read(&file).unwrap(), b"hello");
        let fields = [("image".to_string(), format!("@{}", file.display())), ("overwrite".to_string(), "true".to_string())];
        let r = call("POST", &format!("{url}/upload"), &["Authorization: Key K".to_string()], Body::Form(&fields), None, 30).unwrap();
        assert_eq!((r.code, r.mime.as_str(), r.text(9).as_str()), (500, "text/plain", "hello"));
        assert_eq!(get(&format!("{url}/gone?sig=SECRET"), None, 0).err().unwrap(), format!("{url}/gone: HTTP 404"));
        let sent = sent.join().unwrap().remove(2);
        assert!(sent.starts_with("POST /upload HTTP/1.1\r\n") && sent.contains("Authorization: Key K\r\n"), "{sent}");
        let name = file.file_name().unwrap().to_str().unwrap();
        assert!(sent.contains(&format!("name=\"image\"; filename=\"{name}\"\r\nContent-Type: application/octet-stream\r\n\r\nhello\r\n--")), "{sent}");
        assert!(sent.contains("name=\"overwrite\"\r\n\r\ntrue\r\n") && sent.ends_with("--\r\n"), "{sent}");
        // the server is gone: no answer
        let e = call("GET", &format!("{url}/x?sig=SECRET"), &["Authorization: Bearer SECRET".to_string()], Body::None, None, 5).err().unwrap();
        assert!(e.starts_with(&format!("GET {url}/x: ")) && !e.contains("SECRET"), "{e}");
        std::fs::remove_file(&file).unwrap();
    }
}
