//! Each texel's place in the world (docs/bake.feature BK2). BK1's layout gives every texel the world point under its
//! centre (or, in a chart's edge band, the nearest point of the chart), its triangle's normal and the triangle, so the
//! texels aren't rasterized a second time. Here each point gets its ray origin, moved off its surface by an offset
//! from the model's size and off its triangle's edges, so the trace never hits the surface it starts on nor starts in
//! the plane of the next one, and the texels inside other geometry (a
//! table leg's foot in the floor, a wall's end inside the next wall) are found by rays and marked: they neither go
//! black nor leak light into the bake, and BK4 fills them from their chart's neighbours.

use parry3d::glamx::Vec3;
use parry3d::query::{Ray, RayCast};
use parry3d::shape::TriMesh;
use rayon::prelude::*;
use serde_json::{Value, json};

use raea_sys_atlas::rays::{hemi, sample};
use raea_sys_lighttrace::CENTRE;
pub use raea_sys_atlas::{Layout, Texel};

/// Rays each texel casts for the inside test: cosine-weighted, the atlas's rotated R2 sequence per texel.
const RAYS: u32 = 16;

pub struct Texels {
    /// BK1's layout: the model with its TEXCOORD_1, the atlas's size and density, the texels' surface points
    pub layout: Layout,
    /// each texel's ray origin: its surface point, four offsets in from its triangle's edges, moved `offset` along its normal
    pub origin: Vec<[f32; 3]>,
    /// the two sides of each texel's footprint, and which of the points over it are open (0 inside other geometry: their
    /// rays meet back faces, left for BK4 to fill), as raea_sys_lighttrace::Starts takes them
    pub sides: Vec<[[f32; 3]; 2]>,
    pub open: Vec<u32>,
    /// metres off the surface: `offset` of the model's size or of its farthest coordinate
    pub offset: f32,
    /// the model's triangles in world space, for the trace (BK3)
    pub mesh: TriMesh,
}

/// The request of a bake that only lights: texels a metre and the atlas's longest side. A model that is also worn
/// passes its wear bake's request instead, so its lightmap lies over that bake's atlas.
pub fn request(texels: f32, max_side: u32) -> Value {
    json!({ "env": { "density": texels, "max_side": max_side } })
}

impl Texels {
    /// Which texels are inside other geometry, in the layout's order.
    pub fn inside(&self) -> Vec<bool> {
        self.open.iter().map(|&m| m == 0).collect()
    }
}

/// How far off a surface a ray starts in a model of this size, metres: three times what its floats round to
/// (a_surface_never_meets_itself), and well under the gaps things are stacked with (0.2 mm in a 15 m room).
pub fn offset(size: f32) -> f32 {
    (1e-6 * size).max(1e-6)
}

/// Every texel of the model's atlas in the world: its origin and whether it's inside other geometry.
pub fn texels(glb: &[u8], req: &Value) -> Result<Texels, String> {
    let (layout, mesh) = raea_sys_atlas::laid(glb, req)?;
    let (mut lo, mut hi, mut far) = (Vec3::splat(f32::MAX), Vec3::splat(f32::MIN), 0.0f32);
    for &v in mesh.vertices() {
        (lo, hi, far) = (lo.min(v), hi.max(v), far.max(v.abs().max_element()));
    }
    let offset = offset((hi - lo).length().max(far));
    // a texel of the atlas is a square of its density; its turn on the surface doesn't matter to its footprint
    let sides: Vec<[[f32; 3]; 2]> = layout.texels.iter().map(|t| {
        let n = Vec3::from(t.n);
        let u = n.any_orthonormal_vector() / layout.density;
        [u.to_array(), n.cross(u).to_array()]
    }).collect();
    let (origin, open) = layout.texels.par_iter().zip(&sides).enumerate().map(|(i, (t, s))| {
        let tri = mesh.indices()[t.tri as usize].map(|v| mesh.vertices()[v as usize]);
        starts(&mesh, tri, Vec3::from(t.p), Vec3::from(t.n), s.map(Vec3::from), offset, i as u32, false)
    }).unzip();
    Ok(Texels { layout, origin, sides, open, offset, mesh })
}

