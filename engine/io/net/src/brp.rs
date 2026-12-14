//! The Bevy Remote Protocol, as a client: one JSON-RPC call over HTTP on loopback, for the page host's MCP server and
//! raea app check. A `+watch` method answers as an event stream; its first event is the answer, and the connection is
//! dropped after it (bevy_remote then stops watching).

use std::io::{BufRead, BufReader, Read, Write};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use serde_json::{Value, json};

/// `method` called on the BRP listening on `port`: its result, or the message of the error it answered with (the
/// inner Err); the outer Err is a call that got no answer (no listener, a dropped connection, `limit` passed).
pub fn call(port: u16, method: &str, params: Value, limit: Duration) -> Result<Result<Value, String>, String> {
    static ID: AtomicU64 = AtomicU64::new(1);
    let body = json!({"jsonrpc": "2.0", "id": ID.fetch_add(1, Ordering::SeqCst), "method": method, "params": params}).to_string();
    let mut sock = std::net::TcpStream::connect(("127.0.0.1", port)).map_err(|e| format!("brp on {port}: {e}"))?;
    sock.set_read_timeout(Some(limit)).ok();
    write!(sock, "POST / HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len())
        .map_err(|e| e.to_string())?;
    let mut r = BufReader::new(sock);
    let (mut stream, mut chunked, mut len) = (false, false, None::<usize>);
    loop {
        let mut line = String::new();
        if r.read_line(&mut line).map_err(|e| format!("{method}: {e}"))? == 0 {
            return Err(format!("{method}: the app closed the connection"));
        }
        let l = line.trim_end().to_ascii_lowercase();
        if l.is_empty() {
            break;
        }
        stream |= l.starts_with("content-type:") && l.contains("event-stream");
        chunked |= l.starts_with("transfer-encoding:") && l.contains("chunked");
        if let Some(n) = l.strip_prefix("content-length:") {
            len = n.trim().parse().ok();
        }
    }
    let text = if stream {
        // the first event's data line (chunk sizes and blank lines between are skipped)
        loop {
            let mut line = String::new();
            if r.read_line(&mut line).map_err(|_| format!("{method}: no answer in {} s", limit.as_secs()))? == 0 {
                return Err(format!("{method}: the stream ended without an answer"));
            }
            if let Some(d) = line.trim_end().strip_prefix("data:") {
                break d.trim().to_string();
            }
        }
    } else if let Some(n) = len.filter(|_| !chunked) {
        let mut b = vec![0; n];
        r.read_exact(&mut b).map_err(|e| e.to_string())?;
        String::from_utf8_lossy(&b).into_owned()
    } else {
        let mut all = String::new();
        r.read_to_string(&mut all).map_err(|e| e.to_string())?;
        // chunked: the JSON is the text between the first chunk's size line and the end
        all.lines().filter(|l| l.trim_start().starts_with('{') || l.trim_start().starts_with('[')).collect::<Vec<_>>().join("")
    };
    let v: Value = serde_json::from_str(&text).map_err(|e| format!("{method}: {e}: {}", &text[..text.len().min(200)]))?;
    match (v.get("result"), v.get("error")) {
        (_, Some(e)) => Ok(Err(e["message"].as_str().map(str::to_string).unwrap_or_else(|| e.to_string()))),
        (Some(r), _) => Ok(Ok(r.clone())),
        _ => Err(format!("{method}: {text}")),
    }
}
