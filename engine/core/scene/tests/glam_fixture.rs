//! glam's (Bevy 0.20's) answers for the TS Transform/Quat helpers' inputs (docs/control.feature FC1d), printed as JSON
//! for sdk/raea/conformance/glam.json: `cargo test -p raea-core-scene --test glam_fixture -- --ignored --nocapture`.

use glam::{EulerRot, Mat3, Quat, Vec3};

/// Bevy 0.20's `Transform::looking_at` for an eye at `eye`, its arithmetic as Bevy writes it (bevy_transform's look_to,
/// a direction made as bevy_math's Dir3::new makes one), on glam alone: the fixture's inputs are never degenerate, so
/// Bevy's fallbacks for a zero direction aren't needed.
fn looking_at(eye: Vec3, target: Vec3, up: Vec3) -> Quat {
    let dir = |v: Vec3| v / v.length();
    let back = -dir(target - eye);
    let up = dir(up);
    let right = up.cross(back).try_normalize().unwrap_or_else(|| up.any_orthonormal_vector());
    Quat::from_mat3(&Mat3::from_cols(right, back.cross(right), back))
}

fn q(q: Quat) -> String {
    format!("[{},{},{},{}]", q.x, q.y, q.z, q.w)
}

#[test]
#[ignore]
fn print_fixture() {
    let mut out = Vec::new();
    for a in [0.0f32, 0.5, -1.25, std::f32::consts::FRAC_PI_2, 3.0] {
        out.push(format!("{{\"op\":\"x\",\"a\":{a},\"q\":{}}}", q(Quat::from_rotation_x(a))));
        out.push(format!("{{\"op\":\"y\",\"a\":{a},\"q\":{}}}", q(Quat::from_rotation_y(a))));
        out.push(format!("{{\"op\":\"z\",\"a\":{a},\"q\":{}}}", q(Quat::from_rotation_z(a))));
    }
    let n = Vec3::new(1.0, 2.0, 3.0).normalize();
    out.push(format!("{{\"op\":\"axis\",\"axis\":[{},{},{}],\"a\":1,\"q\":{}}}", n.x, n.y, n.z, q(Quat::from_axis_angle(n, 1.0))));
    let orders = [("XYZ", EulerRot::XYZ), ("XZY", EulerRot::XZY), ("YXZ", EulerRot::YXZ), ("YZX", EulerRot::YZX), ("ZXY", EulerRot::ZXY), ("ZYX", EulerRot::ZYX)];
    for (name, o) in orders {
        for (a, b, c) in [(0.3f32, -0.7, 1.1), (0.5, std::f32::consts::FRAC_PI_2, 0.3)] {
            out.push(format!("{{\"op\":\"euler\",\"order\":\"{name}\",\"abc\":[{a},{b},{c}],\"q\":{}}}", q(Quat::from_euler(o, a, b, c))));
        }
    }
    let (p, r) = (Quat::from_rotation_y(0.4), Quat::from_rotation_x(-0.9));
    out.push(format!("{{\"op\":\"mul\",\"a\":{},\"b\":{},\"q\":{}}}", q(p), q(r), q(p * r)));
    let v = p * Vec3::new(1.0, 2.0, 3.0);
    out.push(format!("{{\"op\":\"mulVec3\",\"q\":{},\"v\":[1,2,3],\"out\":[{},{},{}]}}", q(p), v.x, v.y, v.z));
    for (eye, target, up) in [([0.0f32, 2.0, 7.0], [0.0f32, 0.5, 0.0], [0.0f32, 1.0, 0.0]), ([3.0, -1.0, 2.0], [0.0, 0.0, 0.0], [0.0, 0.0, 1.0]), ([0.0, 5.0, 0.0], [0.0, 0.0, 0.0], [0.0, 1.0, 0.0])] {
        let r = looking_at(Vec3::from(eye), Vec3::from(target), Vec3::from(up));
        out.push(format!("{{\"op\":\"lookingAt\",\"eye\":{eye:?},\"target\":{target:?},\"up\":{up:?},\"q\":{}}}", q(r)));
    }
    println!("GLAM_FIXTURE [{}]", out.join(","));
}
