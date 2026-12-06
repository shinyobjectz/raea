//! `raea neural score CUT.mp4 --aov DIR`: how faithfully a generated cut keeps the scene it was made from, measured
//! against the scene's own passes (`render --aov`: the id pass and its ids.json, motion, depth), shot by shot
//! (docs/video-model-research.md, the scorer):
//! - people: everyone the id pass shows big enough is found in the cut (RT-DETRv2's person boxes, matched by overlap);
//!   a person missing from most of a shot's sampled frames is *missed*; a person box where the scene has nobody is
//!   *hallucinated*, and one of those that looks like the followed person (`--person`) is a *duplicate* of them.
//!   "Looks like" is DINOv2 likeness to the cut's own followed person (the mean of the boxes found at their place
//!   across the whole cut), over a bar the cut sets itself: at least their own median likeness and over 95% of the
//!   matched crowd's (`--same` fixes it instead). Whole-box DINOv2 tells people apart only roughly: a character sheet
//!   as the reference scored the right person 0.3-0.46 and club strangers up to 0.59, and among identical mannequins
//!   it can't tell at all, so a stranger standing in the followed person's place is caught by position alone;
//! - identity: the followed person's look across shots (DINOv2 on their own pixels, a mean a shot; the spread is the
//!   mean cosine distance between shots);
//! - texture swim: each pixel against where the motion vectors say it was a frame ago, on the same mesh (the scene's
//!   own picture scored the same way is the floor: its lights move too);
//! - structure: Depth Anything V2's disparity on the cut fitted to the scene's depth, AbsRel.
//! The cut's frame i is the scene's frame START + i (by time, when their rates differ); a frame of another size is scaled
//! to the scene's. The three models (all Apache-2.0) are fetched once into raea's model cache.

mod people;
mod surface;

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use raea_runtime_bundle::{R, flag};
use raea_sys_ml::models::{Spec, ensure};
use raea_sys_ml::{Model, Options};
use serde_json::{Value, json};

use people::{Bx, Shown};

pub const USAGE: &str = "raea neural score CUT.mp4 --aov DIR [--person NAME] [--start F] [--every N] [--same X] [--sheet DIR] [-o REPORT.json]";

const DET: Spec = Spec { name: "rtdetr-v2-r18", files: &[("onnx-community/rtdetr_v2_r18vd-ONNX", "onnx/model.onnx", "model.onnx")] };
const DINO: Spec = Spec { name: "dinov2-small", files: &[("onnx-community/dinov2-small", "onnx/model.onnx", "model.onnx")] };
const DEPTH: Spec = Spec { name: "depth-anything-v2-small", files: &[("onnx-community/depth-anything-v2-small", "onnx/model.onnx", "model.onnx")] };

/// a person counts as shown (and so can be missed) when this much of the frame is theirs and they stand this tall in it:
/// smaller, the person detector misses them in the scene's own plate as often as in any cut (a wide shot's far crowd)
const BIG_PX: f32 = 0.01;
const BIG_H: f32 = 0.25;
/// the followed person's look is read only where they fill this much of the frame
const FACE_PX: f32 = 0.02;
/// a shown person is missed in a shot when found in under half of the sampled frames that show them (and at least two do)
const FOUND: f32 = 0.5;
/// a shot has a duplicate when this many sampled frames show a second copy
const DUP_FRAMES: usize = 2;

/// An RGB8 picture.
pub struct Rgb {
    pub w: usize,
    pub h: usize,
    pub px: Vec<u8>,
}

