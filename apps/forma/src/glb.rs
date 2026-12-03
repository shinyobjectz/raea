//! The .glb forma writes, fixed for a renderer that reads glTF as the spec says (docs/forma.feature FM3, FM4). forma
//! 0.4.4 writes a material's colour as it was typed (sRGB, as a person picks one) into baseColorFactor, which glTF reads
//! as linear, so every colour comes out pale; and it writes one normal per face, so a cylinder shows its facets. The fix
//! converts the colours, and gives each corner the mean of the faces around it that meet its own at under `smooth`
//! degrees, so a box keeps its edges and a cylinder's side turns round. Only the JSON's colours and the normals' bytes
//! change: positions, indices, UVs and the file's layout stay as forma wrote them. A fixed file is marked in
//! asset.extras and left alone after, so fixing twice never darkens it twice.
use serde_json::{Value, json};
use std::collections::{HashMap, HashSet};
use std::path::Path;

type R<T> = Result<T, String>;

/// The mark a fixed file carries in asset.extras.
pub const MARK: &str = "raea_forma";

const JSON: u32 = 0x4E4F_534A;
const BIN: u32 = 0x004E_4942;
const FLOAT: u64 = 5126;

/// What a fix changed.
#[derive(Debug, PartialEq)]
pub struct Fixed {
    /// materials whose colour was made linear
    pub colours: usize,
    /// mesh primitives whose normals were smoothed
    pub primitives: usize,
    /// the file was fixed before and is unchanged
    pub already: bool,
}

/// Fixes a .glb in place (written beside it, then renamed over it).
pub fn fix_file(path: &Path, smooth: Option<f32>) -> R<Fixed> {
    let bytes = std::fs::read(path).map_err(|e| format!("{}: {e}", path.display()))?;
    let (out, fixed) = fix(&bytes, smooth).map_err(|e| format!("{}: {e}", path.display()))?;
    if !fixed.already {
        let tmp = path.with_extension("raea-tmp");
        std::fs::write(&tmp, out).map_err(|e| format!("{}: {e}", tmp.display()))?;
        std::fs::rename(&tmp, path).map_err(|e| format!("{}: {e}", path.display()))?;
    }
    Ok(fixed)
}

/// The fixed file's bytes. `smooth`: the largest angle in degrees between two faces whose shared corners are smoothed;
/// None keeps forma's normals.
pub fn fix(glb: &[u8], smooth: Option<f32>) -> R<(Vec<u8>, Fixed)> {
    let (mut doc, mut bin) = read(glb)?;
    if doc["asset"]["extras"][MARK].is_object() {
        return Ok((glb.to_vec(), Fixed { colours: 0, primitives: 0, already: true }));
    }
    let colours = linear_colours(&mut doc);
    let primitives = match smooth {
        Some(deg) => smooth_normals(&doc, &mut bin, deg)?,
        None => 0,
    };
    let asset = doc.as_object_mut().ok_or("the glTF JSON isn't an object")?.entry("asset").or_insert_with(|| json!({"version": "2.0"}));
    let extras = asset.as_object_mut().ok_or("asset isn't an object")?.entry("extras").or_insert_with(|| json!({}));
    if let Some(e) = extras.as_object_mut() {
        e.insert(MARK.into(), json!({"colours": "linear", "smooth": smooth}));
    }
    Ok((write(&doc, &bin), Fixed { colours, primitives, already: false }))
}

/// The JSON chunk and the BIN chunk (empty when there is none).
pub fn read(glb: &[u8]) -> R<(Value, Vec<u8>)> {
    let u32_at = |at: usize| glb.get(at..at + 4).map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]));
    if glb.get(..4) != Some(b"glTF") || u32_at(4) != Some(2) {
        return Err("not a glTF 2.0 binary (.glb)".into());
    }
    let (len, kind) = (u32_at(12).ok_or("no JSON chunk")? as usize, u32_at(16).ok_or("no JSON chunk")?);
    let text = glb.get(20..20 + len).filter(|_| kind == JSON).ok_or("the first chunk isn't JSON")?;
    let doc: Value = serde_json::from_slice(text).map_err(|e| format!("the glTF JSON: {e}"))?;
    let at = 20 + len;
    let bin = match (u32_at(at), u32_at(at + 4)) {
        (Some(n), Some(BIN)) => glb.get(at + 8..at + 8 + n as usize).ok_or("the BIN chunk runs past the file")?.to_vec(),
        _ => Vec::new(),
    };
    Ok((doc, bin))
}

