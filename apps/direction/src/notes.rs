//! raea check's `notes` source (`raea check-source notes [EDIT.tsx|PROJECT]`, docs/direction.feature DR6): each of the
//! person's notes' asks run as a rule on the work as it stands, through the world source's run (check.rs run()), on
//! the composition named or every one in the project. An ask's check must fail first: one that passes on its first run
//! is refused, and said as an error, as it isn't measuring the ask (raea_app_notes::check::settle keeps what each run
//! found). Each clip the person is to sign is cut from its composition's newest render. Where there are no notes (no
//! project, or a project with none) it says so, its report's notes false, as the scene source says a composition has
//! no 3D: raea check passes it over, and refuses it only when --only asked for notes (sdk/goal world.ts notesOf). What
//! a note is, and where a project's are, is raea_app_notes' alone.

use std::path::{Path, PathBuf};

use raea_core_facts::{finding, record, Finding, Level};
use raea_core_args::flag;
use serde_json::json;

use crate::check::{at_file, plain, run, Host};

type R<T> = Result<T, String>;

/// The notes source's line among raea check's sources.
pub const SOURCE_USAGE: &str = "raea check-source notes [EDIT.tsx|PROJECT] [--composition ID[,ID...]] [--only ID,...] [--render OUT | --no-render] [-o OUT.json]   (raea check's notes source: each note's asks run as rules on the composition named, or every one in the project, each of which must fail before the work changes (one that passes on its first run is refused, an error); each clip the person is to sign cut from its newest render; the report's findings, what waits, each ask's line and the notes' tally; where there are no notes, its report's notes false and says why)";

