//! A model traced on its own second UVs, a map a mesh (docs/bake.feature BK3): what lightbake.py lays out, so raea's
//! light is compared with Cycles' texel for texel. Every mesh of the .glb in world space with its materials (base
//! colour, its texture, less what's metal), and a mesh's texels at a side: those whose centre a triangle covers.

use gltf::mesh::util::ReadIndices;
use parry3d::glamx::{Mat4, Vec2, Vec3};
use std::collections::HashMap;
use std::ops::Range;

use parry3d::shape::TriMesh;
use rayon::prelude::*;

use crate::texels::starts;
use raea_sys_lighttrace::{Image, Surface};

pub struct Mesh {
    pub name: String,
    /// its triangles in Model::triangles
    pub triangles: Range<usize>,
}

/// A .glb's meshes in the world, as World takes them, with each vertex's second UV.
#[derive(Default)]
pub struct Model {
    pub positions: Vec<[f32; 3]>,
    pub normals: Vec<[f32; 3]>,
    pub uvs: Vec<[f32; 2]>,
    pub second: Vec<[f32; 2]>,
    pub triangles: Vec<[u32; 3]>,
    pub surfaces: Vec<Surface>,
    pub textures: Vec<Image>,
    pub meshes: Vec<Mesh>,
}

/// A texel of a mesh's map whose centre a triangle covers.
pub struct At {
    pub x: u32,
    pub y: u32,
    /// its point off the surface, the sides of its footprint and its open starts (texels::starts)
    pub origin: [f32; 3],
    pub sides: [[f32; 3]; 2],
    pub open: u32,
    /// the shading normal there (the vertices', interpolated), on the plane's side
    pub normal: [f32; 3],
}

/// The model, its textures no longer a side than `most` (a bounce blurs the rest away).
pub fn read(glb: &[u8], most: u32) -> Result<Model, String> {
    let g = gltf::Gltf::from_slice(glb).map_err(|e| e.to_string())?;
    let blob = g.blob.clone().ok_or("a model without its binary: only a .glb is read")?;
    let mut m = Model::default();
    let mut images = HashMap::new();
    let mut stack: Vec<(gltf::Node, Mat4)> = match g.default_scene().or(g.scenes().next()) {
        Some(s) => s.nodes().map(|n| (n, Mat4::IDENTITY)).collect(),
        None => return Err("a model without a scene".into()),
    };
    while let Some((node, up)) = stack.pop() {
        let world = up * Mat4::from_cols_array_2d(&node.transform().matrix());
        stack.extend(node.children().map(|c| (c, world)));
        let Some(mesh) = node.mesh() else { continue };
        let first = m.triangles.len();
        for p in mesh.primitives() {
            if p.mode() != gltf::mesh::Mode::Triangles {
                continue;
            }
            primitive(&mut m, &p, world, &blob, &mut images, most)?;
        }
        m.meshes.push(Mesh { name: mesh.name().unwrap_or_default().to_string(), triangles: first..m.triangles.len() });
    }
    Ok(m)
}

fn primitive(m: &mut Model, p: &gltf::Primitive, world: Mat4, blob: &[u8], images: &mut HashMap<usize, u32>, most: u32) -> Result<(), String> {
    let r = p.reader(|_| Some(blob));
    let base = m.positions.len() as u32;
    let turn = world.inverse().transpose();
    m.positions.extend(r.read_positions().ok_or("a mesh without positions")?.map(|v| world.transform_point3(Vec3::from(v)).to_array()));
    let n = m.positions.len() - base as usize;
    match r.read_normals() {
        Some(v) => m.normals.extend(v.map(|v| turn.transform_vector3(Vec3::from(v)).normalize_or_zero().to_array())),
        None => m.normals.extend(vec![[0.0; 3]; n]),
    }
    let uv = |set: u32| r.read_tex_coords(set).map_or(vec![[0.0; 2]; n], |u| u.into_f32().collect());
    let (first, second) = (uv(0), uv(1));
    m.uvs.extend(first);
    m.second.extend(second);
    let index: Vec<u32> = match r.read_indices() {
        Some(ReadIndices::U8(i)) => i.map(u32::from).collect(),
        Some(ReadIndices::U16(i)) => i.map(u32::from).collect(),
        Some(ReadIndices::U32(i)) => i.collect(),
        None => (0..n as u32).collect(),
    };
    let pbr = p.material().pbr_metallic_roughness();
    let [cr, cg, cb, _] = pbr.base_color_factor();
    let texture = match pbr.base_color_texture() {
        Some(t) => Some(texture(m, &t.texture().source(), blob, images, most)?),
        None => None,
    };
    let e = p.material().emissive_factor();
    let surface = Surface { albedo: [cr, cg, cb], emission: e, metallic: pbr.metallic_factor(), roughness: pbr.roughness_factor(), f0: 0.04, texture };
    m.triangles.extend(index.chunks_exact(3).map(|t| [base + t[0], base + t[1], base + t[2]]));
    m.surfaces.resize(m.triangles.len(), surface);
    Ok(())
}

