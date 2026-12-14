//! Game data: a Godot game keeps items, upgrades, skins, stats and levels as custom Resources (a .tres with a
//! script, exported as .res). Each scripted resource file becomes a row of a table named for its script's
//! class_name (from .godot/global_script_class_cache.cfg) or the script's file name; nested resources inline.
//! Godot stores only values that differ from the script's defaults, so a row holds what the designer set.

use crate::godot::load::Loader;
use crate::godot::pck::clean;
use crate::godot::rsrc::{Resource, Var};
use crate::kit::Table;
use serde_json::{Map, Value, json};
use std::collections::BTreeMap;

pub fn tables(loader: &Loader, only: Option<&str>, skip: &mut Vec<(String, String)>) -> Vec<Table> {
    let classes = classes(loader);
    let mut by: BTreeMap<String, (String, Map<String, Value>)> = BTreeMap::new();
    let files: Vec<String> = loader
        .files
        .paths()
        .filter(|p| p.ends_with(".res") && (p.starts_with(".godot/exported/") || !p.starts_with(".godot/")))
        .map(String::from)
        .collect();
    for file in files {
        let source = loader.source(&file);
        if only.is_some_and(|o| !source.to_lowercase().contains(o)) {
            continue;
        }
        let res = match loader.resource(&file) {
            Ok(r) => r,
            Err(e) => {
                skip.push((source, e));
                continue;
            }
        };
        let Some(main) = res.main() else { continue };
        if main.class != "Resource" {
            continue; // engine resources (materials, meshes, animations) go with their scenes
        }
        let Some(script) = main.get("script").and_then(|v| script_path(&res, v)) else { continue };
        let name = classes.get(&script).cloned().unwrap_or_else(|| stem(&script).to_string());
        let mut row = object(&res, &main.props, 0);
        row.as_object_mut().map(|m| m.remove("$script")); // the table's source
        let t = by.entry(name).or_insert_with(|| (script.clone(), Map::new()));
        t.1.insert(stem(&source).to_string(), row);
    }
    by.into_iter().map(|(name, (source, rows))| Table { name, source, rows: Value::Object(rows) }).collect()
}

/// class_name -> script, from the export's script class cache.
fn classes(loader: &Loader) -> BTreeMap<String, String> {
    let text = loader.files.read_text(".godot/global_script_class_cache.cfg").unwrap_or_default();
    let mut out = BTreeMap::new();
    let mut class = None;
    for line in text.lines() {
        let val = |l: &str| l.split_once(':').map(|(_, v)| v.trim().trim_end_matches(',').trim_start_matches('&').trim_matches('"').to_string());
        if line.starts_with("\"class\"") {
            class = val(line);
        } else if line.starts_with("\"path\"") {
            if let (Some(c), Some(p)) = (class.take(), val(line)) {
                out.insert(clean(&p).to_string(), c);
            }
        }
    }
    out
}

fn script_path(res: &Resource, v: &Var) -> Option<String> {
    match v {
        Var::Ext(i) => res.external.get(*i).map(|e| clean(&e.path).to_string()),
        Var::ExtPath { path, .. } => Some(clean(path).to_string()),
        _ => None,
    }
}

fn stem(path: &str) -> &str {
    let f = path.rsplit('/').next().unwrap_or(path);
    f.split('.').next().unwrap_or(f)
}

fn object(res: &Resource, props: &[(String, Var)], depth: usize) -> Value {
    let mut m = Map::new();
    for (k, v) in props {
        if k == "script" {
            if let Some(s) = script_path(res, v) {
                m.insert("$script".into(), Value::String(s));
            }
            continue;
        }
        if k == "resource_local_to_scene" || k == "resource_name" && v.str() == Some("") {
            continue;
        }
        m.insert(k.clone(), value(res, v, depth));
    }
    Value::Object(m)
}

fn value(res: &Resource, v: &Var, depth: usize) -> Value {
    match v {
        Var::Nil => Value::Null,
        Var::Bool(b) => json!(b),
        Var::Int(i) => json!(i),
        Var::Float(f) => json!(f),
        Var::Str(s) => json!(s),
        Var::Reals(_, r) => json!(r),
        Var::Ints(_, r) => json!(r),
        Var::NodePath { names, subnames, absolute } => {
            json!(format!("{}{}{}", if *absolute { "/" } else { "" }, names.join("/"), subnames.iter().map(|s| format!(":{s}")).collect::<String>()))
        }
        // nested resources (an item's upgrade levels) inline; a cycle or deep chain stops at a marker
        Var::Sub(i) => match res.resources.get(*i) {
            Some(r) if depth < 8 => {
                let mut o = object(res, &r.props, depth + 1);
                if r.class != "Resource" {
                    o.as_object_mut().map(|m| m.insert("$class".into(), json!(r.class)));
                }
                o
            }
            _ => json!(format!("<sub {i}>")),
        },
        Var::Ext(i) => res.external.get(*i).map(|e| json!(clean(&e.path))).unwrap_or(Value::Null),
        Var::ExtPath { path, .. } => json!(clean(path)),
        Var::Dict(d) => {
            let mut m = Map::new();
            for (k, x) in d {
                let key = match k {
                    Var::Str(s) => s.clone(),
                    other => value(res, other, depth).to_string(),
                };
                m.insert(key, value(res, x, depth));
            }
            Value::Object(m)
        }
        Var::Array(a) => Value::Array(a.iter().map(|x| value(res, x, depth)).collect()),
        Var::Bytes(b) => json!(format!("<{} bytes>", b.len())),
        Var::I32s(a) => json!(a),
        Var::I64s(a) => json!(a),
        Var::F32s(a) => json!(a),
        Var::F64s(a) => json!(a),
        Var::Strings(a) => json!(a),
        Var::Vecs { comp, data } => Value::Array(data.chunks(*comp).map(|c| json!(c)).collect()),
    }
}
