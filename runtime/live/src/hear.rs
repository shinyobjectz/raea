//! raea/hear (docs/hear.feature): a game that listens. When a played composition imports raea/hear, a `raea voice`
//! session is started beside it, listening only: Silero says when the person starts and stops speaking, Parakeet says
//! what they said, all on this computer. What it hears reaches the game as marked keys on the live wire, the way the
//! gamepads do ("Pad0:South", lib.rs), so they go into the play's input log and a render of the log hears the same:
//!
//!   Heard:WORDS     a phrase, on the frame its turn ended (one frame)
//!   Mic:ready       the models are loaded and the microphone is open (every frame from then on)
//!   Mic:speaking    the person is speaking (every frame until their turn ends)
//!   Mic:-37.5       the microphone's loudness in dBFS, as it last came (every frame once known)
//!   Mic:off         the listener failed or ended (its error on stderr)
//!
//! games.ts wireKeys makes them `heard` and `mic` on the frame's input. RAEA_HEAR_FROM=FILE.wav puts a recording in
//! the microphone's place (read at the pace it was spoken), for checks; RAEA_HEAR_PAUSE=MS is the silence that ends a
//! turn (raea voice's own when unset); RAEA_HEAR=0 never listens; RAEA_BIN names the raea that listens.

use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::mpsc::{Receiver, channel};

use serde_json::Value;

/// What the bundle carries when it imports raea/hear (sdk/raea/src/hear.ts holds it in a string the hooks use)
pub const MARK: &str = "raea/hear:listen";

enum Ev {
    Ready,
    Level(f64),
    Began,
    Ended,
    Heard(String),
    Off(String),
}

pub struct Hearing {
    child: Child,
    stdin: Option<ChildStdin>,
    rx: Receiver<Ev>,
    ready: bool,
    speaking: bool,
    level: Option<f64>,
    off: bool,
}

/// Whether the bundle at `js` listens (imports raea/hear) and listening isn't turned off.
pub fn wanted(js: &Path) -> bool {
    std::env::var("RAEA_HEAR").as_deref() != Ok("0") && std::fs::read_to_string(js).is_ok_and(|t| t.contains(MARK))
}

/// The raea that listens: RAEA_BIN, else this program when it is raea (the CLI, raea-signed), else raea on the PATH.
fn raea_bin() -> PathBuf {
    if let Ok(b) = std::env::var("RAEA_BIN") {
        return PathBuf::from(b);
    }
    match std::env::current_exe() {
        Ok(p) if p.file_name().and_then(|n| n.to_str()).is_some_and(|n| n == "raea" || n.starts_with("raea-signed") || n == "raea.exe") => p,
        _ => PathBuf::from("raea"),
    }
}

impl Hearing {
    /// A listener started: `raea voice` as a child, its lines read on a thread. None (said on stderr) when it can't start.
    pub fn start() -> Option<Hearing> {
        let mut cmd = Command::new(raea_bin());
        // it never speaks, so nothing of its own comes back into the microphone: duplex listens all the time
        cmd.arg("voice").arg("--duplex");
        if let Ok(from) = std::env::var("RAEA_HEAR_FROM") {
            cmd.arg("--from").arg(from);
        }
        if let Ok(ms) = std::env::var("RAEA_HEAR_PAUSE") {
            cmd.arg("--pause").arg(ms);
        }
        cmd.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::inherit());
        let mut child = match cmd.spawn() {
            Ok(c) => c,
            Err(e) => {
                eprintln!("raea hear: couldn't start `{} voice`: {e}", raea_bin().display());
                return None;
            }
        };
        let out = child.stdout.take()?;
        let stdin = child.stdin.take();
        let (tx, rx) = channel();
        std::thread::Builder::new()
            .name("raea hear".into())
            .spawn(move || {
                for line in BufReader::new(out).lines() {
                    let Ok(line) = line else { break };
                    let Ok(v) = serde_json::from_str::<Value>(&line) else { continue };
                    let ev = if v.get("ready").is_some() {
                        Ev::Ready
                    } else if let Some(l) = v.get("level").and_then(Value::as_f64) {
                        Ev::Level(l)
                    } else if let Some(s) = v.get("speech").and_then(Value::as_str) {
                        if s == "began" { Ev::Began } else { Ev::Ended }
                    } else if let Some(t) = v.pointer("/heard/text").and_then(Value::as_str) {
                        Ev::Heard(t.trim().to_string())
                    } else if let Some(e) = v.get("error").and_then(Value::as_str) {
                        eprintln!("raea hear: {e}");
                        continue;
                    } else {
                        continue;
                    };
                    if tx.send(ev).is_err() {
                        return;
                    }
                }
                let _ = tx.send(Ev::Off("the listener ended".into()));
            })
            .ok()?;
        Some(Hearing { child, stdin, rx, ready: false, speaking: false, level: None, off: false })
    }

    /// This frame's marked keys: what came since the last frame, and where the microphone stands.
    pub fn keys(&mut self) -> Vec<String> {
        let mut heard = Vec::new();
        while let Ok(ev) = self.rx.try_recv() {
            match ev {
                Ev::Ready => self.ready = true,
                Ev::Level(l) => self.level = Some(l),
                Ev::Began => self.speaking = true,
                Ev::Ended => self.speaking = false,
                Ev::Heard(t) => {
                    // a turn's words end its speech, whether or not "ended" came first
                    self.speaking = false;
                    if !t.is_empty() {
                        heard.push(format!("Heard:{t}"));
                    }
                }
                Ev::Off(why) => {
                    if !self.off {
                        eprintln!("raea hear: {why}");
                    }
                    self.off = true;
                    self.speaking = false;
                }
            }
        }
        let mut keys = heard;
        if self.off {
            keys.push("Mic:off".into());
            return keys;
        }
        if self.ready {
            keys.push("Mic:ready".into());
        }
        if self.speaking {
            keys.push("Mic:speaking".into());
        }
        if let Some(l) = self.level {
            keys.push(format!("Mic:{:.1}", l));
        }
        keys
    }
}

impl Drop for Hearing {
    fn drop(&mut self) {
        if let Some(mut s) = self.stdin.take() {
            let _ = writeln!(s, "{{\"quit\":true}}");
        }
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}
