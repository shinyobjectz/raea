#![cfg(test)]
use super::*;
use crate::cli::*;

#[test]
fn shell_runs() {
    // apps/cli's handler loads and answers on raea's V8 (component list is the shell's own, no host step);
    // `raea help` lists SHELL's verbs (help_lists_every_verb)
    let components = shell(&["component".to_string(), "list".to_string()]).unwrap();
    assert!(components.contains("captions") && components.contains("into components/reel/"), "{components}");
}

#[test]
fn help_lists_every_verb() {
    // the verbs run() dispatches (`Some("v") => return`, `== Some("v")`, `matches!(.., Some("a" | "b"))`, SHELL),
    // each with a line in `raea help`; a verb's flags come from its own USAGE, so a line can't drift from it
    let help = run(&["help".to_string()]).unwrap();
    let src = include_str!("cli.rs");
    let body = &src[src.find("\npub fn run(").unwrap()..];
    let pat = regex::Regex::new(r#"(?:Some\("([a-z][a-z-]*)"\) => return|== Some\("([a-z][a-z-]*)"\)|Some\(("[a-z][a-z-]*"(?: \| "[a-z][a-z-]*")*)\)\))"#).unwrap();
    let mut verbs: Vec<String> = SHELL.iter().map(|v| v.to_string()).collect();
    for c in pat.captures_iter(body) {
        let m = c.get(1).or(c.get(2)).or(c.get(3)).unwrap().as_str();
        verbs.extend(m.split(" | ").map(|v| v.trim_matches('"').to_string()));
    }
    assert!(verbs.len() > 20, "{verbs:?}");
    // not the agent's: what raea runs for itself or for raea's own development
    let unlisted = [
        "master-gain", // live play asks a child process for the mix's gain (play.rs)
        "types", "test", // the native calls' TypeScript and conformance tests on V8, for raea's own work
    ];
    // an asset tool's lines read `raea make TOOL` (crate::goal::under_make), and the loop's `raea goal next`
    let listed = |v: &str| ["raea ", "raea make ", "raea goal "].iter().any(|r| [format!("{r}{v} "), format!("{r}{v}\n")].iter().any(|l| help.contains(l.as_str()))) || help.contains(&format!("| {v} "));
    let missing: Vec<_> = verbs.iter().filter(|v| !listed(v) && !unlisted.contains(&v.as_str())).collect();
    assert!(missing.is_empty(), "not in raea help: {missing:?}");
    for usage in [raea_app_direction::notes::USAGE, raea_runtime_live::game::USAGE, raea_app_playable::USAGE, raea_sys_speech::voice::USAGE, motion::physics::USAGE, raea_runtime_wear::USAGE, tools::splat::USAGE, tools::sound::SAO_USAGE, tools::sound::TOKENSYNTH_USAGE, tools::song::USAGE, motion::track::USAGE, raea_app_make::solid::USAGE, raea_app_make::USAGE, raea_app_engines::blender::USAGE, raea_app_engines::forma::USAGE, raea_app_lightbake::USAGE] {
        assert!(help.contains(usage), "{usage}");
    }
}

#[test]
fn the_help_teaches_no_verb_that_is_gone() {
    // the converse of gone(): every verb the help teaches (`raea X Y`, before its description) is one raea runs
    let help = run(&["help".to_string()]).unwrap();
    for line in help.lines() {
        let forms = line.split("   (").next().unwrap_or("");
        for form in forms.split("raea ").skip(1) {
            let verb: Vec<String> = form.split_whitespace().take(2).map(|t| t.trim_matches(|c| matches!(c, '[' | ']' | '|')).to_string()).collect();
            assert_eq!(gone(&verb), None, "raea help teaches a verb that is gone: {line}");
        }
    }
}

#[test]
fn help_json_is_every_listed_verb() {
    // `raea help --json` (tools/skills.sh gen's source): the verbs the help lists, not its prose, each with its flags
    let help = run(&["help".to_string()]).unwrap();
    let j: serde_json::Value = serde_json::from_str(&run(&["help".to_string(), "--json".to_string()]).unwrap()).unwrap();
    let verbs: Vec<&str> = j["verbs"].as_array().unwrap().iter().map(|v| v["verb"].as_str().unwrap()).collect();
    assert_eq!(verbs, verb_list(&help).iter().map(String::as_str).collect::<Vec<_>>());
    assert!(!verbs.contains(&"compositions"), "the help's opening line isn't a verb: {verbs:?}");
    let project = j["verbs"].as_array().unwrap().iter().find(|v| v["verb"] == "project").unwrap();
    assert!(project["flags"].as_array().unwrap().iter().any(|f| f["flag"] == "--storage" && f["values"] == 1));
    assert!(j["verbs"].as_array().unwrap().iter().any(|v| v["verb"] == "gen" && v["own_parser"] == true));
}

#[test]
fn the_cli_reference_is_this_help() {
    // skills/raea/reference/cli.md is `raea help --markdown`: a usage line changed without regenerating it fails here,
    // not at a release's tools/skills.sh check-cli. A Windows checkout's CRLF line ends don't count
    let committed = include_str!("../../../skills/raea/reference/cli.md").replace("\r\n", "\n");
    let made = crate::usage::help_markdown(&run(&["help".to_string()]).unwrap());
    let at = committed.lines().zip(made.lines()).position(|(a, b)| a != b);
    assert!(committed == made, "skills/raea/reference/cli.md differs from the help at line {}: run tools/skills.sh gen and commit it", at.map_or(committed.lines().count().min(made.lines().count()) + 1, |i| i + 1));
}

#[test]
fn a_verb_refuses_what_it_doesnt_take() {
    let help = run(&["help".to_string()]).unwrap();
    let a = |s: &[&str]| s.iter().map(|a| a.to_string()).collect::<Vec<_>>();
    // what raea's own callers run (tools/, apps/, sdk/, the guides and skills): all taken
    for ok in [
        &["render", "e.tsx", "-o", "o.mp4", "--frame", "20", "--input", "i.json", "--manifest", "m.json", "--stage", "1080x1920", "--words", "w.json"][..],
        &["render", "e.tsx", "-o", "d", "--at", "0,30", "--composition", "Main", "--w", "1080", "--h", "1920", "--fps", "30", "--frames", "90", "--lite"],
        &["render", "e.tsx", "-o", "o.mp4", "--kbps", "-6"],
        &["render", "--bundle", "a.comp.js", "-o", "o.png", "--dir", "d", "--frame", "3"],
        &["play", "g.tsx", "--input-script", "k.json", "--input-log", "l.json", "--offscreen", "--seconds", "end", "--size", "540x960", "--snapshot", "1.5", "a.png", "--seek", "30", "b.png", "--json", "p.json"],
        &["play", "g.tsx", "--input", "--baked", "--scrub", "8", "--autoplay", "--no-vsync", "--master", "--3d"],
        &["export-game", "g.tsx", "--keys", "arrows", "-o", "G.app"],
        &["sounds", "get", "vsco/piano", "--all", "-o", "d"],
        &["song", "s.wav", "--plot", "p.png", "--backend", "x"],
        &["cut", "take.mp4", "one line", "another", "--append"],
        &["component", "add", "reel", "--shared", "--force"],
        &["mezz", "--check", "a.mov", "b.mov"],
        &["fingerprint", "bootstrap", "--fp", "client-ads", "a.mp4", "b.mp4", "c.mp4"],
        &["fingerprint", "new", "client-ads", "--about", "Short ads for one brand", "--extends", "me"],
        &["traces", "show", "last"],
        &["media", "ffmpeg", "-i", "x", "--anything"],
        &["physics", "bake", "r.json", "--whatever"],
        &["test", "--filter", "x"], &["solid", "export", "b.ts", "-o", "b.glb", "--set", "w=1", "--part", "top", "--colour", "#8a6a4a"],
    ] {
        assert_eq!(stray(&help, &a(ok)), None, "{ok:?}");
    }
    // zsh's "--frame 20", one word: refused, named, with the verb's usage
    let why = stray(&help, &a(&["render", "e.tsx", "-o", "o.mp4", "--frame 20"])).unwrap();
    assert!(why.starts_with("raea render doesn't take \"--frame 20\"") && why.contains("\nusage: raea render EDIT.tsx"), "{why}");
    let why = stray(&help, &a(&["render", "e.tsx", "f.tsx", "-o", "o.mp4"])).unwrap();
    assert!(why.contains("\"f.tsx\": it takes 1 argument besides its flags"), "{why}");
    assert!(stray(&help, &a(&["play", "g.tsx", "--full"])).unwrap().starts_with("raea play doesn't take \"--full\""));
    // `goal check`, check's old name, takes check's flags (CK0)
    assert_eq!(stray(&help, &a(&["goal", "check", "out/cuts/a_9x16.mp4", "--at", "render", "--manifest", "out/cuts/a_9x16.render.json"])), None);
    assert!(stray(&help, &a(&["goal", "check", "--frobnicate"])).unwrap().starts_with("raea check doesn't take \"--frobnicate\""));
    // the floor's own flags are its source's (`raea check-source floor`), not check's: never taken and dropped
    assert!(stray(&help, &a(&["check", "out/a.mp4", "--platform", "tiktok"])).unwrap().starts_with("raea check doesn't take \"--platform\""));
    assert_eq!(stray(&help, &a(&["check", "footage/take.mp4", "-o", "cut.points.json"])), None);
    // raea cloud's check of a farm render (sdk/cloud/server/offload.ts CHECK_ARGS) runs as typed, never refused
    let cloud = a(&["goal", "check", "out/a_9x16.mp4", "--at", "render"]);
    assert_eq!(regroup(cloud.clone()), Ok(cloud.clone()));
    assert_eq!(gone(&cloud), None);
    // fingerprint's second judge and its 3D read off the frames are refused with where they went (CK4); readings' and
    // postmortem's own --ask N, and score without it, still run
    for g in [&["fingerprint", "score", "c.mp4", "--ask", "flags"][..], &["fingerprint", "things", "c.mp4", "--json"]] {
        let why = run(&a(g)).unwrap_err();
        assert!(why.starts_with(&format!("raea fingerprint {}", g[1])) && why.contains("`raea check` is the one check"), "{why}");
    }
    for ok in [&["fingerprint", "readings", "p", "--ask", "5"][..], &["fingerprint", "postmortem", "--ask", "3"], &["fingerprint", "score", "c.mp4", "--was", "o.mp4"]] {
        assert_eq!(gone(&a(ok)), None, "{ok:?}");
    }
    // the record read back is the check's own report (CK7): the old verb is refused with where it went, and check takes
    // its flags
    let why = run(&a(&["floor", "cut.mp4", "-o", "f.json"])).unwrap_err();
    assert!(why.starts_with(&format!("raea {} is gone", "floor")) && why.contains("raea check-source floor"), "{why}");
    let why = run(&a(&["findings", "--open"])).unwrap_err();
    assert!(why.starts_with(&format!("raea {} is gone", "findings")) && why.contains("`raea check FILE --json`"), "{why}");
    assert_eq!(stray(&help, &a(&["check", "out/a.mp4", "--open", "--since", "20261210-1200", "--about", "Hook", "--json"])), None);
    // fingerprint's own service and reembed are refused with where their work went (FP3a, FP8c)
    for (g, to) in [(&["fingerprint", "serve"][..], "raea index serve"), (&["fingerprint", "stop", "--fp", "me"], "raea index serve"), (&["fingerprint", "reembed", "media/"], "index's rows")] {
        let why = run(&a(g)).unwrap_err();
        assert!(why.starts_with(&format!("raea fingerprint {} is gone: ", g[1])) && why.contains(to), "{why}");
    }
    // a frame's facts are check's --world (C5): the old verb is refused with where it went, and check takes its flags
    let why = run(&a(&["world", "e.tsx", "--frame", "3"])).unwrap_err();
    assert!(why.contains("world is gone") && why.contains("raea check EDIT.tsx --world"), "{why}");
    assert_eq!(stray(&help, &a(&["check", "e.tsx", "--world", "--composition", "Main", "--frames", "3-5", "--find", "{}", "--no-layout", "--no-render", "--json"])), None);
    // the notes' asks are check's notes source (C6): the old verb is refused with where it went; notes' own verbs stay
    let why = run(&a(&["notes", "check", "--no-render"])).unwrap_err();
    assert!(why.contains("notes check is gone") && why.contains("--only notes"), "{why}");
    for ok in [&["notes", "take", "--said", "x"][..], &["notes", "ls", "--json"], &["notes", "post"]] {
        assert_eq!(gone(&a(ok)), None, "{ok:?}");
    }
    assert_eq!(stray(&help, &a(&["check", "--only", "notes", "--composition", "a,b", "--no-render"])), None);
    // the scene verbs are check's scene source (C7): each old verb refused with where it went, and check takes its flags
    for v in ["lint", "explain", "faults", "light", "stage", "lod"] {
        let why = run(&a(&["scene", v, "e.tsx"])).unwrap_err();
        assert!(why.contains("scene lint|explain") && why.contains("scene source") && why.contains("--real KEY") && why.contains("tools/bench/notice"), "{why}");
    }
    // a verdict on a scene.faults or scene.motion finding is check's, as scene faults --real/--fine was (NT4)
    assert_eq!(stray(&help, &a(&["check", "e.tsx", "--only", "scene.faults", "--real", "floats:a|b", "--fine", "air:c|", "--by", "claude"])), None);
    assert_eq!(gone(&a(&["scene", "export", "e.tsx", "-o", "out"])), None, "scene export is the engines' and stays");
    assert_eq!(stray(&help, &a(&["check", "e.tsx", "--only", "scene.clearance", "--clearance", "0.6", "--frames", "0-90", "--composition", "a,b"])), None);
    assert_eq!(stray(&help, &a(&["check", "e.tsx", "--world", "--part", "Hero"])), None);
    // a model's measure is check's mesh source (C9): gen check is refused with where it went; gen's other verbs stay
    let why = run(&a(&["gen", "check", "chair.glb", "-o", "fit.glb"])).unwrap_err();
    assert!(why.contains("gen check is gone") && why.contains("raea check MODEL.glb") && why.contains("--fit"), "{why}");
    assert_eq!(gone(&a(&["gen", "mesh", "a chair", "--h", "0.8"])), None);
    assert_eq!(stray(&help, &a(&["check", "chair.glb", "--h", "0.8", "--dims", "0.5,0.5,0.8", "--turn", "90", "--seen", "3", "--parts", "seat,back", "--rig", "--solid", "--fit", "chair-fit.glb", "--json"])), None);
    // the old call is refused in one message naming the one check
    for v in ["check", "seen", "look", "judge", "gates"] {
        let why = regroup(a(&["make", v, "x.mp4"])).unwrap_err();
        assert!(why.contains("`raea check` is the one check") && !why.contains("raea goal"), "{why}");
    }
    assert!(stray(&help, &a(&["track", "c.mp4", "--setup"])).is_some());
    assert!(stray(&help, &a(&["splat", "train", "v.mp4", "-o", "o.ply", "--steps", "100"])).is_none());
}

#[test]
fn every_flag_a_verb_reads_is_in_the_help() {
    // the ratchet under the refusal: a flag the code reads (flag(args, ..), == or position over args, a match arm,
    // starts_with) that the help doesn't name would be refused before the code saw it. Every "--flag" literal in
    // the verbs' sources counts; the ones that aren't raea's flags are listed with why
    let help = run(&["help".to_string()]).unwrap();
    let mut named: std::collections::HashSet<String> = std::collections::HashSet::new();
    for line in help.lines() {
        // the verb as dispatch reads it: `raea make TOOL` is TOOL's (crate::goal::verb_at)
        let toks: Vec<&str> = line.trim().trim_start_matches("usage:").trim().split_whitespace().collect();
        let v = if toks.first() == Some(&"raea") { crate::goal::verb_at(&toks, 0).0 } else { "" };
        if let Some(u) = usage_of(&help, v) {
            named.extend(u.flags.into_keys());
        }
    }
    let not_ours = [
        "--sign", "--timestamp", "--retry", "--uuid", "--out", // what raea passes to codesign, curl, xcrun and raea-perceive
        "--game", "--info", "--selftest", "--no-pointer", // an exported game's own player reads these (apps/game player_main)
        "--o", // track and splat take "--o" for -o, a slip they forgive
        "--nope", "--loud", // test fixtures
        "--help", "--version", "--markdown", // raea's own, before any verb (help --markdown writes the CLI reference)
        "--taste", "--quick", "--things", // refused by name before any verb reads them (goal gone(): a model's opinion is no check)
        "--filter", "--bundle-only", "--define", "--alias", "--node-stub", // `raea test`, raea's own conformance runner, unlisted
    ];
    let lit = regex::Regex::new(r#""(--[a-z0-9][a-z0-9-]*)[="]"#).unwrap();
    let src = include_str!("cli.rs");
    let run_body = &src[src.find("\npub fn run(").unwrap()..];
    let motion = include_str!("../../../engine/runtime/export/src/render.rs");
    let render_body = &motion[motion.find("\npub fn render(").unwrap()..motion.find("\n/// A bundled composition rendered").unwrap()];
    let files = [
        ("cli.rs", run_body),
        ("engine/runtime/export render.rs", render_body),
        ("apps/play lib.rs", include_str!("../../play/src/lib.rs")),
        ("apps/play run.rs", include_str!("../../play/src/run.rs")),
        ("apps/play offscreen.rs", include_str!("../../play/src/offscreen.rs")),
        ("engine/runtime/live lib.rs", include_str!("../../../engine/runtime/live/src/lib.rs")),
        ("engine/runtime/live open.rs", include_str!("../../../engine/runtime/live/src/open.rs")),
        ("engine/runtime/live sound.rs", include_str!("../../../engine/runtime/live/src/sound.rs")),
        ("engine/runtime/live draw.rs", include_str!("../../../engine/runtime/live/src/draw.rs")),
        ("engine/runtime/live game/mod.rs", include_str!("../../../engine/runtime/live/src/game/mod.rs")),
        ("engine/runtime/live game/export.rs", include_str!("../../../engine/runtime/live/src/game/export.rs")),
        ("apps/game lib.rs", include_str!("../../game/src/lib.rs")),
        ("apps/game player.rs", include_str!("../../game/src/player.rs")),
        ("apps/tools song.rs", include_str!("../../tools/src/song.rs")),
        ("motion/track.rs", include_str!("../../../engine/runtime/calls/src/track.rs")),
        ("apps/tools splat.rs", include_str!("../../tools/src/splat.rs")),
        ("apps/tools sound.rs", include_str!("../../tools/src/sound.rs")),
        ("engine/runtime/export scene.rs", include_str!("../../../engine/runtime/export/src/scene.rs")),
    ];
    let mut missing = Vec::new();
    for (file, text) in files {
        for c in lit.captures_iter(text) {
            let f = &c[1];
            if !named.contains(f) && !not_ours.contains(&f) {
                missing.push(format!("{file}: {f}"));
            }
        }
    }
    missing.dedup();
    assert!(missing.is_empty(), "flags the code reads that raea help doesn't name (add them to the verb's line, or to its (also: ...)): {missing:?}");
}

#[test]
fn the_release_ships_every_setup_script() {
    // an installed raea finds a local model's setup.sh under share/raea/tools (raea_io_assets::setup_script):
    // each model named there must be in what tools/release.sh archives, or <Goo>, `raea make splat` and <Matchmove>
    // work in a checkout and fail installed
    let release = include_str!("../../../tools/release.sh");
    let pat = regex::Regex::new(r#"setup_script\("([a-z]+)"\)"#).unwrap();
    let mut missing = Vec::new();
    for src in [
        include_str!("../../../engine/io/assets/src/lib.rs"),
        include_str!("../../../engine/io/assets/src/splat.rs"),
        include_str!("../../../engine/runtime/react/src/scene/physics.rs"),
        include_str!("../../tools/src/sound.rs"),
    ] {
        for c in pat.captures_iter(src) {
            if !release.contains(&format!(" tools/{} ", &c[1])) {
                missing.push(c[1].to_string());
            }
        }
    }
    // sound.rs names its models through a variable: sao and tokensynth
    for m in ["sao", "tokensynth"] {
        if !release.contains(&format!(" tools/{m} ")) {
            missing.push(m.to_string());
        }
    }
    assert!(missing.is_empty(), "tools/release.sh doesn't ship these setup scripts: {missing:?}");
}

#[test]
fn guide_names() {
    // a path under skills/raea/craft, then modes/, verbs/, motion/; the 3D guides with the shell's note
    assert!(guide(Some("bevy/games")).unwrap().starts_with(GUIDE_NOTE));
    assert!(guide(Some("motion/music")).unwrap() == guide(Some("music")).unwrap());
    assert!(!guide(Some("craft")).unwrap().starts_with(GUIDE_NOTE));
    for n in ["router", "critique", "pitch", "quieter", "bevy", "modes/play", "coverage"] {
        assert!(guide(Some(n)).is_ok(), "{n}");
    }
    assert!(guide(Some("../craft/floor")).is_err());
    assert!(guide(None).unwrap().contains("bevy/games"));
}

#[test]
fn the_skill_states_the_core_rules_as_motion_md_does() {
    // motion.md's numbered core rules are the one text; SKILL.md points at them and repeats the must-know ones
    // under their own titles, naming only what motion.md's rules name
    let motion = include_str!("../../../skills/raea/motion.md");
    let core = motion.split("## The core rules").nth(1).unwrap().split("\n## ").next().unwrap();
    let titles: Vec<&str> = core.lines().filter_map(|l| l.split_once(". **").filter(|(n, _)| n.trim().parse::<u32>().is_ok())).filter_map(|(_, t)| t.split_once("**").map(|(t, _)| t)).collect();
    assert_eq!(titles.len(), 10, "{titles:?}");
    let skill = &std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../../skills/raea/SKILL.md")).expect("skills/raea/SKILL.md");
    let rules = skill.split("Rules that keep renders right").nth(1).unwrap().split("\n\n").next().unwrap();
    assert!(rules.contains("`raea guide motion` has all ten"), "{rules}");
    let mut bullets: Vec<String> = Vec::new();
    for l in rules.lines() {
        if l.starts_with("- ") {
            bullets.push(l.to_string());
        } else if let Some(b) = bullets.last_mut() {
            b.push(' ');
            b.push_str(l.trim());
        }
    }
    let held: Vec<&String> = bullets.iter().filter(|b| b.starts_with("- **")).collect();
    assert!(held.len() >= 3, "{bullets:?}");
    for b in held {
        let title = b[4..].split_once("**").unwrap().0;
        assert!(titles.contains(&title), "SKILL.md's rule {title:?} isn't one of motion.md's core rules {titles:?}");
        for code in b.split('`').skip(1).step_by(2) {
            assert!(core.contains(code), "SKILL.md's {title:?} names `{code}`, which motion.md's core rules don't");
        }
    }
}

/// One of the sources the CLI hosts, by its id, as `raea check-source ID` runs it.
fn hosted(id: &str) -> fn(&[String]) -> R<raea_app_check::source::Ran> {
    SOURCES.iter().find(|s| s.id == id).map(|s| s.run).unwrap()
}

#[test]
fn the_notes_source_says_where_there_are_none() {
    // `raea check-source notes` outside a project, or in one with no notes, says so (notes false, and why): raea check
    // (run.ts) passes it over, or refuses it when --only named notes, never an empty pass
    let notes = hosted("notes");
    let d = std::env::temp_dir().join(format!("raea-notes-src-{}", std::process::id()));
    std::fs::create_dir_all(d.join(".raea")).unwrap();
    let dir = d.display().to_string();
    let says = |r: raea_app_check::source::Ran| (r.report["notes"] == false && !r.bad).then(|| r.report["says"].as_str().unwrap_or_default().to_string()).unwrap_or_default();
    assert!(says(notes(std::slice::from_ref(&dir)).unwrap()).contains("isn't in a raea project"), "no .raea/project yet");
    std::fs::write(d.join(".raea/project"), "").unwrap();
    assert!(says(notes(std::slice::from_ref(&dir)).unwrap()).contains("no notes in"));
    std::fs::remove_dir_all(&d).unwrap();
}

#[test]
fn the_scene_source_refuses_what_isnt_there() {
    // `raea check-source scene` with no composition, one that isn't there, or a rule it hasn't: refused, never a pass
    let s = |args: &[&str]| raea_app_scene::source(&args.iter().map(|x| x.to_string()).collect::<Vec<_>>()).err().unwrap_or_default();
    assert!(s(&[]).contains("which EDIT.tsx"));
    assert!(s(&["/no/such/edit.tsx"]).contains("/no/such/edit.tsx"));
    let d = std::env::temp_dir().join(format!("raea-scene-src-{}", std::process::id()));
    std::fs::create_dir_all(&d).unwrap();
    let edit = d.join("edit.tsx");
    std::fs::write(&edit, "export default () => null\n").unwrap();
    let e = edit.display().to_string();
    assert!(s(&[&e, "--only", "contacts"]).contains("no rule contacts"));
    assert!(s(&[&e, "--frames", "9-3"]).contains("backwards"));
    std::fs::remove_dir_all(&d).unwrap();
}

#[test]
fn the_mesh_source_refuses_what_isnt_there() {
    // `raea check MODEL.glb` (run.ts) runs `raea check-source mesh`: no model, one that isn't there, or a file that is no
    // model is refused (exit 2), never a pass
    let m = |args: &[&str]| tools::generate::mesh(&args.iter().map(|x| x.to_string()).collect::<Vec<_>>()).err().unwrap_or_default();
    assert!(m(&[]).contains("raea check-source mesh MODEL.glb"));
    assert!(m(&["/no/such/chair.glb", "--h", "0.8"]).contains("no such model"));
    assert!(m(&["notes.txt"]).contains("takes a model"));
    assert!(m(&["--fit", "out.glb"]).contains("raea check-source mesh MODEL.glb"), "a flag's value is no model");
}

#[test]
fn a_story_is_checked_by_the_world_source() {
    // `raea check NAME.story.ts` (run.ts) runs `raea check-source world`: with no check that reads a story, a note
    let d = std::env::temp_dir().join(format!("raea-world-{}", std::process::id()));
    std::fs::create_dir_all(&d).unwrap();
    let story = d.join("a.story.ts");
    std::fs::write(&story, "export default {}\n").unwrap();
    let path = story.display().to_string();
    let world = hosted("world");
    let r = world(std::slice::from_ref(&path)).unwrap();
    assert!(!r.bad, "{:?}", r.lines);
    assert_eq!((r.report["findings"][0]["source"].as_str(), r.report["files"][0].as_str()), (Some("story"), Some(path.as_str())), "{}", r.report);
    assert!(r.lines.last().is_some_and(|l| l.starts_with("raea check-source world: ")), "{:?}", r.lines);
    // an --only no rule has is refused, never an empty pass
    assert!(world(&[path.clone(), "--only".into(), "nope".into()]).err().is_some_and(|e| e.contains("no rule here")));
    // --world reads a composition's frames: a story is refused, and so is a --find it can't read, before anything is read
    assert!(world(&[path, "--world".into()]).err().is_some_and(|e| e.contains("no EDIT.tsx")));
    let edit = d.join("edit.tsx").display().to_string();
    assert!(world(&[edit.clone(), "--world".into(), "--find".into(), r#"{"has": ["Text"]}"#.into()]).err().is_some_and(|e| e.contains("no \"has\"")));
    assert!(world(&[edit, "--world".into(), "--frames".into(), "9-3".into()]).err().is_some_and(|e| e.contains("backwards")));
    std::fs::remove_dir_all(&d).unwrap();
}
