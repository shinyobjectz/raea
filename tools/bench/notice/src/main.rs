//! The notice bench (docs/notice.feature): what raea check's scene.faults and scene.motion rules learn from, fitted and
//! measured by hand. The rules check every run, keep what was fixed and the verdicts given by key (`raea check EDIT.tsx
//! --only scene.faults --real KEY`); here a shot's findings are all listed with their keys, likely faults or not, the
//! viewer model and the motion model are fitted to every verdict kept, each is measured on faults of known size planted
//! in a scene or a clip, and clips with no composition are checked and given verdicts.
//!
//!   notice faults EDIT.tsx [--composition ID] [--frames N] [--seed N] [--json]
//!   notice clip CLIP.json|FOLDER... [--real KEY]... [--fine KEY]... [--fine-from N] [--fine-upto N] [--real-from N] [--real-upto N] [--by NAME] [--seed N] [--json]
//!   notice train [FOLDER]
//!
//! A clip is the skeleton's `joints` (and its `surface`, for the palm), `fps`, and `frames` of `{ root, turns }` (with
//! `thing` for what the hand holds). It exits 1 when faults stand, 2 when it can't run.

mod seed;

use raea_app_scene::{Shot, faults, given::Given, motion};
use raea_core_args::flag;
use raea_sys_faults::notice::{FAULT, Model, labels};
use raea_sys_faults::motion::model as motion_model;
use serde_json::{Value, json};

type R<T> = Result<T, String>;

const USAGE: &str = "notice faults EDIT.tsx [--composition ID] [--frames N] [--seed N] [--json] | notice clip CLIP.json|FOLDER... [--real KEY]... [--fine KEY]... [--fine-from N] [--fine-upto N] [--real-from N] [--real-upto N] [--by NAME] [--seed N] [--json] | notice train [FOLDER]   (a composition's verdicts: raea check EDIT.tsx --only scene.faults|scene.motion --real KEY --fine KEY)";

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let got = match args.first().map(String::as_str) {
        Some("faults") => faults_seen(&args),
        Some("clip") => clips(&args),
        Some("train") => train(args.get(1).map(String::as_str)),
        _ => Err(USAGE.into()),
    };
    match got {
        Ok((text, faults)) => {
            println!("{text}");
            std::process::exit(i32::from(faults > 0));
        }
        Err(e) => {
            eprintln!("notice: {e}");
            std::process::exit(2);
        }
    }
}

/// The shot `args` name: EDIT.tsx and its --composition.
fn shot(args: &[String]) -> R<Shot> {
    let edit = args.get(1).filter(|a| a.ends_with(".tsx")).ok_or(USAGE)?;
    let tsx = dunce::canonicalize(edit).map_err(|e| format!("{edit}: {e}"))?;
    Shot::read(&tsx, &flag(args, "--composition").unwrap_or_default(), None)?.ok_or_else(|| format!("{edit} has no 3D"))
}

/// `notice faults`: the frame's findings weighed, every one shown with its key, likely fault or not, nothing kept; or
/// with --seed N, faults of known size planted and weighed (seed.rs).
fn faults_seen(args: &[String]) -> R<(String, usize)> {
    let s = shot(args)?;
    let (frame, _) = raea_app_scene::span(args)?;
    let j = faults::noticed(&s, frame)?;
    if let Some(n) = flag(args, "--seed") {
        let n = n.parse::<usize>().map_err(|_| "--seed takes how many faults to plant")?;
        return Ok((seed::run(&j.now, &j.next, &j.views, &j.found, s.w, s.h, &j.model, n), 0));
    }
    let likely = j.noticed.iter().filter(|x| x.p >= FAULT).count();
    let hidden = j.noticed.iter().filter(|x| x.seen.shown == 0).count();
    if args.iter().any(|a| a == "--json") {
        let rows: Vec<Value> = j.noticed.iter().map(|x| json!({"key": x.fault.key, "check": x.fault.check, "part": x.fault.part, "into": x.fault.into, "p": (x.p * 1e3).round() / 1e3, "fault": x.p >= FAULT,
            "seen": {"frames": x.seen.frames, "shown": x.seen.shown, "px": (x.seen.px * 10.0).round() / 10.0, "near": (x.seen.near * 1e3).round() / 1e3}, "says": x.fault.says})).collect();
        return Ok((serde_json::to_string_pretty(&json!({"frame": frame, "model": j.model.from, "labels": j.model.labels, "findings": rows, "faults": likely, "hidden": hidden})).unwrap_or_default(), likely));
    }
    let shown: Vec<_> = j.noticed.iter().filter(|x| x.seen.shown > 0 || x.p >= FAULT).collect();
    let mut out: Vec<String> = shown.iter().map(|x| format!("{:.2} {} {}  (seen on {}/{} frames, {:.1} px, {:.2} m off)  key: {}", x.p, if x.p >= FAULT { "FAULT" } else { "maybe" }, x.fault.says, x.seen.shown, x.seen.frames, x.seen.px, x.seen.near, x.fault.key)).collect();
    out.push(format!("frame {frame}: {} findings, {likely} likely faults, {} seen but likely fine, {hidden} no camera sees; weighed by {} ({} labels)", j.noticed.len(), shown.len() - likely, j.model.from, j.model.labels));
    Ok((out.join("\n"), likely))
}

