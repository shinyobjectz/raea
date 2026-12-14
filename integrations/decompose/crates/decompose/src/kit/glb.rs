//! Scene -> binary glTF 2.0 (.glb): one buffer, images embedded, KHR_materials_unlit for unlit materials.

use super::scene::{AlphaMode, Interpolation, Path, Scene};
use serde_json::{Value, json};

struct Bin {
    data: Vec<u8>,
    views: Vec<Value>,
    accessors: Vec<Value>,
}

const ARRAY_BUFFER: u32 = 34962;
const ELEMENT_ARRAY_BUFFER: u32 = 34963;
const FLOAT: u32 = 5126;
const UNSIGNED_SHORT: u32 = 5123;
const UNSIGNED_INT: u32 = 5125;

impl Bin {
    fn view(&mut self, bytes: &[u8], target: Option<u32>) -> usize {
        while self.data.len() % 4 != 0 {
            self.data.push(0);
        }
        let mut v = json!({ "buffer": 0, "byteOffset": self.data.len(), "byteLength": bytes.len() });
        if let Some(t) = target {
            v["target"] = json!(t);
        }
        self.data.extend_from_slice(bytes);
        self.views.push(v);
        self.views.len() - 1
    }

    fn floats<const N: usize>(&mut self, items: &[[f32; N]], kind: &str, bounds: bool, target: Option<u32>) -> usize {
        let bytes: Vec<u8> = items.iter().flatten().flat_map(|f| f.to_le_bytes()).collect();
        let view = self.view(&bytes, target);
        let mut a = json!({ "bufferView": view, "componentType": FLOAT, "count": items.len(), "type": kind });
        if bounds && !items.is_empty() {
            let (mut lo, mut hi) = ([f32::MAX; N], [f32::MIN; N]);
            for it in items {
                for i in 0..N {
                    lo[i] = lo[i].min(it[i]);
                    hi[i] = hi[i].max(it[i]);
                }
            }
            a["min"] = json!(lo.to_vec());
            a["max"] = json!(hi.to_vec());
        }
        self.accessors.push(a);
        self.accessors.len() - 1
    }

    fn joints(&mut self, items: &[[u16; 4]]) -> usize {
        let bytes: Vec<u8> = items.iter().flatten().flat_map(|j| j.to_le_bytes()).collect();
        let view = self.view(&bytes, Some(ARRAY_BUFFER));
        self.accessors.push(json!({ "bufferView": view, "componentType": UNSIGNED_SHORT, "count": items.len(), "type": "VEC4" }));
        self.accessors.len() - 1
    }

    fn indices(&mut self, items: &[u32]) -> usize {
        let bytes: Vec<u8> = items.iter().flat_map(|i| i.to_le_bytes()).collect();
        let view = self.view(&bytes, Some(ELEMENT_ARRAY_BUFFER));
        self.accessors.push(json!({ "bufferView": view, "componentType": UNSIGNED_INT, "count": items.len(), "type": "SCALAR" }));
        self.accessors.len() - 1
    }

    fn scalars(&mut self, items: &[f32], bounds: bool) -> usize {
        let one: Vec<[f32; 1]> = items.iter().map(|&f| [f]).collect();
        let a = self.floats(&one, "SCALAR", bounds, None);
        self.accessors[a]["type"] = json!("SCALAR");
        a
    }
}