/// `raea check-source notes [EDIT.tsx|PROJECT] ...`: its lines, and its report: the compositions checked, what the
/// asks' checks found (a refused ask an error on its note), what waits, and each ask's line, its clips' and the tally.
pub fn source(args: &[String], host: &Host) -> R<raea_app_check::source::Ran> {
    let target = PathBuf::from(raea_app_check::words(args, &["--composition", "--only", "--render", "-o"]).first().copied().unwrap_or("."));
    let here = if target.is_dir() { target.clone() } else { target.parent().filter(|p| !p.as_os_str().is_empty()).map_or_else(|| PathBuf::from("."), Path::to_path_buf) };
    let here = dunce::canonicalize(&here).map_err(|e| format!("{}: {e}", here.display()))?;
    let none = |says: String| raea_app_check::source::Ran { lines: vec![says.clone()], report: json!({"notes": false, "says": says, "files": [], "findings": [], "asks": []}), bad: false };
    let Some(project) = record::up(&here, ".raea/project") else {
        return Ok(none(format!("{} isn't in a raea project (no .raea/project at or above it), so it has no notes", here.display())));
    };
    if raea_app_notes::files(&project).is_empty() {
        return Ok(none(format!("no notes in {}: `raea notes take` writes each one the person sends from the raea app or says", project.display())));
    }
    let notes = raea_app_notes::read(&project, host.ts.eval);
    let (mut rules, bad) = raea_app_notes::check::rules(&project, &notes);
    plain(&mut rules);
    let only = flag(args, "--only");
    crate::check::only(&mut rules, only.as_deref(), "no ask here has that id (raea notes ls lists them)")?;
    // a clip to sign is cut for the whole notes' run, not for one ask picked by --only; every frame is read only to find
    // a shot a clip names by name (frames named, or the whole render, need none of them)
    let proofs: Vec<_> = if only.is_none() { notes.iter().filter_map(|k| k.note.as_ref().ok()).flat_map(|n| &n.asks).filter_map(|a| a.proof.as_ref().filter(|p| p.sign)).collect() } else { Vec::new() };
    let (signs, shots) = (!proofs.is_empty(), proofs.iter().any(|p| matches!((p.frames, &p.shot), (None, Some(_)))));
    let mut found: Vec<Finding> = bad;
    let mut lines: Vec<String> = found.iter().map(Finding::line).collect();
    let (mut asks, mut files, mut waits) = (Vec::new(), Vec::new(), Vec::new());
    if rules.is_empty() && !signs {
        asks.push("no ask has a check or a clip to sign yet: restate the notes' asks with one each (raea notes ls)".to_string());
    } else {
        let at = if target.is_dir() { project.clone() } else { target.clone() };
        let ran = run(&project, &at, &rules, args, shots, host)?;
        let mut kept = raea_app_notes::state::read(&project);
        let (said, refused) = raea_app_notes::check::settle(&project, &notes, &rules, &ran, &raea_io_trace::utc(std::time::SystemTime::now()).1, &mut kept);
        for (id, note) in refused {
            let f = Finding::new(&id, Level::Error, "its check passes on the work as it stands, so it isn't measuring the ask", raea_app_notes::check::by(&id).as_str()).fix("write a check that fails on the work as it stands, before the work changes");
            found.push(at_file(f, &project.join(note)));
        }
        asks.extend(said);
        asks.extend(raea_app_notes::check::clips(&project, &notes, &ran, &mut kept));
        raea_app_notes::state::write(&project, &kept)?;
        for r in ran {
            let file = project.join(r.of.split('#').next().unwrap_or(&r.of));
            lines.push(r.of.clone());
            // a finding says which ask, as two asks can run one check
            lines.extend(r.found.iter().map(|f| format!("{}  [{}]", f.line(), f.evidence.by)));
            lines.extend(r.waits.iter().map(|(a, w)| format!("waits {a}: needs {w}")));
            waits.extend(r.waits.iter().map(|(a, w)| json!({"check": a, "file": file, "says": w})));
            found.extend(r.found.into_iter().map(|f| at_file(f, &file)));
            if !files.contains(&file) {
                files.push(file);
            }
        }
    }
    asks.push(raea_app_notes::tally(&project, &notes, &raea_app_notes::state::read(&project)));
    lines.extend(asks.iter().map(|a| format!("note {a}")));
    lines.push(format!("raea check-source notes: {}", finding::count(&found)));
    let bad = found.iter().any(|f| f.severity == Level::Error);
    Ok(raea_app_check::source::Ran { lines, report: json!({"notes": true, "files": files, "findings": found, "waits": waits, "asks": asks}), bad })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A note's default export as JSON: one ask with no check yet, so nothing is stepped.
    fn eval(_: &Path) -> R<String> {
        Ok(r#"{"words": ["the rider leaves the frame"], "from": "Ana", "round": 1, "pin": null, "redesign": null, "corrected": null, "asks": [{"text": "keep the rider in frame", "not": []}]}"#.into())
    }
    const HOST: Host = Host { ts: crate::ts::Host { eval, run: |_, _| Err("nothing runs".into()) }, kinds: |_| &[] };

    #[test]
    fn a_project_with_notes_and_no_brief_runs_them() {
        // no brief.ts: what raea check's root is found by. The source finds the notes by .raea/project alone
        let root = std::env::temp_dir().join(format!("raea-notes-source-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(root.join(".raea")).unwrap();
        std::fs::create_dir_all(root.join("notes/1")).unwrap();
        std::fs::write(root.join(".raea/project"), "").unwrap();
        std::fs::write(root.join("edit.tsx"), "").unwrap();
        std::fs::write(root.join("notes/1/n1.ts"), "export default {}\n").unwrap();
        let r = source(&[root.join("edit.tsx").display().to_string()], &HOST).unwrap();
        assert_eq!(r.report["notes"], true, "{:?}", r.lines);
        assert!(r.report["asks"].as_array().unwrap().iter().any(|a| a.as_str().unwrap().contains("no ask has a check")), "{:?}", r.report["asks"]);
        let _ = std::fs::remove_dir_all(&root);
    }
}