/// A .glb of a JSON document and a BIN chunk, each padded to four bytes as glTF asks (the JSON with spaces).
pub fn write(doc: &Value, bin: &[u8]) -> Vec<u8> {
    let mut text = serde_json::to_vec(doc).unwrap_or_default();
    while !text.len().is_multiple_of(4) {
        text.push(b' ');
    }
    let mut data = bin.to_vec();
    while !data.len().is_multiple_of(4) {
        data.push(0);
    }
    let total = 12 + 8 + text.len() + if data.is_empty() { 0 } else { 8 + data.len() };
    let mut out = Vec::with_capacity(total);
    out.extend_from_slice(b"glTF");
    out.extend_from_slice(&2u32.to_le_bytes());
    out.extend_from_slice(&(total as u32).to_le_bytes());
    out.extend_from_slice(&(text.len() as u32).to_le_bytes());
    out.extend_from_slice(&JSON.to_le_bytes());
    out.extend_from_slice(&text);
    if !data.is_empty() {
        out.extend_from_slice(&(data.len() as u32).to_le_bytes());
        out.extend_from_slice(&BIN.to_le_bytes());
        out.extend_from_slice(&data);
    }
    out
}

/// sRGB's transfer undone: the linear value glTF's baseColorFactor holds.
pub fn srgb_to_linear(c: f64) -> f64 {
    if c <= 0.04045 { c / 12.92 } else { ((c + 0.055) / 1.055).powf(2.4) }
}

/// Every material's baseColorFactor made linear (alpha kept); how many there were.
fn linear_colours(doc: &mut Value) -> usize {
    let Some(mats) = doc.get_mut("materials").and_then(Value::as_array_mut) else { return 0 };
    let mut n = 0;
    for m in mats {
        if let Some(c) = m.pointer_mut("/pbrMetallicRoughness/baseColorFactor").and_then(Value::as_array_mut) {
            for v in c.iter_mut().take(3) {
                if let Some(x) = v.as_f64() {
                    *v = json!(srgb_to_linear(x));
                }
            }
            n += 1;
        }
    }
    n
}

/// Where an accessor's elements are in the BIN chunk: the first's byte, the step between them, how many, the component
/// type, the components in each. None for one this fix doesn't read (sparse, another buffer, or past the chunk).
fn layout(doc: &Value, acc: u64, bin: &[u8]) -> Option<(usize, usize, usize, u64, usize)> {
    let a = doc["accessors"].get(acc as usize)?;
    if a.get("sparse").is_some() {
        return None;
    }
    let v = doc["bufferViews"].get(a["bufferView"].as_u64()? as usize)?;
    if v["buffer"].as_u64().unwrap_or(0) != 0 {
        return None;
    }
    let comp = a["componentType"].as_u64()?;
    let size = match comp {
        5120 | 5121 => 1,
        5122 | 5123 => 2,
        5125 | 5126 => 4,
        _ => return None,
    };
    let n = match a["type"].as_str()? {
        "SCALAR" => 1,
        "VEC2" => 2,
        "VEC3" => 3,
        "VEC4" => 4,
        _ => return None,
    };
    let start = v["byteOffset"].as_u64().unwrap_or(0) as usize + a["byteOffset"].as_u64().unwrap_or(0) as usize;
    let stride = v["byteStride"].as_u64().map_or(size * n, |s| s as usize);
    let count = a["count"].as_u64()? as usize;
    (count == 0 || start + stride * (count - 1) + size * n <= bin.len()).then_some((start, stride, count, comp, n))
}

fn f32_at(bin: &[u8], at: usize) -> f32 {
    f32::from_le_bytes([bin[at], bin[at + 1], bin[at + 2], bin[at + 3]])
}

fn vec3s(doc: &Value, acc: u64, bin: &[u8]) -> Option<Vec<[f32; 3]>> {
    let (start, stride, count, comp, n) = layout(doc, acc, bin)?;
    (comp == FLOAT && n == 3).then(|| (0..count).map(|i| std::array::from_fn(|k| f32_at(bin, start + i * stride + 4 * k))).collect())
}

fn indices(doc: &Value, prim: &Value, bin: &[u8], verts: usize) -> Option<Vec<usize>> {
    let Some(acc) = prim.get("indices").and_then(Value::as_u64) else { return Some((0..verts).collect()) };
    let (start, stride, count, comp, n) = layout(doc, acc, bin)?;
    if n != 1 {
        return None;
    }
    let at = |i: usize| start + i * stride;
    let idx: Vec<usize> = match comp {
        5121 => (0..count).map(|i| bin[at(i)] as usize).collect(),
        5123 => (0..count).map(|i| u16::from_le_bytes([bin[at(i)], bin[at(i) + 1]]) as usize).collect(),
        5125 => (0..count).map(|i| u32::from_le_bytes([bin[at(i)], bin[at(i) + 1], bin[at(i) + 2], bin[at(i) + 3]]) as usize).collect(),
        _ => return None,
    };
    idx.iter().all(|&i| i < verts).then_some(idx)
}

