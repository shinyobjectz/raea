//! The asset tools for a scene, kit or shot goal (docs/goal.feature): `raea make blockout|refs|...` build to the goal's
//! frozen plan (`goal` on brief.ts, engine/core/facts/src/brief goal.rs). The loop itself, every rule at its moments, is TypeScript:
//! `raea check` and `raea goal tasks` run sdk/check/src/run.ts (apps/cli verbs.rs goal_ts).
//!
//!   raea make blockout|refs|sheet refs|gen|pick-sheet|pick|prep|kit|framing|lenschart ...   (the steps: usage())

pub mod floor;
pub mod kit;
pub mod kitout;
pub mod sheet;
pub mod shots;
/// `raea make solid info|view|export`: a solid file run, its parts measured, its review sheets and its .glb
pub mod solid;

use std::path::{Path, PathBuf};

use raea_core_args::flag_str;
use raea_core_facts::brief::goal::Goal;
use serde_json::Value;

/// `raea make place`'s line in raea help: sdk/check/src/run.ts runs it and says it too, so it moves with the check's
/// wording; the steps' lines are the prompt registry's (zoo/prompts/cli.md, cli.make.steps).
pub const PLACE_USAGE: &str = "raea make place FILE [--at S[,S...]] [--box WxH]   (the clearest places in a shot for a text box that size, in a 1080-wide frame)";

/// The usage the steps refuse with: make place's line, then the steps'.
fn usage() -> String {
    format!("{PLACE_USAGE}\n       {}", raea_zoo_prompts::cli::make::STEPS.text)
}

/// The brief.ts the job is read from: DIR's own, else the nearest above it inside its raea project.
pub fn brief_path(dir: &Path) -> Option<PathBuf> {
    let dir = dunce::canonicalize(dir).ok()?;
    let project = raea_core_facts::record::up(&dir, ".raea/project");
    for d in dir.ancestors() {
        let p = d.join("brief.ts");
        if p.is_file() {
            return Some(p);
        }
        if project.as_deref() == Some(d) {
            break;
        }
    }
    None
}

/// Whether a brief.ts has a goal at all, read from its words: cheap enough for a hook at every turn's end, so the
/// module is only evaluated when it can matter.
pub fn has_goal(brief: &Path) -> bool {
    std::fs::read_to_string(brief).is_ok_and(|t| t.contains("goal:") || t.contains("goal :"))
}

/// The goals of brief.ts, evaluated by `raea spec FILE --as brief` (the module runs; Rust checks it against engine/core/facts/src/brief).
pub fn read_goals(brief: &Path) -> Result<Vec<Goal>, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let out = std::process::Command::new(exe).arg("spec").arg(brief).args(["--as", "brief"]).env("RAEA_RECORD", "off").output().map_err(|e| e.to_string())?;
    let text = String::from_utf8_lossy(&out.stdout);
    let start = text.find('{').ok_or_else(|| format!("{} didn't read as a brief: {}", brief.display(), why_refused(&out)))?;
    let v: Value = serde_json::from_str(&text[start..]).map_err(|e| format!("{}: {e}", brief.display()))?;
    let b = v.get("brief").cloned().unwrap_or(v);
    match b.get("goal") {
        None | Some(Value::Null) => Ok(vec![]),
        Some(g) => {
            let gs: raea_core_facts::brief::goal::Goals = serde_json::from_value(g.clone()).map_err(|e| format!("{}: goal: {e}", brief.display()))?;
            Ok(gs.all().into_iter().cloned().collect())
        }
    }
}

/// Why a raea that ran printed no answer: its last line said (a refusal's word taken off), else that it printed nothing.
fn why_refused(out: &std::process::Output) -> String {
    let last = |b: &[u8]| String::from_utf8_lossy(b).lines().rev().find(|l| !l.trim().is_empty()).map(|l| l.trim().trim_start_matches("REFUSED").trim().to_string());
    last(&out.stderr).or_else(|| last(&out.stdout)).unwrap_or_else(|| "raea spec printed nothing".into())
}

/// The scene, kit or shot goal the asset tools build to: the one named, else the only one of those kinds.
pub fn read_goal_named(brief: &Path, name: Option<&str>) -> Result<Option<Goal>, String> {
    use raea_core_facts::brief::goal::{name_of, Kind};
    let all = read_goals(brief)?;
    if let Some(n) = name {
        return all.into_iter().find(|g| name_of(g) == n).map(Some).ok_or_else(|| format!("{}: no goal is named {n}", brief.display()));
    }
    let mut built: Vec<Goal> = all.into_iter().filter(|g| matches!(g.kind, Kind::Scene | Kind::Kit | Kind::Shot)).collect();
    match built.len() {
        0 => Ok(None),
        1 => Ok(built.pop()),
        _ => Err(format!("{}: several scene, kit or shot goals ({}): name one with --goal", brief.display(), built.iter().map(name_of).collect::<Vec<_>>().join(", "))),
    }
}

