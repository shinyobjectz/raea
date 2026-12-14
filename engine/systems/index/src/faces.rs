//! A take's faces, the index's fact it is framed by (docs/system/facts.tsv, scene): YuNet (raea-sys-vision
//! face_portable) on a frame a second as the render decodes it, kept in the index home by the file's sha256 and written
//! into faces.json, which `raea cut`, `raea frame` and framing="face" read on a Mac and in raea cloud alike:
//!   {"TAKE": {"w": W, "h": H, "t": [seconds...], "s": [[[cx, eyes y, w, h, score]...] at each t]}}
//! TAKE is its name without the extension, the rest shares of the picture; at most 3 faces a sample, largest first,
//! each scoring 0.7 or more. A take with no face is left out.

use anyhow::{Result, anyhow};
use raea_sys_vision::perceive::face_portable::Detector;
use rayon::prelude::*;
use serde_json::{Map, Value, json};
use std::path::{Path, PathBuf};

/// the records' folder in the index home: a new way of reading faces gets a new one
const KEPT: &str = "faces-yunet-1s";

/// One take's record, or None when it has no face
pub fn read(take: &Path) -> Result<Option<Value>, String> {
    let (det, mut v) = (Detector::new()?, raea_io_media::open_video(take)?);
    let (w, h, secs) = (v.info().width, v.info().height, v.info().duration.max(0.0).ceil() as usize);
    let r = |x: f64, k: f64| (x * k).round() / k;
    let (mut ts, mut ss) = (vec![], vec![]);
    for k in 0..secs {
        // a take whose last second won't decode keeps the samples before it
        let f = match v.frame_at(k as f64) {
            Err(e) if ts.is_empty() => return Err(e),
            Err(_) => break,
            Ok(f) => f,
        };
        let found = det.detect(&f.rgba, 4, f.width, f.height, 0.7)?;
        ss.push(found.iter().take(3).map(|f| json!([r(f.b[0] + f.b[2] / 2.0, 1e3), r(f.eyes, 1e3), r(f.b[2], 1e3), r(f.b[3], 1e3), r(f.score as f64, 1e2)])).collect::<Vec<_>>());
        ts.push(r(f.pts, 1e2));
    }
    Ok(ss.iter().any(|s| !s.is_empty()).then(|| json!({"w": w, "h": h, "t": ts, "s": ss})))
}

/// `take`'s record from the index (`home`), read and kept there by its sha256 the first time
fn kept(take: &Path, home: &Path) -> Result<Option<Value>, String> {
    let file = home.join(KEPT).join(format!("{}.json", raea_io_home::sha_file(take, 256)?));
    if let Some(v) = std::fs::read_to_string(&file).ok().and_then(|s| serde_json::from_str(&s).ok()) {
        return Ok(v);
    }
    let rec = read(take)?;
    std::fs::create_dir_all(home.join(KEPT)).map_err(|e| e.to_string())?;
    std::fs::write(&file, rec.as_ref().unwrap_or(&Value::Null).to_string()).map_err(|e| e.to_string())?;
    Ok(rec)
}

/// `raea index faces TAKE|FOLDER... [-o FILE]`: each take's record into FILE (faces.json beside the first take), other
/// takes' records kept; a take it can't read is said on stderr
pub fn cli(args: &[String], out: Option<PathBuf>, home: &Path) -> Result<()> {
    let mut takes = vec![];
    for a in args.iter().map(PathBuf::from) {
        if !a.is_dir() {
            takes.push(a);
            continue;
        }
        let mut inside: Vec<PathBuf> = std::fs::read_dir(&a)?.flatten().map(|e| e.path()).filter(|p| crate::walk::kind_of(p) == Some("video")).collect();
        inside.sort();
        takes.extend(inside);
    }
    let first = takes.first().ok_or_else(|| anyhow!("faces takes videos or a folder of them"))?;
    let out = out.unwrap_or_else(|| first.parent().unwrap_or(Path::new("")).join("faces.json"));
    let mut all: Map<String, Value> = std::fs::read_to_string(&out).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default();
    let (mut read, mut faced) = (0, 0);
    for (take, rec) in takes.par_iter().map(|t| (t, kept(t, home))).collect::<Vec<_>>() {
        let name = take.file_stem().and_then(|s| s.to_str()).unwrap_or_default().to_string();
        let Ok(rec) = rec.map_err(|e| eprintln!("raea index faces: {}: {e}", take.display())) else { continue };
        read += 1;
        all.remove(&name);
        if let Some(rec) = rec {
            faced += 1;
            all.insert(name, rec);
        }
    }
    if read == 0 {
        return Err(anyhow!("none of the {} takes could be read", takes.len()));
    }
    let part = out.with_extension("json.part");
    std::fs::write(&part, Value::Object(all).to_string())?;
    std::fs::rename(&part, &out)?;
    println!("{}: faces in {faced} of {} takes", out.display(), takes.len());
    Ok(())
}
