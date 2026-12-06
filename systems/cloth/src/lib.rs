//! Clothes on a moving body, live (sheet3d plan I3): sheet3d's cloth_follow.py (position-based links on the GPU with
//! MLX, exact signed distances by libigl, 20 substeps of 30 Jacobi passes a frame) made an engine system that keeps up
//! with the frame.
//!
//! The cloth is XPBD in small steps: each frame is `substeps` steps of one Gauss-Seidel pass over the links, which
//! settles as far as many passes of one long step at a fraction of the work (Macklin et al., "Small Steps in Physics
//! Simulation", 2019). The links (a garment's edges, and its bends: the far corners of two triangles sharing an edge)
//! are coloured so no two in a colour share a vertex, and each colour runs on every core.
//! A link pulls back hard when stretched and gives when squashed, so cloth folds rather than shrinks.
//! Each vertex is kept within its `free` distance of where the skin would carry it (the garment skinned on the body),
//! which holds a waistband or shoulders up and lets a loose sleeve fall.
//! Collision is with surfaces given as vertices with normals (the posed body; a garment under this one): each cloth
//! vertex finds its nearest surface vertex once a frame (a grid of cells `reach` wide) and is kept on the outside of
//! that vertex's tangent plane, `clearance` off it, each substep, the surface moved through the frame as it goes.
//! Everything is deterministic: a render that starts mid-clip runs the clip from its start to get there.

use glam::Vec3;
use rayon::prelude::*;
use std::collections::HashMap;
use std::hash::{BuildHasherDefault, Hasher};

/// A cell's key hashed by one multiply (the default SipHash was most of a frame's grid work)
#[derive(Default)]
struct CellHash(u64);
impl Hasher for CellHash {
    fn finish(&self) -> u64 {
        self.0
    }
    fn write(&mut self, bytes: &[u8]) {
        for b in bytes {
            self.0 = (self.0.rotate_left(5) ^ *b as u64).wrapping_mul(0x51_7c_c1_b7_27_22_0a_95);
        }
    }
    fn write_i32(&mut self, i: i32) {
        self.0 = (self.0.rotate_left(5) ^ i as u32 as u64).wrapping_mul(0x51_7c_c1_b7_27_22_0a_95);
    }
}
type Cells = HashMap<(i32, i32, i32), Vec<u32>, BuildHasherDefault<CellHash>>;

/// How a garment moves.
#[derive(Clone, Copy, Debug)]
pub struct Settings {
    /// steps a frame, and passes over the links in each
    pub substeps: u32,
    pub passes: u32,
    /// compliance (metres per newton, XPBD's alpha) of a link stretched, squashed, and of a bend
    pub stretch: f32,
    pub squash: f32,
    pub bend: f32,
    /// the speed kept each second (1: none lost; cloth_follow.py's 0.992 a substep at 600 a second is 0.008)
    pub damping: f32,
    /// the share of its speed a vertex keeps each second while it touches a surface
    pub friction: f32,
    pub gravity: Vec3,
    /// how far from a surface a vertex is looked for and kept off it, metres
    pub reach: f32,
}

impl Default for Settings {
    fn default() -> Self {
        Settings { substeps: 10, passes: 2, stretch: 0.0, squash: 2e-7, bend: 4e-5, damping: 0.008, friction: 1e-12, gravity: Vec3::new(0.0, -9.81, 0.0), reach: 0.03 }
    }
}

/// A surface a garment rests on at one moment: its vertices and their normals.
pub struct Surface<'a> {
    pub pos: &'a [Vec3],
    pub nrm: &'a [Vec3],
    /// how far off it the cloth is kept, metres
    pub clearance: f32,
}

/// A surface's vertices by cell, found again each frame.
pub struct Grid {
    cell: f32,
    cells: Cells,
}

impl Grid {
    pub fn new(pos: &[Vec3], cell: f32) -> Grid {
        let mut cells = Cells::with_capacity_and_hasher(pos.len() / 2, Default::default());
        for (i, p) in pos.iter().enumerate() {
            cells.entry(key(*p, cell)).or_default().push(i as u32);
        }
        Grid { cell, cells }
    }

    /// the nearest vertex within a cell of `p` (u32::MAX: none)
    pub fn nearest(&self, pos: &[Vec3], p: Vec3) -> u32 {
        let (cx, cy, cz) = key(p, self.cell);
        let (mut best, mut d2) = (u32::MAX, f32::INFINITY);
        for x in cx - 1..=cx + 1 {
            for y in cy - 1..=cy + 1 {
                for z in cz - 1..=cz + 1 {
                    for &i in self.cells.get(&(x, y, z)).map(Vec::as_slice).unwrap_or(&[]) {
                        let d = pos[i as usize].distance_squared(p);
                        if d < d2 {
                            (best, d2) = (i, d);
                        }
                    }
                }
            }
        }
        best
    }
}

