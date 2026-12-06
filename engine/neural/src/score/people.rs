//! The people in a frame: who the scene says is there (the id pass, each person's pixels and box), who the cut shows
//! (RT-DETRv2's person boxes), matched by overlap; and what each looks like (DINOv2's class token on a crop), for the
//! one person whose identity is followed across shots and for telling a second copy of them from a stranger.

use std::collections::{BTreeMap, HashMap};
use std::path::Path;
use std::sync::Arc;

use raea_runtime_bundle::R;
use raea_sys_ml::{Model, Tensor};
use serde_json::Value;

use super::Rgb;

/// A box in frame pixels.
#[derive(Clone, Copy, Debug, Default)]
pub struct Bx {
    pub x0: f32,
    pub y0: f32,
    pub x1: f32,
    pub y1: f32,
}

impl Bx {
    pub fn h(&self) -> f32 {
        self.y1 - self.y0
    }
    fn area(&self) -> f32 {
        (self.x1 - self.x0).max(0.0) * (self.y1 - self.y0).max(0.0)
    }
    /// how much of this box lies inside `o`
    pub fn inside(&self, o: &Bx) -> f32 {
        let i = Bx { x0: self.x0.max(o.x0), y0: self.y0.max(o.y0), x1: self.x1.min(o.x1), y1: self.y1.min(o.y1) };
        if i.x1 > i.x0 && i.y1 > i.y0 { i.area() / self.area().max(1e-6) } else { 0.0 }
    }
    pub fn iou(&self, o: &Bx) -> f32 {
        let i = Bx { x0: self.x0.max(o.x0), y0: self.y0.max(o.y0), x1: self.x1.min(o.x1), y1: self.y1.min(o.y1) };
        let i = if i.x1 > i.x0 && i.y1 > i.y0 { i.area() } else { 0.0 };
        i / (self.area() + o.area() - i).max(1e-6)
    }
}

/// Each id's person (an index into `names`), for the rows whose name starts `P-` where a `P-body` row exists: a
/// character's body, clothes, hair and joint markers all name their person first.
pub struct Cast {
    pub names: Vec<String>,
    pub of: HashMap<u32, usize>,
}

pub fn cast(ids: &Path) -> R<Cast> {
    let v: Value = serde_json::from_str(&std::fs::read_to_string(ids).map_err(|e| format!("{}: {e}", ids.display()))?).map_err(|e| format!("{}: {e}", ids.display()))?;
    let rows: BTreeMap<u32, String> = v["ids"].as_object().ok_or(format!("{}: no \"ids\"", ids.display()))?.iter().filter_map(|(k, r)| Some((k.parse().ok()?, r["row"].as_str()?.to_string()))).collect();
    let mut names: Vec<String> = rows.values().filter_map(|r| r.strip_suffix("-body")).map(String::from).collect();
    names.sort();
    names.dedup();
    let at: HashMap<&str, usize> = names.iter().enumerate().map(|(i, n)| (n.as_str(), i)).collect();
    let of = rows.iter().filter_map(|(id, r)| Some((*id, *at.get(r.split('-').next()?)?))).collect();
    Ok(Cast { names, of })
}

/// One person the scene shows in a frame: their visible pixels' count and box.
#[derive(Clone, Debug)]
pub struct Shown {
    pub who: usize,
    pub px: usize,
    pub b: Bx,
}

/// Each person with pixels in the frame, from its id pass (an id a pixel: low byte in red).
pub fn shown(cast: &Cast, id: &[u32], w: usize) -> Vec<Shown> {
    let mut by: HashMap<usize, Shown> = HashMap::new();
    for (i, v) in id.iter().enumerate() {
        let Some(&who) = cast.of.get(v) else { continue };
        let (x, y) = ((i % w) as f32, (i / w) as f32);
        let s = by.entry(who).or_insert(Shown { who, px: 0, b: Bx { x0: x, y0: y, x1: x + 1.0, y1: y + 1.0 } });
        s.px += 1;
        s.b = Bx { x0: s.b.x0.min(x), y0: s.b.y0.min(y), x1: s.b.x1.max(x + 1.0), y1: s.b.y1.max(y + 1.0) };
    }
    let mut v: Vec<Shown> = by.into_values().collect();
    v.sort_by_key(|s| s.who);
    v
}

const SIDE: usize = 640;