fn sub(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
fn cross(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}
fn dot(a: [f32; 3], b: [f32; 3]) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn unit(a: [f32; 3]) -> Option<[f32; 3]> {
    let l = dot(a, a).sqrt();
    (l > 1e-20).then(|| [a[0] / l, a[1] / l, a[2] / l])
}

/// New normals for one primitive: each corner takes the area-weighted mean of the triangles at its position (corners
/// forma split per face are joined by position) whose facing is within `deg` of the corner's own normal.
pub fn smoothed(pos: &[[f32; 3]], normals: &[[f32; 3]], idx: &[usize], deg: f32) -> Vec<[f32; 3]> {
    let lo = pos.iter().fold([f32::MAX; 3], |m, p| std::array::from_fn(|k| m[k].min(p[k])));
    let hi = pos.iter().fold([f32::MIN; 3], |m, p| std::array::from_fn(|k| m[k].max(p[k])));
    let eps = (dot(sub(hi, lo), sub(hi, lo)).sqrt() * 1e-6).max(1e-9);
    let key = |p: [f32; 3]| p.map(|c| (c / eps).round() as i64);
    let mut group: HashMap<[i64; 3], usize> = HashMap::new();
    let gid: Vec<usize> = pos.iter().map(|&p| { let n = group.len(); *group.entry(key(p)).or_insert(n) }).collect();
    let mut around: Vec<Vec<[f32; 3]>> = vec![Vec::new(); group.len()];
    for t in idx.as_chunks::<3>().0 {
        let f = cross(sub(pos[t[1]], pos[t[0]]), sub(pos[t[2]], pos[t[0]]));
        if unit(f).is_none() {
            continue;
        }
        let mut seen = [usize::MAX; 3];
        for (k, &v) in t.iter().enumerate() {
            if !seen.contains(&gid[v]) {
                around[gid[v]].push(f);
                seen[k] = gid[v];
            }
        }
    }
    let cos = deg.to_radians().cos();
    (0..pos.len())
        .map(|v| {
            let Some(own) = unit(normals[v]) else { return normals[v] };
            let sum = around[gid[v]].iter().filter(|f| unit(**f).is_some_and(|u| dot(u, own) >= cos)).fold([0.0; 3], |s, f| [s[0] + f[0], s[1] + f[1], s[2] + f[2]]);
            unit(sum).unwrap_or(own)
        })
        .collect()
}

/// Every triangle primitive's normals smoothed in the BIN chunk; how many primitives changed. A primitive with tangents
/// is left alone (smoothing would leave them stale), as is one whose data this fix doesn't read.
fn smooth_normals(doc: &Value, bin: &mut [u8], deg: f32) -> R<usize> {
    let mut done: HashSet<u64> = HashSet::new();
    let mut n = 0;
    for mesh in doc["meshes"].as_array().into_iter().flatten() {
        for prim in mesh["primitives"].as_array().into_iter().flatten() {
            let attrs = &prim["attributes"];
            let (Some(p), Some(nm)) = (attrs["POSITION"].as_u64(), attrs["NORMAL"].as_u64()) else { continue };
            if prim["mode"].as_u64().unwrap_or(4) != 4 || attrs.get("TANGENT").is_some() || !done.insert(nm) {
                continue;
            }
            let (Some(pos), Some(normals)) = (vec3s(doc, p, bin), vec3s(doc, nm, bin)) else { continue };
            let Some(idx) = indices(doc, prim, bin, pos.len()).filter(|_| pos.len() == normals.len()) else { continue };
            let new = smoothed(&pos, &normals, &idx, deg);
            let (start, stride, ..) = layout(doc, nm, bin).ok_or("the normals moved")?;
            for (i, v) in new.iter().enumerate() {
                for (k, c) in v.iter().enumerate() {
                    let at = start + i * stride + 4 * k;
                    bin[at..at + 4].copy_from_slice(&c.to_le_bytes());
                }
            }
            n += 1;
        }
    }
    Ok(n)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Two triangles forma-style (corners split per face, flat normals) meeting along x at `fold` degrees, with
    /// a red material typed as sRGB.
    fn hinge(fold: f32) -> Vec<u8> {
        let (s, c) = fold.to_radians().sin_cos();
        let pos: [[f32; 3]; 6] = [[0.0, 0.0, 0.0], [1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 0.0], [0.0, -c, s], [1.0, 0.0, 0.0]];
        let b = unit(cross(sub(pos[4], pos[3]), sub(pos[5], pos[3]))).unwrap();
        let nrm: [[f32; 3]; 6] = [[0.0, 0.0, 1.0], [0.0, 0.0, 1.0], [0.0, 0.0, 1.0], b, b, b];
        let mut bin = Vec::new();
        for v in pos.iter().chain(nrm.iter()) {
            for c in v {
                bin.extend_from_slice(&c.to_le_bytes());
            }
        }
        for i in 0u16..6 {
            bin.extend_from_slice(&i.to_le_bytes());
        }
        let doc = json!({
            "asset": {"version": "2.0", "generator": "forma"},
            "materials": [{"pbrMetallicRoughness": {"baseColorFactor": [0.72, 0.36, 0.0, 0.5]}}],
            "meshes": [{"primitives": [{"attributes": {"POSITION": 0, "NORMAL": 1}, "indices": 2, "material": 0}]}],
            "accessors": [
                {"bufferView": 0, "componentType": 5126, "count": 6, "type": "VEC3"},
                {"bufferView": 0, "byteOffset": 72, "componentType": 5126, "count": 6, "type": "VEC3"},
                {"bufferView": 1, "componentType": 5123, "count": 6, "type": "SCALAR"}
            ],
            "bufferViews": [{"buffer": 0, "byteLength": 144}, {"buffer": 0, "byteOffset": 144, "byteLength": 12}],
            "buffers": [{"byteLength": 156}]
        });
        write(&doc, &bin)
    }

    fn normals_of(glb: &[u8]) -> Vec<[f32; 3]> {
        let (doc, bin) = read(glb).unwrap();
        vec3s(&doc, 1, &bin).unwrap()
    }

    #[test]
    fn colours_become_linear_once() {
        let (out, f) = fix(&hinge(10.0), None).unwrap();
        assert_eq!(f, Fixed { colours: 1, primitives: 0, already: false });
        let (doc, _) = read(&out).unwrap();
        let c: Vec<f64> = doc["materials"][0]["pbrMetallicRoughness"]["baseColorFactor"].as_array().unwrap().iter().map(|v| v.as_f64().unwrap()).collect();
        assert!((c[0] - 0.4770).abs() < 1e-3 && (c[1] - 0.1065).abs() < 1e-3 && c[2] == 0.0 && c[3] == 0.5, "{c:?}");
        assert_eq!(doc["asset"]["generator"], "forma");
        let (again, f2) = fix(&out, Some(40.0)).unwrap();
        assert!(f2.already && again == out);
    }

    #[test]
    fn a_shallow_fold_turns_round_and_a_sharp_one_stays() {
        let (out, f) = fix(&hinge(10.0), Some(40.0)).unwrap();
        assert_eq!(f.primitives, 1);
        let n = normals_of(&out);
        // the corners on the shared edge lean halfway; the corners on one face alone keep its facing
        let tilt = |v: [f32; 3]| dot(v, [0.0, 0.0, 1.0]).acos().to_degrees();
        assert!((tilt(n[0]) - 5.0).abs() < 0.01 && (tilt(n[1]) - 5.0).abs() < 0.01 && (tilt(n[3]) - 5.0).abs() < 0.01, "{n:?}");
        assert!(tilt(n[2]) < 1e-3 && (tilt(n[4]) - 10.0).abs() < 0.01, "{n:?}");
        for v in &n {
            assert!((dot(*v, *v) - 1.0).abs() < 1e-5);
        }
        let (sharp, _) = fix(&hinge(60.0), Some(40.0)).unwrap();
        assert_eq!(normals_of(&sharp), normals_of(&hinge(60.0)));
    }

    #[test]
    fn the_file_keeps_its_layout() {
        let src = hinge(10.0);
        let (out, _) = fix(&src, Some(40.0)).unwrap();
        assert_eq!(out.len() % 4, 0);
        assert_eq!(u32::from_le_bytes([out[8], out[9], out[10], out[11]]) as usize, out.len());
        let ((_, a), (_, b)) = (read(&src).unwrap(), read(&out).unwrap());
        assert_eq!(a.len(), b.len());
        assert_eq!(a[..72], b[..72], "positions untouched");
        assert_eq!(a[144..], b[144..], "indices untouched");
        assert!(fix(b"not a glb", None).is_err());
    }
}
