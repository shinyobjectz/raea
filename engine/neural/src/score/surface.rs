//! What the scene's own passes say about a cut's surfaces: texture swim (each pixel compared with where the motion
//! vectors say it was a frame ago, on the same mesh, so a surface that keeps its look scores low) and structure (a
//! monocular depth model's disparity on the cut, fitted to the scene's reverse-Z depth, as AbsRel).

use raea_runtime_bundle::R;
use raea_sys_ml::{Model, Tensor};

use super::Rgb;

/// The mean absolute difference (0..1, over RGB) between each pixel of `now` and `before` sampled where the pixel
/// was a frame ago (motion: this frame's UV minus the last's, two floats a pixel), counted only where the id pass
/// shows the same mesh at both places (a pixel just uncovered, or the empty background, isn't counted). (sum, count).
pub fn swim(now: &Rgb, before: &Rgb, motion: &[f32], id_now: &[u32], id_before: &[u32]) -> (f64, u64) {
    let (w, h) = (now.w, now.h);
    let (mut sum, mut n) = (0f64, 0u64);
    for y in 0..h {
        for x in 0..w {
            let i = y * w + x;
            let id = id_now[i];
            if id == 0 {
                continue;
            }
            let (qx, qy) = (x as f32 + 0.5 - motion[i * 2] * w as f32, y as f32 + 0.5 - motion[i * 2 + 1] * h as f32);
            if qx < 0.5 || qy < 0.5 || qx > w as f32 - 0.5 || qy > h as f32 - 0.5 {
                continue;
            }
            if id_before[(qy as usize).min(h - 1) * w + (qx as usize).min(w - 1)] != id {
                continue;
            }
            let b = before.bilinear(qx - 0.5, qy - 0.5);
            let d: f32 = (0..3).map(|c| (now.px[i * 3 + c] as f32 - b[c]).abs()).sum::<f32>() / (3.0 * 255.0);
            sum += d as f64;
            n += 1;
        }
    }
    (sum, n)
}

/// Depth Anything V2 small's relative disparity on the cut (scaled to 518 tall, a multiple of 14 wide), fitted by
/// least squares (scale and shift) to the scene's reverse-Z depth (near/z, so a disparity too) where the scene has
/// geometry, then compared as depth: the mean of |z_fit - z| / z. None when too little of the frame has depth.
pub fn structure(da: &Model, f: &Rgb, depth: &[f32]) -> R<Option<f64>> {
    const MEAN: [f32; 3] = [0.485, 0.456, 0.406];
    const STD: [f32; 3] = [0.229, 0.224, 0.225];
    let ph = 518usize;
    let pw = ((f.w as f32 * ph as f32 / f.h as f32 / 14.0).round() as usize).max(1) * 14;
    let s = f.resized(pw, ph);
    let n = pw * ph;
    let mut x = vec![0f32; 3 * n];
    for i in 0..n {
        for c in 0..3 {
            x[c * n + i] = (s.px[i * 3 + c] as f32 / 255.0 - MEAN[c]) / STD[c];
        }
    }
    let out = da.run(&[("pixel_values".into(), Tensor::f32(vec![1, 3, ph as i64, pw as i64], &x))], None).map_err(|e| e.to_string())?;
    let p = out.first().and_then(|(_, t)| t.as_f32()).ok_or("Depth Anything gave nothing")?;
    if p.len() != n {
        return Err(format!("Depth Anything gave {} values for {pw}x{ph}", p.len()));
    }
    let mut pairs = Vec::with_capacity(n);
    for y in 0..ph {
        for xx in 0..pw {
            let (gx, gy) = (((xx as f32 + 0.5) * f.w as f32 / pw as f32) as usize, ((y as f32 + 0.5) * f.h as f32 / ph as f32) as usize);
            let d = depth[gy.min(f.h - 1) * f.w + gx.min(f.w - 1)];
            if d > 1e-6 {
                pairs.push((p[y * pw + xx] as f64, d as f64));
            }
        }
    }
    if pairs.len() < n / 4 {
        return Ok(None);
    }
    let k = pairs.len() as f64;
    let (sp, sd) = pairs.iter().fold((0.0, 0.0), |a, (p, d)| (a.0 + p, a.1 + d));
    let (mp, md) = (sp / k, sd / k);
    let (cov, var) = pairs.iter().fold((0.0, 0.0), |a, (p, d)| (a.0 + (p - mp) * (d - md), a.1 + (p - mp) * (p - mp)));
    let a = cov / var.max(1e-12);
    let b = md - a * mp;
    let floor = pairs.iter().map(|x| x.1).fold(f64::MAX, f64::min) * 0.25;
    let rel = pairs.iter().map(|(p, d)| (d / (a * p + b).max(floor) - 1.0).abs()).sum::<f64>() / k;
    Ok(Some(rel))
}
