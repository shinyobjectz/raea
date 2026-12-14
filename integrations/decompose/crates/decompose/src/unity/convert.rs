//! unity-rs's model IR -> kit Scene. Unity is left-handed; glTF right-handed: positions, normals and translations
//! mirror X, quaternions become (x, -y, -z, w), triangles reverse their winding and bind poses get S·B·S
//! (S = diag(-1, 1, 1, 1)), which is the same mirror unity-rs already applies to animation tracks. UV v flips
//! (Unity's v = 0 is the bottom row).

use crate::unity::bones;
use crate::kit::scene::{self, Channel, Interpolation, Node, Path, Primitive, Scene};
use std::collections::HashMap;
use unity_rs_core::model_animation::ModelAnimationSet;
use unity_rs_core::model_ir::{ModelIr, ModelRendererKind};
use unity_rs_core::scene_hierarchy::SceneObjectKey;
use unity_rs_core::scene_textures::{SceneTextureSet, TextureSlot};

/// What a conversion found, for the entity's tags and the kit's skip list.
#[derive(Default)]
pub struct Notes {
    pub skinned: bool,
    pub triangles: usize,
    pub problems: Vec<String>,
}

pub fn scene(name: &str, ir: &ModelIr, clips: &ModelAnimationSet, tex: &SceneTextureSet) -> (Scene, Notes) {
    let mut s = Scene { name: name.to_string(), ..Default::default() };
    let mut notes = Notes::default();
    let index: HashMap<SceneObjectKey, usize> = ir.nodes.iter().enumerate().map(|(i, n)| (n.object, i)).collect();

    for n in &ir.nodes {
        let mut node = Node::named(&n.name);
        if let Some(t) = &n.transform {
            node.translation = [-t.local_position.x, t.local_position.y, t.local_position.z];
            node.rotation = normalized([t.local_rotation.x, -t.local_rotation.y, -t.local_rotation.z, t.local_rotation.w]);
            node.scale = [t.local_scale.x, t.local_scale.y, t.local_scale.z];
        }
        node.children = n.children.iter().filter_map(|c| index.get(c).copied()).collect();
        s.nodes.push(node);
    }
    s.roots = ir.roots.iter().filter_map(|r| index.get(r).copied()).collect();

    let bone_index = bones::Index::build(ir);
    let mut images: HashMap<usize, usize> = HashMap::new();
    let mut materials: HashMap<SceneObjectKey, usize> = HashMap::new();
    let mut meshes: HashMap<(SceneObjectKey, Vec<Option<usize>>), usize> = HashMap::new();

    for (ni, n) in ir.nodes.iter().enumerate() {
        for (ri, r) in n.renderers.iter().enumerate() {
            let Some(mesh_key) = r.mesh else { continue };
            let Some(m) = ir.mesh(mesh_key) else {
                notes.problems.push(format!("{}: mesh not loaded", n.name));
                continue;
            };
            let mats: Vec<Option<usize>> = r
                .materials
                .iter()
                .map(|k| k.and_then(|k| material(&mut s, ir, tex, k, &mut materials, &mut images)))
                .collect();
            let mesh_index = match meshes.get(&(mesh_key, mats.clone())) {
                Some(&i) => i,
                None => match mesh(&m.mesh, &mats) {
                    Ok(converted) => {
                        notes.triangles += converted.primitives.iter().map(|p| p.indices.len() / 3).sum::<usize>();
                        s.meshes.push(converted);
                        meshes.insert((mesh_key, mats), s.meshes.len() - 1);
                        s.meshes.len() - 1
                    }
                    Err(e) => {
                        notes.problems.push(format!("{}: {e}", n.name));
                        continue;
                    }
                },
            };
            // glTF gives a node one mesh: the first renderer goes on the node, more go on child nodes
            let target = if ri == 0 {
                ni
            } else {
                s.nodes.push(Node::named(format!("{} renderer {ri}", n.name)));
                let child = s.nodes.len() - 1;
                s.nodes[ni].children.push(child);
                child
            };
            s.nodes[target].mesh = Some(mesh_index);
            if let ModelRendererKind::SkinnedMeshRenderer { bones } = &r.kind {
                if m.mesh.skin.is_some() && !m.mesh.bind_poses.is_empty() {
                    match bones::resolve(ir, &bone_index, bones, &m.mesh) {
                        Some(found) => {
                            // a bone that resolves neither way hangs off the renderer's node: its few weights stay
                            // put rather than the whole mesh losing its skin
                            let joints = found.iter().map(|j| j.unwrap_or(target)).collect();
                            let inverse_bind = m.mesh.bind_poses.iter().map(|b| mirror_transpose(b)).collect();
                            s.skins.push(scene::Skin { joints, inverse_bind, skeleton: None });
                            s.nodes[target].skin = Some(s.skins.len() - 1);
                            notes.skinned = true;
                        }
                        None => notes.problems.push(format!("{}: skin bones don't resolve (drawn unskinned)", n.name)),
                    }
                }
            }
        }
    }
    // a skinned mesh's vertex data is useless without its skin: drop JOINTS/WEIGHTS where no skin attached
    let skinned_meshes: Vec<usize> = s.nodes.iter().filter(|n| n.skin.is_some()).filter_map(|n| n.mesh).collect();
    for (i, m) in s.meshes.iter_mut().enumerate() {
        if !skinned_meshes.contains(&i) {
            m.joints = None;
            m.weights = None;
        }
    }

    for clip in &clips.clips {
        let mut a = scene::Animation { name: clip.name.clone(), channels: vec![] };
        for t in &clip.tracks {
            let Some(&node) = index.get(&t.node) else { continue };
            if !t.translations.is_empty() {
                a.channels.push(Channel {
                    node, path: Path::Translation, interpolation: Interpolation::Linear,
                    times: t.translations.iter().map(|k| k.time).collect(),
                    values: t.translations.iter().flat_map(|k| k.value).collect(),
                });
            }
            if !t.rotations.is_empty() {
                let mut prev = [0.0, 0.0, 0.0, 1.0];
                let mut values = Vec::with_capacity(t.rotations.len() * 4);
                for k in &t.rotations {
                    let mut q = euler_xyz_degrees(k.value);
                    if dot(q, prev) < 0.0 {
                        q = [-q[0], -q[1], -q[2], -q[3]];
                    }
                    values.extend_from_slice(&q);
                    prev = q;
                }
                a.channels.push(Channel {
                    node, path: Path::Rotation, interpolation: Interpolation::Linear,
                    times: t.rotations.iter().map(|k| k.time).collect(), values,
                });
            }
            if !t.scalings.is_empty() {
                a.channels.push(Channel {
                    node, path: Path::Scale, interpolation: Interpolation::Linear,
                    times: t.scalings.iter().map(|k| k.time).collect(),
                    values: t.scalings.iter().flat_map(|k| k.value).collect(),
                });
            }
        }
        if !clip.blend_shapes.is_empty() {
            notes.problems.push(format!("clip {}: blend shape tracks not carried yet", clip.name));
        }
        if !a.channels.is_empty() {
            s.animations.push(a);
        }
    }
    (s, notes)
}