/// Each clip given (a clip's JSON, or a folder of them).
fn clip_files(args: &[String]) -> Vec<String> {
    let (mut files, mut named, mut i) = (Vec::new(), Vec::new(), 1);
    // every flag but --json takes a value
    while i < args.len() {
        if args[i].starts_with("--") {
            i += if args[i] == "--json" { 1 } else { 2 };
            continue;
        }
        named.push(&args[i]);
        i += 1;
    }
    for given in named {
        match std::fs::read_dir(given) {
            Ok(dir) => {
                let mut v: Vec<String> = dir.flatten().map(|e| e.path()).filter(|p| p.extension().is_some_and(|x| x == "json")).map(|p| p.to_string_lossy().into()).collect();
                v.sort();
                files.extend(v);
            }
            Err(_) => files.push(given.clone()),
        }
    }
    files
}

fn clip_of(file: &str) -> R<raea_sys_faults::motion::Clip> {
    let v: Value = serde_json::from_str(&std::fs::read_to_string(file).map_err(|e| format!("{file}: {e}"))?).map_err(|e| format!("{file}: {e}"))?;
    raea_sys_faults::motion::clip_of(&v).map_err(|e| format!("{file}: {e}"))
}

/// `notice clip`: each clip held to the motion checks, verdicts given on its findings by key and kept; with --seed N,
/// faults of each kind planted in every clip and how many the checks catch.
fn clips(args: &[String]) -> R<(String, usize)> {
    let files = clip_files(args);
    if files.is_empty() {
        return Err("notice clip takes a clip's JSON (joints, fps, frames of root and turns), or a folder of them".into());
    }
    if let Some(n) = flag(args, "--seed") {
        return Ok((plant(&files, n.parse::<usize>().map_err(|_| "--seed takes how many faults of each kind to plant in each clip")?)?, 0));
    }
    let given = Given::of(args)?;
    let store = motion::verdicts_path();
    let mut verdicts = raea_sys_faults::motion::verdicts::Verdicts::load(&store);
    let (cpath, epath) = motion_model::paths(&store);
    let model = motion_model::Model::load(&cpath);
    let (mut text, mut out, mut examples, mut faults, mut kept, mut held) = (String::new(), Vec::new(), Vec::new(), 0, 0usize, 0usize);
    for file in &files {
        let clip = clip_of(file)?;
        let all = raea_sys_faults::motion::check(&clip);
        if let Some((k, _)) = given.keys.iter().find(|(k, _)| !all.iter().any(|f| raea_sys_faults::motion::verdicts::key(f) == *k)) {
            return Err(format!("{file}: no finding has the key {k} (each line ends with its key)"));
        }
        kept += motion::give(&all, &given, &mut verdicts, &mut examples).len();
        let found = motion::standing(&all, &verdicts, &model);
        held += all.len() - found.len();
        faults += found.len();
        let name = std::path::Path::new(file).file_stem().map_or(file.to_string(), |s| s.to_string_lossy().into());
        text += &format!("{name}: {} frames, {} fault{}\n", clip.poses.len(), found.len(), if found.len() == 1 { "" } else { "s" });
        for f in &found {
            text += &format!("  {:<8} {}  key: {}\n", f.check, f.says, raea_sys_faults::motion::verdicts::key(f));
        }
        out.push(json!({"clip": file, "frames": clip.poses.len(), "faults": found.iter().map(|f| f.to_json()).collect::<Vec<_>>()}));
    }
    if kept > 0 {
        std::fs::create_dir_all(store.parent().unwrap_or(std::path::Path::new("."))).map_err(|e| format!("{}: {e}", store.display()))?;
        std::fs::write(&store, serde_json::to_string_pretty(&verdicts.to_json()).unwrap_or_default()).map_err(|e| format!("{}: {e}", store.display()))?;
        motion_model::append(&epath, &examples)?;
        text += &format!("{kept} verdict{} kept in {}\n", if kept == 1 { "" } else { "s" }, store.display());
    }
    if held > 0 {
        text += &format!("{held} finding{} held back by earlier verdicts (fine at that size)\n", if held == 1 { " is" } else { "s are" });
    }
    if args.iter().any(|a| a == "--json") {
        return Ok((serde_json::to_string_pretty(&json!({"clips": out, "faults": faults, "held": held})).unwrap_or_default(), faults));
    }
    Ok((text.trim_end().to_string(), faults))
}

