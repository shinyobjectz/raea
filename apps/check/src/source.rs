//! `raea check-source ID ARGS... [-o OUT.json]`: one of `raea check`'s Rust sources, run by its one orchestrator
//! (sdk/goal/src/run.ts) and never the other way round, so no source runs the check it is part of. A source prints its
//! lines, writes its report to -o as JSON, and exits 1 when it found an error, 2 when it couldn't run (said after
//! REFUSED, with its usage when it was called wrong). `raea floor` is `check-source floor` under its old name, which raea cloud's farm calls until it runs a raea
//! that has this verb.

use std::path::PathBuf;

use raea_core_facts::{Finding, record};
use serde_json::{Value, json};

use crate::text::R;

/// What a source made: the lines it prints, its report (written to -o), and whether an error is among its findings.
pub struct Ran {
    pub lines: Vec<String>,
    pub report: Value,
    pub bad: bool,
}

/// One source: its id, its usage line, and how it runs on its arguments.
pub struct Source {
    pub id: &'static str,
    pub usage: &'static str,
    pub run: fn(&[String]) -> R<Ran>,
}

/// The sources this crate holds. A host adds the ones that need what it lends (the CLI's TS evaluator and bundle runner).
pub const SOURCES: &[Source] = &[Source { id: "floor", usage: crate::USAGE, run: crate::floor_source }, Source { id: "record", usage: RECORD_USAGE, run: record }];

pub const RECORD_USAGE: &str = "raea check-source record REPORT.json [-o OUT.json]   (what raea check found, its review/goal.json, kept in the project's record: an entry for each file it checked and one for the brief's own findings; RAEA_RECORD=off keeps none)";

/// `raea check-source ID ARGS...` with `more` sources beside this crate's: its exit code.
pub fn cli(args: &[String], more: &[Source]) -> i32 {
    let all: Vec<&Source> = SOURCES.iter().chain(more).collect();
    let id = args.first().map_or("", String::as_str);
    let Some(source) = all.iter().find(|s| s.id == id) else {
        let usage: Vec<&str> = all.iter().map(|s| s.usage).collect();
        eprintln!("REFUSED  raea check-source: {id:?} is no source; the sources:\n       {}", usage.join("\n       "));
        return 2;
    };
    let ran = (source.run)(&args[1..]).and_then(|r| match crate::flag(args, "-o") {
        Some(o) => std::fs::write(o, serde_json::to_string_pretty(&r.report).unwrap_or_default()).map(|_| r).map_err(|e| format!("{o}: {e}")),
        None => Ok(r),
    });
    match ran {
        Ok(r) => {
            for l in &r.lines {
                println!("{l}");
            }
            i32::from(r.bad)
        }
        Err(e) => {
            eprintln!("REFUSED  {e}");
            2
        }
    }
}

/// The record source: what run.ts found (its report) kept in the project's record, the one place renders and checks are
/// kept (DR3). Each file it checked gets an entry with the findings in it, the clean ones too, so a later run can say
/// what was fixed; the brief gets one with the rest (a job check's, what no file it checked holds).
fn record(args: &[String]) -> R<Ran> {
    let at = crate::words(args, &["-o"]).first().copied().ok_or(RECORD_USAGE)?;
    let r: Value = serde_json::from_str(&std::fs::read_to_string(at).map_err(|e| format!("{at}: {e}"))?).map_err(|e| format!("{at}: {e}"))?;
    let root = PathBuf::from(r["root"].as_str().ok_or_else(|| format!("{at}: no root, so not a raea check report"))?);
    let all: Vec<Finding> = r["findings"].as_array().into_iter().flatten().filter_map(|v| Finding::read(v, "raea check")).collect();
    let files: Vec<&str> = r["files"].as_array().into_iter().flatten().filter_map(Value::as_str).collect();
    let mine = |f: Option<&str>| all.iter().filter(|x| x.r#where.file.as_deref() == f).cloned().collect::<Vec<_>>();
    let mut of: Vec<(PathBuf, Vec<Finding>)> = files.iter().map(|f| (root.join(f), mine(Some(f)))).collect();
    let brief = root.join("brief.ts");
    if brief.is_file() {
        of.push((brief, all.iter().filter(|x| x.r#where.file.as_deref().is_none_or(|f| !files.contains(&f))).cloned().collect()));
    }
    let stamp = raea_io_trace::utc(std::time::SystemTime::now()).1;
    let kept: Vec<record::Entry> = of.iter().filter_map(|(f, xs)| record::keep("raea check", f, None, xs, vec![], &stamp)).collect();
    let ids: Vec<&str> = kept.iter().map(|e| e.id.as_str()).collect();
    let lines = if ids.is_empty() { Vec::new() } else { vec![format!("raea check: kept in the project's record as {}", ids.join(", "))] };
    Ok(Ran { lines, report: json!({"entries": kept.iter().map(|e| json!({"id": e.id, "of": e.of})).collect::<Vec<_>>()}), bad: false })
}

#[cfg(test)]
mod tests {
    use super::*;
    use raea_core_facts::Level;

    fn s(v: &[&str]) -> Vec<String> {
        v.iter().map(|a| a.to_string()).collect()
    }

    /// What `raea check` found is kept in the project's record through the record source, an entry for each file it
    /// checked (a clean one too) and one for the brief's own, which `raea findings` and `raea goal next` read
    #[test]
    fn a_check_is_kept_in_its_projects_record() {
        let root = std::env::temp_dir().join(format!("raea-source-record-{}", std::process::id()));
        std::fs::create_dir_all(root.join(".raea")).unwrap();
        std::fs::create_dir_all(root.join("out")).unwrap();
        for f in [".raea/project", "brief.ts", "out/a.mp4", "out/b.mp4"] {
            std::fs::write(root.join(f), "").unwrap();
        }
        let mut clipped = Finding::new("floor", Level::Error, "\"Hook\" runs off the frame", "raea check");
        clipped.r#where.file = Some("out/a.mp4".into());
        let job = Finding::new("cta", Level::Warn, "no call to action", "raea check");
        let report = root.join("goal.json");
        std::fs::write(&report, json!({"root": root, "files": ["out/a.mp4", "out/b.mp4"], "findings": [clipped, job]}).to_string()).unwrap();
        let out = root.join("kept.json");
        assert_eq!(cli(&s(&["record", report.to_str().unwrap(), "-o", out.to_str().unwrap()]), &[]), 0);
        let kept: Value = serde_json::from_str(&std::fs::read_to_string(&out).unwrap()).unwrap();
        let ofs: Vec<&str> = kept["entries"].as_array().unwrap().iter().filter_map(|e| e["of"].as_str()).collect();
        assert_eq!(ofs, ["out/a.mp4", "out/b.mp4", "brief.ts"]);
        let all = record::read(&root);
        let by_of = |of: &str| all.iter().find(|e| e.of == of).unwrap();
        assert_eq!((by_of("out/a.mp4").findings.len(), by_of("out/b.mp4").findings.len(), by_of("brief.ts").findings[0].source.as_str()), (1, 0, "cta"));
        assert!(all.iter().all(|e| e.by == "raea check" && e.kind == "check"));
        // a source it hasn't, or a report that isn't one, is refused: exit 2
        assert_eq!(cli(&s(&["nothing"]), &[]), 2);
        std::fs::write(&report, "{}").unwrap();
        assert_eq!(cli(&s(&["record", report.to_str().unwrap()]), &[]), 2);
        std::fs::remove_dir_all(&root).unwrap();
    }
}
