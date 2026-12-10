//! What a render cost beyond its seconds (renderer R0, ~/.claude/plans/renderer-one-path.md): each render of a check
//! leaves its trace session in DIR/trace (RAEA_TRACE_DIR), and this reads back the memory it peaked at (resident, and
//! the footprint, which on Apple's unified memory counts the GPU's allocations too) and, when the check runs with
//! RAEA_BEVY_PASSES=1, what each of Bevy's passes took, as the trace last smoothed it. Passes aren't timed by default:
//! on Metal the statistics need counter sample buffers, and one refused ("Cannot allocate sample buffer") lost the
//! device mid-reference (four of the five benchmark scenes on the first baseline), for times that are only the CPU's encoding there.

use serde_json::{json, Map, Value};
use std::path::{Path, PathBuf};

/// The switch that makes a render into `out` leave its trace there (its old trace cleared first)
pub fn traced(out: &Path) -> Vec<(&'static str, String)> {
    let dir = out.join("trace");
    match std::fs::remove_dir_all(&dir) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => eprintln!("raea light: {} not cleared ({e}): its old sessions count too", dir.display()),
        _ => {}
    }
    vec![("RAEA_TRACE_DIR", dir.display().to_string())]
}

/// Why a render into `out` refused, as its trace has it (its last `refused` event), when it has one: a failed render's
/// last lines of output are often a pass's warnings, not its error
pub fn refusal(out: &Path) -> Option<String> {
    let mut found = Vec::new();
    sessions(&out.join("trace"), &mut found);
    let refused = found.iter().flat_map(|d| lines(&d.join("events.jsonl"))).filter(|v| v["kind"] == "refused").last()?;
    refused["error"].as_str().map(str::to_string)
}

/// Every session folder under `dir` (one holding a perf.jsonl or events.jsonl)
fn sessions(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        let p = e.path();
        if p.is_dir() {
            if p.join("perf.jsonl").exists() || p.join("events.jsonl").exists() {
                out.push(p);
            } else {
                sessions(&p, out);
            }
        }
    }
}

fn lines(p: &Path) -> Vec<Value> {
    std::fs::read_to_string(p).unwrap_or_default().lines().filter_map(|l| serde_json::from_str(l).ok()).collect()
}

/// The render's cost from the trace it left in `out` (`traced`): peak resident and footprint memory in MB, and the
/// passes' milliseconds a frame, the most expensive first. Null fields where the trace had nothing (a render under a
/// second writes no perf line).
pub fn read(out: &Path) -> Value {
    let mut found = Vec::new();
    sessions(&out.join("trace"), &mut found);
    let (mut rss, mut footprint) = (None::<f64>, None::<f64>);
    let mut passes = Map::new();
    for s in &found {
        for p in lines(&s.join("perf.jsonl")) {
            if let Some(v) = p["rss_mb"].as_f64() {
                rss = Some(rss.map_or(v, |m| m.max(v)));
            }
            if let Some(v) = p["footprint_mb"].as_f64() {
                footprint = Some(footprint.map_or(v, |m| m.max(v)));
            }
        }
        if let Some(last) = lines(&s.join("events.jsonl")).into_iter().rev().find(|e| e["kind"] == "bevy_passes") {
            if let Some(m) = last["ms"].as_object() {
                passes = m.clone();
            }
        }
    }
    // the GPU's own times where wgpu has them, else the CPU side of each pass (Metal has no timestamps inside passes)
    let clock = if passes.keys().any(|k| k.ends_with("/elapsed_gpu")) { "/elapsed_gpu" } else { "/elapsed_cpu" };
    let mut ranked: Vec<(String, f64)> = passes.into_iter().filter_map(|(k, v)| Some((k.strip_suffix(clock)?.to_string(), v.as_f64()?))).collect();
    ranked.sort_by(|a, b| b.1.total_cmp(&a.1));
    json!({
        "peak_rss_mb": rss,
        "peak_footprint_mb": footprint,
        "passes_clock": clock.trim_start_matches('/'),
        "passes_ms": ranked.into_iter().take(12).map(|(k, v)| json!([k, v])).collect::<Vec<_>>(),
    })
}

/// Millions of samples a second: every pixel of `frames` frames of `w` x `h`, `spp` samples each, in `secs`
pub fn msamples(w: usize, h: usize, spp: u32, frames: usize, secs: f64) -> Option<f64> {
    (secs > 0.0).then(|| ((w * h) as f64 * spp as f64 * frames as f64 / secs / 1e6 * 100.0).round() / 100.0)
}
