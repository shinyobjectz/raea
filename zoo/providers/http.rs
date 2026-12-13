//! The hosted vendors' requests: raea-io-net's `call` (ureq, errors without a key) as raea gen, refused offline.

pub use raea_io_net::http::{Body, Reply, clip, nap, redact};

/// One request. `out` takes a 2xx answer's body (downloads); any other comes back in the reply.
pub fn call(method: &str, url: &str, headers: &[String], body: Body, out: Option<&std::path::Path>, secs: u32) -> Result<Reply, String> {
    raea_io_home::offline(&format!("raea gen's request to {}", redact(url)))?;
    let headers: Vec<String> = std::iter::once("User-Agent: raea-gen".to_string()).chain(headers.iter().cloned()).collect();
    raea_io_net::http::call(method, url, &headers, body, out, secs)
}

/// The Authorization header for a hosted service's key, read with crate::setting: `Authorization: SCHEME KEY`,
/// or `missing` (where to get one) when it isn't set.
pub fn key_header(name: &str, scheme: &str, missing: &str) -> Result<String, String> {
    Ok(format!("Authorization: {scheme} {}", crate::setting(name).ok_or(missing)?))
}
