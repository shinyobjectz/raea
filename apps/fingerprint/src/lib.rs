//! `raea fingerprint` (docs/fingerprint.feature FP3a): a person's fingerprint made, bootstrapped, taught and used to
//! score a piece. A fingerprint is heads over the index's rows: every verb reads a file's rows from the index by its
//! content (raea-sys-index dense.rs), so a file read before costs no model load; the encoders load in the verb's own
//! process only for what the index hasn't read (a new file, a bootstrap's damaged windows, patch tokens, an axis's
//! words). The one process that keeps them loaded is the index's (`raea index serve`, its read op), the app's.

mod approve;
mod bootstrap;
mod moving;
mod notes;
mod pairing;
mod pick;
mod postmortem;
mod profiles;
mod verbs;

use std::path::Path;

pub const USAGE: &str = "raea fingerprint new NAME [--who W] [--about TEXT] [--extends FP] [--kinds K,K] [--tags T,T] | raea fingerprint bootstrap FILE... [--from LIST] [--per N] | raea fingerprint teach FILE --axis A --at T [--bad|--good] [--span S] [--box x0,y0,x1,y1] [--words W] [--project P] | raea fingerprint approve FILE... [--project P] | raea fingerprint pair WORSE BETTER --axis A [--at T] [--then T2] | raea fingerprint versions V1 V2... | raea fingerprint profile REFS... --as NAME [--against LIST] | raea fingerprint score FILE [--was OLD] [--json] [--sheet out.png] [--timeline] [--profile NAME] | raea fingerprint report [--json] | raea fingerprint which [PATH] [--json] | raea fingerprint use NAME [--in project|workspace] [PATH] | raea fingerprint diff A B [--json] | raea fingerprint share NAME [--in project|workspace] [PATH] | raea fingerprint read PROJECT | raea fingerprint readings [PROJECT] [--ask N] [--tally] | raea fingerprint learn-notes [PROJECT] | raea fingerprint move [--fp CHILD] [--to PARENT] [--axis A] [--source S] [--project P] | raea fingerprint postmortem [PROJECT] [--ask N] [--tally]   (a person's sense of good work as axes with small heads over on-device encoders, docs/fingerprint.md: new makes ~/.raea/fingerprints/NAME with raea's base taxonomy in fingerprint.ts (or FP's axes with --extends), what it's for, the kinds of piece and project tags it judges, and every axis scoring from its words; bootstrap puts known defects into windows of real work and trains the mechanical axes, held out by source, and patch heads that say where in the frame a picture defect is; teach adds a label at a moment; approve makes approved work clean on every axis, away from its notes; pair says one moment is better than another on an axis (a pick, a hand edit); versions makes weak pairs of noted moments the next version changed; score prints the moments it expects a note on first (where in the frame, and the layers there, when its patch head points held out), then every axis per window with --json, a sheet PNG with --sheet, or the piece second by second in words with --timeline, and with --was OLD whether each of OLD's gating flags is fixed, still there, or looks disguised (nearer the axis's disguised defects than clean work); profile takes the ranges of work you admire (loudness, tilt, cut rate, motion, brightness, contrast, saturation, sharpness), checked leave-one-out, and score --profile says what falls outside them, where and which way; report says each head's held-out score, labels, cheats, gate and what it can't judge; which says the one that judges a piece (its project's, its workspace's, then yours) and why, use pins one there, diff lists the axes two fingerprints rank the same evidence most differently on, and share copies one's taxonomy and evidence (no heads, no media) into a project or workspace for its team; when this machine's encoders aren't the ones a fingerprint was trained on, any verb moves its evidence to them from the index's rows of the media, wherever the index last read it; read has a fresh session of the project's own agent read its pinned notes into kinds and axes, readings puts them to you to check and tallies your answers, and learn-notes makes the defects and praise evidence once you've agreed with 45 kinds and 40 axes in 50, each project's in the fingerprint that judges it; move takes a child's own labels (by axis, source or project) up into a fingerprint it extends, which never reads them otherwise; postmortem scores every version in a project's feed and asks you at most ten yes/no questions in the app, each with its moment playing, where the fingerprint disagrees with your labels or is least sure, and --tally makes your answers evidence and says how each head's held-out score moved)";

