//! The scene source's `motion` rule: the composition's characters (chars.rs) held to what a body does, frame by frame
//! (raea_sys_faults::motion): knees that buckle while the foot stands, feet that skate, joints past their range, fingers
//! twisted or bent back, jolts, and fingers through what the hand holds. What each run found is kept, and a fault the
//! last run reported that's gone now was fixed, so it's kept as a real verdict at its size. Verdicts given by key
//! (given.rs) are kept with the motion model's examples; clips checked alone and the model fitted are the notice bench's
//! (tools/bench/notice), which shares verdicts_path(), give() and standing() with it.

use raea_sys_faults::motion::model as motion_model;

use crate::given::{Given, Keep};
use serde_json::{Value, json};

/// A composition's characters (chars.rs) held to the motion checks, the verdicts `given` kept (held in `keep`) and every
/// verdict applied; with the keys a verdict went to. And what a change shows: each run's findings are kept
/// (review/motion.last/<shot>.json), and one the last run reported that's gone now, the character and its frames the
/// same, was fixed, so it's kept as a real verdict at its size (raea_sys_faults::motion `fixed`).
pub fn composition(tsx: &std::path::Path, shot: &str, dir: &std::path::Path, frames: &[(i64, Vec<raea_core_scene::Item>)], fps: f32, given: &Given, keep: &mut Keep) -> Result<(String, Value, Vec<String>), String> {
    use raea_sys_faults::motion::verdicts::{fixed, key, record};
    let (found, missing) = crate::chars::run(dir, frames, fps)?;
    let store = verdicts_path();
    let mut verdicts = raea_sys_faults::motion::verdicts::Verdicts::load(&store);
    let (cpath, epath) = motion_model::paths(&store);
    let model = motion_model::Model::load(&cpath);
    let mut examples = Vec::new();
    let lastp = raea_sys_faults::notice::labels::project_of(tsx).join("review").join("motion.last").join(format!("{shot}.json"));
    let last: Value = std::fs::read_to_string(&lastp).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or(Value::Null);
    let (mut text, mut rows, mut total, mut used, mut fixes, mut held) = (missing.join("\n"), Vec::new(), 0, Vec::new(), 0, 0);
    // each verdict given and each fix, as key, size and real: put on the store as it stands when the run is kept
    let (mut gives, mut lasts) = (Vec::new(), serde_json::Map::new());
    for c in &found {
        let g = give(&c.faults, given, &mut verdicts, &mut examples);
        used.extend(g.iter().map(|(k, _, _)| k.clone()));
        gives.extend(g);
        let mut lines = String::new();
        let was = &last["characters"][&c.who];
        if was["frames"].as_u64() == Some(c.frames as u64) && last["checks"] == raea_sys_faults::motion::CHECKS {
            for (k, v, n) in fixed(was["faults"].as_array().map(Vec::as_slice).unwrap_or(&[]), &c.faults) {
                verdicts.give_at(&k, v, true);
                gives.push((k.clone(), v, true));
                let (check, joint) = k.split_once(':').unwrap_or((&k, ""));
                examples.push(motion_model::row_of(check, joint, v, n, true, "fixed"));
                fixes += 1;
                lines += &format!("  fixed    {k} at {v:.3}: gone since the last run, kept as real\n");
            }
        }
        lasts.insert(c.who.clone(), json!({"frames": c.frames, "faults": c.faults.iter().map(record).collect::<Vec<_>>()}));
        let stand = standing(&c.faults, &verdicts, &model);
        held += c.faults.len() - stand.len();
        total += stand.len();
        for f in &stand {
            lines += &format!("  {:<8} {}  key: {}\n", f.check, f.says, key(f));
        }
        text += &format!("{} ({}): {} frames, {} fault{}\n{lines}", c.who, c.skeleton.display(), c.frames, stand.len(), if stand.len() == 1 { "" } else { "s" });
        rows.push(json!({"character": c.who, "skeleton": c.skeleton, "frames": c.frames, "faults": stand.iter().map(|f| f.to_json()).collect::<Vec<_>>()}));
    }
    text += &format!("{held} held back by verdicts and the motion model ({} labels), {} verdicts given, {fixes} fixed since the last run (kept as real) in {}", model.labels, used.len(), store.display());
    let last = json!({"checks": raea_sys_faults::motion::CHECKS, "characters": lasts});
    keep.later(move || {
        if !gives.is_empty() {
            // loaded again, so another shot's verdicts kept earlier in the run stay
            let mut kept = raea_sys_faults::motion::verdicts::Verdicts::load(&store);
            gives.iter().for_each(|(k, v, real)| kept.give_at(k, *v, *real));
            std::fs::create_dir_all(store.parent().unwrap_or(std::path::Path::new("."))).map_err(|e| e.to_string())?;
            std::fs::write(&store, serde_json::to_string_pretty(&kept.to_json()).unwrap_or_default()).map_err(|e| format!("{}: {e}", store.display()))?;
        }
        motion_model::append(&epath, &examples)?;
        if let Some(dir) = lastp.parent() {
            std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        std::fs::write(&lastp, serde_json::to_string_pretty(&last).unwrap_or_default()).map_err(|e| format!("{}: {e}", lastp.display()))
    });
    Ok((text, json!({"characters": rows, "faults": total, "held": held, "fixed": fixes}), used))
}

/// The verdicts `given` on `faults` (each within its sizes), put on `verdicts` and the motion model's `examples`: each verdict
/// given as its key, the finding's size and whether real, once for each finding it went to.
pub fn give(faults: &[raea_sys_faults::motion::Fault], given: &Given, verdicts: &mut raea_sys_faults::motion::verdicts::Verdicts, examples: &mut Vec<Value>) -> Vec<(String, f32, bool)> {
    let mut used = Vec::new();
    for (k, real) in &given.keys {
        for f in faults.iter().filter(|f| raea_sys_faults::motion::verdicts::key(f) == *k && given.covers(*real, f.value)) {
            verdicts.give(f, *real);
            examples.push(motion_model::row(f, *real, &given.by));
            used.push((k.clone(), f.value, *real));
        }
    }
    used
}

/// The faults that stand: each marked real, or not marked fine and scored a fault by the motion model.
pub fn standing<'a>(faults: &'a [raea_sys_faults::motion::Fault], verdicts: &raea_sys_faults::motion::verdicts::Verdicts, model: &motion_model::Model) -> Vec<&'a raea_sys_faults::motion::Fault> {
    faults.iter().filter(|f| verdicts.real_at(f) || (verdicts.stands(f) && model.score(f) >= motion_model::SAY)).collect()
}

