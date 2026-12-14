//! Faces found without Apple Vision: YuNet (OpenCV Zoo, MIT, Shiqi Yu) on RTen, the zoo's raea/yunet, fetched once.
//! raea's one YuNet runner: `faces --backend yunet` (boxes as Vision draws them) and the index's faces (`detect`).

use raea_zoo::ml::models::{Spec, ensure};
use raea_zoo::raea::yunet;
use rten_tensor::NdTensor;
use rten_tensor::prelude::*;
use std::path::PathBuf;

const FILE: &str = "face_detection_yunet_2023mar.onnx";
const MODEL: Spec = Spec { name: "yunet", files: &[(yunet::HF, FILE, FILE)] };
/// the network's square input; pictures are scaled to fit and padded
const SIDE: usize = 640;

fn model() -> Result<PathBuf, String> {
    Ok(ensure(&MODEL, &mut |_, _| {}).map_err(|e| format!("YuNet: {e:#}"))?.join(FILE))
}

/// One face: its box (0..1 from the top left), how far down its eyes are (between its two eye landmarks), its score
pub struct Face {
    pub b: [f64; 4],
    pub eyes: f64,
    pub score: f32,
}

pub struct Detector {
    model: rten::Model,
}

impl Detector {
    pub fn new() -> Result<Self, String> {
        Ok(Self { model: rten::Model::load_file(model()?).map_err(|e| e.to_string())? })
    }

    fn output(&self, name: &str) -> Result<rten::NodeId, String> {
        self.model.find_node(name).ok_or_else(|| {
            let names: Vec<_> = self.model.output_ids().iter().filter_map(|&id| self.model.node_info(id).and_then(|n| n.name().map(String::from))).collect();
            format!("yunet: no output {name} (has {names:?})")
        })
    }

    /// Every face in an RGB8 picture scoring `min` or more: (box 0..1 from the top left, confidence), biggest first.
    /// Boxes are drawn as Vision draws them (`vision_box`), so thresholds set on Vision's faces carry over.
    pub fn faces(&self, rgb: &[u8], w: u32, h: u32, min: f32) -> Result<Vec<([f64; 4], f32)>, String> {
        Ok(self.detect(rgb, 3, w, h, min)?.into_iter().map(|f| (vision_box(f.b), f.score)).collect())
    }

    /// Every face in an RGB8 (`ch` 3) or RGBA8 (`ch` 4) picture scoring `min` or more, YuNet's own box, biggest first
    pub fn detect(&self, px: &[u8], ch: usize, w: u32, h: u32, min: f32) -> Result<Vec<Face>, String> {
        let (w, h) = (w as usize, h as usize);
        let scale = SIDE as f64 / w.max(h) as f64;
        let (sw, sh) = (((w as f64 * scale).round() as usize).max(1), ((h as f64 * scale).round() as usize).max(1));
        // BGR, 0..255, as OpenCV's FaceDetectorYN feeds it; nearest-neighbour scaling, the rest left black
        let mut input = NdTensor::<f32, 4>::zeros([1, 3, SIDE, SIDE]);
        for y in 0..sh {
            let sy = ((y as f64 / scale) as usize).min(h - 1);
            for x in 0..sw {
                let sx = ((x as f64 / scale) as usize).min(w - 1);
                let i = (sy * w + sx) * ch;
                input[[0, 0, y, x]] = px[i + 2] as f32;
                input[[0, 1, y, x]] = px[i + 1] as f32;
                input[[0, 2, y, x]] = px[i] as f32;
            }
        }
        let strides = [8usize, 16, 32];
        let mut ids = Vec::new();
        for s in strides {
            for k in ["cls", "obj", "bbox", "kps"] {
                ids.push(self.output(&format!("{k}_{s}"))?);
            }
        }
        let inp = *self.model.input_ids().first().ok_or("yunet: no input")?;
        let mut outs = self.model.run(vec![(inp, input.view().into())], &ids, None).map_err(|e| e.to_string())?.into_iter();
        let mut found: Vec<Face> = Vec::new();
        for s in strides {
            let mut next = || -> Result<NdTensor<f32, 3>, String> { outs.next().ok_or("yunet: missing output")?.try_into().map_err(|e: rten::TryFromValueError| e.to_string()) };
            let (cls, obj, bbox, kps) = (next()?, next()?, next()?, next()?);
            let cols = SIDE / s;
            for i in 0..cls.size(1) {
                let score = (cls[[0, i, 0]].clamp(0.0, 1.0) * obj[[0, i, 0]].clamp(0.0, 1.0)).sqrt();
                if score < min {
                    continue;
                }
                let (r, c) = ((i / cols) as f64, (i % cols) as f64);
                let s = s as f64;
                let (cx, cy) = ((c + bbox[[0, i, 0]] as f64) * s, (r + bbox[[0, i, 1]] as f64) * s);
                let (bw, bh) = ((bbox[[0, i, 2]] as f64).exp() * s, (bbox[[0, i, 3]] as f64).exp() * s);
                // the right eye's landmark's y and the left's, from their cell, as FaceDetectorYN decodes them
                let eyes = (r + (kps[[0, i, 1]] + kps[[0, i, 3]]) as f64 / 2.0) * s;
                // back to the picture, 0..1
                let (x0, y0) = ((cx - bw / 2.0) / scale, (cy - bh / 2.0) / scale);
                let b = [x0 / w as f64, y0 / h as f64, bw / scale / w as f64, bh / scale / h as f64];
                let x = b[0].clamp(0.0, 1.0);
                let y = b[1].clamp(0.0, 1.0);
                found.push(Face { b: [x, y, (b[0] + b[2]).min(1.0) - x, (b[1] + b[3]).min(1.0) - y], eyes: eyes / scale / h as f64, score });
            }
        }
        // the best of each overlapping group (IoU 0.3, as FaceDetectorYN's default NMS)
        found.sort_by(|a, b| b.score.total_cmp(&a.score));
        let mut kept: Vec<Face> = Vec::new();
        for f in found {
            if kept.iter().all(|k| iou(&k.b, &f.b) < 0.3) {
                kept.push(f);
            }
        }
        kept.sort_by(|a, b| (b.b[2] * b.b[3]).total_cmp(&(a.b[2] * a.b[3])));
        Ok(kept)
    }
}

/// YuNet's box as Vision draws the same face: wider, shorter and a little lower (medians over 191 faces both found in
/// 354 eval-render frames, 2026-10-17; IoU with Vision's box 0.70 before, 0.86 after).
pub fn vision_box(b: [f64; 4]) -> [f64; 4] {
    let (cx, cy) = (b[0] + b[2] * (0.5 + 0.011), b[1] + b[3] * (0.5 + 0.05));
    let (w, h) = (b[2] * 1.175, b[3] * 0.827);
    let (x, y) = ((cx - w / 2.0).max(0.0), (cy - h / 2.0).max(0.0));
    [x, y, (cx + w / 2.0).min(1.0) - x, (cy + h / 2.0).min(1.0) - y]
}

pub fn iou(a: &[f64; 4], b: &[f64; 4]) -> f64 {
    let ix = (a[0] + a[2]).min(b[0] + b[2]) - a[0].max(b[0]);
    let iy = (a[1] + a[3]).min(b[1] + b[3]) - a[1].max(b[1]);
    if ix <= 0.0 || iy <= 0.0 {
        return 0.0;
    }
    let i = ix * iy;
    i / (a[2] * a[3] + b[2] * b[3] - i)
}
