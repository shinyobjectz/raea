//! Animation resources -> kit clips. Position, rotation and scale tracks pack keys as [time, transition, value...]
//! (scene/resources/animation.cpp); a track's path is "Node/Path:bone" from the player's root node.

use crate::godot::rsrc::{Res, Var};
use crate::kit::scene::{Animation, Channel, Interpolation, Path};

/// Where a track's path lands: the kit node for (node path, subnames), or None.
pub trait Targets {
    fn target(&self, names: &[String], subnames: &[String]) -> Option<usize>;
}

pub struct Report {
    pub skipped: Vec<String>,
}

pub fn convert(name: &str, res: &Res, targets: &dyn Targets) -> (Animation, Report) {
    let mut anim = Animation { name: name.to_string(), channels: vec![] };
    let mut report = Report { skipped: vec![] };
    if res.props.iter().any(|(k, _)| k.ends_with("/compressed_track")) {
        report.skipped.push("compressed tracks are not decoded yet".into());
    }
    for i in 0.. {
        let key = |k: &str| res.get(&format!("tracks/{i}/{k}"));
        let Some(kind) = key("type").and_then(|v| v.str()) else { break };
        if key("enabled").and_then(|v| v.int()) == Some(0) {
            continue;
        }
        let (path, size) = match kind {
            "position_3d" => (Path::Translation, 3),
            "rotation_3d" => (Path::Rotation, 4),
            "scale_3d" => (Path::Scale, 3),
            other => {
                report.skipped.push(format!("{other} track"));
                continue;
            }
        };
        let Some(Var::NodePath { names, subnames, .. }) = key("path") else { continue };
        let Some(node) = targets.target(names, subnames) else {
            report.skipped.push(format!("track to {}:{} has no node", names.join("/"), subnames.join(":")));
            continue;
        };
        let keys: Vec<f32> = match key("keys") {
            Some(Var::F32s(v)) => v.clone(),
            Some(Var::F64s(v)) => v.iter().map(|&x| x as f32).collect(),
            _ => continue,
        };
        let stride = 2 + size;
        let (mut times, mut values) = (vec![], vec![]);
        let mut prev: Option<[f32; 4]> = None;
        for k in keys.chunks_exact(stride) {
            times.push(k[0]);
            let mut v = [0.0f32; 4];
            v[..size].copy_from_slice(&k[2..2 + size]);
            if size == 4 {
                // keep neighbouring quaternions in one hemisphere so linear blending takes the short way
                if let Some(p) = prev {
                    if (0..4).map(|j| p[j] * v[j]).sum::<f32>() < 0.0 {
                        v = v.map(|x| -x);
                    }
                }
                prev = Some(v);
            }
            values.extend_from_slice(&v[..size]);
        }
        if times.is_empty() {
            continue;
        }
        let interpolation = if key("interp").and_then(|v| v.int()) == Some(0) { Interpolation::Step } else { Interpolation::Linear };
        anim.channels.push(Channel { node, path, interpolation, times, values });
    }
    (anim, report)
}