/// The flags that take a value: what follows them isn't a positional argument.
const VALUED: [&str; 8] = ["--only", "--model", "--tripo", "--meshy", "--name", "--to", "--out", "--goal"];

/// The positional arguments after the verb (words), flags and their values left out.
pub fn positional(args: &[String], skip: usize) -> Vec<String> {
    let mut out = Vec::new();
    let mut i = skip;
    while i < args.len() {
        if VALUED.contains(&args[i].as_str()) {
            i += 2;
            continue;
        }
        if !args[i].starts_with("--") {
            out.push(args[i].clone());
        }
        i += 1;
    }
    out
}

/// A flag's comma list (`--only a,b`), empty when it isn't given.
fn list(args: &[String], k: &str) -> Vec<String> {
    let Some(v) = flag_str(args, k) else { return vec![] };
    v.split(',').map(str::trim).filter(|s| !s.is_empty()).map(String::from).collect()
}

/// What `--only` names of a list (all of it when it names nothing), each item known by `name`.
pub(crate) fn only<'a, T>(all: &'a [T], only: &[String], name: impl Fn(&T) -> &str) -> Vec<&'a T> {
    all.iter().filter(|t| only.is_empty() || only.iter().any(|n| n.as_str() == name(t))).collect()
}

/// The job's brief and plan from a folder.
fn job(dir: &Path, name: Option<&str>) -> Result<(PathBuf, Goal), String> {
    let brief = brief_path(dir).ok_or_else(|| format!("no brief.ts at or above {} in its project", dir.display()))?;
    let goal = read_goal_named(&brief, name)?.ok_or_else(|| format!("{} has no scene, kit or shot goal (`goal: scene({{...}})`, kit() or shot() from raea/brief)", brief.display()))?;
    Ok((brief, goal))
}

/// The steps: each reads the plan from DIR's brief.ts and works beside it.
fn step(verb: &str, args: &[String]) -> Result<String, String> {
    let skip = if verb == "sheet" { 3 } else { 2 };
    let pos = positional(args, skip);
    let (words, dir_at) = match verb {
        "pick" => (3, 3),
        "lenschart" => (1, 1),
        _ => (0, 0),
    };
    if pos.len() < words {
        return Err(usage());
    }
    let dir = pos.get(dir_at).map(PathBuf::from).unwrap_or_else(|| PathBuf::from("."));
    let (brief, m) = job(&dir, flag_str(args, "--goal"))?;
    let here = brief.parent().unwrap_or(Path::new(".")).to_path_buf();
    let only = list(args, "--only");
    let dry = args.iter().any(|a| a == "--dry");
    let out_or = |d: PathBuf| flag_str(args, "--out").map(PathBuf::from).unwrap_or(d);
    match verb {
        "blockout" => floor::draw_plan(&here, &m, !args.iter().any(|a| a == "--no-review")),
        "refs" => kit::refs(&here, &m, &only, flag_str(args, "--model"), dry),
        "sheet" => match args.get(2).map(String::as_str) {
            Some("refs") => kit::sheet_refs(&here, &m),
            Some("picks") => kitout::pick_sheet(&here, &m, &only),
            Some("framing") => shots::framing(&here, &m, &only, &out_or(here.join("review"))),
            _ => Err("raea make sheet refs|picks|framing [DIR]".into()),
        },
        "gen" => {
            let (tripo, meshy) = kit::generators();
            kit::generate(&here, &m, &only, flag_str(args, "--tripo").unwrap_or(&tripo), flag_str(args, "--meshy").unwrap_or(&meshy), dry)
        }
        "pick-sheet" => kitout::pick_sheet(&here, &m, &only),
        "pick" => kit::choose(&here, &m, &pos[0], &pos[1], &pos[2]),
        "prep" => kit::prep(&here, &m, &only),
        "kit" => kitout::land(&here, &m, flag_str(args, "--name"), flag_str(args, "--to")),
        "framing" => shots::framing(&here, &m, &only, &out_or(here.join("review"))),
        "lenschart" => shots::lenschart(&here, &m, &pos[0], &out_or(here.join("review"))),
        _ => Err(usage()),
    }
}

pub fn cli(args: &[String]) -> Result<String, String> {
    match args.get(1).map(String::as_str) {
        Some(v @ ("blockout" | "refs" | "sheet" | "gen" | "pick-sheet" | "pick" | "prep" | "kit" | "framing" | "lenschart")) => step(v, args),
        _ => Err(usage()),
    }
}

#[cfg(test)]
mod tests_steps;
