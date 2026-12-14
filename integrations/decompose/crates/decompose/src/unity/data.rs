//! Game data: a Unity game keeps items, skins, upgrades, levels and balance in ScriptableObjects (MonoBehaviour
//! objects with no GameObject). Each becomes a row, keyed by its name, of a table named for its script class.
//! Release builds strip the TypeTrees these need, so they are read through a schema document (tools/unity-schema.sh
//! builds one from the game's own assemblies, IL2CPP builds included).

use crate::kit::Table;
use serde_json::{Map, Value};
use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};
use std::process::Command;
use unity_rs_core::json::write_type_value_json;
use unity_rs_core::mono_schema::{MonoBehaviourSchemaRegistry, read_mono_behaviour_value_with_provider};
use unity_rs_core::monobehaviour::{MonoBehaviourReadLimits, read_mono_script};
use unity_rs_core::object_name::{ObjectNameReadLimits, read_object_name_metadata};
use unity_rs_core::scene::resolve_object_reference;
use unity_rs_core::serialized::ObjectReference;
use unity_rs_core::studio::Studio;

/// Engine packages and common middleware (timelines, text, cameras, tweens, ad and analytics SDKs): their assets
/// are in every game and are not its mechanics.
const PACKAGES: [&str; 11] = ["Unity.", "UnityEngine", "Cinemachine", "DOTween", "TextMeshPro", "Firebase", "Google", "AppLovin", "MaxSdk", "Facebook", "GameAnalytics"];

/// The engine-owned prefix every MonoBehaviour carries; not game data.
const PREFIX: [&str; 4] = ["m_GameObject", "m_Enabled", "m_Script", "m_Name"];

/// A schema document for this Data folder, made by RAEA_UNITY_SCHEMA (tools/unity-schema.sh) into `work`.
pub fn generate(data: &Path, work: &Path) -> Result<Option<PathBuf>, String> {
    let Some(script) = std::env::var_os("RAEA_UNITY_SCHEMA") else { return Ok(None) };
    std::fs::create_dir_all(work).map_err(|e| e.to_string())?;
    let out = work.join("mono-schema.json");
    let st = Command::new(script).arg(data).arg(&out).status().map_err(|e| format!("unity-schema: {e}"))?;
    if !st.success() {
        return Err(format!("unity-schema exited with {st}"));
    }
    Ok(Some(out))
}

pub fn tables(studio: &Studio, schema: Option<&Path>, skip: &mut Vec<(String, String)>) -> Vec<Table> {
    let registry = match schema.map(|p| std::fs::read(p).map_err(|e| e.to_string()).and_then(|b| MonoBehaviourSchemaRegistry::from_json(&b).map_err(|e| e.to_string()))) {
        Some(Ok(r)) => r,
        Some(Err(e)) => {
            skip.push(("mono schema".into(), e));
            MonoBehaviourSchemaRegistry::new()
        }
        None => MonoBehaviourSchemaRegistry::new(),
    };
    let collection = studio.collection();
    let mut by: BTreeMap<String, (String, Map<String, Value>)> = BTreeMap::new();
    // every MonoBehaviour read, as "Class:name", for references between data assets; rows wait for the full map
    let mut names: HashMap<(usize, i64), String> = HashMap::new();
    let mut rows: Vec<(String, String, String, usize, Value)> = vec![];
    let mut unread: BTreeMap<String, usize> = BTreeMap::new();
    let mut packaged = 0;
    let mut unschema: BTreeMap<String, usize> = BTreeMap::new();
    for (fi, lf) in collection.serialized_files().iter().enumerate() {
        for (oi, o) in lf.file.objects.iter().enumerate() {
            if o.class_id != 114 {
                continue;
            }
            let v = match read_mono_behaviour_value_with_provider(collection, fi, oi, &registry, MonoBehaviourReadLimits::default()) {
                Ok(v) => v,
                Err(e) => {
                    let e = e.to_string();
                    // one line per kind of failure, not one per object
                    if let Some(class) = e.split("schema matches ").nth(1) {
                        // one line for every class without a schema (monoschema skips generic layouts), with examples
                        let n = unschema.entry(class.split(" in ").next().unwrap_or(class).to_string()).or_default();
                        *n += 1;
                        continue;
                    }
                    let kind: String = e.split(" in ").next().unwrap_or(&e).chars().map(|c| if c.is_ascii_digit() { '#' } else { c }).take(120).collect();
                    *unread.entry(kind.replace("##", "#").replace("##", "#")).or_default() += 1;
                    continue;
                }
            };
            let mut json = vec![];
            if write_type_value_json(&v.value, &mut json, false).is_err() {
                continue;
            }
            let Ok(Value::Object(mut row)) = serde_json::from_slice::<Value>(&json) else { continue };
            let class = v.script.as_ref().map(|s| s.class_name.clone()).unwrap_or_else(|| "MonoBehaviour".into());
            let label = row.get("m_Name").and_then(Value::as_str).filter(|n| !n.is_empty()).map(|n| format!("{class}:{n}"));
            names.insert((fi, o.path_id), label.unwrap_or(class));
            let attached = row.get("m_GameObject").and_then(|g| g.get("m_PathID")).and_then(Value::as_i64).unwrap_or(0) != 0;
            if attached {
                continue; // a component on a prefab or scene object: behaviour, not a data asset
            }
            let name = row.get("m_Name").and_then(Value::as_str).unwrap_or("").to_string();
            for k in PREFIX {
                row.remove(k);
            }
            if v.script.as_ref().is_some_and(|s| PACKAGES.iter().any(|p| s.assembly_name.starts_with(p))) {
                packaged += 1;
                continue;
            }
            let (class, source) = match &v.script {
                Some(s) if s.namespace.is_empty() => (s.class_name.clone(), s.assembly_name.clone()),
                Some(s) => (s.class_name.clone(), format!("{} {}.{}", s.assembly_name, s.namespace, s.class_name)),
                None => ("MonoBehaviour".into(), String::new()),
            };
            let key = if name.is_empty() { format!("#{}", o.path_id) } else { name };
            rows.push((class, source, key, fi, Value::Object(row)));
        }
    }
    for (class, source, mut key, fi, mut row) in rows {
        refs(studio, fi, &mut row, &names);
        let t = by.entry(class).or_insert_with(|| (source, Map::new()));
        if t.1.contains_key(&key) {
            key = format!("{key}#{}", t.1.len());
        }
        t.1.insert(key, row);
    }
    if packaged > 0 {
        skip.push(("MonoBehaviour".into(), format!("{packaged} data assets of engine packages and SDKs left out")));
    }
    if !unschema.is_empty() {
        let n: usize = unschema.values().sum();
        let some: Vec<&str> = unschema.keys().filter(|k| !k.contains("Tests")).take(8).map(|k| k.as_str()).collect();
        skip.push(("MonoBehaviour".into(), format!("{n} unread: no schema for {} classes (generic layouts the schema maker skips), e.g. {}", unschema.len(), some.join(", "))));
    }
    for (e, n) in unread {
        skip.push(("MonoBehaviour".into(), format!("{n} unread: {e}")));
    }
    by.into_iter().map(|(name, (source, rows))| Table { name, source, rows: Value::Object(rows) }).collect()
}