/// Evaluates a .ts file's default export to its JSON (the CLI's spec host)
pub type Eval = fn(&Path) -> Result<String, String>;

/// The flags each verb takes, and whether each takes a value
pub(crate) const FLAGS: [(&str, bool); 29] = [
    ("--fp", true),
    ("--was", true),
    ("--to", true),
    ("--source", true),
    ("--kinds", true),
    ("--tags", true),
    ("--who", true),
    ("--about", true),
    ("--extends", true),
    ("--from", true),
    ("--per", true),
    ("--axis", true),
    ("--at", true),
    ("--then", true),
    ("--span", true),
    ("--box", true),
    ("--words", true),
    ("--project", true),
    ("--sheet", true),
    ("--in", true),
    ("--as", true),
    ("--against", true),
    ("--profile", true),
    ("--ask", true),
    ("--tally", false),
    ("--bad", false),
    ("--good", false),
    ("--json", false),
    ("--timeline", false),
];

/// A flag's value
pub(crate) fn flag<'a>(args: &'a [String], name: &str) -> Option<&'a str> {
    args.iter().position(|a| a == name).and_then(|i| args.get(i + 1)).map(String::as_str)
}

pub(crate) fn has(args: &[String], name: &str) -> bool {
    args.iter().any(|a| a == name)
}

/// A path as given, against the folder the verb ran in (an absolute one stays itself)
pub(crate) fn at(cwd: &Path, p: &str) -> std::path::PathBuf {
    cwd.join(p)
}

/// The files a verb names, against the folder it ran in
pub(crate) fn named(args: &[String], cwd: &Path) -> anyhow::Result<Vec<std::path::PathBuf>> {
    Ok(words(args).map_err(anyhow::Error::msg)?.iter().map(|f| at(cwd, f)).collect())
}

/// The files a list names, one a line against the list's own folder; blank lines and # lines are skipped
pub(crate) fn listed(cwd: &Path, list: &str) -> anyhow::Result<Vec<std::path::PathBuf>> {
    use anyhow::Context;
    let list = at(cwd, list);
    let text = std::fs::read_to_string(&list).with_context(|| list.display().to_string())?;
    let base = list.parent().unwrap_or(cwd);
    Ok(text.lines().map(str::trim).filter(|l| !(l.is_empty() || l.starts_with('#'))).map(|l| at(base, l)).collect())
}

/// The words that aren't flags or their values; an unknown flag is an error
pub(crate) fn words(args: &[String]) -> Result<Vec<&str>, String> {
    let mut out = Vec::new();
    let mut it = args.iter();
    while let Some(a) = it.next() {
        match FLAGS.iter().find(|(f, _)| f == a) {
            Some((_, true)) => {
                it.next().ok_or_else(|| format!("{a} takes a value"))?;
            }
            Some(_) => {}
            None if a.starts_with("--") => return Err(format!("no flag {a}")),
            None => out.push(a.as_str()),
        }
    }
    Ok(out)
}

