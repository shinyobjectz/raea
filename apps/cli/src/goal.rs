//! raea goal's verbs in raea's command line (docs/goal.feature): `raea check` (`raea goal check`), `raea goal tasks`
//! and `raea make place` run by the loop's runner (sdk/goal/src/run.ts, on raea's V8 with Node's core), the
//! render moment (a render's video checked at its end), and how what the person typed is regrouped: the asset tools under `raea make`
//! dispatched as their own verbs, and a verb that moved refused with where it went. raea-cli runs them (verbs.rs and
//! usage.rs re-export them).

use std::path::Path;

/// `raea goal`'s verbs (docs/goal.feature): the loop's runner, sdk/goal/src/run.ts, run here on raea's V8 with
/// Node's core. `goal next` is this binary's own (next()).
pub const GOAL_TS: &[&str] = &["check", "tasks"];

/// Verbs that asked a model for its opinion of the work, or the agent to say it looked (docs/check.feature): gone, and
/// said so with where their part went, so an old skill or AGENTS.md that names one is set right at once.
pub fn gone(args: &[String]) -> Option<String> {
    let v = |i: usize| args.get(i).map(String::as_str);
    if let Some(why) = moved(v(0), v(1)) {
        return Some(why);
    }
    let what = match (v(0), v(1)) {
        (Some("ask"), _) => "raea ask",
        (Some("judge"), _) => "raea judge",
        (Some("goal"), Some("seen")) => "raea goal seen",
        (Some("goal"), Some("judge")) => "raea goal judge",
        (Some("goal"), Some("gates")) => "raea goal gates",
        (Some("check"), _) if args.iter().any(|a| a == "--quick") => "raea check --quick",
        (Some("check"), _) if args.iter().any(|a| a == "--taste") => "raea check --taste",
        // 3D parts read back off the frames (check --things, fingerprint things): what raea drew is checked from the
        // render's own manifest, by the stage and the render's end checks, never by recognising it in the picture
        (Some("check"), _) if args.iter().any(|a| a == "--things") => "raea check --things",
        (Some("fingerprint"), Some("things")) => "raea fingerprint things",
        // each flag put to a model again: its opinion, not a check (readings and postmortem keep their own --ask N)
        (Some("fingerprint"), Some("score")) if args.iter().any(|a| a == "--ask") => "raea fingerprint score --ask",
        // the notes' asks are raea check's notes source: one check, its fail-first kept in the notes' state
        (Some("notes"), Some("check")) => return Some("raea notes check is gone: `raea check [EDIT.tsx] --only notes` runs each note's asks on the work as it stands (an ask whose check passes on its first run is refused, an error) and cuts each clip to sign; --only notes.ID runs one ask".into()),
        // a 3D composition's frames stepped and held to the contact, stage, detail and light rules: raea check's scene source
        (Some("scene"), Some("lint" | "explain" | "faults" | "light" | "stage" | "lod")) => return Some("raea scene lint|explain|faults|light|stage|lod is gone: `raea check EDIT.tsx` runs the scene source on a 3D composition (scene.contact, scene.stage, scene.lod, scene.light across --composition A,B; --only scene.clearance [--clearance M], scene.faults, scene.motion; --frames N|A-B); `raea check EDIT.tsx --world` prints what each part rests on, the light on the subject (--part NAME) and each part's planned detail; a verdict on a scene.faults or scene.motion finding is `raea check EDIT.tsx --only scene.faults --real KEY` or `--fine KEY` (--by NAME; a motion verdict's sizes with --real-from/--real-upto/--fine-from/--fine-upto); training is the notice bench's (tools/bench/notice)".into()),
        // a model measured before a scene uses it: raea check's mesh source, which takes --fit where gen check took -o
        (Some("gen"), Some("check")) => return Some("raea gen check is gone: `raea check MODEL.glb` measures a model as raea check's mesh source (--h METRES, --dims W,D,H, --turn DEG, --faces N | --seen METRES, --parts a,b, --rig, --solid, --json), and --fit FIXED.glb writes the fitted copy -o wrote".into()),
        // a frame's facts are what the world source's checks run over, printed: an inspection mode of the one check
        (Some("world"), _) => return Some("raea world is gone: `raea check EDIT.tsx --world` prints a composition's frames as facts (--frames N|A-B|A,B, --find JSON, --no-layout, --render OUT | --no-render, --json)".into()),
        // the project's record read back is the check's own report, set against the entry before (docs/check.feature CK7)
        // the floor's old name, kept while raea cloud's farm still called it (docs/check.feature)
        (Some("floor"), _) => return Some("raea floor is gone (docs/check.feature): `raea check FILE` measures the floor on any export, and `raea check-source floor VIDEO.mp4 -o OUT.json` runs it alone".into()),
        (Some("findings"), _) => return Some("raea findings is gone (docs/check.feature CK7): `raea check FILE --json` says each finding new or carried since which entry of the project's record, and what the check before it found that is fixed (--open for what stands, --since ENTRY, --about NAME)".into()),
        _ => return None,
    };
    Some(format!("{what} is gone (docs/check.feature): `raea check` is the one check, and a render checks its own output at its end. How the work should look and sound is the raea skill's and its guides', read while you make it; nothing grades it after."))
}