/// Faults of each kind planted in every clip (raea_sys_faults::motion's plant), and how many `check` finds: one that is
/// new against the clip's own faults, of its kind, on its joint (any joint for a grip), over its frame.
fn plant(files: &[String], n: usize) -> R<String> {
    use raea_sys_faults::motion::plant::{KINDS, Rng, plant};
    use std::collections::BTreeMap;
    let mut tally: BTreeMap<&str, (usize, usize, Vec<f32>, Vec<f32>)> = BTreeMap::new();
    let mut text = String::new();
    for (k, file) in files.iter().enumerate() {
        let clip = clip_of(file)?;
        let own = raea_sys_faults::motion::check(&clip);
        let mut rng = Rng(0x9e37_79b9_7f4a_7c15 ^ (k as u64 + 1) * 0x1000_0001);
        for kind in KINDS {
            for _ in 0..n {
                let Some((moved, p)) = plant(&clip, kind, &mut rng) else { continue };
                let near = |f: &raea_sys_faults::motion::Fault| f.check == p.check && (p.check == "through" || p.check == "skate" || f.joint == p.joint) && f.from <= p.frame + 2 && p.frame <= f.to + 2;
                let caught = raea_sys_faults::motion::check(&moved).iter().any(|f| near(f) && !own.iter().any(|o| o.check == f.check && o.joint == f.joint && o.from <= f.to && f.from <= o.to));
                let t = tally.entry(p.check).or_default();
                t.0 += 1;
                if caught {
                    t.1 += 1;
                    t.2.push(p.size);
                } else {
                    t.3.push(p.size);
                    let name = std::path::Path::new(file).file_stem().map_or(String::new(), |s| s.to_string_lossy().into());
                    text += &format!("  missed in {name}: {}\n", p.says);
                }
            }
        }
    }
    let mut out = format!("planted in {} clips:\n", files.len());
    for (kind, (planted, caught, got, missed)) in &tally {
        let least = |v: &[f32], what: &str| if v.is_empty() { String::new() } else { format!(", smallest {what} {:.3}", raea_sys_faults::motion::bounds(v).0) };
        out += &format!("  {kind:<8} {caught}/{planted} caught{}{}\n", least(got, "caught"), least(missed, "missed"));
    }
    Ok(out + text.as_str())
}

