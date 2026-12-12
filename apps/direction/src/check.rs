//! raea check's `world` source (`raea check-source world EDIT.tsx|NAME.story.ts`, docs/direction.feature DR4): every
//! rule a composition is held to, run over its worlds. The rules come from the taste files (the person's, the
//! workspace's and the project's) and the notes' asks; each is one of raea's named checks (systems.rs) or a project's
//! TS check (ts.rs), and where it was written changes nothing about how it runs. A check that needs a render runs on the
//! composition's newest render; with none, it waits, and says what for. sdk/goal's run.ts runs this source, then the
//! newest render's file sources (the floor, the render's end checks), and keeps what they found in the record.

use std::path::{Path, PathBuf};

use raea_core_facts::brief::taste;
use raea_core_facts::{finding, record, Facts, Finding, Level, Rule, Shot};
use raea_core_args::flag;
use raea_runtime_world::Ask;
use serde_json::{json, Value};

use crate::systems::{self, Frames};
use crate::ts;

type R<T> = Result<T, String>;

/// The world source's line among raea check's sources.
pub const SOURCE_USAGE: &str = "raea check-source world EDIT.tsx|NAME.story.ts [--composition ID] [--only ID,...] [--render OUT | --no-render] [-o OUT.json]   (raea check's world source: the person's, the workspace's and the project's taste.ts lines and the notes' asks, each one of raea's named checks or a project's .ts check, over each composition's frames, or a story's checks with no frames; what needs a render and has none waits; the report names each composition's newest video render, whose file sources raea check runs next)
       raea check-source world EDIT.tsx --world [--composition ID] [--frames N|A-B|A,B] [--find JSON] [--no-layout] [--render OUT | --no-render] [-o OUT.json]   (the frames as the facts those checks run over, not a check: each frame's layers, text, parts, camera, shots, clips, cues and lines as entities with components, with what its newest render measured or what waits for one; --find is one query across media; the report's facts)";

/// What the CLI lends `raea check`: its TS evaluator and headless run, and the taste kinds a mode needs (as `raea
/// context` reads the person's taste).
pub struct Host {
    pub ts: ts::Host,
    pub kinds: fn(&str) -> &'static [&'static str],
}

/// The person's taste folder: RAEA_TASTE, else ~/.raea/taste.
pub fn taste_dir() -> Option<PathBuf> {
    std::env::var_os("RAEA_TASTE").map(PathBuf::from).or_else(|| raea_io_home::user_home().map(|h| h.join(".raea/taste")))
}

/// The taste files a project is held to: the person's taste.ts (RAEA_TASTE, or ~/.raea/taste) and the kinds its
/// brief's modes need, then the workspace's house rules.
fn tastes(project: &Path, host: &Host) -> Vec<PathBuf> {
    let mut out = Vec::new();
    if let Some(dir) = taste_dir().filter(|d| d.join("taste.ts").is_file()) {
        out.push(dir.join("taste.ts"));
        let brief: Value = (host.ts.eval)(&project.join("brief.ts")).ok().and_then(|j| serde_json::from_str(&j).ok()).unwrap_or_default();
        for m in brief["mode"].as_array().into_iter().flatten().filter_map(Value::as_str) {
            for f in (host.kinds)(&m.trim().to_ascii_lowercase()).iter().map(|k| dir.join(format!("{k}.ts"))) {
                if f.is_file() && !out.contains(&f) {
                    out.push(f);
                }
            }
        }
    }
    // the workspace's, then the project's own (the same file when the project is the workspace's folder)
    for f in record::up(project, ".raea/workspace").map(|ws| ws.join("taste.ts")).into_iter().chain([project.join("taste.ts")]) {
        if f.is_file() && !out.contains(&f) {
            out.push(f);
        }
    }
    out
}

/// One rule as it runs: a named check, or a project's check file's declaration.
enum How {
    Named(systems::Named),
    File(ts::Meta),
}

/// Every rule `project` is held to with its notes' asks (DR6), the notes, and a finding for each file of rules or note
/// raea couldn't read.
fn rules(project: &Path, host: &Host) -> (Vec<Rule>, Vec<Finding>, Vec<raea_app_notes::Kept>) {
    let (mut out, mut bad) = held(project, host);
    let notes = raea_app_notes::read(project, host.ts.eval);
    let (asks, unread) = raea_app_notes::check::rules(project, &notes);
    out.extend(asks);
    bad.extend(unread);
    // a check's path made plain (no `..`), as its import will name it
    for r in out.iter_mut() {
        if let Some(p) = r.file() {
            r.check = raea_runtime_bundle::normalize(p).display().to_string();
        }
    }
    (out, bad, notes)
}

