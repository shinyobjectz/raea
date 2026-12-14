//! ue-export's files -> kit scenes. Unreal is left-handed, Z up, centimetres; glTF right-handed, Y up, metres.
//! Swapping Y and Z is the reflection between them: a point (x, y, z) becomes (x, z, y) / 100, a rotation by θ
//! about axis a becomes one by θ about -(ax, az, ay), so a quaternion (x, y, z, w) becomes (-x, -z, -y, w), and
//! triangles change winding. A character facing Unreal's +Y faces glTF's +Z, the front a glTF viewer expects.

use crate::kit::scene::{Animation, Channel, Image, Interpolation, Material, Mesh, Node, Path, Primitive, Scene, Skin};
use crate::kit::xform::{self, M34, Trs};
use serde::Deserialize;
use std::collections::HashMap;
use std::path::Path as FsPath;

#[derive(Deserialize)]
pub struct MeshFile {
    pub kind: String,
    pub name: String,
    pub skeleton: String,
    pub vertices: usize,
    pub indices: usize,
    pub skinned: bool,
    pub sections: Vec<Section>,
    pub materials: Vec<MatFile>,
    pub bones: Vec<Bone>,
}

#[derive(Deserialize)]
pub struct Section {
    pub material: i32,
    pub first: usize,
    pub faces: usize,
}

#[derive(Deserialize, Default)]
pub struct MatFile {
    #[serde(default)]
    pub parameters: serde_json::Value,
    /// For a layered material with no albedo: the mean colour of the layer albedos it samples.
    #[serde(default)]
    pub layer_tint: Option<[f32; 4]>,
    pub slot: Option<String>,
    pub name: Option<String>,
    pub blend: Option<String>,
    pub shading: Option<String>,
    pub diffuse: Option<String>,
    pub normal: Option<String>,
    pub emissive: Option<String>,
    pub color: Option<[f32; 4]>,
}

#[derive(Deserialize)]
pub struct Bone {
    pub name: String,
    pub parent: i32,
    pub t: [f32; 3],
    pub r: [f32; 4],
    pub s: [f32; 3],
}

#[derive(Deserialize)]
pub struct AnimFile {
    pub name: String,
    pub fps: f32,
    pub frames: usize,
    pub additive: bool,
    pub tracks: Vec<Track>,
}

#[derive(Deserialize)]
pub struct Track {
    pub bone: String,
    pub pos: Vec<f32>,
    pub rot: Vec<f32>,
    pub scale: Vec<f32>,
}

pub fn point(p: [f32; 3]) -> [f32; 3] {
    [p[0] * 0.01, p[2] * 0.01, p[1] * 0.01]
}

fn direction(p: [f32; 3]) -> [f32; 3] {
    let v = [p[0], p[2], p[1]];
    let l = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt().max(1e-12);
    [v[0] / l, v[1] / l, v[2] / l]
}

pub fn quat(q: [f32; 4]) -> [f32; 4] {
    [-q[0], -q[2], -q[1], q[3]]
}

fn scale(s: [f32; 3]) -> [f32; 3] {
    [s[0], s[2], s[1]]
}

fn bone_trs(b: &Bone) -> Trs {
    Trs { t: point(b.t), r: quat(b.r), s: scale(b.s) }
}

fn floats(b: &[u8]) -> impl Iterator<Item = f32> + '_ {
    b.chunks_exact(4).map(|c| f32::from_le_bytes(c.try_into().unwrap()))
}

/// Images shared by one scene, by exporter texture id.
struct Images<'a> {
    dir: &'a FsPath,
    list: Vec<Image>,
    by_id: HashMap<String, usize>,
}