/// `notice train [FOLDER]`: every project's verdicts under FOLDER (default: here) fitted, the viewer model kept in raea's
/// models folder for every run after, and the motion model fitted to every example kept.
fn train(root: Option<&str>) -> R<(String, usize)> {
    let root = std::path::PathBuf::from(root.unwrap_or("."));
    let files = labels::files(&root, 4);
    let ex: Vec<_> = files.iter().flat_map(|f| labels::examples(f)).collect();
    if ex.is_empty() {
        return Err(format!("no verdicts under {} (review/faults.labels.jsonl: raea check EDIT.tsx --only scene.faults --real KEY or --fine KEY, and the fixes it kept)", root.display()));
    }
    let m = Model::fit(&ex);
    let right = ex.iter().filter(|(x, t, y)| (m.score(x, t) >= FAULT) == (*y >= 0.5)).count();
    let before = ex.iter().filter(|(x, t, y)| (Model::prior().score(x, t) >= FAULT) == (*y >= 0.5)).count();
    let p = raea_sys_faults::notice::model::path();
    std::fs::create_dir_all(p.parent().unwrap_or(std::path::Path::new("."))).map_err(|e| e.to_string())?;
    std::fs::write(&p, serde_json::to_string_pretty(&m.to_json()).unwrap_or_default()).map_err(|e| format!("{}: {e}", p.display()))?;
    let real = ex.iter().filter(|e| e.2 >= 0.5).count();
    // held out: each finding (one finding weighed on two shots shares its words) fitted without, then asked
    let (held, finds) = held_out(&ex.iter().map(|e| (e.1.clone(), e.0.clone(), e.1.clone(), e.2)).collect::<Vec<_>>());
    // and a shot at a time (each project's own shot names, so a shot is a project's view): a scene it has never seen
    let by_shot: Vec<_> = files.iter().enumerate().flat_map(|(n, f)| labels::shots(f).into_iter().map(move |(s, x, t, y)| (format!("{n}/{s}"), x, t, y))).collect();
    let (unseen, names) = held_out(&by_shot);
    Ok((
        format!(
            "{} verdicts on {finds} findings from {} projects ({real} real, {} fine): the prior agreed with {before}, the fitted model with {right}, with {held} each fitted without its own finding (held out), and with {unseen} each fitted without its whole shot ({names} shots, a scene it hasn't seen); kept in {}\n{}",
            ex.len(),
            files.len(),
            ex.len() - real,
            p.display(),
            motion_fit()?
        ),
        0,
    ))
}

/// Verdicts a model gets right fitted without their own group (a finding's words, a shot): each group left out in
/// turn, fitted on the rest, then asked. With how many groups there were.
fn held_out<K: Ord>(rows: &[(K, Vec<f32>, Vec<String>, f32)]) -> (usize, usize) {
    let mut groups: Vec<&K> = rows.iter().map(|r| &r.0).collect();
    groups.sort();
    groups.dedup();
    let (mut right, n) = (0, groups.len());
    for g in groups {
        let rest: Vec<_> = rows.iter().filter(|r| &r.0 != g).map(|r| (r.1.clone(), r.2.clone(), r.3)).collect();
        let m = Model::fit(&rest);
        right += rows.iter().filter(|r| &r.0 == g && (m.score(&r.1, &r.2) >= FAULT) == (r.3 >= 0.5)).count();
    }
    (right, n)
}

/// The motion model fitted to every example kept, held out by key, written beside the verdicts.
fn motion_fit() -> R<String> {
    let (cpath, epath) = motion_model::paths(&motion::verdicts_path());
    let ex = motion_model::examples(&std::fs::read_to_string(&epath).unwrap_or_default());
    if ex.is_empty() {
        return Ok(format!("motion model: no examples yet ({})", epath.display()));
    }
    let agrees = |m: &motion_model::Model, e: &(Vec<f32>, Vec<String>, f32)| (m.score_x(&e.0, &e.1) >= motion_model::SAY) == (e.2 >= 0.5);
    let (c, first) = (motion_model::Model::fit(&ex), motion_model::Model::prior());
    let (right, prior) = (ex.iter().filter(|e| agrees(&c, e)).count(), ex.iter().filter(|e| agrees(&first, e)).count());
    let keys: std::collections::BTreeSet<&String> = ex.iter().map(|e| &e.1[2]).collect();
    let held: usize = keys.iter().map(|k| (k, motion_model::Model::fit(&ex.iter().filter(|e| &e.1[2] != *k).cloned().collect::<Vec<_>>())))
        .map(|(k, m)| ex.iter().filter(|e| &e.1[2] == *k && agrees(&m, e)).count()).sum();
    std::fs::write(&cpath, serde_json::to_string_pretty(&c.to_json()).unwrap_or_default()).map_err(|e| format!("{}: {e}", cpath.display()))?;
    let real = ex.iter().filter(|e| e.2 >= 0.5).count();
    Ok(format!("motion model: {} examples on {} keys ({real} real, {} fine): the prior agreed with {prior}, the fitted model with {right}, and with {held} each fitted without its own key (held out); kept in {}", ex.len(), keys.len(), ex.len() - real, cpath.display()))
}
