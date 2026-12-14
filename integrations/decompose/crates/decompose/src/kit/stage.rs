//! A game's scene staged as the game draws it (DC4), whatever engine made it: each picture a node shows (a Unity
//! SpriteRenderer or uGUI Image, a Godot Sprite2D) becomes a quad, or a nine-slice, under that node, stacked in the
//! game's own draw order by a depth offset so any glTF viewer (and raea's Bevy) draws it in the same order; and the
//! scene's manifest, every node by its path with where it stands at rest.

use crate::kit::ScenePoint;
use crate::kit::scene::{AlphaMode, Image, Material, Mesh, Node, Primitive, Scene};
use crate::kit::xform::{self, M34, Trs};
use std::collections::HashMap;
use std::rc::Rc;

/// A picture, decoded once and shared by every node that shows it.
#[derive(Clone)]
pub struct Art {
    /// unique within the scene (the engine's own id for it)
    pub key: String,
    pub name: String,
    pub png: Rc<Vec<u8>>,
    /// px
    pub px: [f32; 2],
}

/// One picture a node draws.
pub struct Picture {
    pub node: usize,
    pub image: Art,
    /// as the engine stores it (sRGB, straight alpha)
    pub color: [f32; 4],
    /// in the node's space: x0, y0, x1, y1
    pub rect: [f32; 4],
    /// a nine-slice's border (left, bottom, right, top): in the node's space, and in the picture's px
    pub slice: Option<([f32; 4], [f32; 4])>,
    pub fill_center: bool,
    /// the share of the picture shown (a sheet's cell, a filled bar): u0, v0, u1, v1 over 0..1 from the bottom left
    pub crop: [f32; 4],
    pub flip: [bool; 2],
    /// the engine's draw order: lower first
    pub key: (i64, i64, i64),
}

/// Every node's world matrix at rest.
pub fn world(s: &Scene) -> Vec<M34> {
    let parent = parents(s);
    let mut out: Vec<Option<M34>> = vec![None; s.nodes.len()];
    fn get(s: &Scene, i: usize, parent: &HashMap<usize, usize>, out: &mut Vec<Option<M34>>) -> M34 {
        if let Some(m) = out[i] {
            return m;
        }
        let n = &s.nodes[i];
        let local = xform::matrix_of(&Trs { t: n.translation, r: n.rotation, s: n.scale });
        let m = match parent.get(&i) {
            Some(&p) => xform::mul(&get(s, p, parent, out), &local),
            None => local,
        };
        out[i] = Some(m);
        m
    }
    (0..s.nodes.len()).map(|i| get(s, i, &parent, &mut out)).collect()
}

/// Where a world matrix puts its node's origin.
pub fn at(m: &M34) -> [f32; 3] {
    [m[0][3] as f32, m[1][3] as f32, m[2][3] as f32]
}

/// A point through a world matrix.
pub fn apply(m: &M34, p: [f32; 3]) -> [f32; 3] {
    [0, 1, 2].map(|r| (0..3).fold(m[r][3], |a, c| a + m[r][c] * p[c] as f64) as f32)
}

pub fn parents(s: &Scene) -> HashMap<usize, usize> {
    s.nodes.iter().enumerate().flat_map(|(p, n)| n.children.iter().map(move |&c| (c, p))).collect()
}

/// A node's path from its scene's root: "Level/Farm/Slots/Slot 3".
pub fn path(s: &Scene, parent: &HashMap<usize, usize>, i: usize) -> String {
    let mut parts = vec![s.nodes[i].name.clone()];
    let mut at = i;
    while let Some(&p) = parent.get(&at) {
        parts.push(s.nodes[p].name.clone());
        at = p;
    }
    parts.reverse();
    parts.join("/")
}

