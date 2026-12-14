//! The page host's Bevy Remote Protocol, as raea app check calls it (raea-io-net's brp), and a port for it.

use std::time::Duration;

use serde_json::Value;

pub fn free_port() -> Result<u16, String> {
    std::net::TcpListener::bind("127.0.0.1:0").and_then(|l| l.local_addr()).map(|a| a.port()).map_err(|e| e.to_string())
}

/// `method` on the page host's BRP: its result, or why there's none (an error it answered with, after the method's name).
pub fn call(port: u16, method: &str, params: Value, limit: Duration) -> Result<Value, String> {
    raea_io_net::brp::call(port, method, params, limit)?.map_err(|e| format!("{method}: {e}"))
}
