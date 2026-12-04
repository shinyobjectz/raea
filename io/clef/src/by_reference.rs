//! A call that names a video kept on raea-api and a window of it, in place of its clips (docs/ask.feature AK3b; raea-api
//! clef.ts, "Asking by reference"). A raea cloud box judging a project's beats decoded the same cut for every window it
//! asked about (12-04: 6.4 s and 18 s of CPU an ask, so six at a time was its ceiling). Now each video goes up once a
//! run, by its SHA-256 (`POST /v1/clef/media`, then one PUT; nothing at all when it's there already, in the account's
//! storage or Git LFS), and each call names it and a window, which raea-api cuts with Cloudflare's Media
//! Transformations: nothing is decoded here, so every window can be asked at once. Only through an agent key (the route
//! a pipeline, CI or a raea cloud box asks by), and only for the picture with its sound, at most 60 s (runner.rs says
//! which calls); anything else, and every call once raea-api has shown it doesn't offer this, cuts its clips here as
//! before. `RAEA_ASK_BY_REFERENCE=0` turns it off.

use std::collections::{HashMap, HashSet};
use std::io::Read as _;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};

use raea_core_ask::Question;
use raea_io_home::setting;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

use crate::cache;
use crate::client::{Answered, Call, Fail, Transport, api_answer, said};
use crate::route::Route;

/// The largest video raea-api cuts (Media Transformations' input limit).
pub const MAX_BYTES: u64 = 100 * 1024 * 1024;

const ROUTE: &str = "your raea plan, with an agent key (cut on raea-api)";

/// A window of a video, to be cut on raea-api: `sound` puts its sound in the clip (clef hears a video's soundtrack with
/// its frames).
#[derive(Debug, Clone)]
pub struct Source {
    pub file: PathBuf,
    pub from: f64,
    pub to: Option<f64>,
    pub sound: bool,
}

/// One call by reference: what the piece is, its questions, and the window they're about.
#[derive(Debug, Clone)]
pub struct ByReference {
    pub state: String,
    pub questions: Vec<Question>,
    pub source: Source,
}

/// The raea-apis that have shown they don't offer it this run (an older one, or one that can't cut): every call to them
/// cuts its own clips.
fn refused() -> &'static Mutex<HashSet<String>> {
    static OFF: OnceLock<Mutex<HashSet<String>>> = OnceLock::new();
    OFF.get_or_init(Mutex::default)
}

fn turn_off(api: &str) {
    refused().lock().unwrap().insert(api.to_string());
}

/// Whether asking by reference is off for the rest of this run (or wasn't open: no agent key first, or turned off).
pub fn off(routes: &[Route]) -> bool {
    api(routes).is_none()
}

/// The agent key's raea-api and key, when a call can go by reference: an agent key is the first route, and neither
/// `RAEA_ASK_BY_REFERENCE=0` nor that raea-api has turned it off.
pub fn api(routes: &[Route]) -> Option<(&str, &str)> {
    if setting("RAEA_ASK_BY_REFERENCE").as_deref() == Some("0") {
        return None;
    }
    match routes.first() {
        Some(Route::Agent { api, key }) if !refused().lock().unwrap().contains(api.as_str()) => Some((api.as_str(), key.as_str())),
        _ => None,
    }
}

type Kept = Arc<OnceLock<Result<String, Fail>>>;

/// Each file hashed and kept once a run, by its path, length and time written: every call about it waits for that once.
fn memo(file: &Path) -> Kept {
    static FILES: OnceLock<Mutex<HashMap<String, Kept>>> = OnceLock::new();
    let m = std::fs::metadata(file).ok();
    let id = format!("{}\u{1f}{:?}\u{1f}{:?}", file.display(), m.as_ref().map(|m| m.len()), m.and_then(|m| m.modified().ok()));
    FILES.get_or_init(Mutex::default).lock().unwrap().entry(id).or_default().clone()
}

/// A file's SHA-256 and length, read once in 1 MiB pieces.
pub fn hashed(file: &Path) -> Result<(String, u64), String> {
    let mut f = std::fs::File::open(file).map_err(|e| format!("{}: {e}", file.display()))?;
    let (mut h, mut buf, mut n) = (Sha256::new(), vec![0u8; 1 << 20], 0u64);
    loop {
        let got = f.read(&mut buf).map_err(|e| format!("{}: {e}", file.display()))?;
        if got == 0 {
            break;
        }
        h.update(&buf[..got]);
        n += got as u64;
    }
    Ok((h.finalize().iter().map(|b| format!("{b:02x}")).collect(), n))
}

