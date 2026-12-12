//! The scene source's `stage` rule: every frame's scene, stepped without drawing, held to the stage checks a render runs
//! at its end (raea_sys_faults::stage, docs/stage-guards.feature SG10-SG14): 3D type that can't be read, parts that
//! snap, a camera that lurches or reverses, frames with nothing composed in them. Errors fail the check, as they fail a
//! render, so it's the cheap look before one. It lays out no page, so what the page holds waits for a render: its words
//! over the parts (type-over-part), a Label's part as the shot's subject, and a frame its words or pictures fill, which
//! reads empty here and is said as a warning, not failed (SG11).

use raea_core_facts::{Finding, Level};

use crate::source::Shot;

/// The rule on `shot`'s frames `from` to `to`.
pub(crate) fn findings(shot: &Shot, from: i64, to: Option<i64>) -> Result<Vec<Finding>, String> {
    let (items, nums) = shot.range(from, to)?;
    let mut fs = raea_sys_faults::stage::check(&items, &nums, shot.w, shot.h, shot.fps, "raea check");
    for f in fs.iter_mut().filter(|f| f.source == "frame-empty" && f.severity == Level::Error) {
        f.severity = Level::Warn;
        f.what.push_str(" (no page is laid out here: if its words or pictures fill these frames, a render passes them)");
    }
    Ok(fs)
}