/// raea's own rules, held on every composition, each one of systems.rs's named checks: traced light held still, and the
/// reading check (DR28: its findings keep their own levels, so no rule level).
pub(crate) fn own() -> Vec<Rule> {
    let read = Rule { level: None, ..Rule::named("text-read", "text can be read for as long as it needs, and OCR reads it", Default::default(), Level::Warn, "raea") };
    vec![Rule::named("light-steady", "traced light holds still (raea light steady)", Default::default(), Level::Error, "raea"), read]
}

/// raea's own rules and every taste file's (the person's, the workspace's, the project's), and a finding for each file
/// of them raea couldn't read. The floor is raea check's floor source, on the composition's newest render.
fn held(project: &Path, host: &Host) -> (Vec<Rule>, Vec<Finding>) {
    let mut out = own();
    let mut bad = Vec::new();
    let name = |f: &Path| f.strip_prefix(project).unwrap_or(f).display().to_string();
    for f in tastes(project, host) {
        let (dir, by) = (f.parent().unwrap_or(Path::new(".")).to_path_buf(), format!("taste {}", name(&f)));
        match (host.ts.eval)(&f).and_then(|j| raea_core_facts::brief::read::<taste::Taste>(&name(&f), &j)) {
            Ok(t) => out.extend(t.sections.iter().flat_map(|s| &s.rules).filter_map(|r| Rule::of_taste(r, &dir, &by))),
            Err(e) => bad.push(Finding::new("taste", Level::Error, format!("raea can't read it: {e}"), "raea check").about(name(&f), None)),
        }
    }
    (out, bad)
}

/// The compositions `target` names: each (its file, its id when the file registers several).
fn compositions(target: &Path, args: &[String]) -> R<Vec<(PathBuf, Option<String>)>> {
    let one = flag(args, "--composition");
    let (dir, file) = if target.is_dir() { (target.to_path_buf(), None) } else { (target.parent().unwrap_or(Path::new(".")).to_path_buf(), Some(dunce::canonicalize(&target).map_err(|e| format!("{}: {e}", target.display()))?)) };
    let reg = raea_app_workspace::registry::scan(&dir);
    let mut out: Vec<(PathBuf, Option<String>)> = Vec::new();
    for c in &reg.compositions {
        let path = reg.dir.join(&c.file);
        let path = dunce::canonicalize(&path).unwrap_or(path);
        let id = (c.how == raea_app_workspace::registry::How::Registered).then(|| c.id.clone());
        if file.as_ref().is_none_or(|f| *f == path) && one.as_ref().is_none_or(|o| Some(o) == id.as_ref()) {
            out.push((path, id));
        }
    }
    if out.is_empty() {
        match (file, one) {
            // a file the scan didn't register (outside a project): itself
            (Some(f), one) => out.push((f, one)),
            (None, one) => return Err(format!("no composition in {}{}", dir.display(), one.map(|o| format!(" named {o}")).unwrap_or_default())),
        }
    }
    Ok(out)
}