fn mesh(m: &unity_rs_core::mesh::Mesh, mats: &[Option<usize>]) -> Result<scene::Mesh, String> {
    let n = m.vertices.len();
    let mut out = scene::Mesh {
        name: m.name.clone(),
        positions: m.vertices.iter().map(mirror_x).collect(),
        normals: m.normals.as_ref().filter(|v| v.len() == n).map(|v| v.iter().map(mirror_x).collect()),
        uv0: m.uv0.as_ref().filter(|v| v.len() == n).map(|v| v.iter().map(|v| [v[0], 1.0 - v[1]]).collect()),
        ..Default::default()
    };
    if let Some(skin) = m.skin.as_ref().filter(|s| s.len() == n) {
        out.joints = Some(skin.iter().map(|w| w.bone_indices.map(|i| i.min(u16::MAX as u32) as u16)).collect());
        out.weights = Some(skin.iter().map(|w| {
            let sum: f32 = w.weights.iter().sum();
            if sum > 0.0 { w.weights.map(|x| x / sum) } else { [1.0, 0.0, 0.0, 0.0] }
        }).collect());
    }
    if let Some(bs) = &m.blend_shapes {
        for ch in &bs.channels {
            // the channel's last frame is its full-weight shape
            let Some(frame) = ch.frame_count.checked_sub(1).and_then(|f| bs.frames.get(ch.frame_index + f)) else { continue };
            let mut positions = vec![[0.0f32; 3]; n];
            let start = frame.first_vertex as usize;
            for v in bs.vertices.iter().skip(start).take(frame.vertex_count as usize) {
                if let Some(p) = positions.get_mut(v.index as usize) {
                    *p = [-v.vertex[0], v.vertex[1], v.vertex[2]];
                }
            }
            out.morphs.push(scene::Morph { name: ch.name.clone(), positions });
        }
    }
    for (i, sub) in m.sub_meshes.iter().enumerate() {
        if sub.indices.len() % 3 != 0 {
            return Err(format!("submesh {i} has {} indices, not whole triangles", sub.indices.len()));
        }
        let mut indices = sub.indices.clone();
        for t in indices.chunks_exact_mut(3) {
            t.swap(1, 2);
        }
        out.primitives.push(Primitive { indices, material: mats.get(i).copied().flatten() });
    }
    Ok(out)
}