/// Object references ({m_FileID, m_PathID}) as what they point at: "Class:name" for data assets and scripts,
/// "Sprite:coin" and the like for engine objects, null for none.
fn refs(studio: &Studio, fi: usize, v: &mut Value, names: &HashMap<(usize, i64), String>) {
    match v {
        Value::Object(m) if m.len() == 2 && m.contains_key("m_FileID") && m.contains_key("m_PathID") => {
            let r = ObjectReference {
                file_id: m["m_FileID"].as_i64().unwrap_or(0) as i32,
                path_id: m["m_PathID"].as_i64().unwrap_or(0),
            };
            if r.path_id == 0 {
                *v = Value::Null;
                return;
            }
            let Ok(Some(t)) = resolve_object_reference(studio.collection(), fi, r) else { return };
            let label = names.get(&(t.file_index, t.object.path_id)).cloned().or_else(|| {
                let meta = read_object_name_metadata(t.file, t.object_index, ObjectNameReadLimits::default()).ok().flatten();
                // a MonoBehaviour that did not read itself: its class from its MonoScript
                let script = meta.as_ref().and_then(|m| m.mono_script).and_then(|s| {
                    let r = ObjectReference { file_id: s.file_id, path_id: s.path_id };
                    let st = resolve_object_reference(studio.collection(), t.file_index, r).ok().flatten()?;
                    read_mono_script(st.file, st.object_index, MonoBehaviourReadLimits::default()).ok().map(|m| m.class_name)
                });
                let name = meta.and_then(|m| m.name).unwrap_or_default();
                Some(format!("{}:{name}", script.unwrap_or_else(|| class_name(t.object.class_id))))
            });
            if let Some(l) = label {
                *v = Value::String(l);
            }
        }
        Value::Object(m) => m.values_mut().for_each(|x| refs(studio, fi, x, names)),
        Value::Array(a) => a.iter_mut().for_each(|x| refs(studio, fi, x, names)),
        _ => {}
    }
}

fn class_name(id: i32) -> String {
    match id {
        1 => "GameObject",
        21 => "Material",
        28 => "Texture2D",
        43 => "Mesh",
        74 => "AnimationClip",
        83 => "AudioClip",
        91 => "AnimatorController",
        115 => "MonoScript",
        128 => "Font",
        213 => "Sprite",
        _ => return format!("class{id}"),
    }
    .into()
}
