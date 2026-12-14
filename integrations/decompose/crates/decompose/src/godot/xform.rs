//! Godot transforms -> glTF TRS and matrices. Godot is right-handed, +Y up and metres like glTF, so nothing is
//! mirrored; a Transform3D is stored as Basis rows then origin.

use crate::godot::rsrc::Var;
pub use crate::kit::xform::*;

pub fn m34(v: &[f64]) -> Option<M34> {
    (v.len() >= 12).then(|| {
        [
            [v[0], v[1], v[2], v[9]],
            [v[3], v[4], v[5], v[10]],
            [v[6], v[7], v[8], v[11]],
        ]
    })
}

fn v3(v: Option<&Var>) -> Option<[f64; 3]> {
    v.and_then(|v| v.reals()).filter(|r| r.len() >= 3).map(|r| [r[0], r[1], r[2]])
}

/// A Node3D's local transform from its properties (`transform`, or position/rotation/quaternion/scale).
pub fn node_trs(get: impl Fn(&str) -> Option<Var>) -> Trs {
    if let Some(m) = get("transform").and_then(|v| v.reals().and_then(m34)) {
        return trs_of(&m);
    }
    let mut out = IDENTITY;
    if let Some(p) = v3(get("position").as_ref()) {
        out.t = p.map(|x| x as f32);
    }
    if let Some(q) = get("quaternion").and_then(|v| v.reals().map(|r| r.to_vec())).filter(|r| r.len() == 4) {
        out.r = [q[0] as f32, q[1] as f32, q[2] as f32, q[3] as f32];
    } else if let Some(e) = v3(get("rotation").as_ref()) {
        out.r = euler(e, get("rotation_order").and_then(|v| v.int()).unwrap_or(2));
    }
    if let Some(s) = v3(get("scale").as_ref()) {
        out.s = s.map(|x| x as f32);
    }
    out
}