fn material(
    s: &mut Scene,
    ir: &ModelIr,
    tex: &SceneTextureSet,
    key: SceneObjectKey,
    done: &mut HashMap<SceneObjectKey, usize>,
    images: &mut HashMap<usize, usize>,
) -> Option<usize> {
    if let Some(&i) = done.get(&key) {
        return Some(i);
    }
    let src = &ir.material(key)?.material;
    let mut m = scene::Material::named(&src.name);
    m.shader = src.valid_keywords.join(" ");
    let colors = &src.saved_properties.colors;
    if let Some(c) = colors.iter().find(|c| c.name == "_BaseColor" || c.name == "_Color") {
        m.base_color = c.value;
    }
    if let Some(c) = colors.iter().find(|c| c.name == "_EmissionColor") {
        m.emissive = [c.value[0], c.value[1], c.value[2]];
    }
    // every binding is kept (property -> image) so a look can be matched later (matcaps, ramps, masks); the albedo
    // is picked by property name, then by file name, never a normal map, matcap, ramp or noise
    let mut albedo: Option<(u8, usize)> = None;
    for b in tex.bindings_for(key) {
        let Some(t) = tex.textures.get(b.texture) else { continue };
        let image = *images.entry(b.texture).or_insert_with(|| {
            s.images.push(scene::Image { name: t.file_name.clone(), png: t.encoded.clone() });
            s.images.len() - 1
        });
        m.textures.push((b.property.clone(), image));
        match tex_role(&b.property, &t.file_name, b.slot) {
            TexRole::Normal => _ = m.normal_texture.get_or_insert(image),
            TexRole::Emission => m.emissive_texture = Some(image),
            TexRole::Other => {}
            TexRole::Albedo(rank) => {
                if albedo.is_none_or(|(r, _)| rank < r) {
                    albedo = Some((rank, image));
                }
            }
        }
    }
    m.base_color_texture = albedo.map(|(_, i)| i);
    s.materials.push(m);
    done.insert(key, s.materials.len() - 1);
    Some(s.materials.len() - 1)
}

/// What a material's texture is for, by its property and file name.
pub(super) enum TexRole {
    Normal,
    Emission,
    /// a matcap, ramp, noise, mask, gradient, lut, shadow, cube, reflection or detail map: never the picture
    Other,
    /// the picture: Unity's names rank 0, any "albedo/diffuse/base/main/color" property 1, whatever is left 2
    Albedo(u8),
}