fn key(p: Vec3, cell: f32) -> (i32, i32, i32) {
    ((p.x / cell).floor() as i32, (p.y / cell).floor() as i32, (p.z / cell).floor() as i32)
}

/// Each vertex's normal: its faces' area-weighted normals summed.
pub fn normals(pos: &[Vec3], faces: &[[u32; 3]]) -> Vec<Vec3> {
    let mut n = vec![Vec3::ZERO; pos.len()];
    for f in faces {
        let [a, b, c] = f.map(|i| pos[i as usize]);
        let fn_ = (b - a).cross(c - a);
        for i in f {
            n[*i as usize] += fn_;
        }
    }
    n.iter().map(|v| v.normalize_or_zero()).collect()
}

/// One garment: its state, links in colours, and each vertex's freedom.
pub struct Garment {
    pub x: Vec<Vec3>,
    v: Vec<Vec3>,
    links: Vec<[u32; 2]>,
    rest: Vec<f32>,
    /// the first `edges` links are edges, the rest bends
    edges: usize,
    colours: Vec<Vec<u32>>,
    free: Vec<f32>,
    /// each vertex's nearest vertex on each surface, found once a frame
    near: Vec<Vec<u32>>,
}

/// A pointer the links of one colour write through from every core: no two links of a colour share a vertex.
#[derive(Clone, Copy)]
struct Shared(*mut Vec3);
unsafe impl Send for Shared {}
unsafe impl Sync for Shared {}

impl Garment {
    /// A garment at `start` (where the skin carries it on the first frame), its links (edges first, then `bends`),
    /// their rest lengths, and each vertex's freedom from its skinned place, metres.
    pub fn new(start: Vec<Vec3>, links: Vec<[u32; 2]>, rest: Vec<f32>, edges: usize, free: Vec<f32>) -> Garment {
        let n = start.len();
        // greedy colouring: each link the first colour neither of its vertices has yet
        let mut used = vec![0u128; n];
        let mut colours: Vec<Vec<u32>> = Vec::new();
        for (i, [a, b]) in links.iter().enumerate() {
            let taken = used[*a as usize] | used[*b as usize];
            let c = (!taken).trailing_zeros() as usize;
            assert!(c < 128, "a vertex in more than 128 links");
            if c == colours.len() {
                colours.push(Vec::new());
            }
            colours[c].push(i as u32);
            used[*a as usize] |= 1 << c;
            used[*b as usize] |= 1 << c;
        }
        Garment { v: vec![Vec3::ZERO; n], x: start, links, rest, edges, colours, free, near: Vec::new() }
    }

    pub fn colours(&self) -> usize {
        self.colours.len()
    }

