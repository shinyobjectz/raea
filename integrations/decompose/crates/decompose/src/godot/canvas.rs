//! Godot's 2D (CanvasItem) nodes, staged as the game draws them (DC4): Node2D transforms in the scene's px with Y
//! turned up, each visible Sprite2D a picture (its region or sheet cell, offset, flips and inherited modulate) in
//! z_index and tree order. TileMaps are not carried yet and say so.

use crate::godot::load::{Loader, Target};
use crate::godot::material::Images;
use crate::godot::rsrc::Var;
use crate::godot::scene::FNode;
use crate::kit::stage::{Art, Picture};
use std::rc::Rc;

/// A 2D node's local transform, when the node is one (its position a Vector2): Godot's Y down becomes Y up, so a
/// rotation turns the other way.
pub fn trs(n: &FNode) -> Option<([f32; 3], [f32; 4], [f32; 3])> {
    if !(n.prop("position", Var::reals).is_some_and(|p| p.len() == 2) || is_2d(&n.class)) {
        return None;
    }
    let [x, y] = real2(n, "position").unwrap_or([0.0, 0.0]);
    let a = -(n.get("rotation").and_then(|(v, _)| v.float()).unwrap_or(0.0) as f32) / 2.0;
    let [sx, sy] = real2(n, "scale").unwrap_or([1.0, 1.0]);
    Some(([x, -y, 0.0], [0.0, 0.0, a.sin(), a.cos()], [sx, sy, 1.0]))
}

fn is_2d(class: &str) -> bool {
    class.ends_with("2D")
        || matches!(class, "Node2D" | "CanvasLayer" | "Parallax2D" | "ParallaxBackground" | "ParallaxLayer")
}

fn color(n: &FNode, k: &str) -> [f32; 4] {
    crate::godot::material::color(n.get(k).map(|(v, _)| v)).unwrap_or([1.0; 4])
}

fn real2(n: &FNode, k: &str) -> Option<[f32; 2]> {
    n.prop(k, Var::reals).filter(|r| r.len() >= 2).map(|r| [r[0] as f32, r[1] as f32])
}

fn png_size(png: &[u8]) -> Option<[f32; 2]> {
    let w = u32::from_be_bytes(png.get(16..20)?.try_into().ok()?);
    let h = u32::from_be_bytes(png.get(20..24)?.try_into().ok()?);
    Some([w as f32, h as f32])
}

