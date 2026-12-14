//! The MCP server: a bridge to the app's Bevy Remote Protocol (src/brp.rs). The `input` and `ui` tools,
//! `frame_png`, `state` and the page's actions are
//! the host's methods (`page.`, or the prefix the app serves them under: `serve`); `brp` calls any method by name
//! (Bevy's own, the host's or a plugin's: its description, zoo/prompts/tool.page_host.md, names them), and `brp_methods`
//! lists them (rpc.discover). Streamable HTTP, JSON answers only, on 127.0.0.1:{port}/mcp.

use std::io::{BufRead, BufReader, Read, Write};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use raea_zoo_prompts::Prompt;
use serde_json::{Value, json};

/// What the app's work answers with (a picture, an action's value) on the frame it's done: src/brp.rs turns it into
/// the method's result.
pub enum Answer {
    Json(Value),
    Png(Vec<u8>, Value),
    Err(String),
}

/// Who the server says it is, what it tells an agent first (a key of zoo/prompts/), and its tools' prefix (`serve`).
pub struct Server {
    pub name: String,
    pub instructions: Prompt,
    pub prefix: String,
}

static SERVER: std::sync::OnceLock<Server> = std::sync::OnceLock::new();

fn prefix() -> &'static str {
    SERVER.get().map_or("page", |s| s.prefix.as_str())
}

