//! A take's face track, for <Video framing="face"> (motion.feature, "How a Video fills its box"): where the largest
//! face is through the take, read from the faces the index found in it (faces.json, written by `raea index faces`:
//! YuNet on a frame a second, engine/systems/index faces.rs; a raea cloud agent VM runs it on a project's footage). That
//! file is the one record of a take's faces on every platform, the farm's Linux included: the render finds no faces
//! of its own (docs/system/map.md, a fact is made at the index).

use serde_json::Value;
use std::cell::RefCell;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::rc::Rc;

/// The largest face at each sample: its centre across and its eyes down, in shares of the picture (None: no face).
pub struct Track {
    t: Vec<f64>,
    eyes: Vec<Option<(f64, f64)>>,
}

impl Track {
    /// The eyes at `t` seconds: between the samples around it, or the nearest sample with a face.
    pub fn eyes_at(&self, t: f64) -> Option<(f32, f32)> {
        let b = self.t.partition_point(|&s| s <= t);
        let a = b.checked_sub(1);
        let face = |i: Option<usize>| i.and_then(|i| self.eyes.get(i).copied().flatten());
        let got = match (face(a), face(Some(b))) {
            (Some(p), Some(q)) => {
                let (ta, tb) = (self.t[b - 1], self.t[b]);
                let k = if tb > ta { (t - ta) / (tb - ta) } else { 0.0 };
                Some((p.0 + (q.0 - p.0) * k, p.1 + (q.1 - p.1) * k))
            }
            (one, other) => one.or(other).or_else(|| {
                let near = (0..self.t.len()).filter(|&i| self.eyes[i].is_some()).min_by(|&i, &j| (self.t[i] - t).abs().total_cmp(&(self.t[j] - t).abs()));
                near.and_then(|i| self.eyes[i])
            }),
        };
        got.map(|(x, y)| (x as f32, y as f32))
    }
}

thread_local! {
    static TRACKS: RefCell<HashMap<PathBuf, Result<Rc<Track>, String>>> = RefCell::new(HashMap::new());
}

/// `take`'s face track from the faces.json that holds it (`edit`: the composition's folder). An error says why there's
/// none, once per take.
pub fn track(take: &Path, edit: &Path) -> Result<Rc<Track>, String> {
    if let Some(t) = TRACKS.with_borrow(|m| m.get(take).cloned()) {
        return t;
    }
    let got = read(take, edit).map(Rc::new);
    TRACKS.with_borrow_mut(|m| m.insert(take.to_path_buf(), got.clone()));
    got
}

/// Where a take's faces.json may be: beside it (footage/NAME.mp4), or in footage/ of a folder above it or above the
/// composition (a take linked into media/, or read where its link ends: the farm's media cache keeps each take under
/// its own name, sdk/cloud/deploy/host/farm_media.py named).
fn places(take: &Path, edit: &Path) -> Vec<PathBuf> {
    let dir = take.parent().unwrap_or(Path::new(""));
    let above = dir.ancestors().chain(edit.ancestors()).map(|d| d.join("footage").join("faces.json"));
    std::iter::once(dir.join("faces.json")).chain(above).collect()
}

/// One take's record in faces.json, `{"w", "h", "t": [seconds], "s": [[[cx, eyes y, w, h, score], ...] each sample]}`:
/// the largest face at each sample.
fn parse(v: &Value) -> Option<Track> {
    let (t, s) = (v["t"].as_array()?, v["s"].as_array()?);
    let t: Vec<f64> = t.iter().map(Value::as_f64).collect::<Option<_>>()?;
    if t.len() != s.len() || t.windows(2).any(|w| w[1] < w[0]) {
        return None;
    }
    let eyes = s
        .iter()
        .map(|faces| {
            let faces = faces.as_array().map(Vec::as_slice).unwrap_or_default();
            let each = faces.iter().filter_map(|f| Some((f[0].as_f64()?, f[1].as_f64()?, f[2].as_f64()? * f[3].as_f64()?)));
            each.max_by(|a, b| a.2.total_cmp(&b.2)).map(|(x, y, _)| (x, y))
        })
        .collect();
    Some(Track { t, eyes })
}

fn read(take: &Path, edit: &Path) -> Result<Track, String> {
    let name = take.file_stem().and_then(|s| s.to_str()).unwrap_or_default();
    for file in places(take, edit) {
        let Some(all) = std::fs::read_to_string(&file).ok().and_then(|s| serde_json::from_str::<Value>(&s).ok()) else { continue };
        let Some(rec) = all.get(name) else { continue };
        let t = parse(rec).ok_or_else(|| format!("framing=\"face\": {}'s record of {name} isn't faces.json's shape ({{\"t\": [seconds], \"s\": [[[cx, eyes y, w, h, score], ...] at each]}})", file.display()))?;
        if t.eyes.iter().all(Option::is_none) {
            return Err(format!("framing=\"face\": the index found no face in {name} ({}), so there's nothing to frame on (give the Video objectPosition instead)", file.display()));
        }
        return Ok(t);
    }
    Err(format!(
        "framing=\"face\" frames {} on the faces the index found in it (faces.json, which `raea index faces TAKE` writes beside it), and no faces.json beside it or in a footage/ above it or the composition names {name}: the index found no face in it, or never read it. Give the Video objectPosition instead",
        take.display()
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn frames_on_the_indexed_faces() {
        let dir = std::env::temp_dir().join(format!("raea-facetrack-{}", std::process::id()));
        let footage = dir.join("footage");
        std::fs::create_dir_all(dir.join("media")).unwrap();
        std::fs::create_dir_all(&footage).unwrap();
        // the largest face wins; a sample without one is passed over
        let rec = r#"{"talk": {"w": 1080, "h": 1920, "t": [0, 1, 2, 3], "s": [[[0.2, 0.3, 0.1, 0.1, 0.9], [0.6, 0.4, 0.3, 0.2, 0.9]], [], [[0.4, 0.5, 0.3, 0.2, 0.9]], [[0.4, 0.5, 0.3, 0.2, 0.9]]]}, "empty": {"t": [0], "s": [[]]}}"#;
        std::fs::write(footage.join("faces.json"), rec).unwrap();
        let t = track(&footage.join("talk.mp4"), &dir).unwrap();
        assert_eq!(t.eyes_at(0.0), Some((0.6, 0.4)));
        // between a face and a sample with none: the face
        assert_eq!(t.eyes_at(0.5), Some((0.6, 0.4)));
        let mid = t.eyes_at(2.5).unwrap();
        assert!((mid.0 - 0.4).abs() < 1e-6 && (mid.1 - 0.5).abs() < 1e-6);
        // past the end: the last sample's
        assert_eq!(t.eyes_at(9.0), Some((0.4, 0.5)));
        // a take linked into media/ finds the project's footage/faces.json; one read where its link ends, the
        // composition's
        assert!(track(&dir.join("media/talk.mov"), &dir).is_ok());
        assert!(track(Path::new("/nowhere/named/0a1b/talk.mp4"), &dir.join("edits")).is_ok());
        assert!(track(&footage.join("empty.mp4"), &dir).err().unwrap().contains("no face"));
        assert!(track(&footage.join("other.mp4"), &dir).err().unwrap().contains("names other"));
        std::fs::remove_dir_all(&dir).ok();
    }
}
