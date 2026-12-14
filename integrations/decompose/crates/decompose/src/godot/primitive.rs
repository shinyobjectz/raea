//! Godot's built-in meshes (BoxMesh, SphereMesh, CylinderMesh, CapsuleMesh, PlaneMesh, QuadMesh): a resource of
//! parameters, no surfaces. Built here the way scene/resources/3d/primitive_meshes.cpp lays them out, with its
//! defaults, as glTF (counter-clockwise front faces, outward normals).

use crate::godot::mesh::Surface;
use crate::godot::rsrc::Res;
use crate::kit::scene::{Mesh, Primitive};
use std::f32::consts::{PI, TAU};

pub const CLASSES: [&str; 6] = ["BoxMesh", "SphereMesh", "CylinderMesh", "CapsuleMesh", "PlaneMesh", "QuadMesh"];

#[derive(Default)]
struct Build {
    p: Vec<[f32; 3]>,
    n: Vec<[f32; 3]>,
    uv: Vec<[f32; 2]>,
    i: Vec<u32>,
}

impl Build {
    fn vert(&mut self, p: [f32; 3], n: [f32; 3], uv: [f32; 2]) -> u32 {
        self.p.push(p);
        self.n.push(n);
        self.uv.push(uv);
        self.p.len() as u32 - 1
    }
    /// A quad of four vertices given counter-clockwise as seen from the front.
    fn quad(&mut self, a: u32, b: u32, c: u32, d: u32) {
        self.i.extend_from_slice(&[a, b, c, a, c, d]);
    }
    /// A surface of revolution around +Y: `ring(t)` gives (radius, y, normal radius, normal y) for t in 0..=1
    /// from bottom to top.
    fn lathe(&mut self, segments: usize, rings: usize, v0: f32, v1: f32, ring: impl Fn(f32) -> (f32, f32, f32, f32)) {
        let base = self.p.len() as u32;
        for r in 0..=rings {
            let t = r as f32 / rings as f32;
            let (rad, y, nr, ny) = ring(t);
            for s in 0..=segments {
                let u = s as f32 / segments as f32;
                let (sn, cs) = (u * TAU).sin_cos();
                self.vert([sn * rad, y, cs * rad], [sn * nr, ny, cs * nr], [u, v1 + (v0 - v1) * t]);
            }
        }
        let w = segments as u32 + 1;
        for r in 0..rings as u32 {
            for s in 0..segments as u32 {
                let (a, b) = (base + r * w + s, base + r * w + s + 1);
                self.quad(a, b, b + w, a + w);
            }
        }
    }
    fn disc(&mut self, segments: usize, radius: f32, y: f32, up: bool) {
        let n = [0.0, if up { 1.0 } else { -1.0 }, 0.0];
        let c = self.vert([0.0, y, 0.0], n, [0.5, 0.5]);
        let first = self.p.len() as u32;
        for s in 0..=segments {
            let (sn, cs) = (s as f32 / segments as f32 * TAU).sin_cos();
            self.vert([sn * radius, y, cs * radius], n, [0.5 + sn * 0.5, 0.5 + cs * 0.5]);
        }
        for s in 0..segments as u32 {
            let (a, b) = (first + s, first + s + 1);
            self.i.extend_from_slice(&if up { [c, a, b] } else { [c, b, a] });
        }
    }
}

fn f(r: &Res, k: &str, d: f32) -> f32 {
    r.get(k).and_then(|v| v.float()).map(|x| x as f32).unwrap_or(d)
}

fn i(r: &Res, k: &str, d: i64) -> usize {
    r.get(k).and_then(|v| v.int()).unwrap_or(d).clamp(1, 1024) as usize
}

fn v(r: &Res, k: &str, d: &[f32]) -> Vec<f32> {
    r.get(k).and_then(|v| v.reals()).filter(|x| x.len() >= d.len()).map(|x| x.iter().map(|&y| y as f32).collect()).unwrap_or_else(|| d.to_vec())
}