/// The pictures into the scene, each a mesh on a child of its node, deeper in the draw order nearer the camera on +Z.
/// Returns the bounds of what they draw at rest: min x, min y, max x, max y.
pub fn place(s: &mut Scene, mut pictures: Vec<Picture>) -> Vec<f32> {
    let world = world(s);
    pictures.sort_by_key(|p| p.key);
    let mut b = [f32::MAX, f32::MAX, f32::MIN, f32::MIN];
    for p in &pictures {
        for (x, y) in [(p.rect[0], p.rect[1]), (p.rect[2], p.rect[1]), (p.rect[2], p.rect[3]), (p.rect[0], p.rect[3])] {
            let w = apply(&world[p.node], [x, y, 0.0]);
            b = [b[0].min(w[0]), b[1].min(w[1]), b[2].max(w[0]), b[3].max(w[1])];
        }
    }
    let step = (b[2] - b[0]).max(b[3] - b[1]).max(1e-3) * 2e-5;
    let mut images: HashMap<String, usize> = HashMap::new();
    let mut materials: HashMap<(usize, [u16; 4]), usize> = HashMap::new();
    for (rank, p) in pictures.iter().enumerate() {
        let image = *images.entry(p.image.key.clone()).or_insert_with(|| {
            s.images.push(Image { name: p.image.name.clone(), png: (*p.image.png).clone() });
            s.images.len() - 1
        });
        let q = p.color.map(|v| (v.clamp(0.0, 1.0) * 1000.0) as u16);
        let material = *materials.entry((image, q)).or_insert_with(|| {
            let mut m = Material::named(&p.image.name);
            m.shader = "sprite".into();
            m.base_color = [linear(p.color[0]), linear(p.color[1]), linear(p.color[2]), p.color[3].clamp(0.0, 1.0)];
            m.base_color_texture = Some(image);
            m.unlit = true;
            m.double_sided = true;
            m.alpha = AlphaMode::Blend;
            s.materials.push(m);
            s.materials.len() - 1
        });
        s.meshes.push(quad(&p.image.name, p, material));
        let mut q = Node::named(format!("{} picture", s.nodes[p.node].name));
        q.mesh = Some(s.meshes.len() - 1);
        if p.flip[0] {
            q.scale[0] = -1.0;
        }
        if p.flip[1] {
            q.scale[1] = -1.0;
        }
        // its depth: the draw order, whatever depth its node already has
        let m = &world[p.node];
        if m[2][2].abs() > 1e-6 {
            q.translation[2] = ((rank as f32 * step) as f64 - m[2][3]) as f32 / m[2][2] as f32;
        }
        s.nodes.push(q);
        let qi = s.nodes.len() - 1;
        s.nodes[p.node].children.push(qi);
    }
    b.to_vec()
}

/// The quad (or nine-slice) of one picture, in its node's space.
fn quad(name: &str, p: &Picture, material: usize) -> Mesh {
    let [x0, y0, x1, y1] = p.rect;
    let [cu0, cv0, cu1, cv1] = p.crop;
    let (xs, us, ys, vs) = match p.slice {
        Some(([l, b, r, t], [pl, pb, pr, pt])) => {
            // a rect smaller than its border shrinks the border, as the engines do
            let (w, h) = (x1 - x0, y1 - y0);
            let sx = if l + r > w && l + r > 0.0 { w / (l + r) } else { 1.0 };
            let sy = if b + t > h && b + t > 0.0 { h / (b + t) } else { 1.0 };
            let (pw, ph) = (p.image.px[0].max(1.0), p.image.px[1].max(1.0));
            (
                vec![x0, x0 + l * sx, x1 - r * sx, x1],
                vec![0.0, pl / pw, 1.0 - pr / pw, 1.0],
                vec![y0, y0 + b * sy, y1 - t * sy, y1],
                vec![0.0, pb / ph, 1.0 - pt / ph, 1.0],
            )
        }
        None => (vec![x0, x1], vec![cu0, cu1], vec![y0, y1], vec![cv0, cv1]),
    };
    let mut m = Mesh { name: name.to_string(), ..Default::default() };
    let cols = xs.len();
    let mut uv = vec![];
    for j in 0..ys.len() {
        for i in 0..cols {
            m.positions.push([xs[i], ys[j], 0.0]);
            // glTF's v runs down from the picture's top
            uv.push([us[i], 1.0 - vs[j]]);
        }
    }
    m.uv0 = Some(uv);
    let mut idx = vec![];
    for j in 0..ys.len() - 1 {
        for i in 0..cols - 1 {
            if p.slice.is_some() && !p.fill_center && i == 1 && j == 1 {
                continue;
            }
            let a = (j * cols + i) as u32;
            let (b, c, e) = (a + 1, a + 1 + cols as u32, a + cols as u32);
            idx.extend_from_slice(&[a, b, c, a, c, e]);
        }
    }
    m.primitives.push(Primitive { indices: idx, material: Some(material) });
    m
}