    /// One frame of `dt` seconds: the body and the surfaces under this garment going from `from` to `to`, and where
    /// the skin carries each vertex (`target_from` to `target_to`).
    pub fn step(&mut self, s: &Settings, dt: f32, target_from: &[Vec3], target_to: &[Vec3], from: &[Surface], to: &[Surface], grids: &[&Grid]) {
        let n = self.x.len();
        // nearest surface vertex for each cloth vertex, where it will be this frame
        self.near = to
            .iter()
            .zip(grids)
            .map(|(surf, g)| (0..n).into_par_iter().map(|i| g.nearest(surf.pos, self.x[i] + self.v[i] * dt)).collect())
            .collect();
        let steps = s.substeps.max(1);
        let h = dt / steps as f32;
        let keep = s.damping.powf(h);
        let grip = s.friction.powf(h);
        let mut prev = self.x.clone();
        for k in 0..steps {
            let w = (k + 1) as f32 / steps as f32;
            // predict
            self.x.par_iter_mut().zip(self.v.par_iter_mut()).zip(prev.par_iter_mut()).for_each(|((x, v), p)| {
                *p = *x;
                *v = *v * keep + s.gravity * h;
                *x += *v * h;
            });
            // links, colour after colour
            let px = Shared(self.x.as_mut_ptr());
            let (links, rest, edges) = (&self.links, &self.rest, self.edges);
            let (a_s, a_q, a_b) = (s.stretch / (h * h), s.squash / (h * h), s.bend / (h * h));
            for colour in std::iter::repeat_n(&self.colours, s.passes.max(1) as usize).flatten() {
                colour.par_iter().for_each(|&li| {
                    let px = px;
                    let [a, b] = links[li as usize];
                    // SAFETY: links of one colour share no vertex, so each vertex is written by one link alone
                    let (pa, pb) = unsafe { (&mut *px.0.add(a as usize), &mut *px.0.add(b as usize)) };
                    let d = *pb - *pa;
                    let len = d.length();
                    if len < 1e-9 {
                        return;
                    }
                    let c = len - rest[li as usize];
                    let alpha = if (li as usize) >= edges { a_b } else if c > 0.0 { a_s } else { a_q };
                    let dl = -c / (2.0 + alpha);
                    let g = d / len;
                    *pa -= g * dl;
                    *pb += g * dl;
                });
            }
            // held near its skinned place, and kept outside each surface
            let near = &self.near;
            let free = &self.free;
            self.x.par_iter_mut().zip(self.v.par_iter_mut()).zip(prev.par_iter()).enumerate().for_each(|(i, ((x, v), p))| {
                let t = target_from[i].lerp(target_to[i], w);
                let off = *x - t;
                let l = off.length();
                if l > free[i] {
                    *x = t + off * (free[i] / l);
                }
                let mut hit = false;
                for (si, (sa, sb)) in from.iter().zip(to).enumerate() {
                    let j = near[si][i];
                    if j == u32::MAX {
                        continue;
                    }
                    let j = j as usize;
                    let q = sa.pos[j].lerp(sb.pos[j], w);
                    let nrm = sa.nrm[j].lerp(sb.nrm[j], w).normalize_or_zero();
                    let d = (*x - q).dot(nrm);
                    if d < sb.clearance && d > -s.reach {
                        *x += nrm * (sb.clearance - d);
                        hit = true;
                    }
                }
                *v = (*x - *p) / h;
                if hit {
                    *v *= grip;
                }
            });
        }
        drop(prev);
    }

    /// Each edge's stretch (its length over its rest length, less 1).
    pub fn strain(&self) -> Vec<f32> {
        (0..self.edges).map(|i| self.x[self.links[i][1] as usize].distance(self.x[self.links[i][0] as usize]) / self.rest[i] - 1.0).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A square of cloth held at its top edge falls into a hanging sheet: links keep their length, and no vertex
    /// passes through the floor under it.
    #[test]
    fn a_held_sheet_hangs_and_keeps_its_length() {
        let n = 12usize;
        let at = |i: usize, j: usize| Vec3::new(i as f32 * 0.02, 1.0, j as f32 * 0.02);
        let start: Vec<Vec3> = (0..n * n).map(|k| at(k % n, k / n)).collect();
        let mut links = Vec::new();
        for j in 0..n {
            for i in 0..n {
                let k = (j * n + i) as u32;
                if i + 1 < n {
                    links.push([k, k + 1]);
                }
                if j + 1 < n {
                    links.push([k, k + n as u32]);
                }
            }
        }
        let rest: Vec<f32> = links.iter().map(|[a, b]| start[*a as usize].distance(start[*b as usize])).collect();
        let edges = links.len();
        // the j = 0 row held, the rest free to fall a metre
        let free: Vec<f32> = (0..n * n).map(|k| if k < n { 0.0 } else { 1.0 }).collect();
        let mut g = Garment::new(start.clone(), links, rest, edges, free);
        assert!(g.colours() <= 4, "a grid's links take four colours, got {}", g.colours());
        let floor = vec![Vec3::new(0.1, 0.5, 0.1)];
        let up = vec![Vec3::Y];
        let grid = Grid::new(&floor, 10.0);
        for _ in 0..90 {
            let s = [Surface { pos: &floor, nrm: &up, clearance: 0.0 }];
            let s2 = [Surface { pos: &floor, nrm: &up, clearance: 0.0 }];
            g.step(&Settings { reach: 1.0, ..Settings::default() }, 1.0 / 30.0, &start, &start, &s, &s2, &[&grid]);
        }
        let low = g.x.iter().map(|p| p.y).fold(f32::INFINITY, f32::min);
        assert!(low < 0.9, "it fell: lowest {low}");
        assert!(low >= 0.5 - 1e-4, "it stays above the floor: lowest {low}");
        let worst = g.strain().into_iter().fold(0.0f32, |m, s| m.max(s));
        // cloth_follow.py's own stretch on sheet3d's garments: 4.4% and 6.0% (p95)
        assert!(worst < 0.05, "links within 5% of their length, worst {worst}");
    }
}