impl Rgb {
    fn from_rgba(w: usize, h: usize, rgba: &[u8]) -> Rgb {
        Rgb { w, h, px: rgba.chunks_exact(4).flat_map(|p| [p[0], p[1], p[2]]).collect() }
    }
    fn load(p: &Path) -> R<Rgb> {
        let i = image::open(p).map_err(|e| format!("{}: {e}", p.display()))?.to_rgb8();
        Ok(Rgb { w: i.width() as usize, h: i.height() as usize, px: i.into_raw() })
    }
    pub fn resized(&self, w: usize, h: usize) -> Rgb {
        if (w, h) == (self.w, self.h) {
            return Rgb { w, h, px: self.px.clone() };
        }
        let img = image::RgbImage::from_raw(self.w as u32, self.h as u32, self.px.clone()).expect("an RGB8 buffer of its size");
        Rgb { w, h, px: image::imageops::resize(&img, w as u32, h as u32, image::imageops::FilterType::Triangle).into_raw() }
    }
    /// The colour at (x, y) in pixel centres' coordinates (0 is the first pixel's centre), 0..255 a channel.
    pub fn bilinear(&self, x: f32, y: f32) -> [f32; 3] {
        let (x, y) = (x.clamp(0.0, (self.w - 1) as f32), y.clamp(0.0, (self.h - 1) as f32));
        let (x0, y0) = (x as usize, y as usize);
        let (x1, y1) = ((x0 + 1).min(self.w - 1), (y0 + 1).min(self.h - 1));
        let (fx, fy) = (x - x0 as f32, y - y0 as f32);
        let at = |x: usize, y: usize, c: usize| self.px[(y * self.w + x) * 3 + c] as f32;
        std::array::from_fn(|c| (at(x0, y0, c) * (1.0 - fx) + at(x1, y0, c) * fx) * (1.0 - fy) + (at(x0, y1, c) * (1.0 - fx) + at(x1, y1, c) * fx) * fy)
    }
}

/// The id pass's frame as ids (low byte in red).
fn ids_of(p: &Path, w: usize, h: usize) -> R<Vec<u32>> {
    let i = image::open(p).map_err(|e| format!("{}: {e}", p.display()))?.to_rgb8();
    if (i.width() as usize, i.height() as usize) != (w, h) {
        return Err(format!("{}: {}x{}, not the render's {w}x{h}", p.display(), i.width(), i.height()));
    }
    Ok(i.pixels().map(|p| p[0] as u32 | (p[1] as u32) << 8 | (p[2] as u32) << 16).collect())
}

fn model(spec: &Spec) -> R<Arc<Model>> {
    let dir = ensure(spec, &mut |f, n| {
        if n == 0 {
            eprintln!("raea neural score: fetching {} ({f})", spec.name);
        }
    })
    .map_err(|e| format!("{}: {e}", spec.name))?;
    raea_sys_ml::load(&dir.join("model.onnx"), &Options::default()).map_err(|e| format!("{}: {e}", spec.name))
}

/// The render's frame rate, from the `*.render.json` raea render leaves beside its frames (24 without one).
fn fps_of(dir: &Path) -> f64 {
    std::fs::read_dir(dir).into_iter().flatten().flatten().map(|e| e.path()).filter(|p| p.to_string_lossy().ends_with(".render.json")).find_map(|p| serde_json::from_str::<Value>(&std::fs::read_to_string(p).ok()?).ok()?["fps"].as_f64()).unwrap_or(24.0)
}

/// Where each shot starts, from DIR/cameras.json when the scene wrote one (`{"frames": [{"frame", "shot"}, ...]}`, a
/// shot's name on each frame): the staging's own cuts. Without it the cuts are guessed from motion and depth, which
/// takes a fast orbit for a run of cuts.
fn shot_starts(dir: &Path) -> Option<Vec<usize>> {
    let v: Value = serde_json::from_str(&std::fs::read_to_string(dir.join("cameras.json")).ok()?).ok()?;
    let frames = v["frames"].as_array()?;
    let mut starts = Vec::new();
    let mut last: Option<&str> = None;
    for f in frames {
        let (k, shot) = (f["frame"].as_u64()? as usize, f["shot"].as_str()?);
        if last != Some(shot) {
            starts.push(k);
            last = Some(shot);
        }
    }
    (!starts.is_empty()).then_some(starts)
}