/// Whether a texel is inside other geometry: of its rays that meet anything, at least half meet a back face and more
/// meet back faces than front ones. A foot inside a closed floor slab meets back faces every way; one under a floor
/// that is a single plane meets its underside upwards and nothing downwards, and is inside too.
pub(crate) fn inside(mesh: &TriMesh, o: Vec3, n: Vec3, seed: u32) -> bool {
    let (mut back, mut front) = (0, 0);
    for j in 0..RAYS {
        let d = hemi(n, sample(seed, j));
        if let Some(h) = mesh.cast_local_ray_and_get_normal(&Ray::new(o, d), f32::MAX, false) {
            let [a, b, c] = mesh.indices()[h.subshape as usize].map(|v| mesh.vertices()[v as usize]);
            if (b - a).cross(c - a).dot(d) > 0.0 { back += 1 } else { front += 1 }
        }
    }
    back * 2 >= RAYS && back > front
}

/// Where a texel's samples start: its point off the surface, and which of the 4 x 4 points of its footprint are open
/// (on its triangle, clear of its edges, not inside other geometry). A texel half buried keeps only its open half:
/// what it's averaged over is what can be seen (`whole` takes the buried part too, as Cycles does: for comparing). A
/// corner and the centre that agree stand for the rest.
pub(crate) fn starts(mesh: &TriMesh, tri: [Vec3; 3], p: Vec3, n: Vec3, [u, v]: [Vec3; 2], offset: f32, seed: u32, whole: bool) -> ([f32; 3], u32) {
    let gap = 4.0 * offset;
    let centre = off_edges(tri, p, gap, 0.5 * u.length().max(v.length())) + n * offset;
    let at = |c: u32| p + u * ((c % 4) as f32 / 4.0 - 0.375) + v * ((c / 4) as f32 / 4.0 - 0.375);
    let cells: Vec<u32> = (0..16).filter(|&c| off_edges(tri, at(c), gap, f32::MAX).distance(at(c)) < 0.5 * offset).collect();
    if whole && !cells.is_empty() {
        return ((p + n * offset).to_array(), cells.iter().fold(0, |m, c| m | 1 << c));
    }
    let hid = inside(mesh, centre, n, seed);
    let buried = |c: u32| inside(mesh, at(c) + n * offset, n, seed ^ (c + 1).wrapping_mul(0x9e37_79b9));
    if cells.is_empty() {
        return (centre.to_array(), if hid { 0 } else { CENTRE });
    }
    let corners: Vec<u32> = cells.iter().copied().filter(|c| [0, 3, 12, 15].contains(c)).collect();
    let mixed = corners.iter().any(|&c| buried(c) != hid) || (corners.is_empty() && cells.len() < 16);
    let open = if !mixed { if hid { 0 } else { cells.iter().fold(0, |m, c| m | 1 << c) } } else { cells.iter().filter(|&&c| !buried(c)).fold(0, |m, c| m | 1 << c) };
    if open == 0 { (centre.to_array(), if hid { 0 } else { CENTRE }) } else { ((p + n * offset).to_array(), open) }
}

/// p moved along its triangle until it's `gap` from each edge, or by `most` (half a texel: its own footprint; a needle
/// narrower than the gap would send it to its far end). A chart's
/// edge band takes its texels from the edge itself, and a point on the edge of a floor is in the plane of the wall
/// standing on it: its rays started in that wall and half of them left the room.
pub(crate) fn off_edges([a, b, c]: [Vec3; 3], p: Vec3, gap: f32, most: f32) -> Vec3 {
    let n = (b - a).cross(c - a);
    let area = n.length_squared().max(f32::MIN_POSITIVE);
    // barycentric weights, each raised to what stands `gap` from the edge opposite its corner (its height: area / edge)
    let w = [(c - b, b), (a - c, c), (b - a, a)].map(|(edge, from)| {
        let least = (gap * edge.length() / area.sqrt()).min(1.0 / 3.0);
        (edge.cross(p - from).dot(n) / area).max(least)
    });
    p + ((a * w[0] + b * w[1] + c * w[2]) / (w[0] + w[1] + w[2]) - p).clamp_length_max(most)
}

#[cfg(test)]
pub(crate) mod tests;
