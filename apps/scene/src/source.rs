//! raea check's `scene` source (`raea check-source scene EDIT.tsx`): a composition's frames stepped once, nothing drawn,
//! and held to its rules, each a runner of its own module. contact (raea_sys_faults::contact: parts floating, sunk or
//! clipping, and models raea can't load or over their triangle budget), stage, lod and light run unless --only names
//! others; clearance needs a distance and faults and motion keep what they learn, so each runs when named. Its findings
//! are `RULE` or `RULE.KIND` (`contact.floats`), which raea check says as `scene.contact.floats`; a verdict on a
//! faults or motion finding is given by its key (given.rs). `--facts` is the frames named as facts: what each part
//! rests on, the light on the subject and the detail table, which `raea check EDIT.tsx --world` prints for a 3D
//! composition.

use std::path::{Path, PathBuf};

use raea_core_facts::{Finding, Level, finding};
use raea_core_scene::Item;
use raea_core_args::flag;
use raea_runtime_bundle::{bundle_composition, comp_opts};
use raea_runtime_export::{Frame, all_items, scene_frames, scene_frames_to};
use serde_json::{Value, json};

type R<T> = Result<T, String>;

/// The scene source's lines among raea check's sources.
pub const SOURCE_USAGE: &str = "raea check-source scene EDIT.tsx [--composition ID[,ID...]] [--only RULE,...] [--frames N|A-B] [--clearance M] [--real KEY]... [--fine KEY]... [--by NAME] [--real-from N] [--real-upto N] [--fine-from N] [--fine-upto N] [-o OUT.json]   (raea check's scene source: the composition's frames stepped once, nothing drawn, and held to its rules: contact (parts floating, sunk or clipping at the first frame, and models raea can't load or over their triangle budget), stage (3D type that can't be read, parts that snap, a camera that lurches, empty frames), lod (a part shown finer than its planned detail), light (the light's jumps and drifts across the cuts of the compositions named); and when --only names them, clearance (the camera held --clearance M off every solid part, 0.45 unless said), faults (the contact lint weighed as a viewer sees it, learning from what was fixed) and motion (the characters held to what a body does); --real KEY and --fine KEY give a verdict on a faults or motion finding by its key, kept for its model to learn from (--by NAME who looked; a motion verdict's sizes, in the finding's units, with --real-from/--real-upto/--fine-from/--fine-upto), and a key no finding has is refused; a composition with no 3D says so, its report's 3d false)
       raea check-source scene EDIT.tsx --facts [--composition ID[,ID...]] [--frames N|A-B] [--part NAME] [-o OUT.json]   (the frames named (frame 0 unless said) as facts, not findings: what each part rests on, the light on the subject (--part names it), each part's planned detail beside how large it shows; what raea check EDIT.tsx --world adds for a 3D composition; several compositions are stepped whole, for the light across their cuts)";

/// Every rule, and the ones that run unless --only names others.
const RULES: [&str; 7] = ["contact", "stage", "lod", "light", "clearance", "faults", "motion"];
const DEFAULT: [&str; 4] = ["contact", "stage", "lod", "light"];

/// One composition's frames, stepped without drawing: its file and folder, its id ("" for the file's default), each
/// frame's number and scene, each frame's parts, and the picture's size and rate.
pub struct Shot {
    pub tsx: PathBuf,
    pub dir: PathBuf,
    pub comp: String,
    pub frames: Vec<(i64, Frame)>,
    pub items: Vec<Vec<Item>>,
    pub w: u32,
    pub h: u32,
    pub fps: f64,
}

impl Shot {
    /// Composition `comp` of `tsx` stepped over every frame, or with `at`, only those frames and the ones beside them,
    /// to the frame after the last (what the contact rule alone reads, and the facts of the frames named); None when
    /// the frames stepped hold no 3D.
    pub fn read(tsx: &Path, comp: &str, at: Option<&[i64]>) -> R<Option<Shot>> {
        let dir = tsx.parent().unwrap_or(Path::new(".")).to_path_buf();
        let mut opts = comp_opts(&[tsx.display().to_string()])?;
        opts.composition = Some(comp.to_string()).filter(|c| !c.is_empty());
        let js = std::env::temp_dir().join(format!("raea-scene-{}-{comp}.js", std::process::id()));
        bundle_composition(tsx, &js, &opts, None)?;
        let got = match at {
            Some(fs) => scene_frames(&js, &dir, fs.iter().max().map_or(2, |f| f + 2), false, &fs.iter().flat_map(|&f| [f, f + 1]).collect::<Vec<_>>()),
            None => scene_frames_to(&js, &dir, 1),
        };
        let _ = std::fs::remove_file(&js);
        Ok(got?.map(|(frames, w, h, fps)| Shot { tsx: tsx.to_path_buf(), dir, comp: comp.to_string(), items: all_items(&frames), frames, w, h, fps }))
    }

    /// How it is named in a line: its id, else the composition.
    pub fn name(&self) -> &str {
        if self.comp.is_empty() { "the composition" } else { &self.comp }
    }

    /// Where frame `f` is, and the frame after it (the one before, at the end) to see what moves.
    pub fn at(&self, f: i64) -> R<(usize, usize)> {
        let k = self.frames.iter().position(|(n, _)| *n == f).ok_or_else(|| format!("{} has no frame {f} (frames 0 to {})", self.name(), self.frames.len().saturating_sub(1)))?;
        Ok((k, if k + 1 < self.frames.len() { k + 1 } else { k.saturating_sub(1) }))
    }

    /// The parts and numbers of frames `from` to `to` (to the end when None).
    pub fn range(&self, from: i64, to: Option<i64>) -> R<(Vec<Vec<Item>>, Vec<i64>)> {
        let ks: Vec<usize> = (0..self.frames.len()).filter(|&k| self.frames[k].0 >= from && to.is_none_or(|t| self.frames[k].0 <= t)).collect();
        if ks.is_empty() {
            return Err(format!("{} has no frames from {from}", self.name()));
        }
        Ok((ks.iter().map(|&k| self.items[k].clone()).collect(), ks.iter().map(|&k| self.frames[k].0).collect()))
    }
}

/// `--frames` (raea_core_args::frames) as its first frame and its last; frame 0 to the end when it names none.
pub fn span(args: &[String]) -> R<(i64, Option<i64>)> {
    let Some(ns) = raea_core_args::frames(args)? else { return Ok((0, None)) };
    let (lo, hi) = (ns.iter().copied().min().unwrap_or(0), ns.iter().copied().max().unwrap_or(0));
    Ok((lo, (ns.len() > 1).then_some(hi)))
}

/// A rule's finding as the source says it: `RULE`, or `RULE.KIND` where the runner named its own kind, on the file.
fn ruled(rule: &str, mut f: Finding, tsx: &Path) -> Finding {
    if f.source != rule {
        f.source = format!("{rule}.{}", f.source);
    }
    f.r#where.file = Some(tsx.display().to_string());
    f
}

/// The contact rule on frame `frame`: the lint's faults and the models raea can't load or that are over budget.
fn contact(s: &Shot, frame: i64) -> R<(Vec<Finding>, Vec<Value>)> {
    let (k, other) = s.at(frame)?;
    let (mut found, _) = raea_sys_faults::contact::lint(&s.items[k], &s.items[other]);
    found.extend(raea_sys_faults::contact::assets(&s.items[k]).0);
    Ok((raea_sys_faults::contact::lint_findings(&found, frame, "raea check"), found))
}

/// `raea check-source scene EDIT.tsx ...`: its lines, its report (`3d`, the file, its findings, or with --facts its
/// facts) and whether an error is among them.
pub fn source(args: &[String]) -> R<(Vec<String>, Value, bool)> {
    let edit = args.iter().find(|a| a.ends_with(".tsx")).ok_or("raea check-source scene: which EDIT.tsx?")?;
    let tsx = dunce::canonicalize(edit).map_err(|e| format!("{edit}: {e}"))?;
    let rules: Vec<&str> = match flag(args, "--only") {
        Some(o) => o.split(',').map(|r| RULES.iter().copied().find(|x| *x == r).ok_or_else(|| format!("--only {r}: the scene source has no rule {r} (its rules: {})", RULES.join(", ")))).collect::<R<_>>()?,
        None => DEFAULT.iter().copied().chain(flag(args, "--clearance").map(|_| "clearance")).collect(),
    };
    let (from, to) = span(args)?;
    let given = crate::given::Given::of(args)?;
    if !given.keys.is_empty() && !rules.iter().any(|r| matches!(*r, "faults" | "motion")) {
        return Err("--real and --fine give a verdict on a scene.faults or scene.motion finding: name its rule (raea check EDIT.tsx --only scene.faults or scene.motion)".into());
    }
    let mut shots = Vec::new();
    // each composition named, in order (the light's cuts are between them), else the file's default
    let named = flag(args, "--composition").unwrap_or_default();
    // the contact rule alone reads its frame and the next, so only those are stepped (a frame-0 still of 10 000 cubes
    // took 69 s stepped over all 121 frames and 12 s over two: raea_runtime_export's scene_frames); the facts of one
    // composition are of the frames named, as --world's are, so a 2D composition says so after a frame or two
    let facts_asked = args.iter().any(|a| a == "--facts");
    let at: Option<Vec<i64>> = match (facts_asked, rules == ["contact"]) {
        (true, _) if !named.contains(',') => Some(raea_core_args::frames(args)?.unwrap_or_else(|| vec![0])),
        (false, true) => Some(vec![from]),
        _ => None,
    };
    for c in named.split(',') {
        match Shot::read(&tsx, c, at.as_deref())? {
            Some(s) => shots.push(s),
            None => return Ok((vec![format!("{} has no 3D{}: nothing for the scene source", tsx.display(), if at.is_some() { " in the frames stepped" } else { "" })], json!({"3d": false, "files": [tsx], "findings": []}), false)),
        }
    }
    if facts_asked {
        return facts(&shots, from, to, flag(args, "--part").as_deref());
    }
    let (mut found, mut used, mut keep) = (Vec::new(), Vec::new(), crate::given::Keep::default());
    for s in &shots {
        for &r in &rules {
            let fs = match r {
                "contact" => contact(s, from)?.0,
                "stage" => crate::stage::findings(s, from, to)?,
                "lod" => crate::lod::findings(s, from, to)?.0,
                "clearance" => {
                    let v = flag(args, "--clearance").unwrap_or_else(|| "0.45".into());
                    let min = v.parse::<f32>().ok().filter(|m| *m >= 0.0).ok_or_else(|| format!("--clearance takes metres (0.45 for a carried camera), got {v:?}"))?;
                    let (items, nums) = s.range(from, to)?;
                    crate::clearance::clearance(&items, &nums, s.w, s.h, s.fps, min, "raea check")
                }
                "faults" | "motion" => {
                    let (fs, keys) = if r == "faults" { crate::faults::findings(s, from, &given, &mut keep)? } else { crate::motion::findings(s, &given, &mut keep)? };
                    used.extend(keys);
                    fs
                }
                // across the shots, below
                _ => Vec::new(),
            };
            found.extend(fs.into_iter().map(|f| ruled(r, f, &tsx)));
        }
    }
    if rules.contains(&"light") {
        found.extend(crate::light::findings(&shots)?.into_iter().map(|f| ruled("light", f, &tsx)));
    }
    // every verdict's key found, or the run refused with nothing kept
    keep.write(&given, &used)?;
    let found = finding::ranked(found);
    let lines = found.iter().map(Finding::line).chain([format!("raea check-source scene {}: {}", tsx.display(), finding::count(&found))]).collect();
    let bad = found.iter().any(|f| f.severity == Level::Error);
    Ok((lines, json!({"3d": true, "files": [tsx], "rules": rules, "findings": found}), bad))
}

/// The frames as facts: each shot's parts and what each rests on at the first frame, the light on its subject, and
/// the detail table over the frames named; its lines and its report's facts.
fn facts(shots: &[Shot], from: i64, to: Option<i64>, part: Option<&str>) -> R<(Vec<String>, Value, bool)> {
    let (mut lines, mut each) = (Vec::new(), Vec::new());
    for s in shots {
        let (_, rests) = contact(s, from)?;
        let (_, table, lod) = crate::lod::findings(s, from, to)?;
        lines.push(format!("{} at frame {from}: what each part rests on", s.name()));
        lines.extend(rests.iter().map(|v| format!("  {:<8} {}", v["level"].as_str().unwrap_or(""), v["says"].as_str().unwrap_or(""))));
        lines.push(format!("{}: each part's planned detail beside how large it shows", s.name()));
        lines.extend(table.into_iter().map(|l| format!("  {l}")));
        each.push(json!({"composition": s.comp, "frame": from, "rests": rests, "lod": lod}));
    }
    // a scene with nothing for the meter to read (no light, no subject) is said, as a fact
    let light = match crate::light::facts(shots, from, part) {
        Ok((text, v)) => {
            lines.extend(text.lines().map(|l| format!("light: {l}")));
            v
        }
        Err(e) => {
            lines.push(format!("light: {e}"));
            json!({"error": e})
        }
    };
    Ok((lines, json!({"3d": true, "files": [shots[0].tsx.clone()], "facts": {"shots": each, "light": light}}), false))
}
