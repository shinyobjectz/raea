//! The scene source's `light` rule: the light on each shot's subject, metered as a cinematographer's incident meter
//! (raea-sys-measure's light; docs/scene.feature, "A light plan"), and its jumps and drifts across the cuts of the
//! compositions named, in order: each shot's last frame against the next one's first. One composition has no cut, so
//! its meter is a fact (`--world`), not a finding.

use serde_json::{Value, json};

use raea_core_facts::Finding;

use crate::source::Shot;

/// Each shot's meter at `frames` (its index of each), on `part` or the subject the meter finds.
fn metered(shots: &[Shot], at: impl Fn(&Shot) -> Vec<usize>, part: Option<&str>) -> Result<Vec<(String, Vec<(i64, Value)>)>, String> {
    let mut out = Vec::new();
    for s in shots {
        let aspect = s.w as f32 / s.h.max(1) as f32;
        let mut m = Vec::new();
        for k in at(s) {
            m.push((s.frames[k].0, raea_sys_measure::light::meter(&s.items[k], part, aspect).map_err(|e| format!("{} frame {}: {e}", s.name(), s.frames[k].0))?));
        }
        out.push((s.comp.clone(), m));
    }
    Ok(out)
}

/// The rule across `shots`: the cuts' jumps and drifts, each a finding.
pub(crate) fn findings(shots: &[Shot]) -> Result<Vec<Finding>, String> {
    if shots.len() < 2 {
        return Ok(Vec::new());
    }
    let m = metered(shots, |s| vec![0, s.frames.len() - 1], None)?;
    Ok(raea_sys_measure::light::cut_findings(&raea_sys_measure::light::cuts(&m)))
}

/// The light as facts: each shot's meter at `frame` (each shot's first and last frame when there are several, for their
/// cuts), and the cuts; its lines and its JSON.
pub(crate) fn facts(shots: &[Shot], frame: i64, part: Option<&str>) -> Result<(String, Value), String> {
    let one = shots.len() == 1;
    let at = |s: &Shot| if one { s.at(frame).map(|(k, _)| vec![k]).unwrap_or_default() } else { vec![0, s.frames.len() - 1] };
    let m = metered(shots, at, part)?;
    let cuts = raea_sys_measure::light::cuts(&m);
    let v = json!({"shots": m.iter().map(|(c, m)| json!({"composition": c, "frames": m.iter().map(|(f, v)| json!({"frame": f, "meter": v})).collect::<Vec<_>>()})).collect::<Vec<_>>(), "cuts": cuts});
    Ok((raea_sys_measure::light::report(&m, &cuts), v))
}