/// Verbs whose work moved to another part, refused with where it went: fingerprint is heads over the index's rows
/// (docs/fingerprint.feature FP3a, FP8c), so it keeps no service of its own and moves its own evidence
fn moved(verb: Option<&str>, sub: Option<&str>) -> Option<String> {
    let (verb, sub) = (verb?, sub?);
    let instead = match (verb, sub) {
        ("fingerprint", "serve" | "stop") => "every `raea fingerprint` verb runs in its own process over the index's rows, and the one process that keeps the encoders loaded is the index's (`raea index serve`, its read op, which the raea app keeps)",
        ("fingerprint", "reembed") => "every `raea fingerprint` verb moves a fingerprint's evidence to this machine's encoders itself, from the index's rows of its media",
        _ => return None,
    };
    Some(format!("raea {verb} {sub} is gone: {instead}"))
}

/// The goal verbs' usage, under the help's (usage.rs reads each verb's flags from it).
pub const GOAL_USAGE: &str = "raea check [FILE...] [--at edit|render|publish|done] [--goal NAME] [--only ID,...] [--manifest render.json] [--since ENTRY] [--open] [--about NAME] [--json]   (the one check (docs/check.feature): every rule each goal of brief.ts holds at that moment, real faults only, one line a rule a file; with no goal, the floor. A render runs it on its output at its end and keeps OUT.check.json beside it; publish and done read that and never run it again. review/goal.json, and what it found kept in the project's record, each finding new or carried since which entry, and what the check before it found that is fixed (--since ENTRY: against that entry; --open: only what stands; --about NAME: one part's or text's); exit 1 on an error. `raea goal check` is its old name)
       raea check EDIT.tsx|NAME.story.ts [--composition ID[,ID...]] [--only ID,...] [--render OUT | --no-render] [--frames N|A-B] [--clearance M] [--real KEY]... [--fine KEY]... [--by NAME] [--real-from N] [--real-upto N] [--fine-from N] [--fine-upto N] [--since ENTRY] [--open] [--about NAME] [--json]   (a composition's own rules over its frames (docs/direction.feature DR4): the person's, the workspace's and the project's taste.ts lines, each one of raea's checks by name or a project's .ts check, and the notes' asks (each must fail before the work changes: one that passes first is refused); a 3D composition's frames stepped without drawing (the scene source: contact, stage, lod, and light across the compositions named; --only scene.clearance with --clearance M, scene.faults, scene.motion, and --real KEY or --fine KEY a verdict on one of their findings by its key, kept for the judge to learn from, a motion verdict only on the sizes --real-from/--real-upto/--fine-from/--fine-upto bound); then its newest render's file checks; a story's checks with no frames; --only takes a rule's id (world.ID or ID, notes for every ask or notes.ID for one, with no file the project's); what needs a render and has none waits, and says so)
       raea check EDIT.tsx --world [--composition ID] [--frames N|A-B|A,B] [--find JSON] [--part NAME] [--no-layout] [--render OUT | --no-render] [--json]   (not a check: a composition's frames as the facts its checks run over (docs/direction.feature DR1), each frame's layers, text, parts, camera, shots, clips, cues and lines as entities with components, each measured, with what its newest render measured (contrast, light and movement, loudness, onsets, covers) or what waits for one; a 3D one's scene too: what each part rests on, the light on its subject (--part NAME) and each part's planned detail beside how large it shows; --find '{\"with\": [\"Text\", \"Layer\"], \"where\": {\"Layer.medium\": \"2d-type\"}}' is one query across media; nothing is kept)
       raea check MODEL.glb|.gltf|.fbx|.obj|.blend|.usd|.usdz|.stl|.ply [--h METRES] [--dims W,D,H] [--turn DEG] [--faces N | --seen METRES] [--parts a,b] [--rig] [--solid] [--fit FIXED.glb] [--json]   (a model measured before a scene uses it (the mesh source): its size against --h or --dims, pivot, facing, triangles against --faces or what --seen METRES away can show, loose pieces and holes (--solid), the parts the brief says move (--parts), a skeleton (--rig), textures, and the Blender script each fault needs; a format raea can't load is an error naming convert.py; --fit writes a copy fitted to its real size, turned by --turn, its origin at the bottom centre)
       raea check TAKE IN-OUT [IN-OUT...] | raea check TAKE [TAKE...] -o NAME.points.json   (whether a clip of a take from IN to OUT, its seconds, starts and ends between words, judged as a render's sound check judges a cut, before anything is rendered; or every place in each take a clip may start and end)
       raea goal tasks [DIR] [--json] | raea goal tasks [DIR] --apply EDITS.json|- | raea goal tasks [DIR] --put PUT.json|-   (the brief's plan as the brief's run gives it: open tasks by id, or all as JSON; --apply writes edits by task id back where each task is written, refusing one made by code; a project with no plan gets plan.ts, imported by brief.ts; --put {plan, base} writes the whole plan back only while the brief's is still base)
       raea goal next [DIR]   (the two or three useful next steps for the project, from its brief, its goals, compositions, renders and checks)";

/// One of GOAL_TS's verbs (or `make place`): printed as it says, and the process exits with its code (1 on an
/// error-level finding, 2 when it couldn't run), so the hook and raea cloud read the outcome from the exit alone
pub fn goal_ts(args: &[String]) -> Result<String, String> {
    let code = goal_run(args)?;
    std::process::exit(code)
}

/// The render moment (docs/goal.feature MK34): `raea goal check OUT --at render` on the video a render just wrote, its
/// findings printed after the render's, 1 on an error. Not for a render inside another (RAEA_RECORD=off: a review's
/// tiles) or one on raea cloud's farm (RAEA_GOAL_RENDER=0: the box that sent it runs it).
pub fn render_moment(args: &[String]) -> i32 {
    let off = |k: &str| std::env::var(k).is_ok_and(|v| v == "0" || v == "off");
    if args.first().map(String::as_str) != Some("render") || off("RAEA_GOAL_RENDER") || off("RAEA_RECORD") {
        return 0;
    }
    let flag = |name: &str| raea_core_args::flag(args, name);
    let Some(out) = flag("-o").filter(|o| matches!(Path::new(o).extension().and_then(|e| e.to_str()), Some("mp4" | "mov" | "webm")) && Path::new(o).is_file()) else {
        return 0;
    };
    let mut a: Vec<String> = vec!["goal".into(), "check".into(), out, "--at".into(), "render".into()];
    if let Some(m) = flag("--manifest") {
        a.extend(["--manifest".into(), m]);
    }
    match goal_run(&a) {
        // an ERROR is a fault in the deliverable: fix its cause in the composition before this render is handed over
        Ok(1) => 1,
        Ok(_) => 0,
        // no runner (an install without the SDK): the render stands, and says so
        Err(e) => {
            println!("raea check: {e}");
            0
        }
    }
}

/// `raea goal VERB ...` (and `raea make place`) run by sdk/goal/src/run.ts on raea's V8; its output
/// printed, its exit returned
fn goal_run(args: &[String]) -> Result<i32, String> {
    let script = raea_io_home::home().join("sdk/goal/src/run.ts");
    if !script.is_file() {
        return Err(format!("no goal runner at {}: reinstall raea (curl -fsSL https://raea.io/install | sh)", script.display()));
    }
    let me = std::env::current_exe().map_err(|e| e.to_string())?;
    // what doctor says of brief.ts's goals (engine/core/facts/src/brief keeps the types and their doctor): said before anything runs
    let doctor: Vec<String> = raea_app_make::brief_path(Path::new("."))
        .filter(|b| raea_app_make::has_goal(b))
        .and_then(|b| raea_app_make::read_goals(&b).ok())
        .filter(|gs| !gs.is_empty())
        .map(|gs| raea_core_facts::brief::goal::doctor_all(&raea_core_facts::brief::goal::Goals::Many(gs)))
        .unwrap_or_default();
    // SAFETY: set before the runner's thread starts, and nothing else here reads the environment meanwhile
    unsafe {
        if std::env::var_os("RAEA_REAL").is_none() {
            std::env::set_var("RAEA_REAL", &me);
        }
        std::env::set_var("RAEA_GOAL_DOCTOR", serde_json::to_string(&doctor).unwrap_or_default());
    }
    // `--apply -`: the edits on stdin, read here and handed to the run (it has no pipe of its own)
    let stdin = if ["--apply", "--put"].iter().any(|f| raea_core_args::flags(args, f).iter().any(|v| v == "-")) { std::io::read_to_string(std::io::stdin()).unwrap_or_default() } else { String::new() };
    let r = raea_native::js::run_node(&script, &args[1..], stdin, std::time::Duration::from_secs(6 * 3600));
    print!("{}", r.stdout);
    eprint!("{}", r.stderr);
    Ok(r.exit)
}

/// The asset tools under `raea make` (docs/goal.feature GL0): each runs as its own verb inside raea, so `raea make
/// clothes ...` is dispatched as `clothes ...` once regroup() has read it, and the help's `raea make clothes` lines are
/// clothes's usage. The rest of `raea make` (blockout, refs, gen, pick, prep, kit, framing, lenschart, place) is the
/// make verb's own.
pub const MAKE_TOOLS: &[&str] = &["clothes", "motion", "solid", "wear", "splat", "physics", "bake", "sao", "tokensynth", "sounds", "component"];

/// What the person typed, as raea dispatches it: `make TOOL ...` as `TOOL ...`. A verb that moved is refused with where
/// it went, never run under its old name.
pub fn regroup(args: Vec<String>) -> Result<Vec<String>, String> {
    let a0 = args.first().map(String::as_str);
    let a1 = args.get(1).map(String::as_str);
    match (a0, a1) {
        (Some("make"), Some(t)) if MAKE_TOOLS.contains(&t) => Ok(args[1..].to_vec()),
        (Some(t), _) if MAKE_TOOLS.contains(&t) => Err(format!("raea {t} is now raea make {t}: the asset tools are under make, the loop under goal (raea help)")),
        (Some("make"), Some(v @ ("check" | "seen" | "look" | "judge" | "gates"))) => Err(format!("raea make {v} is gone: `raea check` is the one check, and make is the asset tools (raea help)")),
        _ => Ok(args),
    }
}

/// The help as the person reads it: each asset tool's lines as `raea make TOOL` (their crates keep their own words).
pub fn under_make(help: &str) -> String {
    let mut out = help.to_string();
    for t in MAKE_TOOLS {
        for end in [' ', '\n', ']', ')'] {
            out = out.replace(&format!("raea {t}{end}"), &format!("raea make {t}{end}"));
        }
    }
    out.replace("raea make make ", "raea make ")
}

/// The verb a usage line's `raea WORD NEXT` names: an asset tool's own under make, else WORD.
pub fn verb_at<'a>(toks: &[&'a str], i: usize) -> (&'a str, usize) {
    match (toks.get(i + 1), toks.get(i + 2)) {
        (Some(&"make"), Some(t)) if MAKE_TOOLS.contains(t) => (t, 3),
        (Some(w), _) => (w, 2),
        _ => ("", 1),
    }
}