/// Where the motion verdicts are kept: beside the notice model (notice/motion.json), or RAEA_NOTICE_MOTION.
pub fn verdicts_path() -> std::path::PathBuf {
    match std::env::var_os("RAEA_NOTICE_MOTION").filter(|v| !v.is_empty()) {
        Some(p) => p.into(),
        None => raea_sys_faults::notice::model::path().with_file_name("motion.json"),
    }
}

/// The rule on a shot: each character's faults that stand, an error about the character with its key (check:joint,
/// printed after its line, for a verdict on it) over its frames; with the keys the verdicts `given` went to (their
/// writes held in `keep`).
pub(crate) fn findings(shot: &crate::source::Shot, given: &Given, keep: &mut Keep) -> Result<(Vec<raea_core_facts::Finding>, Vec<String>), String> {
    let frames: Vec<(i64, Vec<raea_core_scene::Item>)> = shot.frames.iter().map(|f| f.0).zip(shot.items.iter().cloned()).collect();
    let (_, v, used) = composition(&shot.tsx, &shot.comp, &shot.dir, &frames, shot.fps as f32, given, keep)?;
    let mut out = Vec::new();
    for c in v["characters"].as_array().into_iter().flatten() {
        let who = c["character"].as_str().unwrap_or_default();
        for f in c["faults"].as_array().into_iter().flatten() {
            let (check, joint) = (f["check"].as_str().unwrap_or("motion"), f["joint"].as_str().unwrap_or_default());
            let found = raea_core_facts::Finding::new(check, raea_core_facts::Level::Error, format!("{who}: {}  key: {check}:{joint}", f["says"].as_str().unwrap_or_default()), "raea check").about(who, Some(format!("{check}:{joint}")));
            out.push(match (f["frames"][0].as_i64(), f["frames"][1].as_i64()) {
                (Some(a), Some(b)) => found.frames(a, b),
                _ => found,
            });
        }
    }
    Ok((out, used))
}