/// One sampled frame's person boxes, judged once the whole cut has shown what the followed person looks like.
struct Seen {
    frame: usize,
    /// which of `boxes` was found at the followed person's place, and whether they were big enough to count there
    followed: Option<(usize, bool)>,
    /// every person box big enough to count: its look (DINOv2), and whether it stands where nobody in the scene does
    boxes: Vec<(Vec<f32>, bool)>,
}

#[derive(Default)]
struct Shot {
    from: usize,
    to: usize,
    swim: (f64, u64),
    floor: (f64, u64),
    depth: Vec<f64>,
    sampled: usize,
    /// each person: sampled frames showing them big, and those where they were found
    found: HashMap<usize, (usize, usize)>,
    seen: Vec<Seen>,
    /// the followed person's look on their own pixels, a frame
    looks: Vec<Vec<f32>>,
}

pub fn score(args: &[String]) -> R<String> {
    let cut = args.get(1).filter(|a| !a.starts_with('-')).map(PathBuf::from).ok_or(format!("usage: {USAGE}"))?;
    let dir = PathBuf::from(flag(args, "--aov").ok_or(format!("usage: {USAGE}"))?);
    let followed = flag(args, "--person").unwrap_or_else(|| "mara".into());
    let start: usize = flag(args, "--start").map(|v| v.parse().map_err(|_| "--start takes a frame number")).transpose()?.unwrap_or(0);
    let every: usize = flag(args, "--every").map(|v| v.parse().map_err(|_| "--every takes a whole number")).transpose()?.unwrap_or(4).max(1);
    let same: Option<f32> = flag(args, "--same").map(|v| v.parse().map_err(|_| "--same takes 0..1")).transpose()?;
    let sheet = flag(args, "--sheet").map(PathBuf::from);
    let list = super::frames(&dir)?;
    let (w, h) = image::image_dimensions(&list[0].0).map_err(|e| format!("{}: {e}", list[0].0.display()))?;
    let (w, h) = (w as usize, h as usize);
    let ids_json = dir.join("ids.json");
    let cast = people::cast(&ids_json).map_err(|e| format!("{e} (render with --aov: the id pass writes it)"))?;
    let follow = cast.names.iter().position(|n| *n == followed);
    let starts = match shot_starts(&dir) {
        Some(s) => s,
        None => super::cuts(&list, w, h)?,
    };
    let aov_fps = fps_of(&dir);
    let mut dec = open(&cut)?;
    let info = dec.info().clone();
    let last = list.len().min(start + ((info.duration * aov_fps).round() as usize).max(info.frames));
    if start >= last {
        return Err(format!("{}: no frames from {start} (the render has {})", cut.display(), list.len()));
    }
    let (det, dino, da) = (model(&DET)?, model(&DINO)?, model(&DEPTH)?);
    if let Some(s) = &sheet {
        std::fs::create_dir_all(s).map_err(|e| format!("{}: {e}", s.display()))?;
    }
    let mut shots: Vec<Shot> = Vec::new();
    let mut prev: Option<(Rgb, Rgb, Vec<u32>)> = None;
    for k in start..last {
        let new_shot = k == start || starts.contains(&k);
        if new_shot {
            if let Some(s) = shots.last_mut() {
                s.to = k;
            }
            shots.push(Shot { from: k, ..Default::default() });
            prev = None;
        }
        let shot = shots.last_mut().unwrap();
        let f = dec.frame_at((k - start) as f64 / aov_fps + 1e-4)?;
        let f = Rgb::from_rgba(f.width as usize, f.height as usize, &f.rgba).resized(w, h);
        let id = ids_of(&dir.join("id").join(list[k].0.file_name().unwrap()), w, h)?;
        let plate = Rgb::load(&list[k].0)?;
        if let Some((pf, pp, pid)) = &prev {
            let mv = super::f32s(&list[k].1)?;
            if mv.len() == w * h * 2 {
                let (s, n) = surface::swim(&f, pf, &mv, &id, pid);
                shot.swim = (shot.swim.0 + s, shot.swim.1 + n);
                let (s, n) = surface::swim(&plate, pp, &mv, &id, pid);
                shot.floor = (shot.floor.0 + s, shot.floor.1 + n);
            }
        }
        if (k - shot.from) % every == 0 {
            shot.sampled += 1;
            if (k - shot.from) % (every * 2) == 0 {
                if let Some(r) = surface::structure(&da, &f, &super::f32s(&list[k].2)?)? {
                    shot.depth.push(r);
                }
            }
            let shown = people::shown(&cast, &id, w);
            let dets = people::detect(&det, &f, 0.5)?;
            let pairs = people::pair(&shown, &dets, 0.3);
            let big = |s: &Shown| s.px as f32 >= BIG_PX * (w * h) as f32 && s.b.h() >= BIG_H * h as f32;
            for (i, s) in shown.iter().enumerate() {
                if big(s) {
                    let e = shot.found.entry(s.who).or_default();
                    e.0 += 1;
                    e.1 += pairs.iter().any(|p| p.0 == i) as usize;
                }
            }
            let counted: Vec<usize> = (0..dets.len()).filter(|j| dets[*j].0.h() >= BIG_H * h as f32 || pairs.iter().any(|p| p.1 == *j)).collect();
            let extras: Vec<Bx> = counted.iter().filter(|j| !pairs.iter().any(|p| p.1 == **j)).map(|j| dets[*j].0).collect();
            let followed_at = follow.and_then(|fw| pairs.iter().find(|p| shown[p.0].who == fw)).map(|p| p.1);
            let looks = people::embed(&dino, &f, &counted.iter().map(|j| (dets[*j].0, None)).collect::<Vec<_>>())?;
            let fl = followed_at.and_then(|j| counted.iter().position(|c| *c == j)).map(|i| (i, follow.is_some_and(|fw| shown.iter().any(|s| s.who == fw && big(s)))));
            let boxes: Vec<(Vec<f32>, bool)> = counted.iter().zip(looks).map(|(j, l)| (l, !pairs.iter().any(|p| p.1 == *j))).collect();
            // the followed person's own pixels (grown a few pixels: the cut's edges wander) for their look
            if let Some(s) = follow.and_then(|fw| shown.iter().find(|s| s.who == fw)) {
                if s.px as f32 >= FACE_PX * (w * h) as f32 {
                    let mask = grow(&id.iter().map(|v| cast.of.get(v) == Some(&s.who)).collect::<Vec<_>>(), w, h, 6);
                    shot.looks.extend(people::embed(&dino, &f, &[(s.b, Some(&mask))])?);
                }
            }
            if let Some(dir) = &sheet {
                if (k - start) % 24 == 0 {
                    draw(&f, &shown, &dets, &pairs, &extras, big, &dir.join(format!("frame-{k:05}.png")))?;
                }
            }
            shot.seen.push(Seen { frame: k, followed: fl, boxes });
        }
        prev = Some((f, plate, id));
    }
    if let Some(s) = shots.last_mut() {
        s.to = last;
    }
    Ok(report(&cut, &cast, follow, same, &shots, args))
}