/// A scene's manifest (scenes/ID.json): what a composition re-staging it needs.
#[allow(clippy::too_many_arguments)]
pub fn manifest(
    id: &str,
    s: &Scene,
    bounds: &[f32],
    camera: Option<&serde_json::Value>,
    texts: &[ScenePoint],
    effects: &[ScenePoint],
    nodes: &[serde_json::Value],
    units: &str,
) -> Vec<u8> {
    let v = serde_json::json!({
        "scene": id,
        "axes": "glTF's: X right, Y up; a camera on +Z looking down -Z sees a 2D scene as its player does",
        "units": units,
        "bounds": bounds,
        "camera": camera,
        "animations": s.animations.iter().map(|a| a.name.clone()).collect::<Vec<_>>(),
        "texts": texts,
        "effects": effects,
        "nodes": nodes,
    });
    serde_json::to_vec_pretty(&v).unwrap_or_default()
}

/// sRGB to linear, for glTF's baseColorFactor.
fn linear(c: f32) -> f32 {
    let c = c.clamp(0.0, 1.0);
    if c <= 0.04045 { c / 12.92 } else { ((c + 0.055) / 1.055).powf(2.4) }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn art() -> Art {
        Art { key: "a".into(), name: "a".into(), png: Rc::new(vec![]), px: [100.0, 50.0] }
    }

    fn pic(node: usize, key: i64) -> Picture {
        Picture {
            node,
            image: art(),
            color: [1.0; 4],
            rect: [-1.0, -0.5, 1.0, 0.5],
            slice: None,
            fill_center: true,
            crop: [0.0, 0.0, 1.0, 1.0],
            flip: [false; 2],
            key: (0, key, 0),
        }
    }

    #[test]
    fn later_in_the_draw_order_is_nearer_the_camera() {
        let mut s = Scene::default();
        for n in ["root", "back", "front"] {
            s.nodes.push(Node::named(n));
        }
        s.nodes[0].children = vec![1, 2];
        s.roots = vec![0];
        // the front node sits behind in the engine's own depth: the draw order still wins
        s.nodes[2].translation[2] = -5.0;
        let b = place(&mut s, vec![pic(2, 1), pic(1, 0)]);
        assert_eq!(b, vec![-1.0, -0.5, 1.0, 0.5]);
        let w = world(&s);
        let depth = |name: &str| at(&w[s.nodes.iter().position(|n| n.name == name).unwrap()])[2];
        assert!(depth("front picture") > depth("back picture"));
    }

    #[test]
    fn a_nine_slice_keeps_its_corners_and_can_drop_its_centre() {
        let mut p = pic(0, 0);
        p.slice = Some(([0.2, 0.1, 0.2, 0.1], [10.0, 5.0, 10.0, 5.0]));
        p.fill_center = false;
        let m = quad("q", &p, 0);
        assert_eq!(m.positions.len(), 16);
        assert_eq!(m.primitives[0].indices.len(), 8 * 6);
        assert!((m.uv0.as_ref().unwrap()[1][0] - 0.1).abs() < 1e-6);
    }
}