/// Every visible Sprite2D as a picture; tile maps and animated sprites noted in `problems`.
pub fn pictures(loader: &Loader, nodes: &[FNode], images: &mut Images, problems: &mut Vec<String>) -> Vec<Picture> {
    let mut out = vec![];
    let mut modulate: Vec<[f32; 4]> = vec![[1.0; 4]; nodes.len()];
    let mut z: Vec<i64> = vec![0; nodes.len()];
    let mut hidden = vec![false; nodes.len()];
    let mut tiles = 0;
    for (i, n) in nodes.iter().enumerate() {
        let up = n.parent.filter(|&p| p < i);
        let pm = up.map(|p| modulate[p]).unwrap_or([1.0; 4]);
        let own = color(n, "modulate");
        modulate[i] = [pm[0] * own[0], pm[1] * own[1], pm[2] * own[2], pm[3] * own[3]];
        let zi = n.prop("z_index", Var::int).unwrap_or(0);
        let relative = n.prop("z_as_relative", Var::int).unwrap_or(1) != 0;
        z[i] = if relative { up.map(|p| z[p]).unwrap_or(0) + zi } else { zi };
        hidden[i] = n.prop("visible", Var::int) == Some(0) || up.is_some_and(|p| hidden[p]);
        if n.class == "TileMap" || n.class == "TileMapLayer" {
            tiles += 1;
        }
        if !(n.class == "Sprite2D" || n.class == "AnimatedSprite2D") || hidden[i] {
            continue;
        }
        let image = if n.class == "Sprite2D" {
            let Some((tv, ctx)) = n.get("texture") else {
                continue;
            };
            images.get(loader, ctx, tv)
        } else {
            animated_frame(loader, n, images)
        };
        let Some(image) = image else { continue };
        let png = Rc::new(images.list[image].png.clone());
        let Some(full) = png_size(&png) else { continue };
        let art = Art { key: format!("godot:{image}"), name: images.list[image].name.clone(), png, px: full };
        // the part of the texture shown: a region, then a sheet's cell
        let (mut rx, mut ry, mut rw, mut rh) = (0.0, 0.0, full[0], full[1]);
        if n.prop("region_enabled", Var::int) == Some(1) {
            if let Some(r) = n.prop("region_rect", Var::reals).filter(|r| r.len() == 4) {
                (rx, ry, rw, rh) = (r[0] as f32, r[1] as f32, r[2] as f32, r[3] as f32);
            }
        }
        let hf = n.prop("hframes", Var::int).unwrap_or(1).max(1);
        let vf = n.prop("vframes", Var::int).unwrap_or(1).max(1);
        let frame = n.prop("frame", Var::int).unwrap_or(0).max(0);
        let (cw, ch) = (rw / hf as f32, rh / vf as f32);
        let (cx, cy) = (rx + (frame % hf) as f32 * cw, ry + (frame / hf % vf) as f32 * ch);
        let crop = [cx / full[0], 1.0 - (cy + ch) / full[1], (cx + cw) / full[0], 1.0 - cy / full[1]];
        let off = real2(n, "offset").unwrap_or([0.0, 0.0]);
        let centered = n.prop("centered", Var::int).unwrap_or(1) != 0;
        let (x0, y1) = if centered { (-cw / 2.0 + off[0], ch / 2.0 - off[1]) } else { (off[0], -off[1]) };
        let m = modulate[i];
        let sm = color(n, "self_modulate");
        let flip = |k: &str| n.prop(k, Var::int) == Some(1);
        out.push(Picture {
            node: i,
            image: art,
            color: [m[0] * sm[0], m[1] * sm[1], m[2] * sm[2], m[3] * sm[3]],
            rect: [x0, y1 - ch, x0 + cw, y1],
            slice: None,
            fill_center: true,
            crop,
            flip: [flip("flip_h"), flip("flip_v")],
            key: (z[i], 0, i as i64),
        });
    }
    if tiles > 0 {
        problems.push(format!("{tiles} tile maps not carried yet: their tiles are not drawn"));
    }
    out
}

/// An AnimatedSprite2D's picture as the game opens on it: its animation's (or "default"'s) frame from its SpriteFrames.
fn animated_frame(loader: &Loader, n: &FNode, images: &mut Images) -> Option<usize> {
    let (fv, ctx) = n.get("sprite_frames")?;
    let Some(Target::Res(r, ri)) = loader.follow(ctx, fv) else {
        return None;
    };
    let want = n.get("animation").and_then(|(v, _)| v.str().map(String::from)).unwrap_or_else(|| "default".into());
    let frame = n.prop("frame", Var::int).unwrap_or(0).max(0) as usize;
    let Some(Var::Array(anims)) = r.resources[ri].get("animations") else {
        return None;
    };
    let field = |d: &Var, k: &str| match d {
        Var::Dict(kv) => kv.iter().find(|(kk, _)| kk.str() == Some(k)).map(|(_, v)| v.clone()),
        _ => None,
    };
    let anim = anims
        .iter()
        .find(|a| field(a, "name").and_then(|v| v.str().map(String::from)).as_deref() == Some(&want))
        .or(anims.first())?;
    let Some(Var::Array(frames)) = field(anim, "frames") else {
        return None;
    };
    let f = frames.get(frame).or(frames.first())?;
    let tex = field(f, "texture")?;
    images.get(loader, &r, &tex)
}