impl Images<'_> {
    fn get(&mut self, id: &Option<String>) -> Option<usize> {
        let id = id.as_ref()?;
        if let Some(&i) = self.by_id.get(id) {
            return Some(i);
        }
        let png = std::fs::read(self.dir.join("textures").join(format!("{id}.png"))).ok()?;
        let name = id.rsplit('_').next().unwrap_or(id).to_string();
        self.list.push(Image { name, png });
        self.by_id.insert(id.clone(), self.list.len() - 1);
        Some(self.list.len() - 1)
    }
}

pub struct Built {
    pub scene: Scene,
    pub triangles: usize,
    pub problems: Vec<String>,
}

/// Clips made for another skeleton whose bones cover this one's (a UE mannequin-compatible rig): that skeleton's
/// rest bones, so a clip can be laid on this one the way Unreal's "Skeleton" translation retargeting does.
pub struct Borrowed<'a> {
    pub from: &'a str,
    pub bones: &'a [Bone],
}

/// One mesh (and, for a skeletal mesh, its skeleton and the clips made for that skeleton, or borrowed from a
/// compatible one) as a scene.
pub fn scene(dir: &FsPath, id: &str, m: &MeshFile, anims: &[AnimFile], borrowed: Option<&Borrowed>) -> Result<Built, String> {
    let bin = std::fs::read(dir.join("meshes").join(format!("{id}.bin"))).map_err(|e| format!("{id}.bin: {e}"))?;
    let n = m.vertices;
    let need = n * (12 + 12 + 8) + if m.skinned { n * 24 } else { 0 } + m.indices * 4;
    if bin.len() < need {
        return Err(format!("{id}.bin: {} bytes, {need} expected", bin.len()));
    }
    let mut at = 0;
    let mut take = |len: usize| {
        let s = &bin[at..at + len];
        at += len;
        s
    };
    let v3 = |b: &[u8]| -> Vec<[f32; 3]> { floats(b).collect::<Vec<_>>().chunks_exact(3).map(|c| [c[0], c[1], c[2]]).collect() };
    let positions: Vec<[f32; 3]> = v3(take(n * 12)).into_iter().map(point).collect();
    let normals: Vec<[f32; 3]> = v3(take(n * 12)).into_iter().map(direction).collect();
    let uv0: Vec<[f32; 2]> = floats(take(n * 8)).collect::<Vec<_>>().chunks_exact(2).map(|c| [c[0], c[1]]).collect();
    let (mut joints, mut weights) = (None, None);
    if m.skinned {
        let mut j = Vec::with_capacity(n);
        let mut w = Vec::with_capacity(n);
        for v in take(n * 24).chunks_exact(24) {
            let b: Vec<u16> = v[..8].chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
            let f: Vec<f32> = floats(&v[8..]).collect();
            let sum = f.iter().sum::<f32>().max(1e-9);
            j.push([b[0], b[1], b[2], b[3]]);
            w.push([f[0] / sum, f[1] / sum, f[2] / sum, f[3] / sum]);
        }
        joints = Some(j);
        weights = Some(w);
    }
    let indices: Vec<u32> = take(m.indices * 4).chunks_exact(4).map(|c| u32::from_le_bytes(c.try_into().unwrap())).collect();

    let mut sc = Scene { name: m.name.clone(), ..Default::default() };
    let mut images = Images { dir, list: vec![], by_id: HashMap::new() };
    for mf in &m.materials {
        sc.materials.push(material(mf, &mut images));
    }
    let mut mesh = Mesh { name: m.name.clone(), positions, normals: Some(normals), uv0: Some(uv0), joints, weights, ..Default::default() };
    let mut triangles = 0;
    for s in &m.sections {
        let end = (s.first + s.faces * 3).min(indices.len());
        let mut tri: Vec<u32> = indices[s.first.min(end)..end].to_vec();
        for t in tri.chunks_exact_mut(3) {
            t.swap(1, 2);
        }
        triangles += tri.len() / 3;
        let material = (s.material >= 0 && (s.material as usize) < sc.materials.len()).then_some(s.material as usize);
        mesh.primitives.push(Primitive { indices: tri, material });
    }
    sc.meshes.push(mesh);

    // root, then the mesh node, then bones (under the root, beside the mesh, as glTF skins like)
    sc.nodes.push(Node::named(&m.name));
    sc.roots.push(0);
    let mut mesh_node = Node::named(format!("{}_mesh", m.name));
    mesh_node.mesh = Some(0);
    sc.nodes.push(mesh_node);
    sc.nodes[0].children.push(1);
    let mut problems = vec![];
    if m.skinned && !m.bones.is_empty() {
        let base = sc.nodes.len();
        let mut globals: Vec<M34> = Vec::with_capacity(m.bones.len());
        for (i, b) in m.bones.iter().enumerate() {
            let t = bone_trs(b);
            let mut node = Node::named(&b.name);
            (node.translation, node.rotation, node.scale) = (t.t, t.r, t.s);
            sc.nodes.push(node);
            let local = xform::matrix_of(&t);
            let parent = (b.parent >= 0 && (b.parent as usize) < i).then_some(b.parent as usize);
            match parent {
                Some(p) => {
                    sc.nodes[base + p].children.push(base + i);
                    globals.push(xform::mul(&globals[p], &local));
                }
                None => {
                    sc.nodes[0].children.push(base + i);
                    globals.push(local);
                }
            }
        }
        sc.skins.push(Skin {
            joints: (0..m.bones.len()).map(|i| base + i).collect(),
            inverse_bind: globals.iter().map(|g| xform::column_major(&xform::inverse(g))).collect(),
            skeleton: Some(base),
        });
        sc.nodes[1].skin = Some(0);
        let by_name: HashMap<&str, usize> = m.bones.iter().enumerate().map(|(i, b)| (b.name.as_str(), base + i)).collect();
        for a in anims {
            if a.additive {
                problems.push(format!("{}: additive clip left out", a.name));
                continue;
            }
            sc.animations.push(match borrowed {
                None => clip(a, &by_name, None),
                Some(b) => clip(a, &by_name, Some(&retarget(b.bones, &m.bones))),
            });
        }
        if let Some(b) = borrowed.filter(|_| !sc.animations.is_empty()) {
            problems.push(format!("clips borrowed from {} by bone name (rotations; root and pelvis moves scaled)", b.from));
        }
    }
    sc.images = images.list;
    Ok(Built { scene: sc, triangles, problems })
}

