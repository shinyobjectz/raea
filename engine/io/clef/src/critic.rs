//! The critic a person's notes are read by (`raea fingerprint read`), never a harness raea picks or the agent names:
//! a fresh session of the agent this project runs on, which the host that started the agent (raea cloud's box,
//! sdk/cloud/server/critic.ts; the raea app) offers as RAEA_JUDGE_URL, with the session's RAEA_JUDGE_TOKEN.

use raea_io_net::http::Body;
use serde_json::json;

/// What a person reads when there's no critic here: no tool, agent or model named, because none is theirs to pick.
pub const NONE_HERE: &str = "an agent's reading is a fresh session of the agent this project runs on, which only an agent session the raea app or raea cloud started has";

/// Whether this session has a critic to ask.
pub fn here() -> bool {
    std::env::var("RAEA_JUDGE_URL").is_ok_and(|u| !u.is_empty())
}

/// One question to a fresh session of this project's agent, in `cwd`: what it says back.
pub fn ask(cwd: &std::path::Path, prompt: &str) -> Result<String, String> {
    let url = std::env::var("RAEA_JUDGE_URL").ok().filter(|u| !u.is_empty()).ok_or(NONE_HERE)?;
    let token = std::env::var("RAEA_JUDGE_TOKEN").unwrap_or_default();
    let asked = json!({"cwd": cwd.display().to_string(), "prompt": prompt});
    let r = raea_io_net::http::call("POST", &url, &[format!("authorization: Bearer {token}")], Body::Json(&asked), None, 15 * 60).map_err(|e| format!("the critic: {e}"))?;
    if !r.ok() {
        return Err(format!("the critic couldn't: {}", r.json().ok().and_then(|v| v["error"].as_str().map(String::from)).unwrap_or_default()));
    }
    let body = r.json().map_err(|e| format!("the critic's answer: {e}"))?;
    body["text"].as_str().map(String::from).ok_or_else(|| "the critic gave no text".into())
}
