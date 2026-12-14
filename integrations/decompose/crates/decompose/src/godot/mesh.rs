//! An ArrayMesh's `_surfaces` -> one kit mesh, its surfaces as primitives over one merged vertex buffer. The
//! layout is servers/rendering_server.cpp's (format version 2, Godot 4.2+): positions for every vertex first, then
//! octahedral normal/tangent pairs; colour and UVs in the attribute stream; bones then weights in the skin stream.
//! With ARRAY_FLAG_COMPRESS_ATTRIBUTES, positions are u16 in the AABB and the normal rides an axis-angle.

use crate::godot::rsrc::Var;
use crate::kit::scene::{Mesh, Primitive};

const NORMAL: u64 = 1 << 1;
const TANGENT: u64 = 1 << 2;
const COLOR: u64 = 1 << 3;
const TEX_UV: u64 = 1 << 4;
const TEX_UV2: u64 = 1 << 5;
const CUSTOM_BASE: u32 = 13;
const BONES: u64 = 1 << 10;
const WEIGHTS: u64 = 1 << 11;
const USE_2D: u64 = 1 << 25;
const EIGHT_WEIGHTS: u64 = 1 << 27;
const COMPRESS: u64 = 1 << 29;
const VERSION_2: u64 = 1 << 35;

pub struct Surface {
    pub material: Option<Var>,
    pub name: String,
    /// The surface has blend shapes, which are not carried yet.
    pub blend_shapes: bool,
}

fn bytes<'a>(s: &'a Var, k: &str) -> &'a [u8] {
    match s.get(k) {
        Some(Var::Bytes(b)) => b,
        _ => &[],
    }
}

fn u16_at(b: &[u8], at: usize) -> f32 {
    b.get(at..at + 2).map(|s| u16::from_le_bytes([s[0], s[1]]) as f32 / 65535.0).unwrap_or(0.0)
}

fn f32_at(b: &[u8], at: usize) -> f32 {
    b.get(at..at + 4).map(|s| f32::from_le_bytes(s.try_into().unwrap())).unwrap_or(0.0)
}

fn octahedron(x: f32, y: f32) -> [f32; 3] {
    let (fx, fy) = (x * 2.0 - 1.0, y * 2.0 - 1.0);
    let mut n = [fx, fy, 1.0 - fx.abs() - fy.abs()];
    let t = (-n[2]).clamp(0.0, 1.0);
    n[0] += if n[0] >= 0.0 { -t } else { t };
    n[1] += if n[1] >= 0.0 { -t } else { t };
    let l = (n[0] * n[0] + n[1] * n[1] + n[2] * n[2]).sqrt().max(1e-12);
    [n[0] / l, n[1] / l, n[2] / l]
}

fn custom_size(format: u64, i: u32) -> usize {
    match (format >> (CUSTOM_BASE + 3 * i)) & 7 {
        3 => 8,
        5 => 8,
        6 => 12,
        7 => 16,
        _ => 4,
    }
}