/// The scene as .glb bytes.
pub fn write(scene: &Scene) -> Result<Vec<u8>, String> {
    let mut bin = Bin { data: vec![], views: vec![], accessors: vec![] };
    let mut unlit_used = false;

    let images: Vec<Value> = scene
        .images
        .iter()
        .map(|im| json!({ "name": im.name, "mimeType": "image/png", "bufferView": bin.view(&im.png, None) }))
        .collect();
    let textures: Vec<Value> = (0..scene.images.len()).map(|i| json!({ "source": i, "sampler": 0 })).collect();

    let materials: Vec<Value> = scene
        .materials
        .iter()
        .map(|m| {
            let mut pbr = json!({ "baseColorFactor": m.base_color, "metallicFactor": m.metallic, "roughnessFactor": m.roughness });
            if let Some(t) = m.base_color_texture {
                pbr["baseColorTexture"] = json!({ "index": t });
            }
            let mut v = json!({ "name": m.name, "pbrMetallicRoughness": pbr, "doubleSided": m.double_sided,
                                "extras": { "shader": m.shader,
                                "textures": m.textures.iter().map(|(k, i)| (k.clone(), json!(i))).collect::<serde_json::Map<_, _>>() } });
            if !m.params.is_null() {
                v["extras"]["params"] = m.params.clone();
            }
            if m.emissive != [0.0; 3] || m.emissive_texture.is_some() {
                v["emissiveFactor"] = json!(if m.emissive == [0.0; 3] { [1.0; 3] } else { m.emissive });
            }
            if let Some(t) = m.emissive_texture {
                v["emissiveTexture"] = json!({ "index": t });
            }
            if let Some(t) = m.normal_texture {
                v["normalTexture"] = json!({ "index": t });
            }
            match m.alpha {
                AlphaMode::Opaque => {}
                AlphaMode::Mask(c) => {
                    v["alphaMode"] = json!("MASK");
                    v["alphaCutoff"] = json!(c);
                }
                AlphaMode::Blend => v["alphaMode"] = json!("BLEND"),
            }
            if m.unlit {
                unlit_used = true;
                v["extensions"] = json!({ "KHR_materials_unlit": {} });
            }
            v
        })
        .collect();

    let mut meshes = Vec::new();
    for m in &scene.meshes {
        let n = m.positions.len();
        let check = |what: &str, len: usize| -> Result<(), String> {
            if len == n { Ok(()) } else { Err(format!("mesh {:?}: {what} has {len} entries for {n} vertices", m.name)) }
        };
        let mut attrs = serde_json::Map::new();
        attrs.insert("POSITION".into(), json!(bin.floats(&m.positions, "VEC3", true, Some(ARRAY_BUFFER))));
        if let Some(v) = &m.normals {
            check("normals", v.len())?;
            attrs.insert("NORMAL".into(), json!(bin.floats(v, "VEC3", false, Some(ARRAY_BUFFER))));
        }
        if let Some(v) = &m.uv0 {
            check("uv0", v.len())?;
            attrs.insert("TEXCOORD_0".into(), json!(bin.floats(v, "VEC2", false, Some(ARRAY_BUFFER))));
        }
        if let Some(v) = &m.colors {
            check("colors", v.len())?;
            attrs.insert("COLOR_0".into(), json!(bin.floats(v, "VEC4", false, Some(ARRAY_BUFFER))));
        }
        if let (Some(j), Some(w)) = (&m.joints, &m.weights) {
            check("joints", j.len())?;
            check("weights", w.len())?;
            attrs.insert("JOINTS_0".into(), json!(bin.joints(j)));
            attrs.insert("WEIGHTS_0".into(), json!(bin.floats(w, "VEC4", false, Some(ARRAY_BUFFER))));
        }
        let targets: Vec<Value> = m
            .morphs
            .iter()
            .map(|t| json!({ "POSITION": bin.floats(&t.positions, "VEC3", true, Some(ARRAY_BUFFER)) }))
            .collect();
        let mut prims = Vec::new();
        for p in &m.primitives {
            if p.indices.iter().any(|&i| i as usize >= n) {
                return Err(format!("mesh {:?}: an index is past its {n} vertices", m.name));
            }
            let mut v = json!({ "attributes": attrs, "indices": bin.indices(&p.indices), "mode": 4 });
            if let Some(mat) = p.material {
                v["material"] = json!(mat);
            }
            if !targets.is_empty() {
                v["targets"] = json!(targets);
            }
            prims.push(v);
        }
        let mut mv = json!({ "name": m.name, "primitives": prims });
        if !m.morphs.is_empty() {
            mv["extras"] = json!({ "targetNames": m.morphs.iter().map(|t| &t.name).collect::<Vec<_>>() });
        }
        meshes.push(mv);
    }

    let skins: Vec<Value> = scene
        .skins
        .iter()
        .map(|s| {
            let ibm = bin.floats(&s.inverse_bind, "MAT4", false, None);
            let mut v = json!({ "joints": s.joints, "inverseBindMatrices": ibm });
            if let Some(k) = s.skeleton {
                v["skeleton"] = json!(k);
            }
            v
        })
        .collect();

    let mut animations = Vec::new();
    for a in &scene.animations {
        let (mut samplers, mut channels) = (vec![], vec![]);
        for c in &a.channels {
            let input = bin.scalars(&c.times, true);
            let output = match c.path {
                Path::Translation | Path::Scale => {
                    let v: Vec<[f32; 3]> = c.values.chunks_exact(3).map(|x| [x[0], x[1], x[2]]).collect();
                    bin.floats(&v, "VEC3", false, None)
                }
                Path::Rotation => {
                    let v: Vec<[f32; 4]> = c.values.chunks_exact(4).map(|x| [x[0], x[1], x[2], x[3]]).collect();
                    bin.floats(&v, "VEC4", false, None)
                }
                Path::Weights => bin.scalars(&c.values, false),
            };
            let interpolation = if c.interpolation == Interpolation::Step { "STEP" } else { "LINEAR" };
            samplers.push(json!({ "input": input, "output": output, "interpolation": interpolation }));
            let path = match c.path {
                Path::Translation => "translation",
                Path::Rotation => "rotation",
                Path::Scale => "scale",
                Path::Weights => "weights",
            };
            channels.push(json!({ "sampler": samplers.len() - 1, "target": { "node": c.node, "path": path } }));
        }
        if !channels.is_empty() {
            animations.push(json!({ "name": a.name, "samplers": samplers, "channels": channels }));
        }
    }

    let nodes: Vec<Value> = scene
        .nodes
        .iter()
        .map(|n| {
            let mut v = json!({ "name": n.name, "translation": n.translation, "rotation": n.rotation, "scale": n.scale });
            if !n.children.is_empty() {
                v["children"] = json!(n.children);
            }
            if let Some(m) = n.mesh {
                v["mesh"] = json!(m);
            }
            if let Some(s) = n.skin {
                v["skin"] = json!(s);
            }
            v
        })
        .collect();

    let mut doc = json!({
        "asset": { "version": "2.0", "generator": "raea decompose" },
        "scene": 0,
        "scenes": [{ "name": scene.name, "nodes": scene.roots }],
        "nodes": nodes,
        "samplers": [{ "magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497 }],
    });
    for (key, list) in [("meshes", meshes), ("materials", materials), ("images", images), ("textures", textures),
                        ("skins", skins), ("animations", animations)] {
        if !list.is_empty() {
            doc[key] = json!(list);
        }
    }
    if unlit_used {
        doc["extensionsUsed"] = json!(["KHR_materials_unlit"]);
    }
    while bin.data.len() % 4 != 0 {
        bin.data.push(0);
    }
    doc["buffers"] = json!([{ "byteLength": bin.data.len() }]);
    doc["bufferViews"] = json!(bin.views);
    doc["accessors"] = json!(bin.accessors);

    let mut text = serde_json::to_vec(&doc).map_err(|e| e.to_string())?;
    while text.len() % 4 != 0 {
        text.push(b' ');
    }
    let total = 12 + 8 + text.len() + 8 + bin.data.len();
    let mut out = Vec::with_capacity(total);
    out.extend_from_slice(b"glTF");
    out.extend_from_slice(&2u32.to_le_bytes());
    out.extend_from_slice(&(total as u32).to_le_bytes());
    out.extend_from_slice(&(text.len() as u32).to_le_bytes());
    out.extend_from_slice(b"JSON");
    out.extend_from_slice(&text);
    out.extend_from_slice(&(bin.data.len() as u32).to_le_bytes());
    out.extend_from_slice(b"BIN\0");
    out.extend_from_slice(&bin.data);
    Ok(out)
}