/// The mesh a primitive resource stands for, or None for any other class.
pub fn generate(r: &Res, name: &str) -> Option<(Mesh, Vec<Surface>)> {
    let mut b = Build::default();
    match r.class.as_str() {
        "BoxMesh" => {
            let s = v(r, "size", &[1.0, 1.0, 1.0]);
            let h = [s[0] / 2.0, s[1] / 2.0, s[2] / 2.0];
            // each face: normal axis and sign, then its in-plane axes (u, v) chosen so u x v = normal
            for (ax, sg) in [(0usize, 1.0f32), (0, -1.0), (1, 1.0), (1, -1.0), (2, 1.0), (2, -1.0)] {
                let (ua, va) = ((ax + 1) % 3, (ax + 2) % 3);
                let mut n = [0.0; 3];
                n[ax] = sg;
                let corner = |cu: f32, cv: f32| {
                    let mut p = [0.0; 3];
                    p[ax] = sg * h[ax];
                    p[ua] = cu * h[ua] * sg;
                    p[va] = cv * h[va];
                    p
                };
                let q: Vec<u32> = [(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)]
                    .iter()
                    .map(|&(cu, cv)| b.vert(corner(cu, cv), n, [(cu + 1.0) / 2.0, (1.0 - cv) / 2.0]))
                    .collect();
                b.quad(q[0], q[1], q[2], q[3]);
            }
        }
        "SphereMesh" => {
            let (rad, hh) = (f(r, "radius", 0.5), f(r, "height", 1.0) / 2.0);
            let hemi = r.get("is_hemisphere").and_then(|v| v.int()) == Some(1);
            let lo = if hemi { 0.0 } else { -PI / 2.0 };
            b.lathe(i(r, "radial_segments", 64), i(r, "rings", 32) + 1, 0.0, 1.0, |t| {
                let a = lo + (PI / 2.0 - lo) * t;
                (a.cos() * rad, a.sin() * hh, a.cos(), a.sin())
            });
        }
        "CylinderMesh" => {
            let (top, bot, h) = (f(r, "top_radius", 0.5), f(r, "bottom_radius", 0.5), f(r, "height", 2.0));
            let seg = i(r, "radial_segments", 64);
            let slope = (bot - top) / h;
            let l = (1.0 + slope * slope).sqrt();
            b.lathe(seg, i(r, "rings", 4) + 1, 0.0, 1.0, |t| (bot + (top - bot) * t, -h / 2.0 + h * t, 1.0 / l, slope / l));
            if r.get("cap_top").and_then(|v| v.int()) != Some(0) && top > 0.0 {
                b.disc(seg, top, h / 2.0, true);
            }
            if r.get("cap_bottom").and_then(|v| v.int()) != Some(0) && bot > 0.0 {
                b.disc(seg, bot, -h / 2.0, false);
            }
        }
        "CapsuleMesh" => {
            let (rad, h) = (f(r, "radius", 0.5), f(r, "height", 2.0));
            let mid = (h / 2.0 - rad).max(0.0);
            let (seg, rings) = (i(r, "radial_segments", 64), i(r, "rings", 8) * 2 + 2);
            // one profile: bottom cap, the straight part, top cap
            b.lathe(seg, rings, 0.0, 1.0, |t| {
                let a = -PI / 2.0 + PI * t;
                let y = a.sin() * rad + if t < 0.5 { -mid } else { mid };
                (a.cos() * rad, y, a.cos(), a.sin())
            });
        }
        "PlaneMesh" | "QuadMesh" => {
            let quad = r.class == "QuadMesh";
            let s = v(r, "size", if quad { &[1.0, 1.0] } else { &[2.0, 2.0] });
            // orientation: 0 FACE_X, 1 FACE_Y, 2 FACE_Z (PlaneMesh defaults to Y, QuadMesh to Z)
            let o = r.get("orientation").and_then(|v| v.int()).unwrap_or(if quad { 2 } else { 1 });
            let (hx, hy) = (s[0] / 2.0, s[1] / 2.0);
            let place = |a: f32, c: f32| match o {
                0 => [0.0, c, -a],
                1 => [a, 0.0, -c],
                _ => [a, c, 0.0],
            };
            let n = match o {
                0 => [1.0, 0.0, 0.0],
                1 => [0.0, 1.0, 0.0],
                _ => [0.0, 0.0, 1.0],
            };
            let q: Vec<u32> = [(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)]
                .iter()
                .map(|&(a, c)| b.vert(place(a * hx, c * hy), n, [(a + 1.0) / 2.0, (1.0 - c) / 2.0]))
                .collect();
            b.quad(q[0], q[1], q[2], q[3]);
        }
        _ => return None,
    }
    let mesh = Mesh {
        name: name.to_string(),
        positions: b.p,
        normals: Some(b.n),
        uv0: Some(b.uv),
        primitives: vec![Primitive { indices: b.i, material: None }],
        ..Default::default()
    };
    let surface = Surface { material: r.get("material").cloned(), name: r.class.clone(), blend_shapes: false };
    Some((mesh, vec![surface]))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Every triangle faces away from the centre (front faces counter-clockwise, as glTF wants).
    #[test]
    fn outward() {
        for class in CLASSES {
            let (m, _) = generate(&Res { class: class.into(), ..Default::default() }, class).unwrap();
            let p = &m.positions;
            for t in m.primitives[0].indices.chunks(3) {
                let (a, b, c) = (p[t[0] as usize], p[t[1] as usize], p[t[2] as usize]);
                let e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
                let e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
                let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
                let area = (n[0] * n[0] + n[1] * n[1] + n[2] * n[2]).sqrt();
                if area < 1e-9 {
                    continue; // poles and seams
                }
                let centre = [(a[0] + b[0] + c[0]) / 3.0, (a[1] + b[1] + c[1]) / 3.0, (a[2] + b[2] + c[2]) / 3.0];
                let out = if class == "PlaneMesh" { [0.0, 1.0, 0.0] } else if class == "QuadMesh" { [0.0, 0.0, 1.0] } else { centre };
                assert!(n[0] * out[0] + n[1] * out[1] + n[2] * out[2] > 0.0, "{class}: inward triangle at {centre:?}");
            }
        }
    }
}
