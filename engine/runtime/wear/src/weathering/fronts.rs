//! The synthetic fronts the weathering tests build (touch's doors and steps, damage's window): quads and boxes with
//! each triangle's normal, material and whether it's walked on, and the ground, the plane y = 0.

use parry3d::glamx::Vec3;
use parry3d::shape::TriMesh;

use super::touch::{Mat, Surface};

/// A model built of quads and boxes, as the flow and touch passes read one.
#[derive(Default)]
pub(super) struct B {
    pos: Vec<Vec3>,
    tri: Vec<[u32; 3]>,
    nrm: Vec<Vec3>,
    mat: Vec<Mat>,
    walk: Vec<bool>,
}

impl B {
    /// A quad facing `out`, its corners in order around it.
    pub(super) fn quad(&mut self, c: [Vec3; 4], out: Vec3, m: Mat, walk: bool) {
        let n = (c[1] - c[0]).cross(c[2] - c[0]).normalize();
        let c = if n.dot(out) < 0.0 { [c[0], c[3], c[2], c[1]] } else { c };
        let i = self.pos.len() as u32;
        self.pos.extend(c);
        for t in [[i, i + 1, i + 2], [i, i + 2, i + 3]] {
            self.tri.push(t);
            self.nrm.push(out);
            self.mat.push(m);
            self.walk.push(walk);
        }
    }
    pub(super) fn cube(&mut self, a: [f32; 3], b: [f32; 3], m: Mat) {
        let v = |x: f32, y: f32, z: f32| Vec3::new(x, y, z);
        let ([x0, y0, z0], [x1, y1, z1]) = (a, b);
        self.quad([v(x0, y0, z0), v(x0, y0, z1), v(x0, y1, z1), v(x0, y1, z0)], -Vec3::X, m, false);
        self.quad([v(x1, y0, z0), v(x1, y0, z1), v(x1, y1, z1), v(x1, y1, z0)], Vec3::X, m, false);
        self.quad([v(x0, y0, z0), v(x1, y0, z0), v(x1, y0, z1), v(x0, y0, z1)], -Vec3::Y, m, false);
        self.quad([v(x0, y1, z0), v(x1, y1, z0), v(x1, y1, z1), v(x0, y1, z1)], Vec3::Y, m, false);
        self.quad([v(x0, y0, z0), v(x1, y0, z0), v(x1, y1, z0), v(x0, y1, z0)], -Vec3::Z, m, false);
        self.quad([v(x0, y0, z1), v(x1, y0, z1), v(x1, y1, z1), v(x0, y1, z1)], Vec3::Z, m, false);
    }
    pub(super) fn ground(mut self) -> B {
        let v = |x: f32, z: f32| Vec3::new(x, 0.0, z);
        self.quad([v(-20.0, -20.0), v(20.0, -20.0), v(20.0, 20.0), v(-20.0, 20.0)], Vec3::Y, Mat::Other, true);
        self
    }
    pub(super) fn mesh(&self) -> TriMesh {
        TriMesh::new(self.pos.clone(), self.tri.clone()).unwrap()
    }
    pub(super) fn surface<'a>(&'a self, mesh: &'a TriMesh) -> Surface<'a> {
        Surface { pos: &self.pos, tri: &self.tri, nrm: &self.nrm, mat: &self.mat, walk: &self.walk, mesh, up: Vec3::Y }
    }
}
