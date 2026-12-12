//! The scene source's `lod` rule (docs/goal.feature MK21, MK23): every part's planned detail beside how large the
//! frames show it. A part's plan is its own `lod` (0 the hero to 4 far), else its name's on the job's plan (`lod` on
//! brief.ts's make objects); what a frame shows is how much of it the part's box spans (raea_sys_faults::lod_plan). A
//! part seen two or more levels finer than planned is an error, as it fails a render. The table (`--world`) lists the
//! planned parts first, the ones seen closer than planned on top, then the parts nobody planned by how large they get,
//! so a part forgotten since the plan was written is found by reading down it.

use raea_core_facts::Finding;
use raea_sys_faults::lod_plan::{ordered, table};
use serde_json::{Value, json};

use crate::source::Shot;

/// The rule on `shot`'s frames `from` to `to`: its findings, and the table as lines and JSON.
pub(crate) fn findings(shot: &Shot, from: i64, to: Option<i64>) -> Result<(Vec<Finding>, Vec<String>, Value), String> {
    let (items, nums) = shot.range(from, to)?;
    let plan = raea_sys_faults::lod_plan::plan::lods(&shot.dir);
    let mut unseen: Vec<String> = plan.keys().cloned().collect();
    let (seen, fs) = raea_sys_faults::lod_plan::lods(&items, &nums, shot.w, shot.h, shot.fps, "raea check", plan);
    let seen = ordered(seen);
    // a level the plan gives a name no part in these frames goes by holds nothing: said, so the part gets its name
    unseen.retain(|n| !seen.iter().any(|s| s.planned.is_some() && (s.name == *n || s.name.starts_with(&format!("{n} (lod ")))));
    unseen.sort();
    let levels = "levels, by how much of the frame a part spans: 0 hero 50%+, 1 featured 20%+, 2 dressing 8%+, 3 background 2%+, 4 far";
    let missing = (!unseen.is_empty()).then(|| format!("planned in brief.ts, but no part of that name is in these frames (name the part as its object's id, or its plan holds nothing): {}", unseen.join(", ")));
    let lines = table(&seen).into_iter().chain(missing).chain([levels.to_string()]).collect();
    let parts: Vec<_> = seen.iter().map(|s| json!({"part": s.name, "planned": s.planned, "seen": s.level(), "largest": s.finest.map(|f| f.1), "at": s.finest.map(|f| f.0), "frames": s.frames, "closer": s.closer})).collect();
    Ok((fs, lines, json!({"parts": parts, "unseen": unseen})))
}