/// The port the bin serves on: RAEA_PAGE_MCP_PORT (0: no server), default 7477.
pub fn port() -> u16 {
    std::env::var("RAEA_PAGE_MCP_PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(7477)
}

fn tools() -> Value {
    let obj = |props: Value, required: &[&str]| json!({"type": "object", "properties": props, "required": required});
    let none = || obj(json!({}), &[]);
    // a tool as tools/list gives it, its description a key of zoo/prompts/tool.page_host.md and never text written here
    let tool = |name: &str, about: Prompt, schema: Value| json!({"name": name, "description": &*about, "inputSchema": schema});
    json!([
        tool("input", raea_zoo_prompts::tool::page_host::input(), obj(json!({"type": {"type": "string"}, "x": {"type": "number"}, "y": {"type": "number"}, "button": {"type": "string"}, "clicks": {"type": "integer"}, "dy": {"type": "number"}, "dx": {"type": "number"}, "unit": {"type": "string"}, "phase": {"type": "string"}, "key": {"type": "string"}, "mods": {"type": "array", "items": {"type": "string"}}, "state": {"type": "string"}, "text": {"type": "string"}, "marked": {"type": "string"}, "commit": {"type": "string"}, "w": {"type": "number"}, "h": {"type": "number"}, "event": {"type": "object"}}), &[])),
        tool("ui", raea_zoo_prompts::tool::page_host::ui(), none()),
        tool("frame_png", raea_zoo_prompts::tool::page_host::frame_png(), none()),
        tool("state", raea_zoo_prompts::tool::page_host::state(), none()),
        tool("actions", raea_zoo_prompts::tool::page_host::actions(), none()),
        tool("action", raea_zoo_prompts::tool::page_host::action(), obj(json!({"name": {"type": "string"}, "args": {}}), &["name"])),
        tool("brp", raea_zoo_prompts::tool::page_host::brp(prefix()), obj(json!({"method": {"type": "string"}, "params": {}}), &["method"])),
        tool("brp_methods", raea_zoo_prompts::tool::page_host::brp_methods(), none()),
    ])
}

/// Whether the app's BRP listens (its Startup has run: `ready`), and the waits on it.
static READY: (std::sync::Mutex<bool>, std::sync::Condvar) = (std::sync::Mutex::new(false), std::sync::Condvar::new());

/// The app's Startup has run, so BRP's listener is bound (PostStartup, src/lib.rs).
pub fn ready() {
    *READY.0.lock().unwrap() = true;
    READY.1.notify_all();
}

/// One BRP call on loopback: its result, or its error's message. A `+watch` method streams events; the first is the
/// answer, and the connection is dropped after it (bevy_remote then stops watching).
pub fn brp(method: &str, params: Value, limit: Duration) -> Result<Value, String> {
    static ID: AtomicU64 = AtomicU64::new(1);
    // the MCP server answers from the process's start, BRP once the app has built its plugins and run Startup (a GPU
    // device made first: seconds on a busy machine): a first call waits for that, within its limit
    {
        let up = READY.0.lock().unwrap();
        let (up, _) = READY.1.wait_timeout_while(up, limit, |up| !*up).unwrap();
        if !*up {
            return Err(format!("{method}: the app's BRP didn't start in {limit:?}"));
        }
    }
    let port = crate::brp::PORT.load(Ordering::SeqCst);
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
    let v: Value = serde_json::from_str(&text).map_err(|e| format!("{method}: {e}: {text}"))?;
    match (v.get("result"), v.get("error")) {
        (_, Some(e)) => Err(e["message"].as_str().map(str::to_string).unwrap_or_else(|| e.to_string())),
        (Some(r), _) => Ok(r.clone()),
        _ => Err(format!("{method}: {text}")),
    }
}

/// A unique `req` for a +watch method that starts work.
fn req() -> String {
    static N: AtomicU64 = AtomicU64::new(1);
    format!("mcp-{}", N.fetch_add(1, Ordering::SeqCst))
}

fn text(v: &Value) -> Value {
    json!({"content": [{"type": "text", "text": v.to_string()}], "structuredContent": v})
}

fn tool(name: &str, args: Value) -> Value {
    let long = Duration::from_secs(20);
    let m = |method: &str| format!("{}.{method}", prefix());
    let r = match name {
        "input" => brp(&m("input"), args, long),
        // read here, not through the ui method: each frame in turn from the one after the last handed out (src/tree.rs TREES)
        "ui" => {
            let seen = &crate::tree::SEEN;
            let after = (seen.load(Ordering::SeqCst) + 1).max(crate::inject::LAST_INPUT.load(Ordering::SeqCst));
            match crate::tree::tree_after(after, Duration::from_secs(5)) {
                Some(t) => {
                    seen.store(t["frame"].as_u64().unwrap_or(0), Ordering::SeqCst);
                    Ok(t)
                }
                None => Err(format!("no frame {after} in 5 s")),
            }
        }
        "frame_png" | "screenshot" => match brp(&m("frame_png+watch"), json!({"req": req()}), long) {
            Ok(mut v) => {
                let png = v.as_object_mut().and_then(|o| o.remove("png")).and_then(|p| p.as_str().map(str::to_string)).unwrap_or_default();
                return json!({"content": [{"type": "image", "data": png, "mimeType": "image/png"}, {"type": "text", "text": v.to_string()}], "structuredContent": v});
            }
            Err(e) => Err(e),
        },
        "state" => brp(&m("state"), json!({}), long),
        "actions" => brp(&m("actions"), json!({}), long),
        "action" => {
            let mut a = if args.is_object() { args } else { json!({}) };
            a["req"] = json!(req());
            brp(&m("action+watch"), a, long)
        }
        "brp" => brp(args["method"].as_str().unwrap_or(""), args.get("params").cloned().unwrap_or(Value::Null), long),
        "brp_methods" => brp("rpc.discover", Value::Null, long).map(|d| json!(d["methods"].as_array().map(|m| m.iter().filter_map(|x| x["name"].as_str()).collect::<Vec<_>>()).unwrap_or_default())),
        _ => Err(format!("no tool {name}")),
    };
    match r {
        Ok(v) => text(&v),
        Err(e) => json!({"content": [{"type": "text", "text": e}], "isError": true}),
    }
}

fn handle(msg: &Value) -> Option<Value> {
    let id = msg.get("id").cloned()?;
    let method = msg["method"].as_str().unwrap_or("");
    let result: Result<Value, Value> = match method {
        "initialize" => Ok(json!({
            "protocolVersion": msg["params"]["protocolVersion"].as_str().unwrap_or("2025-06-18"),
            "capabilities": {"tools": {}},
            "serverInfo": {"name": SERVER.get().map_or("raea-page-host", |s| s.name.as_str()), "version": env!("CARGO_PKG_VERSION")},
            "instructions": &*SERVER.get().map_or_else(raea_zoo_prompts::tool::page_host::instructions, |s| s.instructions.clone()),
        })),
        "ping" => Ok(json!({})),
        "tools/list" => Ok(json!({"tools": tools()})),
        "tools/call" => Ok(tool(msg["params"]["name"].as_str().unwrap_or(""), msg["params"]["arguments"].clone())),
        _ => Err(json!({"code": -32601, "message": format!("no method {method}")})),
    };
    Some(match result {
        Ok(r) => json!({"jsonrpc": "2.0", "id": id, "result": r}),
        Err(e) => json!({"jsonrpc": "2.0", "id": id, "error": e}),
    })
}

/// Starts the server thread on `port` (0: none), as `server` says.
pub fn serve(port: u16, server: Server) {
    let _ = SERVER.set(server);
    if port == 0 {
        return;
    }
    // a reader of each frame in turn (the ui tool): the frames' trees are kept for it from now (src/tree.rs TREES)
    crate::tree::KEEP.store(true, std::sync::atomic::Ordering::Relaxed);
    std::thread::Builder::new()
        .name("page-host-mcp".into())
        .spawn(move || {
            let server = match tiny_http::Server::http(("127.0.0.1", port)) {
                Ok(s) => s,
                Err(e) => return eprintln!("{}: mcp can't listen on {port}: {e}", SERVER.get().map_or("raea-page-host", |s| s.name.as_str())),
            };
            eprintln!("{}: mcp http://127.0.0.1:{port}/mcp", SERVER.get().map_or("raea-page-host", |s| s.name.as_str()));
            for mut req in server.incoming_requests() {
                std::thread::spawn(move || {
                    if req.method() != &tiny_http::Method::Post {
                        let _ = req.respond(tiny_http::Response::empty(405));
                        return;
                    }
                    let mut body = String::new();
                    let _ = req.as_reader().read_to_string(&mut body);
                    let answer = match serde_json::from_str::<Value>(&body) {
                        // a batch, or one message
                        Ok(Value::Array(msgs)) => {
                            let out: Vec<Value> = msgs.iter().filter_map(handle).collect();
                            if out.is_empty() { None } else { Some(Value::Array(out)) }
                        }
                        Ok(msg) => handle(&msg),
                        Err(e) => Some(json!({"jsonrpc": "2.0", "id": null, "error": {"code": -32700, "message": e.to_string()}})),
                    };
                    let resp = match answer {
                        Some(a) => tiny_http::Response::from_string(a.to_string())
                            .with_header("Content-Type: application/json".parse::<tiny_http::Header>().unwrap())
                            .boxed(),
                        None => tiny_http::Response::empty(202).boxed(),
                    };
                    let _ = req.respond(resp);
                });
            }
        })
        .unwrap();
}
