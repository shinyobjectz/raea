//! Godot materials -> kit materials. StandardMaterial3D/ORMMaterial3D map onto glTF PBR directly; a ShaderMaterial
//! keeps its shader's path and every texture parameter, with the likeliest albedo picked for the base colour.

use crate::godot::load::{Loader, Target};
use crate::godot::rsrc::{Res, Resource, Var};
use crate::kit::scene::{AlphaMode, Image, Material};
use std::collections::HashMap;
use std::rc::Rc;

/// Images shared by one scene's materials, by texture path.
#[derive(Default)]
pub struct Images {
    pub list: Vec<Image>,
    by_path: HashMap<String, usize>,
    pub problems: Vec<String>,
}

impl Images {
    pub fn get(&mut self, loader: &Loader, ctx: &Rc<Resource>, v: &Var) -> Option<usize> {
        if matches!(v, Var::Nil) {
            return None;
        }
        match loader.texture(ctx, v) {
            Ok((path, png)) => {
                if let Some(&i) = self.by_path.get(&path) {
                    return Some(i);
                }
                let name = path.rsplit('/').next().unwrap_or(&path).to_string();
                self.list.push(Image { name, png });
                self.by_path.insert(path, self.list.len() - 1);
                Some(self.list.len() - 1)
            }
            Err(e) => {
                self.problems.push(format!("texture: {e}"));
                None
            }
        }
    }
}

pub(crate) fn color(v: Option<&Var>) -> Option<[f32; 4]> {
    v.and_then(|v| v.reals()).filter(|r| r.len() == 4).map(|r| [r[0] as f32, r[1] as f32, r[2] as f32, r[3] as f32])
}

pub fn convert(loader: &Loader, target: &Target, images: &mut Images) -> Material {
    let Target::Res(ctx, i) = target else {
        return Material::named("missing");
    };
    let res: &Res = &ctx.resources[*i];
    let name = res.get("resource_name").and_then(|v| v.str()).unwrap_or(&res.class).to_string();
    let mut m = Material::named(name);
    m.shader = res.class.clone();
    let f = |k: &str| res.get(k).and_then(|v| v.float());
    if res.class == "ShaderMaterial" {
        m.shader = match res.get("shader") {
            Some(Var::Ext(i)) => ctx.external.get(*i).map(|e| e.path.clone()).unwrap_or_default(),
            Some(Var::ExtPath { path, .. }) => path.clone(),
            Some(Var::Sub(_)) => "ShaderMaterial (embedded shader)".into(),
            _ => "ShaderMaterial".into(),
        };
        let mut best: Option<(i32, usize)> = None;
        for (k, v) in &res.props {
            let Some(p) = k.strip_prefix("shader_parameter/") else { continue };
            if let Some(c) = color(Some(v)) {
                if ["albedo", "color", "base_color", "albedo_color", "tint"].contains(&p) {
                    m.base_color = c;
                }
                continue;
            }
            if !matches!(v, Var::Ext(_) | Var::Sub(_) | Var::ExtPath { .. }) {
                continue;
            }
            let Some(t) = images.get(loader, ctx, v) else { continue };
            m.textures.push((p.to_string(), t));
            let l = p.to_lowercase();
            let rank = if ["albedo", "texture_albedo", "albedo_texture", "main_texture", "base_texture", "diffuse"]
                .iter()
                .any(|a| l == *a)
            {
                3
            } else if ["albedo", "diffuse", "color", "base", "main", "tex"].iter().any(|a| l.contains(a))
                && !["normal", "noise", "mask", "emission", "rough", "metal", "ramp", "depth"].iter().any(|a| l.contains(a))
            {
                2
            } else {
                0
            };
            if l.contains("normal") && m.normal_texture.is_none() {
                m.normal_texture = Some(t);
            } else if l.contains("emission") && m.emissive_texture.is_none() {
                m.emissive_texture = Some(t);
            }
            if rank > 0 && best.is_none_or(|(r, _)| rank > r) {
                best = Some((rank, t));
            }
        }
        m.base_color_texture = best.map(|b| b.1);
        return m;
    }
    // BaseMaterial3D
    if let Some(c) = color(res.get("albedo_color")) {
        m.base_color = c;
    }
    m.metallic = f("metallic").unwrap_or(0.0) as f32;
    m.roughness = f("roughness").unwrap_or(1.0) as f32;
    let mut tex = |k: &str, m: &mut Material| -> Option<usize> {
        let t = res.get(k).and_then(|v| images.get(loader, ctx, v))?;
        m.textures.push((k.to_string(), t));
        Some(t)
    };
    m.base_color_texture = tex("albedo_texture", &mut m);
    tex("metallic_texture", &mut m);
    tex("roughness_texture", &mut m);
    tex("ao_texture", &mut m);
    if res.get("normal_enabled").and_then(|v| v.int()).unwrap_or(0) != 0 {
        m.normal_texture = tex("normal_texture", &mut m);
    }
    if res.get("emission_enabled").and_then(|v| v.int()).unwrap_or(0) != 0 {
        let e = color(res.get("emission")).unwrap_or([0.0, 0.0, 0.0, 1.0]);
        let k = f("emission_energy_multiplier").unwrap_or(1.0) as f32;
        m.emissive = [e[0] * k, e[1] * k, e[2] * k];
        m.emissive_texture = tex("emission_texture", &mut m);
        if m.emissive_texture.is_some() && m.emissive == [0.0; 3] {
            m.emissive = [k; 3];
        }
    }
    m.alpha = match res.get("transparency").and_then(|v| v.int()).unwrap_or(0) {
        1 | 4 => AlphaMode::Blend,
        2 | 3 => AlphaMode::Mask(f("alpha_scissor_threshold").unwrap_or(0.5) as f32),
        _ => AlphaMode::Opaque,
    };
    m.double_sided = res.get("cull_mode").and_then(|v| v.int()).unwrap_or(0) == 2;
    m.unlit = res.get("shading_mode").and_then(|v| v.int()).unwrap_or(1) == 0;
    m
}