fn open(p: &Path) -> R<Box<dyn raea_io_media::VideoDecoder>> {
    let mut why = Vec::new();
    for b in raea_io_media::preferred() {
        match b.open_video(p) {
            Ok(d) => return Ok(d),
            Err(e) => why.push(format!("{}: {e}", b.name())),
        }
    }
    Err(format!("{}: no backend reads it ({})", p.display(), why.join("; ")))
}

/// The mask grown by `r` pixels (a square).
fn grow(m: &[bool], w: usize, h: usize, r: usize) -> Vec<bool> {
    let mut row = vec![false; m.len()];
    for y in 0..h {
        for x in 0..w {
            row[y * w + x] = (x.saturating_sub(r)..(x + r + 1).min(w)).any(|xx| m[y * w + xx]);
        }
    }
    let mut out = vec![false; m.len()];
    for y in 0..h {
        for x in 0..w {
            out[y * w + x] = (y.saturating_sub(r)..(y + r + 1).min(h)).any(|yy| row[yy * w + x]);
        }
    }
    out
}

/// A sampled frame with its boxes, to check the scorer by eye: green a shown person found, red one missed, white a box
/// found for them, orange a person the scene doesn't have.
fn draw(f: &Rgb, shown: &[Shown], dets: &[(Bx, f32)], pairs: &[(usize, usize)], extras: &[Bx], big: impl Fn(&Shown) -> bool, out: &Path) -> R<()> {
    let mut img = image::RgbImage::from_raw(f.w as u32, f.h as u32, f.px.clone()).unwrap();
    let mut rect = |b: &Bx, c: [u8; 3]| {
        let (x0, y0) = (b.x0.max(0.0) as u32, b.y0.max(0.0) as u32);
        let (x1, y1) = ((b.x1 as u32).min(f.w as u32 - 1), (b.y1 as u32).min(f.h as u32 - 1));
        for t in 0..2 {
            for x in x0..=x1 {
                for y in [y0.saturating_add(t).min(y1), y1.saturating_sub(t).max(y0)] {
                    img.put_pixel(x, y, image::Rgb(c));
                }
            }
            for y in y0..=y1 {
                for x in [x0.saturating_add(t).min(x1), x1.saturating_sub(t).max(x0)] {
                    img.put_pixel(x, y, image::Rgb(c));
                }
            }
        }
    };
    for (i, s) in shown.iter().enumerate() {
        if big(s) {
            rect(&s.b, if pairs.iter().any(|p| p.0 == i) { [40, 220, 90] } else { [235, 40, 40] });
        }
    }
    for p in pairs {
        rect(&dets[p.1].0, [255, 255, 255]);
    }
    for b in extras {
        rect(b, [255, 150, 0]);
    }
    img.save(out).map_err(|e| format!("{}: {e}", out.display()))
}