fn texture(m: &mut Model, image: &gltf::Image, blob: &[u8], images: &mut HashMap<usize, u32>, most: u32) -> Result<u32, String> {
    if let Some(k) = images.get(&image.index()) {
        return Ok(*k);
    }
    let gltf::image::Source::View { view, .. } = image.source() else { return Err("a texture outside the .glb".into()) };
    let bytes = &blob[view.offset()..view.offset() + view.length()];
    let full = image::load_from_memory(bytes).map_err(|e| format!("a texture: {e}"))?;
    let small = if full.width().max(full.height()) > most { full.thumbnail(most, most) } else { full }.to_rgba8();
    let rgba = small.pixels().map(|p| u32::from_le_bytes(p.0)).collect();
    m.textures.push(Image { width: small.width(), height: small.height(), rgba });
    let k = m.textures.len() as u32 - 1;
    images.insert(image.index(), k);
    Ok(k)
}

/// A mesh's texels on its second UVs at `side` by `side`, each once (the first triangle over its centre); `offset` as
/// Texels' own.
pub fn texels(m: &Model, mesh: &Mesh, world: &TriMesh, side: u32, offset: f32, whole: bool) -> Vec<At> {
    let mut taken = vec![false; (side * side) as usize];
    let mut out = vec![];
    for tri in &m.triangles[mesh.triangles.clone()] {
        let uv = tri.map(|v| m.second[v as usize].map(|c| c * side as f32));
        let [pos, nor] = [&m.positions, &m.normals].map(|list| tri.map(|v| Vec3::from(list[v as usize])));
        let cross = |a: [f32; 2], b: [f32; 2], c: [f32; 2]| (Vec2::from(b) - Vec2::from(a)).perp_dot(Vec2::from(c) - Vec2::from(a));
        let area = cross(uv[0], uv[1], uv[2]);
        let plane = (pos[1] - pos[0]).cross(pos[2] - pos[0]);
        if area.abs() < 1e-9 || plane.length_squared() < 1e-24 {
            continue;
        }
        // a texel's sides on this triangle, metres
        let (e1, e2) = (Vec2::from(uv[1]) - Vec2::from(uv[0]), Vec2::from(uv[2]) - Vec2::from(uv[0]));
        let sides = [((pos[1] - pos[0]) * e2.y - (pos[2] - pos[0]) * e1.y) / area, ((pos[2] - pos[0]) * e1.x - (pos[1] - pos[0]) * e2.x) / area];
        let span = |k: usize| {
            let (lo, hi) = uv.iter().fold((f32::MAX, f32::MIN), |(l, h), q| (l.min(q[k]), h.max(q[k])));
            ((lo - 0.5).ceil().max(0.0) as u32, ((hi - 0.5).floor() as i64).clamp(-1, side as i64 - 1))
        };
        let ((x0, x1), (y0, y1)) = (span(0), span(1));
        for y in y0 as i64..=y1 {
            for x in x0 as i64..=x1 {
                let c = [x as f32 + 0.5, y as f32 + 0.5];
                let w = [cross(uv[1], uv[2], c) / area, cross(uv[2], uv[0], c) / area, cross(uv[0], uv[1], c) / area];
                let at = (y as u32 * side + x as u32) as usize;
                if w.iter().any(|&v| v < 0.0) || taken[at] {
                    continue;
                }
                taken[at] = true;
                let p = pos[0] * w[0] + pos[1] * w[1] + pos[2] * w[2];
                let shade = (nor[0] * w[0] + nor[1] * w[1] + nor[2] * w[2]).normalize_or_zero();
                let mut n = plane.normalize();
                if n.dot(shade) < 0.0 {
                    n = -n;
                }
                out.push((At { x: x as u32, y: y as u32, origin: p.to_array(), sides: sides.map(|s| s.to_array()), open: 0, normal: if shade == Vec3::ZERO { n } else { shade }.to_array() }, n, pos));
            }
        }
    }
    out.into_par_iter().enumerate().map(|(k, (a, n, pos))| {
        let (origin, open) = starts(world, pos, Vec3::from(a.origin), n, a.sides.map(Vec3::from), offset, k as u32, whole);
        At { origin, open, ..a }
    }).collect()
}

#[cfg(test)]
mod tests;