/// What one composition's checks found, each check that waits with what for, and its newest render, its named shots
/// (each from its first frame to its end) and its rate, for a note's clip (DR6).
struct Checked {
    file: PathBuf,
    id: Option<String>,
    found: Vec<Finding>,
    waits: Vec<(String, String)>,
    render: Option<raea_app_notes::check::Rendered>,
    shots: Vec<(String, i64, Option<i64>)>,
    fps: f64,
    /// the floor's rules a taste line held on the newest render at its own value (each the floor's rule and the render),
    /// which raea check's floor default gives way to there (sdk/goal world.ts heldOver)
    held: Vec<(&'static str, String)>,
}

/// One composition checked against `rules` (`--only`'s already picked), every frame read when `whole` or a check
/// ranges over them.
fn check_one(tsx: &Path, id: Option<String>, rules: &[Rule], args: &[String], whole: bool, host: &Host) -> R<Checked> {
    let named = systems::named();
    let mut found = Vec::new();
    let mut hows = Vec::new();
    for r in rules {
        match r.file() {
            Some(f) => match ts::meta(f, &host.ts) {
                Ok(m) => hows.push((r, How::File(m))),
                Err(e) => found.push(Finding::new(&r.id, Level::Error, e, &r.by)),
            },
            None => match named.iter().find(|n| n.name == r.check) {
                Some(n) => hows.push((r, How::Named(n.clone()))),
                None => found.push(Finding::new(&r.id, Level::Error, format!("raea has no check named {} (its checks: {}, or a .ts check's path)", r.check, named.iter().map(|n| n.name).collect::<Vec<_>>().join(", ")), &r.by)),
            },
        }
    }
    let frames: Vec<&Frames> = hows.iter().map(|(_, h)| match h { How::Named(n) => &n.frames, How::File(m) => &m.frames }).collect();
    // every frame when a check ranges over them (cuts and lines are found in them), else the frames named and the first
    let whole = whole || frames.iter().any(|f| f.whole());
    let mut asked: Vec<i64> = if whole { Vec::new() } else { frames.iter().flat_map(|f| if let Frames::At(v) = f { v.clone() } else { vec![] }).chain([0]).collect() };
    asked.sort();
    asked.dedup();
    // the render joins the first frame (what it is, or that there is none) and where a TS check needs it
    let join_all = hows.iter().any(|(_, h)| match h {
        How::File(m) => m.render && m.frames.whole(),
        How::Named(n) => n.render && n.frames.whole(),
    });
    let join_on = (!join_all).then(|| hows.iter().flat_map(|(_, h)| match h { How::File(m) if m.render => if let Frames::At(v) = &m.frames { v.clone() } else { vec![] }, _ => vec![] }).chain([0]).collect());
    let render_how = crate::world::render_of(args)?;
    let mut opts_args = vec![tsx.display().to_string()];
    if let Some(i) = &id {
        opts_args.extend(["--composition".to_string(), i.clone()]);
    }
    let opts = raea_runtime_bundle::comp_opts(&opts_args)?;
    let worlds = raea_runtime_world::read(tsx, &opts, &Ask { frames: asked, layout: true, render: render_how, join_on })?;
    let rendered = worlds.first().and_then(|w| w.resources.get("Rendered")).cloned();
    let mut waits = Vec::new();
    let needs = |w: &mut Vec<(String, String)>, r: &Rule| w.push((r.id.clone(), "a render (raea render EDIT.tsx)".into()));
    if let Some(r) = rendered.as_ref().filter(|r| r["stale"] == true) {
        found.push(Finding::new("render", Level::Note, "the newest render is older than the composition's last change: what it measured may have moved", "raea check").about(r["out"].as_str().unwrap_or("").to_string(), None));
    }
    // raea's named checks: the text forms over every frame; the loudness and stillness a taste line holds, measured on
    // the render by the floor at its value (each its form, value and line), and where each was written
    let (mut held, mut bys, mut held_on) = (Vec::new(), Vec::new(), Vec::new());
    let mut light = false;
    for (r, h) in &hows {
        let How::Named(n) = h else { continue };
        match n.name {
            "light-steady" => light = true,
            "loudness" | "still-max" => {
                held.push((n.name, r.number("value").unwrap_or(if n.name == "loudness" { -14.0 } else { 3.0 }), r.text.clone()));
                bys.push(r.by.clone());
            }
            "text-read" if rendered.is_none() => needs(&mut waits, r),
            "text-read" => found.extend(crate::read::read(r, &worlds)),
            _ => found.extend(systems::text(r, &worlds)),
        }
    }
    if !held.is_empty() {
        match &rendered {
            Some(r) if is_video(r["out"].as_str().unwrap_or("")) => {
                let a = [r["out"].as_str().unwrap_or("").to_string(), "--manifest".into(), r["manifest"].as_str().unwrap_or("").to_string()];
                // still-max stands in for the floor's frozen, loudness for its loudness
                held_on.extend(held.iter().map(|h| (if h.0 == "still-max" { "frozen" } else { h.0 }, a[0].clone())));
                for mut f in raea_app_check::floor(&a, &held, &[])? {
                    let Some(k) = held.iter().position(|h| h.0 == f.source) else { continue };
                    f.evidence.by = bys[k].clone();
                    f.r#where.file = Some(a[0].clone());
                    found.push(f);
                }
            }
            Some(_) => waits.extend(hows.iter().filter(|(_, h)| matches!(h, How::Named(n) if n.render && n.name != "text-read")).map(|(r, _)| (r.id.clone(), "a video render (its render is stills)".to_string()))),
            None => hows.iter().filter(|(_, h)| matches!(h, How::Named(n) if n.render && n.name != "text-read")).for_each(|(r, _)| needs(&mut waits, r)),
        }
    }
    // traced light held still (raea light steady): a composition lit by Solari carries what its newest hold of each frame
    // found, kept in the project's record; with none yet, it waits for one
    if light && traced(tsx) {
        let held = light_held(tsx, id.as_deref());
        if held.is_empty() {
            let c = id.as_ref().map(|i| format!(" --composition {i}")).unwrap_or_default();
            waits.push(("light-steady".into(), format!("a held frame of its traced light (raea light steady {}{c} --frame N -o DIR)", tsx.display())));
        }
        found.extend(held.into_iter().filter(|f| f.severity != Level::Note));
    }
    // the project's own checks, in one run
    let mut files: Vec<PathBuf> = Vec::new();
    let mut plan = Vec::new();
    for (r, h) in &hows {
        let How::File(m) = h else { continue };
        if m.render && rendered.is_none() {
            needs(&mut waits, r);
            continue;
        }
        let k = file_index(&mut files, &m.file);
        let mut on = m.frames.pick(&worlds);
        if let (true, Some(j)) = (m.render, &join_on_of(&worlds)) {
            on.retain(|f| j.contains(f));
        }
        plan.push(ts::Planned { check: k, frames: on, values: r.values.clone(), level: r.level, by: r.by.clone() });
    }
    found.extend(ts::run(&files, &plan, &worlds, &host.ts)?);
    let render = rendered.map(|r| {
        // how many frames it drew, as its manifest lists them
        let m: Value = std::fs::read(r["manifest"].as_str().unwrap_or("")).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
        raea_app_notes::check::Rendered { out: PathBuf::from(r["out"].as_str().unwrap_or("")), stale: r["stale"] == true, frames: m["frames"].as_array().map_or(0, |f| f.len() as i64) }
    });
    let mut shots: Vec<(String, i64, Option<i64>)> = worlds.iter().flat_map(|w| w.find(&["Shot"]).into_iter().filter_map(|e| w.get::<Shot>(e.id)).filter_map(|s| Some((s.name?, s.from, s.to)))).collect();
    shots.sort();
    shots.dedup();
    let fps = worlds.first().map_or(30.0, |w| w.fps);
    Ok(Checked { file: tsx.to_path_buf(), id, found: finding::ranked(found), waits, render, shots, fps, held: held_on })
}

/// Whether a composition is lit by traced light: its file, or a .tsx beside it or a folder down, names SolariLighting.
fn traced(tsx: &Path) -> bool {
    let mut files = vec![tsx.to_path_buf()];
    let tsxs = |d: &Path| -> Vec<PathBuf> { std::fs::read_dir(d).into_iter().flatten().flatten().map(|e| e.path()).collect() };
    if let Some(dir) = tsx.parent() {
        files.extend(tsxs(dir).into_iter().flat_map(|p| if p.is_dir() { tsxs(&p) } else { vec![p] }).filter(|p| p.extension().is_some_and(|x| x == "tsx")));
    }
    for f in files {
        if let Ok(text) = std::fs::read_to_string(&f) {
            if text.contains("SolariLighting") {
                return true;
            }
        }
    }
    false
}

/// The findings of the newest hold of each frame of a composition (`raea light steady`), from its project's record.
fn light_held(tsx: &Path, id: Option<&str>) -> Vec<Finding> {
    let Some(project) = dunce::canonicalize(tsx).ok().and_then(|t| record::up(t.parent()?, ".raea/project")) else { return Vec::new() };
    let of = record::rel(&project, tsx);
    let mut newest: std::collections::BTreeMap<i64, Vec<Finding>> = std::collections::BTreeMap::new();
    for e in record::read(&project) {
        if e.by != "raea light steady" || e.of != of {
            continue;
        }
        let mut mine = Vec::new();
        for f in e.findings {
            let mut about = f.r#where.about.iter().map(|a| a.name.as_str());
            if id.is_none_or(|id| about.any(|n| n == id)) {
                mine.push(f);
            }
        }
        if let Some(frame) = mine.first().and_then(|f| f.r#where.frames) {
            newest.insert(frame[0], mine);
        }
    }
    newest.into_values().flatten().collect()
}

/// Where `f` is in `files`, added at the end when it isn't yet: the one run's checks, each file once.
fn file_index(files: &mut Vec<PathBuf>, f: &Path) -> usize {
    if let Some(at) = files.iter().position(|x| x == f) {
        return at;
    }
    files.push(f.to_path_buf());
    files.len() - 1
}

/// Whether `r` runs on the composition `tsx` (`id` where its file registers several) of `project`: a rule a note's ask
/// scopes to one (`of`) runs there alone.
fn applies(r: &Rule, project: &Path, tsx: &Path, id: Option<&str>) -> bool {
    r.of.as_ref().is_none_or(|of| raea_app_notes::check::is_of(of, &named_as(project, tsx, id)))
}

/// A composition as a note's ask names it: its file from the project, `#ID` after it where the file registers several.
fn named_as(project: &Path, tsx: &Path, id: Option<&str>) -> String {
    format!("{}{}", record::rel(project, tsx), id.map(|i| format!("#{i}")).unwrap_or_default())
}

/// `rules` run on `project`'s compositions (`--composition` picks one), each where it applies, as `raea check` runs
/// its own: what `raea notes check` runs a project's asks through (DR6).
pub fn run(project: &Path, rules: &[Rule], args: &[String], whole: bool, host: &Host) -> R<Vec<raea_app_notes::check::Ran>> {
    let mut out = Vec::new();
    for (tsx, id) in compositions(project, args)? {
        let mine: Vec<Rule> = rules.iter().filter(|r| applies(r, project, &tsx, id.as_deref())).cloned().collect();
        let c = check_one(&tsx, id, &mine, args, whole, host)?;
        out.push(raea_app_notes::check::Ran { of: named_as(project, &c.file, c.id.as_deref()), found: c.found, waits: c.waits, render: c.render, shots: c.shots, fps: c.fps });
    }
    Ok(out)
}

/// The frames the render joined (each with what it rendered, or says it waits), or None when it joined none.
fn join_on_of(worlds: &[Facts]) -> Option<Vec<i64>> {
    let on: Vec<i64> = worlds.iter().filter(|w| w.resources.contains_key("Rendered")).map(|w| w.frame).collect();
    (!on.is_empty()).then_some(on)
}

fn is_video(out: &str) -> bool {
    Path::new(out).extension().and_then(|x| x.to_str()).is_some_and(|x| matches!(x.to_ascii_lowercase().as_str(), "mp4" | "mov"))
}

/// `raea check-source world EDIT.tsx|NAME.story.ts ...`: its lines, and its report: the files checked, what was found
/// (each where it was found), what waits and for what, the notes' asks' lines and each composition's newest video
/// render.
pub fn source(args: &[String], host: &Host) -> R<raea_app_check::source::Ran> {
    let target = raea_app_check::words(args, &["--composition", "--only", "--render", "--frames", "--find", "-o"]).first().map(PathBuf::from).ok_or("raea check-source world: which EDIT.tsx or NAME.story.ts?")?;
    // the facts its checks run over, printed: no rule runs
    if args.iter().any(|a| a == "--world") {
        return crate::world::facts(&target, args);
    }
    // the folder it is in, made whole (`lyric.tsx`'s is the empty path): a rule's check is a path from it
    let here = target.parent().filter(|p| !p.as_os_str().is_empty()).map_or_else(|| PathBuf::from("."), Path::to_path_buf);
    let here = dunce::canonicalize(&here).map_err(|e| format!("{}: {e}", here.display()))?;
    let project = record::up(&here, ".raea/project").unwrap_or(here);
    let (mut rules, unread, notes) = rules(&project, host);
    if let Some(only) = flag(args, "--only") {
        let ids: Vec<&str> = only.split(',').collect();
        rules.retain(|r| ids.contains(&r.id.as_str()));
        if rules.is_empty() {
            return Err(format!("--only {only}: no rule here has that id"));
        }
    }
    let mut lines: Vec<String> = unread.iter().map(Finding::line).collect();
    let (mut found, mut files, mut waits, mut renders, mut asks, mut held) = (unread, Vec::new(), Vec::new(), Vec::new(), Vec::new(), Vec::new());
    if target.to_string_lossy().ends_with(".story.ts") {
        lines.push(format!("{} (a story: no frames)", target.display()));
        let story = story(&rules, host)?;
        lines.extend(story.iter().map(Finding::line));
        found.extend(story.into_iter().map(|f| at_file(f, &target)));
        files.push(target);
    } else {
        let mut all = Vec::new();
        for (tsx, id) in compositions(&target, args)? {
            let mine: Vec<Rule> = rules.iter().filter(|r| applies(r, &project, &tsx, id.as_deref())).cloned().collect();
            all.push(check_one(&tsx, id, &mine, args, false, host)?);
        }
        // what the notes' asks found, kept with what each has been through (DR6): an ask's first run that passes is refused
        let ran: Vec<raea_app_notes::check::Ran> = all.iter().map(|c| raea_app_notes::check::Ran { of: named_as(&project, &c.file, c.id.as_deref()), found: c.found.clone(), waits: c.waits.clone(), render: None, shots: Vec::new(), fps: c.fps }).collect();
        let mut kept = raea_app_notes::state::read(&project);
        asks = raea_app_notes::check::settle(&project, &notes, &rules, &ran, &raea_io_trace::utc(std::time::SystemTime::now()).1, &mut kept).0;
        if !asks.is_empty() {
            raea_app_notes::state::write(&project, &kept)?;
        }
        for c in all {
            lines.push(format!("{}{}", c.file.display(), c.id.as_ref().map(|i| format!(" ({i})")).unwrap_or_default()));
            // a note's ask's finding says which ask, as two asks can run one check
            lines.extend(c.found.iter().map(|f| if f.evidence.by.starts_with("note ") { format!("{}  [{}]", f.line(), f.evidence.by) } else { f.line() }));
            lines.extend(c.waits.iter().map(|(r, w)| format!("waits {r}: needs {w}")));
            waits.extend(c.waits.iter().map(|(r, w)| json!({"check": r, "file": c.file, "says": w})));
            held.extend(c.held.iter().map(|(rule, file)| json!({"rule": rule, "file": file})));
            if let Some(r) = c.render.filter(|r| is_video(&r.out.to_string_lossy()) && !renders.contains(&r.out)) {
                renders.push(r.out);
            }
            found.extend(c.found.into_iter().map(|f| at_file(f, &c.file)));
            files.push(c.file);
        }
        lines.extend(asks.iter().map(|a| format!("note {a}")));
    }
    lines.push(format!("raea check-source world: {}", finding::count(&found)));
    let bad = found.iter().any(|f| f.severity == Level::Error);
    Ok(raea_app_check::source::Ran { lines, report: json!({"files": files, "findings": found, "waits": waits, "renders": renders, "asks": asks, "held": held}), bad })
}

/// A finding with the file it was found in, where it names none.
fn at_file(mut f: Finding, file: &Path) -> Finding {
    f.r#where.file.get_or_insert_with(|| file.display().to_string());
    f
}

/// A story checked before anything is drawn (docs/story.feature ST5a). Every rule whose .ts check reads stories
/// (`over: "story"` or `"both"`) runs once with no frames, so only its `after` speaks; the check imports the story it
/// holds (raea/story's storyCheck), and the file named says which project and that no composition is wanted.
fn story(rules: &[Rule], host: &Host) -> R<Vec<Finding>> {
    let (mut found, mut files, mut plan) = (Vec::new(), Vec::<PathBuf>::new(), Vec::new());
    for r in rules {
        let Some(f) = r.file() else { continue };
        match ts::meta(f, &host.ts) {
            Ok(m) if m.story => {
                let k = file_index(&mut files, &m.file);
                plan.push(ts::Planned { check: k, frames: Vec::new(), values: r.values.clone(), level: r.level, by: r.by.clone() });
            }
            Ok(_) => {}
            Err(e) => found.push(Finding::new(&r.id, Level::Error, e, &r.by)),
        }
    }
    if plan.is_empty() {
        found.push(Finding::new("story", Level::Note, "no check here reads a story: a .ts check over \"story\" or \"both\" (raea/story's storyCheck is one) named in taste.ts", "raea check"));
    }
    found.extend(ts::run(&files, &plan, &[], &host.ts)?);
    Ok(finding::ranked(found))
}