fn report(cut: &Path, cast: &people::Cast, follow: Option<usize>, same: Option<f32>, shots: &[Shot], args: &[String]) -> String {
    let mut per = Vec::new();
    let (mut missed_all, mut dup_shots, mut extra_sum, mut sampled_all) = (0usize, 0usize, 0usize, 0usize);
    let (mut swim, mut floor) = ((0f64, 0u64), (0f64, 0u64));
    let mut depth = Vec::new();
    let mut means = Vec::new();
    // the followed person as this cut shows them: the mean look of every box found at their place
    let reference = people::mean(&shots.iter().flat_map(|s| s.seen.iter().filter_map(|x| x.followed.map(|f| x.boxes[f.0].0.clone()))).collect::<Vec<_>>());
    // the bar a box clears to look like them: their own median likeness, and over 95% of the boxes matched to others
    let bar = same.unwrap_or_else(|| {
        let Some(r) = &reference else { return f32::MAX };
        let mut own: Vec<f32> = shots.iter().flat_map(|s| s.seen.iter().filter_map(|x| x.followed.map(|f| people::cos(&x.boxes[f.0].0, r)))).collect();
        let mut crowd: Vec<f32> = shots.iter().flat_map(|s| s.seen.iter().flat_map(|x| x.boxes.iter().enumerate().filter(|(i, b)| !b.1 && x.followed.is_none_or(|f| f.0 != *i)).map(|(_, b)| people::cos(&b.0, r)))).collect();
        own.sort_by(f32::total_cmp);
        crowd.sort_by(f32::total_cmp);
        let median = own.get(own.len() / 2).copied().unwrap_or(f32::MAX);
        let p95 = crowd.get(crowd.len() * 95 / 100).copied().unwrap_or(f32::MIN);
        median.max(p95 + 1e-4)
    });
    for (n, s) in shots.iter().enumerate() {
        // a box where the scene has nobody that looks like the followed person is a copy of them
        let (mut dup_frames, mut extras, mut at_place, mut others) = (Vec::new(), 0usize, Vec::new(), Vec::new());
        for x in &s.seen {
            let likes: Vec<f32> = x.boxes.iter().map(|b| reference.as_ref().map_or(0.0, |r| people::cos(&b.0, r))).collect();
            if reference.is_some() && x.boxes.iter().zip(&likes).any(|(b, l)| b.1 && *l >= bar) {
                dup_frames.push(x.frame);
            }
            extras += x.boxes.iter().zip(&likes).filter(|(b, l)| b.1 && !(reference.is_some() && **l >= bar)).count();
            if let Some((i, _)) = x.followed {
                at_place.push(likes[i]);
            }
            others.extend(likes.iter().enumerate().filter(|(i, _)| x.followed.is_none_or(|f| f.0 != *i)).map(|(_, l)| *l));
        }
        let missed: Vec<&str> = s.found.iter().filter(|(_, (shown, found))| *shown >= 2 && (*found as f32) < FOUND * *shown as f32).map(|(w, _)| cast.names[*w].as_str()).collect();
        others.sort_by(|a, b| b.total_cmp(a));
        others.truncate(12);
        let r3 = |v: &[f32]| v.iter().map(|x| (x * 1000.0).round() / 1000.0).collect::<Vec<_>>();
        let dup = dup_frames.len() >= DUP_FRAMES;
        missed_all += missed.len();
        dup_shots += dup as usize;
        extra_sum += extras;
        sampled_all += s.sampled;
        swim = (swim.0 + s.swim.0, swim.1 + s.swim.1);
        floor = (floor.0 + s.floor.0, floor.1 + s.floor.1);
        depth.extend(&s.depth);
        let m = people::mean(&s.looks);
        let within = m.as_ref().map(|m| s.looks.iter().map(|l| 1.0 - people::cos(l, m)).sum::<f32>() / s.looks.len() as f32);
        if let Some(m) = m {
            means.push(m);
        }
        let mut missed = missed;
        missed.sort();
        per.push(json!({
            "shot": n + 1, "frames": [s.from, s.to], "sampled": s.sampled,
            "missed": missed, "duplicated": dup, "duplicate_frames": dup_frames,
            "hallucinated_per_frame": round(extras as f64 / s.sampled.max(1) as f64),
            "followed_likeness": r3(&at_place), "others_likeness_top": r3(&others),
            "followed_looks": s.looks.len(), "followed_spread_within": within.map(|v| round(v as f64)),
            "swim": round(s.swim.0 / s.swim.1.max(1) as f64), "swim_floor": round(s.floor.0 / s.floor.1.max(1) as f64),
            "depth_absrel": if s.depth.is_empty() { Value::Null } else { json!(round(s.depth.iter().sum::<f64>() / s.depth.len() as f64)) },
        }));
    }
    let mut pairs = Vec::new();
    for i in 0..means.len() {
        for j in i + 1..means.len() {
            pairs.push(1.0 - people::cos(&means[i], &means[j]));
        }
    }
    let spread = (!pairs.is_empty()).then(|| round(pairs.iter().sum::<f32>() as f64 / pairs.len() as f64));
    let total = json!({
        "missed_people": missed_all, "shots_with_duplicate": dup_shots,
        "hallucinated_per_frame": round(extra_sum as f64 / sampled_all.max(1) as f64),
        "identity_spread": spread, "followed": follow.map(|f| cast.names[f].clone()),
        "swim": round(swim.0 / swim.1.max(1) as f64), "swim_floor": round(floor.0 / floor.1.max(1) as f64),
        "depth_absrel": round(depth.iter().sum::<f64>() / depth.len().max(1) as f64),
    });
    let out = json!({ "cut": cut, "total": total, "shots": per, "likeness_bar": if bar == f32::MAX { Value::Null } else { json!(round(bar as f64)) } });
    let text = serde_json::to_string_pretty(&out).unwrap_or_default();
    if let Some(o) = flag(args, "-o") {
        if let Err(e) = std::fs::write(&o, &text) {
            eprintln!("raea neural score: {o}: {e}");
        }
    }
    text
}

fn round(v: f64) -> f64 {
    (v * 10000.0).round() / 10000.0
}
