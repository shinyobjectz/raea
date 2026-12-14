//! The scene source's `faults` rule: the contact lint's findings weighed as a viewer of the shot would see them
//! (raea_sys_faults::notice): every frame's camera asked where each one shows and how large, a small model saying how
//! likely it is to read as a fault. The likely ones are errors, and the ones seen but likely fine notes, each with its
//! key, so a verdict can call one real; hidden ones (walls meeting the ceiling inside the slab) are left out.
//!
//! It learns: a finding the last run said that's gone while both its parts remain is kept as fixed, so real, and a
//! verdict given on a finding by its key (given.rs: `--real KEY`, `--fine KEY`) is kept with the finding's features
//! and words as they were (review/faults.labels.jsonl beside the project), so training never re-runs a scene. Fitting
//! the model and planting faults to measure it are the notice bench's (tools/bench/notice), which calls noticed().

use serde_json::{Value, json};

use raea_core_facts::{Finding, Level};
use raea_core_scene::Item;
use raea_sys_faults::notice::{FAULT, Noticed, Model, labels};

use crate::given::{Given, Keep};
use crate::source::Shot;

/// The most frames whose cameras are asked (evenly over the shot).
const CAMERAS: usize = 48;

/// One frame of a shot weighed: the lint's raw findings, the frame's parts and the next frame's, the cameras' frames,
/// each finding weighed, and the model that weighed them.
pub struct Noticing {
    pub found: Vec<Value>,
    pub now: Vec<Item>,
    pub next: Vec<Item>,
    pub views: Vec<Vec<Item>>,
    pub noticed: Vec<Noticed>,
    pub model: Model,
}

/// Frame `frame` of `shot` linted and each finding weighed over the frame's own camera and evenly over the rest.
pub fn noticed(shot: &Shot, frame: i64) -> Result<Noticing, String> {
    let (k, other) = shot.at(frame)?;
    let (now, next) = (shot.items[k].clone(), shot.items[other].clone());
    let (found, _) = raea_sys_faults::contact::lint(&now, &next);
    let step = shot.items.len().div_ceil(CAMERAS).max(1);
    let mut views = vec![now.clone()];
    views.extend(shot.items.iter().enumerate().filter(|(i, _)| *i != k && i % step == 0).map(|(_, its)| its.clone()));
    let model = Model::load();
    let noticed = raea_sys_faults::notice::notice(&found, &views, shot.w, shot.h, &model);
    Ok(Noticing { found, now, next, views, noticed, model })
}

/// What a run learns from, held in `keep` for the end of the run: this run against the last (a finding gone while its
/// parts remain was fixed, so real) and each verdict `given` on a finding weighed here, by whom it says, beside the
/// project of `tsx` for shot `comp`. The keys a verdict went to.
fn learn(tsx: &std::path::Path, comp: &str, noticed: &[Noticed], found: &[Value], given: &Given, keep: &mut Keep) -> Vec<String> {
    let project = labels::project_of(tsx);
    let keys: Vec<String> = noticed.iter().map(|x| x.fault.key.clone()).collect();
    let parts: Vec<String> = found.iter().flat_map(|v| ["part", "on", "into"].into_iter().filter_map(move |n| v[n].as_str())).map(String::from).collect();
    let mut rows = labels::fixed(&labels::last(&project, comp), &keys, &parts);
    let mut used = Vec::new();
    for (key, real) in &given.keys {
        let Some(x) = noticed.iter().find(|x| x.fault.key == *key) else { continue };
        rows.push(labels::row(key, *real, &given.by, comp, &x.x, &x.toks));
        used.push(key.clone());
    }
    let last: Vec<Value> = noticed.iter().map(|x| json!({"key": x.fault.key, "part": x.fault.part, "into": x.fault.into, "x": x.x, "toks": x.toks, "shot": comp})).collect();
    let comp = comp.to_string();
    keep.later(move || {
        labels::append(&project, &rows)?;
        labels::keep_last(&project, &comp, last)
    });
    used
}

/// The rule on frame `frame` of `shot`: each finding a viewer would likely read as a fault, an error about its part
/// (its key the finding's, printed after its line, for a verdict on it), with how likely, and each one seen but likely
/// fine a note (the "maybe" ones, so `--real KEY` can still find its key); what was fixed since the last run and the
/// verdicts `given` learnt from (held in `keep`), with the keys they went to.
pub(crate) fn findings(shot: &Shot, frame: i64, given: &Given, keep: &mut Keep) -> Result<(Vec<Finding>, Vec<String>), String> {
    let j = noticed(shot, frame)?;
    let used = learn(&shot.tsx, &shot.comp, &j.noticed, &j.found, given, keep);
    let found = j.noticed
        .iter()
        .filter(|x| x.p >= FAULT || x.seen.shown > 0)
        .map(|x| {
            let seen = format!(" (seen on {}/{} frames, {:.1} px; weighed by {}, {} labels)  key: {}", x.seen.shown, x.seen.frames, x.seen.px, j.model.from, j.model.labels, x.fault.key);
            let (level, maybe) = if x.p >= FAULT { (Level::Error, "") } else { (Level::Note, "likely fine as seen: ") };
            Finding::new(&x.fault.check, level, format!("{maybe}{}{seen}", x.fault.says), "raea check").about(x.fault.part.clone(), Some(x.fault.key.clone())).frames(frame, frame + 1).measure("noticed", f64::from(x.p), "p", Some(f64::from(FAULT)))
        })
        .collect();
    Ok((found, used))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn one(key: &str) -> Noticed {
        let fault = raea_sys_faults::notice::Fault { key: key.into(), check: "floats".into(), part: "a".into(), into: Some("b".into()), says: "a floats over b".into(), spots: Vec::new(), area: false, size: 0.1, small: false };
        Noticed { fault, seen: Default::default(), x: vec![0.5], toks: vec!["floats".into()], p: 0.9 }
    }

    #[test]
    fn one_unknown_key_refuses_every_verdict_and_writes_no_label() {
        let d = std::env::temp_dir().join(format!("raea-faults-learn-{}", std::process::id()));
        std::fs::create_dir_all(&d).unwrap();
        std::fs::write(d.join("brief.ts"), "").unwrap();
        let tsx = d.join("room.tsx");
        let found = [one("floats:a|b")];
        let a = |s: &[&str]| s.iter().map(|x| x.to_string()).collect::<Vec<_>>();
        let labels = d.join("review/faults.labels.jsonl");
        // a good key and one no finding has: refused, and nothing kept, not even the good key's label or this run's last
        let given = Given::of(&a(&["--real", "floats:a|b", "--fine", "floats:x|y"])).unwrap();
        let mut keep = Keep::default();
        let used = learn(&tsx, "Main", &found, &[], &given, &mut keep);
        assert!(keep.write(&given, &used).unwrap_err().starts_with("--fine floats:x|y"));
        assert!(!labels.exists() && !d.join("review").exists(), "a refused verdict wrote beside the project");
        // the good key alone: its label row kept
        let given = Given::of(&a(&["--real", "floats:a|b"])).unwrap();
        let mut keep = Keep::default();
        let used = learn(&tsx, "Main", &found, &[], &given, &mut keep);
        keep.write(&given, &used).unwrap();
        assert_eq!(std::fs::read_to_string(&labels).unwrap().lines().count(), 1);
        std::fs::remove_dir_all(&d).unwrap();
    }
}