fn material(mf: &MatFile, images: &mut Images) -> Material {
    let mut m = Material::named(mf.name.clone().or(mf.slot.clone()).unwrap_or_default());
    m.shader = format!("{} {}", mf.shading.as_deref().unwrap_or(""), mf.blend.as_deref().unwrap_or("")).trim().to_string();
    if let Some(c) = mf.color {
        m.base_color = c;
    } else if let (None, Some(t)) = (&mf.diffuse, mf.layer_tint) {
        m.base_color = t;
    } else if mf.diffuse.is_none() {
        // a layered material (masks blending tiled layers) has no albedo map to point at: a neutral tone reads as
        // a surface where white reads as missing; baking its layers is still to do
        m.base_color = [0.42, 0.40, 0.38, 1.0];
    }
    m.base_color_texture = images.get(&mf.diffuse);
    m.normal_texture = images.get(&mf.normal);
    m.emissive_texture = images.get(&mf.emissive);
    if m.emissive_texture.is_some() {
        m.emissive = [1.0; 3];
    }
    for (k, t) in [("diffuse", m.base_color_texture), ("normal", m.normal_texture), ("emissive", m.emissive_texture)] {
        if let Some(t) = t {
            m.textures.push((k.to_string(), t));
        }
    }
    let blend = mf.blend.as_deref().unwrap_or("");
    if blend.contains("Masked") {
        m.alpha = crate::kit::scene::AlphaMode::Mask(0.333);
    } else if blend.contains("Translucent") || blend.contains("Additive") {
        m.alpha = crate::kit::scene::AlphaMode::Blend;
    }
    // "Unlit" is also what an instance reports when its shading model is not read (one sample character's lit skin,
    // armour and drums said it), so it is believed only for see-through FX; an opaque surface keeps its light and normal map
    let see_through = !matches!(m.alpha, crate::kit::scene::AlphaMode::Opaque | crate::kit::scene::AlphaMode::Mask(_));
    m.unlit = mf.shading.as_deref() == Some("MSM_Unlit") && see_through && m.base_color_texture.is_some();
    if see_through && m.base_color_texture.is_none() && mf.color.is_none() {
        // a translucent overlay with nothing to draw (tear lines, eye occlusion) would be a grey smear
        m.base_color[3] = 0.0;
    }
    m.roughness = 0.6;
    m.params = mf.parameters.clone();
    m
}