/// Merge every surface of an ArrayMesh into one kit mesh (missing attributes filled in) and say which material
/// each primitive wants.
pub fn convert(name: &str, surfaces: &[Var]) -> Result<(Mesh, Vec<Surface>), String> {
    let mut mesh = Mesh { name: name.to_string(), ..Default::default() };
    let (mut normals, mut uvs, mut colors, mut joints, mut weights) = (vec![], vec![], vec![], vec![], vec![]);
    let (mut any_n, mut any_uv, mut any_c, mut any_skin) = (false, false, false, false);
    let mut out = vec![];
    for s in surfaces {
        let format = s.get("format").and_then(|v| v.int()).unwrap_or(0) as u64;
        if s.get("primitive").and_then(|v| v.int()).unwrap_or(3) != 3 {
            continue; // lines and points: not geometry an ad shows
        }
        if format & VERSION_2 == 0 {
            return Err("mesh surface uses the pre-4.2 format (not decoded yet)".into());
        }
        if format & USE_2D != 0 {
            continue;
        }
        let n = s.get("vertex_count").and_then(|v| v.int()).unwrap_or(0) as usize;
        let (vd, ad, sd) = (bytes(s, "vertex_data"), bytes(s, "attribute_data"), bytes(s, "skin_data"));
        let compress = format & COMPRESS != 0;
        let aabb = s.get("aabb").and_then(|v| v.reals()).map(|r| r.to_vec()).unwrap_or(vec![0.0; 6]);
        let uv_scale = s.get("uv_scale").and_then(|v| v.reals()).map(|r| r.to_vec()).unwrap_or(vec![0.0; 4]);
        let pos_size = if compress { 8 } else { 12 };
        let normal_base = pos_size * n;
        let nstride = if format & NORMAL != 0 { 4 } else { 0 } + if format & TANGENT != 0 && !compress { 4 } else { 0 };
        // attribute stream offsets
        let mut astride = 0;
        let mut at = |flag: bool, size: usize| {
            let o = astride;
            if flag {
                astride += size;
            }
            o
        };
        let c_ofs = at(format & COLOR != 0, 4);
        let uv_ofs = at(format & TEX_UV != 0, if compress { 4 } else { 8 });
        at(format & TEX_UV2 != 0, if compress { 4 } else { 8 });
        for i in 0..4 {
            at(format & (1 << (6 + i)) != 0, custom_size(format, i));
        }
        let bones = if format & EIGHT_WEIGHTS != 0 { 8 } else { 4 };
        let sstride = if format & BONES != 0 { bones * 2 } else { 0 } + if format & WEIGHTS != 0 { bones * 2 } else { 0 };

        let base = mesh.positions.len() as u32;
        for j in 0..n {
            let p = if compress {
                let o = j * pos_size;
                let q = [u16_at(vd, o), u16_at(vd, o + 2), u16_at(vd, o + 4)];
                [0, 1, 2].map(|k| (q[k] as f64 * aabb[3 + k] + aabb[k]) as f32)
            } else {
                let o = j * 12;
                [f32_at(vd, o), f32_at(vd, o + 4), f32_at(vd, o + 8)]
            };
            mesh.positions.push(p);
            normals.push(if format & NORMAL != 0 {
                let o = normal_base + j * nstride;
                octahedron(u16_at(vd, o), u16_at(vd, o + 2))
            } else {
                [0.0, 1.0, 0.0]
            });
            uvs.push(if format & TEX_UV != 0 {
                let o = j * astride + uv_ofs;
                if compress {
                    let mut uv = [u16_at(ad, o), u16_at(ad, o + 2)];
                    if uv_scale.iter().any(|v| v.abs() > 1e-9) {
                        uv = [(uv[0] - 0.5) * uv_scale[0] as f32, (uv[1] - 0.5) * uv_scale[1] as f32];
                    }
                    uv
                } else {
                    [f32_at(ad, o), f32_at(ad, o + 4)]
                }
            } else {
                [0.0, 0.0]
            });
            colors.push(if format & COLOR != 0 {
                let o = j * astride + c_ofs;
                [0, 1, 2, 3].map(|k| *ad.get(o + k).unwrap_or(&255) as f32 / 255.0)
            } else {
                [1.0; 4]
            });
            if format & BONES != 0 && format & WEIGHTS != 0 {
                let o = j * sstride;
                // the four largest of up to eight influences
                let mut inf: Vec<(u16, f32)> = (0..bones)
                    .map(|k| {
                        let b = sd.get(o + k * 2..o + k * 2 + 2).map(|s| u16::from_le_bytes([s[0], s[1]])).unwrap_or(0);
                        (b, u16_at(sd, o + bones * 2 + k * 2))
                    })
                    .collect();
                inf.sort_by(|a, b| b.1.total_cmp(&a.1));
                inf.truncate(4);
                let sum: f32 = inf.iter().map(|x| x.1).sum::<f32>().max(1e-9);
                joints.push([inf[0].0, inf[1].0, inf[2].0, inf[3].0]);
                weights.push([inf[0].1 / sum, inf[1].1 / sum, inf[2].1 / sum, inf[3].1 / sum]);
            } else {
                joints.push([0; 4]);
                weights.push([1.0, 0.0, 0.0, 0.0]);
            }
        }
        any_n |= format & NORMAL != 0;
        any_uv |= format & TEX_UV != 0;
        any_c |= format & COLOR != 0;
        any_skin |= format & BONES != 0 && format & WEIGHTS != 0;

        let id = bytes(s, "index_data");
        let count = s.get("index_count").and_then(|v| v.int()).unwrap_or(0) as usize;
        let wide = n > 1 << 16;
        let mut indices: Vec<u32> = if count == 0 {
            (0..n as u32).collect()
        } else if wide {
            id.chunks_exact(4).take(count).map(|c| u32::from_le_bytes(c.try_into().unwrap())).collect()
        } else {
            id.chunks_exact(2).take(count).map(|c| u16::from_le_bytes([c[0], c[1]]) as u32).collect()
        };
        // Godot winds clockwise for front faces; glTF counter-clockwise
        for t in indices.chunks_exact_mut(3) {
            t.swap(1, 2);
        }
        mesh.primitives.push(Primitive { indices: indices.iter().map(|i| i + base).collect(), material: None });
        out.push(Surface {
            material: s.get("material").cloned(),
            name: s.get("name").and_then(|v| v.str()).unwrap_or("").to_string(),
            blend_shapes: !s.get("blend_shapes").map(|v| v.array()).unwrap_or(&[]).is_empty(),
        });
    }
    mesh.normals = any_n.then_some(normals);
    mesh.uv0 = any_uv.then_some(uvs);
    mesh.colors = any_c.then_some(colors);
    if any_skin {
        mesh.joints = Some(joints);
        mesh.weights = Some(weights);
    }
    Ok((mesh, out))
}