/// The cut's people: RT-DETRv2 (COCO, class 0 is a person) on the frame stretched to 640 a side, its sigmoid scores
/// at or over `min`.
pub fn detect(det: &Model, f: &Rgb, min: f32) -> R<Vec<(Bx, f32)>> {
    let s = f.resized(SIDE, SIDE);
    let n = SIDE * SIDE;
    let mut x = vec![0f32; 3 * n];
    for i in 0..n {
        for c in 0..3 {
            x[c * n + i] = s.px[i * 3 + c] as f32 / 255.0;
        }
    }
    let out = det.run(&[("pixel_values".into(), Tensor::f32(vec![1, 3, SIDE as i64, SIDE as i64], &x))], None).map_err(|e| e.to_string())?;
    let get = |name: &str| out.iter().find(|(k, _)| k == name).and_then(|(_, t)| t.as_f32()).ok_or(format!("the detector gave no {name}"));
    let (logits, boxes) = (get("logits")?, get("pred_boxes")?);
    let classes = logits.len() / (boxes.len() / 4);
    let (fw, fh) = (f.w as f32, f.h as f32);
    let mut v = Vec::new();
    for q in 0..boxes.len() / 4 {
        let p = 1.0 / (1.0 + (-logits[q * classes]).exp());
        if p < min {
            continue;
        }
        let (cx, cy, bw, bh) = (boxes[q * 4], boxes[q * 4 + 1], boxes[q * 4 + 2], boxes[q * 4 + 3]);
        v.push((Bx { x0: (cx - bw / 2.0) * fw, y0: (cy - bh / 2.0) * fh, x1: (cx + bw / 2.0) * fw, y1: (cy + bh / 2.0) * fh }, p));
    }
    Ok(v)
}

/// Greedy matching by box overlap: IoU at least `min`, or half that when the shown box (only the person's visible
/// pixels: someone half behind another is a short box) lies mostly inside the detection. Each pair (shown, detection).
pub fn pair(shown: &[Shown], dets: &[(Bx, f32)], min: f32) -> Vec<(usize, usize)> {
    let mut all: Vec<(f32, usize, usize)> = Vec::new();
    for (i, s) in shown.iter().enumerate() {
        for (j, d) in dets.iter().enumerate() {
            let o = s.b.iou(&d.0);
            if o >= min || (o >= min / 2.0 && s.b.inside(&d.0) >= 0.7) {
                all.push((o, i, j));
            }
        }
    }
    all.sort_by(|a, b| b.0.total_cmp(&a.0));
    let (mut si, mut dj) = (vec![false; shown.len()], vec![false; dets.len()]);
    let mut out = Vec::new();
    for (_, i, j) in all {
        if !si[i] && !dj[j] {
            si[i] = true;
            dj[j] = true;
            out.push((i, j));
        }
    }
    out
}

/// DINOv2-small's class token for each crop, unit length. A crop is the box, padded to a square in the ImageNet mean
/// grey and scaled to 224; `mask`, when given, keeps only its pixels (the rest grey), so a person's own pixels are what
/// gets compared, not the room behind them.
pub fn embed(dino: &Arc<Model>, f: &Rgb, crops: &[(Bx, Option<&[bool]>)]) -> R<Vec<Vec<f32>>> {
    const S: usize = 224;
    const MEAN: [f32; 3] = [0.485, 0.456, 0.406];
    const STD: [f32; 3] = [0.229, 0.224, 0.225];
    if crops.is_empty() {
        return Ok(Vec::new());
    }
    let n = S * S;
    let mut x = vec![0f32; crops.len() * 3 * n];
    for (k, (b, mask)) in crops.iter().enumerate() {
        let side = (b.x1 - b.x0).max(b.y1 - b.y0).max(2.0);
        let (cx, cy) = ((b.x0 + b.x1) / 2.0, (b.y0 + b.y1) / 2.0);
        for y in 0..S {
            for xx in 0..S {
                let sx = cx - side / 2.0 + (xx as f32 + 0.5) * side / S as f32;
                let sy = cy - side / 2.0 + (y as f32 + 0.5) * side / S as f32;
                let inside = sx >= b.x0 && sx < b.x1 && sy >= b.y0 && sy < b.y1 && sx >= 0.0 && sy >= 0.0 && (sx as usize) < f.w && (sy as usize) < f.h;
                let keep = inside && mask.is_none_or(|m| m[sy as usize * f.w + sx as usize]);
                for c in 0..3 {
                    let v = if keep { f.px[(sy as usize * f.w + sx as usize) * 3 + c] as f32 / 255.0 } else { MEAN[c] };
                    x[k * 3 * n + c * n + y * S + xx] = (v - MEAN[c]) / STD[c];
                }
            }
        }
    }
    let out = dino.run(&[("pixel_values".into(), Tensor::f32(vec![crops.len() as i64, 3, S as i64, S as i64], &x))], None).map_err(|e| e.to_string())?;
    let h = out.first().and_then(|(_, t)| t.as_f32()).ok_or("DINOv2 gave nothing")?;
    let tokens = h.len() / crops.len() / 384;
    Ok((0..crops.len())
        .map(|k| {
            let cls = &h[k * tokens * 384..k * tokens * 384 + 384];
            unit(cls.to_vec())
        })
        .collect())
}

pub fn unit(mut v: Vec<f32>) -> Vec<f32> {
    let n = v.iter().map(|x| x * x).sum::<f32>().sqrt().max(1e-12);
    v.iter_mut().for_each(|x| *x /= n);
    v
}

pub fn cos(a: &[f32], b: &[f32]) -> f32 {
    a.iter().zip(b).map(|(x, y)| x * y).sum()
}

/// The mean of unit vectors, made unit again.
pub fn mean(vs: &[Vec<f32>]) -> Option<Vec<f32>> {
    let first = vs.first()?;
    let mut m = vec![0f32; first.len()];
    for v in vs {
        m.iter_mut().zip(v).for_each(|(a, b)| *a += b);
    }
    Some(unit(m))
}