/// For a borrowed clip: the bones whose moves are kept, and how much to scale them (target pelvis height over the
/// source's). Other bones keep their own rest translation, so the target's proportions hold.
struct Retarget {
    keep: Vec<String>,
    scale: f32,
}

fn retarget(source: &[Bone], target: &[Bone]) -> Retarget {
    let height = |bones: &[Bone]| {
        let mut i = bones.iter().position(|b| b.name.eq_ignore_ascii_case("pelvis"));
        let mut z = 0.0;
        while let Some(j) = i {
            z += bones[j].t[2];
            i = (bones[j].parent >= 0).then_some(bones[j].parent as usize);
        }
        z
    };
    let (s, t) = (height(source), height(target));
    let root = target.first().map(|b| b.name.clone()).unwrap_or_default();
    Retarget { keep: vec![root, "pelvis".into()], scale: if s.abs() > 1e-3 && t.abs() > 1e-3 { t / s } else { 1.0 } }
}

fn clip(a: &AnimFile, bones: &HashMap<&str, usize>, retarget: Option<&Retarget>) -> Animation {
    let dt = if a.fps > 0.0 { 1.0 / a.fps } else { 1.0 / 30.0 };
    let times: Vec<f32> = (0..a.frames).map(|f| f as f32 * dt).collect();
    let mut channels = vec![];
    for t in &a.tracks {
        let Some(&node) = bones.get(t.bone.as_str()) else { continue };
        let moves = retarget.map(|r| r.keep.iter().any(|k| k.eq_ignore_ascii_case(&t.bone)).then_some(r.scale));
        let pos: Vec<f32> = match moves {
            Some(None) => vec![], // borrowed: this bone keeps its rest translation
            m => t.pos.chunks_exact(3).flat_map(|p| point([p[0], p[1], p[2]]).map(|x| x * m.flatten().unwrap_or(1.0))).collect(),
        };
        let mut rot: Vec<f32> = Vec::with_capacity(t.rot.len());
        let mut prev: Option<[f32; 4]> = None;
        for q in t.rot.chunks_exact(4) {
            let mut q = quat([q[0], q[1], q[2], q[3]]);
            let l = q.iter().map(|x| x * x).sum::<f32>().sqrt().max(1e-12);
            q = q.map(|x| x / l);
            if prev.is_some_and(|p| (0..4).map(|i| p[i] * q[i]).sum::<f32>() < 0.0) {
                q = q.map(|x| -x);
            }
            prev = Some(q);
            rot.extend_from_slice(&q);
        }
        let scl: Vec<f32> = t.scale.chunks_exact(3).flat_map(|s| scale([s[0], s[1], s[2]])).collect();
        for (path, values) in [(Path::Translation, pos), (Path::Rotation, rot), (Path::Scale, scl)] {
            let per = if path == Path::Rotation { 4 } else { 3 };
            if values.len() == times.len() * per && !times.is_empty() {
                channels.push(Channel { node, path, interpolation: Interpolation::Linear, times: times.clone(), values });
            }
        }
    }
    Animation { name: a.name.clone(), channels }
}