/// `raea fingerprint VERB ...`, printed; its exit code (1: the verb failed, 2: the command was wrong)
pub fn cli(args: &[String], eval: Eval) -> i32 {
    let verb = match args.first().map(String::as_str) {
        None | Some("--help" | "-h" | "help") => {
            println!("{USAGE}");
            return 0;
        }
        Some(v) => v,
    };
    if let Err(e) = words(&args[1..]) {
        eprintln!("raea fingerprint: {e}\n{USAGE}");
        return 2;
    }
    match verb {
        "report" => verbs::report_here(args),
        "which" => pick::which_here(&args[1..], &std::env::current_dir().unwrap_or_default()),
        "diff" => pick::diff_here(&args[1..]),
        "read" => notes::read_here(&args[1..], &std::env::current_dir().unwrap_or_default()),
        "readings" => notes::readings_here(&args[1..], &std::env::current_dir().unwrap_or_default()),
        "share" => pick::share_here(&args[1..], &std::env::current_dir().unwrap_or_default()),
        "use" => pick::use_here(&args[1..], &std::env::current_dir().unwrap_or_default()),
        "new" | "bootstrap" | "teach" | "approve" | "pair" | "versions" | "learn-notes" | "move" | "postmortem" | "profile" | "score" => {
            let cwd = std::env::current_dir().unwrap_or_default();
            let (out, code) = verbs::run(&mut raea_sys_index::Encoders::default(), args, &cwd, eval, &mut |m| eprintln!("{m}"));
            if !out.is_empty() {
                println!("{}", out.trim_end());
            }
            code
        }
        v => {
            eprintln!("raea fingerprint: no verb {v}\n{USAGE}");
            2
        }
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn the_usage_names_every_flag() {
        let missing: Vec<_> = super::FLAGS.iter().filter(|(f, _)| !super::USAGE.contains(f)).collect();
        assert!(missing.is_empty(), "raea fingerprint takes flags its usage doesn't name: {missing:?}");
    }

    /// FP3a end to end on the real encoders (ignored: the models are fetched once, and ffmpeg makes the clips and
    /// decodes them off a Mac): a fingerprint made, bootstrapped and trained on two short clips, then one scored from
    /// the index's rows of it, kept by its content
    #[test]
    #[ignore]
    fn bootstrap_train_score_on_short_clips() {
        use raea_sys_index::{dense, media, store::Store};
        let tmp = std::env::temp_dir().join(format!("raea-fp-e2e-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(&tmp).unwrap();
        // SAFETY: this test runs alone (it's ignored, run by name), so no other thread reads the environment
        unsafe {
            std::env::set_var("RAEA_FINGERPRINTS", tmp.join("fp"));
            std::env::set_var("RAEA_INDEX_HOME", tmp.join("index"));
        }
        for (name, picture, hz) in [("a.mp4", "testsrc2", 440), ("b.mp4", "smptebars", 220)] {
            let made = std::process::Command::new("ffmpeg")
                .args(["-v", "error", "-f", "lavfi", "-i", &format!("{picture}=size=320x240:rate=30:duration=8"), "-f", "lavfi", "-i", &format!("sine=frequency={hz}:duration=8")])
                .args(["-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest"])
                .arg(tmp.join(name))
                .status()
                .expect("ffmpeg");
            assert!(made.success(), "ffmpeg couldn't make {name}");
        }
        let eval: super::Eval = |ts| std::fs::read_to_string(ts.with_file_name("fingerprint.json")).map_err(|e| e.to_string());
        let mut enc = raea_sys_index::Encoders::default();
        let mut run = |v: &[&str]| crate::verbs::run(&mut enc, &v.iter().map(|s| s.to_string()).collect::<Vec<_>>(), &tmp, eval, &mut |m| eprintln!("{m}"));
        for v in [&["new", "e2e"][..], &["bootstrap", "a.mp4", "b.mp4", "--fp", "e2e", "--per", "4"]] {
            let (out, code) = run(v);
            assert_eq!(code, 0, "{v:?}: {out}");
        }
        assert!(tmp.join("fp/e2e/heads.safetensors").is_file(), "the bootstrap trained heads");
        let (out, code) = run(&["score", "a.mp4", "--fp", "e2e", "--json"]);
        assert!(code <= 1, "{out}");
        let scored: serde_json::Value = serde_json::from_str(&out).unwrap();
        let windows = scored["scored"]["windows"].as_array().map_or(0, Vec::len);
        assert!(windows > 0, "{out}");
        let sha = media::sha256(&tmp.join("a.mp4")).unwrap();
        assert!(dense::load(&Store::open(&tmp.join("index")).unwrap(), &sha).unwrap().is_some(), "the clip's rows are the index's, by its content");
        eprintln!("bootstrap, train and score on two 8 s clips: {windows} windows scored");
        let _ = std::fs::remove_dir_all(&tmp);
    }
}
