//! `raea check-source ID ARGS... [-o OUT.json]`: one of `raea check`'s Rust sources, run by its one orchestrator
//! (sdk/check/src/run.ts) and never the other way round, so no source runs the check it is part of. A source prints its
//! lines, writes its report to -o as JSON, and exits 1 when it found an error, 2 when it couldn't run (said after
//! REFUSED, with its usage when it was called wrong).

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

pub const RECORD_USAGE: &str = "raea check-source record REPORT.json [--since ENTRY] [-o OUT.json]   (what raea check found, its review/goal.json, kept in the project's record: an entry for each file it checked and one for the brief's own findings, each set against the thing's entry before it (or the one ENTRY starts): each finding new or carried since which entry, and what was fixed; RAEA_RECORD=off keeps none)";

/// `raea check-source ID ARGS...` with `more` sources beside this crate's: its exit code.
pub fn cli(args: &[String], more: &[Source]) -> i32 {
    let all: Vec<&Source> = SOURCES.iter().chain(more).collect();
    let id = args.first().map_or("", String::as_str);
    let Some(source) = all.iter().find(|s| s.id == id) else {
        let usage: Vec<&str> = all.iter().map(|s| s.usage).collect();
        eprintln!("REFUSED  raea check-source: {id:?} is no source; the sources:\n       {}", usage.join("\n       "));
        return 2;
    };
    let ran = (source.run)(&args[1..]).and_then(|r| match raea_core_args::flag_str(args, "-o") {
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
/// what was fixed; the brief gets one with the rest (a job check's, what no file it checked holds). Each entry kept is set
/// against the thing's one before it (record::compare): its report gives each finding's status, by id, and what was fixed.
fn record(args: &[String]) -> R<Ran> {
    let at = raea_core_args::words(args, &["-o", "--since"]).first().copied().ok_or(RECORD_USAGE)?;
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
    // an entry --since names that no earlier check of these things has (none, or another thing's, a render's) is refused
    // before anything is kept, never read as "all new"
    let since = raea_core_args::flag_str(args, "--since");
    if let Some(s) = since {
        let project = record::home(&root);
        let ofs: Vec<String> = project.iter().flat_map(|p| of.iter().map(move |(f, _)| record::rel(p, f))).collect();
        if !project.is_some_and(|p| record::read(&p).iter().any(|e| e.kind == "check" && ofs.contains(&e.of) && e.id.starts_with(s))) {
            return Err(format!("--since {s}: no earlier raea check of what this one checks has an entry in the project's record that starts with it"));
        }
    }
    let stamp = raea_io_trace::utc(std::time::SystemTime::now()).1;
    let kept: Vec<record::Entry> = of.iter().filter_map(|(f, xs)| record::keep("raea check", f, None, xs, vec![], &stamp)).collect();
    let ids: Vec<&str> = kept.iter().map(|e| e.id.as_str()).collect();
    // where it was kept, said: a folder with no record has no new, carried or fixed, and the check says that too
    let home = kept.first().and_then(|_| record::home(&root));
    let lines = if ids.is_empty() { Vec::new() } else { vec![format!("raea check: kept in the project's record as {}", ids.join(", "))] };
    let history = home.as_deref().map(record::read).unwrap_or_default();
    let mut entries = Vec::new();
    for e in &kept {
        let mine: Vec<&record::Entry> = history.iter().filter(|h| (&h.of, &h.kind) == (&e.of, &e.kind)).collect();
        let Some(c) = record::compare(&mine, since.as_deref()) else { continue };
        let mut status = serde_json::Map::new();
        for f in &c.changes.new {
            status.insert(f.id.clone(), json!({"status": "new", "since": null}));
        }
        for f in &c.changes.carried {
            status.insert(f.id.clone(), json!({"status": "carried", "since": record::carried_since(&mine, f)}));
        }
        // a part renamed is the same finding under its new name: carried, and what it was about before
        for (was, f) in &c.changes.renamed {
            status.insert(f.id.clone(), json!({"status": "carried", "since": c.against.map(|a| &a.id), "was": was.r#where.about.iter().map(|a| &a.name).collect::<Vec<_>>()}));
        }
        entries.push(json!({"id": e.id, "of": e.of, "against": c.against.map(|a| &a.id), "status": status, "fixed": c.changes.fixed}));
    }
    Ok(Ran { lines, report: json!({"entries": entries, "record": home.map(|p| p.join(".raea/record"))}), bad: false })
}

#[cfg(test)]
mod tests {
    use super::*;
    use raea_core_facts::Level;

    fn s(v: &[&str]) -> Vec<String> {
        v.iter().map(|a| a.to_string()).collect()
    }

    /// What `raea check` found is kept in the project's record through the record source, an entry for each file it
    /// checked (a clean one too) and one for the brief's own, which `raea check --json` and `raea goal next` read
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

    /// `raea check --json` across two runs: each finding new or carried since the entry that first had it, and what the
    /// run before had that this one hasn't, fixed. In a folder with a brief and no .raea/project, as raea cloud lays a
    /// project out: its record is kept beside the brief, and the report says where
    #[test]
    fn a_second_check_says_what_is_new_carried_and_fixed() {
        let root = std::env::temp_dir().join(format!("raea-source-status-{}", std::process::id()));
        std::fs::create_dir_all(root.join("out")).unwrap();
        for f in ["brief.ts", "out/a.mp4"] {
            std::fs::write(root.join(f), "").unwrap();
        }
        let at = |rule: &str, about: &str| {
            let mut f = Finding::new(rule, Level::Error, format!("{about} is wrong"), "raea check").about(about, None);
            f.r#where.file = Some("out/a.mp4".into());
            f
        };
        let (clip, dark, loud) = (at("floor.clipped", "Hook"), at("floor.blotching", "Shot 2"), at("floor.loudness", "mix"));
        let (report, out) = (root.join("goal.json"), root.join("kept.json"));
        let run = |fs: &[&Finding], more: &[&str]| {
            std::fs::write(&report, json!({"root": root, "files": ["out/a.mp4"], "findings": fs}).to_string()).unwrap();
            let code = cli(&s(&[&["record", report.to_str().unwrap(), "-o", out.to_str().unwrap()], more].concat()), &[]);
            (code, serde_json::from_str::<Value>(&std::fs::read_to_string(&out).unwrap_or_default()).unwrap_or_default())
        };
        let (_, first) = run(&[&clip, &dark], &[]);
        assert_eq!(first["record"].as_str().map(PathBuf::from), record::home(&root).map(|p| p.join(".raea/record")), "{first}");
        let one = &first["entries"][0];
        assert_eq!((one["status"][&clip.id]["status"].as_str(), one["status"][&dark.id]["status"].as_str(), one["against"].as_str()), (Some("new"), Some("new"), None), "{first}");
        let (_, second) = run(&[&clip, &loud], &[]);
        let two = &second["entries"][0];
        assert_eq!((two["status"][&clip.id]["status"].as_str(), two["status"][&clip.id]["since"].as_str()), (Some("carried"), one["id"].as_str()), "{second}");
        assert_eq!((two["status"][&loud.id]["status"].as_str(), two["fixed"][0]["id"].as_str(), two["against"].as_str()), (Some("new"), Some(dark.id.as_str()), one["id"].as_str()));
        // against the first again (--since), and an entry the record hasn't, refused before anything is kept
        let (_, third) = run(&[&clip], &["--since", one["id"].as_str().unwrap()]);
        assert_eq!((third["entries"][0]["against"].as_str(), third["entries"][0]["fixed"][0]["id"].as_str()), (one["id"].as_str(), Some(dark.id.as_str())));
        // a render's entry of the same file is no earlier check of it: refused too, never "all new"
        let render = record::keep("raea render", &root.join("out/a.mp4"), Some(&root.join("out/a.mp4")), &[], vec![], "20200101-000000").unwrap();
        let kept = record::read(&root).len();
        assert_eq!(run(&[&clip], &["--since", "nope"]).0, 2);
        assert_eq!(run(&[&clip], &["--since", &render.id]).0, 2);
        assert_eq!(record::read(&root).len(), kept);
        // with no brief and no project above it, nothing is kept, and the report says no record
        std::fs::remove_file(root.join("brief.ts")).unwrap();
        let (_, none) = run(&[&clip], &[]);
        assert_eq!((none["entries"].as_array().map(Vec::len), none["record"].is_null(), record::read(&root).len()), (Some(0), true, kept));
        std::fs::remove_dir_all(&root).unwrap();
    }
}