pub(super) fn tex_role(property: &str, file: &str, slot: Option<TextureSlot>) -> TexRole {
    let (p, f) = (property.to_lowercase(), file.to_lowercase());
    let role = |words: &[&str]| words.iter().any(|w| p.contains(w) || f.contains(w));
    let normal_slot = matches!(slot, Some(TextureSlot::NormalMap | TextureSlot::Bump));
    if normal_slot || role(&["normal", "bump", "_nm", "nm.", "texnm"]) {
        TexRole::Normal
    } else if p.contains("emission") || p.contains("emissive") {
        TexRole::Emission
    } else if p.starts_with("unity_")
        || role(&["matcap", "ramp", "noise", "mask", "gradient", "lut", "shadow", "cube", "reflect", "detail"])
    {
        TexRole::Other
    } else if p == "_maintex" || p == "_basemap" || slot == Some(TextureSlot::Diffuse) {
        TexRole::Albedo(0)
    } else if ["albedo", "diffuse", "base", "main", "color", "tex"].iter().any(|w| p.contains(w)) {
        TexRole::Albedo(1)
    } else {
        TexRole::Albedo(2)
    }
}

/// unity-rs's track rotations are Euler degrees decomposed as R = Rz·Ry·Rx: back to a quaternion.
/// A position or direction mirrored in X, Unity's left hand to glTF's right.
fn mirror_x(v: &[f32; 3]) -> [f32; 3] {
    [-v[0], v[1], v[2]]
}

pub(super) fn euler_xyz_degrees(e: [f32; 3]) -> [f32; 4] {
    let (x, y, z) = (e[0].to_radians() * 0.5, e[1].to_radians() * 0.5, e[2].to_radians() * 0.5);
    let (sx, cx, sy, cy, sz, cz) = (x.sin(), x.cos(), y.sin(), y.cos(), z.sin(), z.cos());
    // qz * qy * qx
    normalized([
        sx * cy * cz - cx * sy * sz,
        cx * sy * cz + sx * cy * sz,
        cx * cy * sz - sx * sy * cz,
        cx * cy * cz + sx * sy * sz,
    ])
}

fn normalized(q: [f32; 4]) -> [f32; 4] {
    let l = dot(q, q).sqrt();
    if l > 0.0 { q.map(|v| v / l) } else { [0.0, 0.0, 0.0, 1.0] }
}

fn dot(a: [f32; 4], b: [f32; 4]) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]
}

/// A row-major Unity bind pose, mirrored in X and returned column-major for glTF.
fn mirror_transpose(b: &[f32; 16]) -> [f32; 16] {
    let sign = [-1.0f32, 1.0, 1.0, 1.0];
    let mut out = [0.0; 16];
    for row in 0..4 {
        for col in 0..4 {
            out[col * 4 + row] = b[row * 4 + col] * sign[row] * sign[col];
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn euler_round_trip() {
        // 90 degrees about Y alone
        let q = euler_xyz_degrees([0.0, 90.0, 0.0]);
        assert!((q[1] - 0.70710677).abs() < 1e-5 && (q[3] - 0.70710677).abs() < 1e-5, "{q:?}");
        // Z then Y then X order: 90 about X then 90 about Z equals Rz·Rx
        let q = euler_xyz_degrees([90.0, 0.0, 90.0]);
        assert!((q[0] - 0.5).abs() < 1e-5 && (q[1] - 0.5).abs() < 1e-5 && (q[2] - 0.5).abs() < 1e-5, "{q:?}");
    }

    #[test]
    fn texture_roles() {
        // a Shader Graph that tiles its own tread over Unity's Square: the tread is the picture
        assert!(matches!(tex_role("_Texture2D", "Wheel2", None), TexRole::Albedo(_)));
        // an all-in-one sprite shader's effect maps, and Unity's own bindings, never are
        assert!(matches!(tex_role("_DistortTex", "seamlessNoise", None), TexRole::Other));
        assert!(matches!(tex_role("_ShineMask", "shine", None), TexRole::Other));
        assert!(matches!(tex_role("unity_Lightmaps", "", None), TexRole::Other));
        assert!(matches!(tex_role("_MainTex", "hero", None), TexRole::Albedo(0)));
        assert!(matches!(tex_role("_BumpMap", "hero_n", None), TexRole::Normal));
    }
}