/// The video on raea-api, by its SHA-256: there already, or sent once. A raea-api that doesn't know the route turns
/// asking by reference off for the run.
fn keep(t: &dyn Transport, api: &str, key: &str, file: &Path) -> Result<String, Fail> {
    let (sha, size) = hashed(file).map_err(Fail::Next)?;
    if size > MAX_BYTES {
        return Err(Fail::Next(format!("{} is over {} MB, more than raea-api cuts", file.display(), MAX_BYTES >> 20)));
    }
    let (code, j) = t.post(&format!("{api}/v1/clef/media"), Some(key), &json!({"sha256": sha, "size": size})).map_err(|e| Fail::Next(format!("keeping {} for asking: {e}", file.display())))?;
    match code {
        200 if j["kept"] == true => Ok(sha),
        200 => {
            let url = j["url"].as_str().ok_or_else(|| Fail::Next("raea-api gave no URL to keep the video at".into()))?;
            match t.put_file(url, file) {
                Ok(200..=299) => Ok(sha),
                Ok(c) => Err(Fail::Next(format!("keeping {} for asking: HTTP {c}", file.display()))),
                Err(e) => Err(Fail::Next(e)),
            }
        }
        // no plan, a spent pool, a file too large to cut there: this call's clips are cut here, and its ask says why
        402 | 413 => Err(Fail::Next(said(&j, code))),
        // an older raea-api (404, or 403 for an agent key's route it doesn't know): cut here for the rest of the run
        _ => {
            turn_off(api);
            Err(Fail::Next(format!("raea-api doesn't keep videos for asking: {}", said(&j, code))))
        }
    }
}

/// The body raea-api takes: the state, the questions, and the video by its hash with the window.
fn body(call: &ByReference, sha: &str) -> Value {
    let c = Call { state: call.state.clone(), questions: call.questions.clone(), ..Default::default() };
    let s = &call.source;
    let mut source = json!({"sha256": sha, "from": s.from, "sound": s.sound});
    if let Some(to) = s.to {
        source["to"] = json!(to);
    }
    json!({"state": c.state(), "questions": c.questions(), "source": source})
}

/// One call by reference through the agent key's raea-api. `Fail::Next` means cut the clips here and ask as before.
pub fn ask(t: &dyn Transport, call: &ByReference, routes: &[Route]) -> Result<Answered, Fail> {
    let Some((api, key)) = api(routes) else { return Err(Fail::Next("asked by reference only with an agent key".into())) };
    let questions = Call { questions: call.questions.clone(), ..Default::default() };
    if let Some(p) = questions.question_problem() {
        return Err(Fail::Stop(p));
    }
    let file = &call.source.file;
    let sha = memo(file).get_or_init(|| keep(t, api, key, file)).clone()?;
    let body = body(call, &sha);
    let ckey = cache::key_of(&body);
    if let Some(answers) = cache::get(&ckey) {
        return Ok(Answered { answers, cost: 0.0, cached: true, route: "asked before (cache)".into(), pool_left: None });
    }
    let own = routes.iter().any(|r| matches!(r, Route::Own { .. }));
    let (code, j) = t.post(&format!("{api}/v1/clef/ask"), Some(key), &body).map_err(|e| Fail::Next(format!("{ROUTE} didn't answer: {e}")))?;
    match (code, j["error"].as_str()) {
        // an older raea-api (it reads no source), or one that can't cut: cut here for the rest of the run
        (400, Some("bad_media")) | (501, _) => {
            turn_off(api);
            Err(Fail::Next(format!("{ROUTE}: {}", said(&j, code))))
        }
        // not kept any more, too large to cut there, the cut failed: this call's clips are cut here
        (404 | 413 | 502, _) | (400, Some("bad_source")) => Err(Fail::Next(format!("{ROUTE}: {}", said(&j, code)))),
        _ => {
            let a = api_answer(code, &j, ROUTE, own)?;
            cache::put(&ckey, &a.answers);
            Ok(a)
        }
    }
}
