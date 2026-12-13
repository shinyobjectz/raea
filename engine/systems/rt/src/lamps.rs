//! The point and spot lights raea GI's cache samples (gi.wesl `lamp_ray`) and the path tracer lights with
//! (pathtracer.wesl `sample_lamp`, PT4), in lamps.wesl's shape.

use bevy::{prelude::*, render::render_resource::ShaderType};

/// A point or spot light as the cache's cells are lit by it (gi.wesl Lamp): where it is and its range (Bevy's), its
/// intensity (candela: its lumens over 4 pi, as Bevy's lights.wesl has it) times its linear colour, and for a spot
/// where it aims, the cosines of its outer and inner cone (a point light's outer is -2, so all of it is in the cone)
#[derive(ShaderType, Clone, Copy, Default)]
pub struct Lamp {
    at: Vec4,
    light: Vec4,
    aim: Vec4,
}

/// the most lamps the cache samples (the rest are left out, said once)
const LAMPS: usize = 1024;

/// A light Bevy extracted into the render world (its intensity already lumens over 4 pi), as a lamp; None when it gives
/// no light
pub(crate) fn of_extracted(l: &bevy::pbr::ExtractedPointLight) -> Option<Lamp> {
    if l.intensity <= 0.0 {
        return None;
    }
    let light = Vec3::from_slice(&l.color.to_f32_array()[..3]) * l.intensity;
    let at = l.transform.translation().extend(l.range);
    Some(match l.spot_light_angles {
        Some((inner, outer)) => Lamp { at, light: light.extend(inner.cos()), aim: l.transform.forward().as_vec3().extend(outer.cos()) },
        None => Lamp { at, light: light.extend(l.radius), aim: Vec4::new(0.0, 0.0, 0.0, -2.0) },
    })
}

/// Every lit, visible point and spot light, up to LAMPS
pub(crate) fn gather(points: &Query<(&PointLight, &GlobalTransform, &InheritedVisibility)>, spots: &Query<(&SpotLight, &GlobalTransform, &InheritedVisibility)>) -> Vec<Lamp> {
    let lin = |c: Color, lm: f32| Vec3::from_slice(&c.to_linear().to_f32_array()[..3]) * lm / (4.0 * std::f32::consts::PI);
    let point = points.iter().map(|(l, t, v)| (v.get() && l.intensity > 0.0, Lamp { at: t.translation().extend(l.range), light: lin(l.color, l.intensity).extend(l.radius), aim: Vec4::new(0.0, 0.0, 0.0, -2.0) }));
    let spot = spots.iter().map(|(l, t, v)| {
        let aim = t.forward().as_vec3().extend(l.outer_angle.cos());
        (v.get() && l.intensity > 0.0, Lamp { at: t.translation().extend(l.range), light: lin(l.color, l.intensity).extend(l.inner_angle.cos()), aim })
    });
    let mut out: Vec<Lamp> = point.chain(spot).filter_map(|(lit, lamp)| lit.then_some(lamp)).collect();
    if out.len() > LAMPS {
        static SAID: std::sync::Once = std::sync::Once::new();
        let n = out.len();
        SAID.call_once(|| eprintln!("raea gi: the cache samples {LAMPS} of the scene's {n} point and spot lights; the rest light no bounce"));
        out.truncate(LAMPS);
    }
    out
}
