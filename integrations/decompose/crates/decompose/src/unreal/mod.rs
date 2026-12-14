//! Unreal: a shipped Unreal game (its Paks folder) -> a kit, with no Unreal editor and without running the
//! game. Reading is CUE4Parse through ue-export (tools/ue-export, .NET, run as its own process); this crate finds
//! what it needs (the engine version from the shipped binary, a mappings file for UE5's unversioned properties),
//! runs it, and turns its output into glb entities: skeletal meshes with their skeleton's clips, static meshes.

mod convert;
pub mod engine;

use crate::kit::{Engine, Entity, Game, Kit, Out, Table, classify, file_safe, glb};
use serde::Deserialize;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Command;

#[derive(Clone, Debug, Default)]
pub struct Options {
    pub only: Option<String>,
    pub limit: Option<usize>,
    /// The game's AES key (hex), when its paks are encrypted.
    pub aes: Option<String>,
    /// A mappings file (.usmap); by default one for the engine version from RAEA_UE_MAPPINGS.
    pub usmap: Option<PathBuf>,
}

#[derive(Deserialize)]
struct Index {
    assets: Vec<Asset>,
    errors: Vec<ExportError>,
}

#[derive(Deserialize)]
struct Asset {
    kind: String,
    id: String,
    name: String,
    path: String,
    skeleton: String,
}

#[derive(Deserialize)]
struct ExportError {
    path: String,
    error: String,
}

pub fn decompose(paks: &Path, game: &str, out: &Out, work: &Path, opts: &Options) -> Result<Kit, String> {
    let version = engine::version(paks);
    let mut kit = Kit::new(Game {
        name: game.to_string(),
        engine: Engine::Unreal,
        engine_version: version.clone().unwrap_or_default(),
        source: paks.display().to_string(),
    });
    let egame = version.as_deref().map(engine::egame).unwrap_or_else(|| "GAME_UE5_LATEST".into());
    let usmap = opts.usmap.clone().or_else(|| version.as_deref().and_then(engine::mappings));
    if usmap.is_none() && version.as_deref().is_some_and(|v| v.starts_with('5')) {
        kit.skip(paks.display().to_string(), "no mappings file for this engine version: UE5 assets with unversioned properties will not read");
    }
    let dir = work.join("ue-export");
    let _ = std::fs::remove_dir_all(&dir);
    let mut cmd = engine::exporter()?;
    cmd.arg(paks).arg("-o").arg(&dir).args(["--game", &egame]);
    if let Some(u) = &usmap {
        cmd.arg("--usmap").arg(u);
    }
    if let Some(k) = &opts.aes {
        cmd.args(["--aes", k]);
    }
    if let Some(o) = &opts.only {
        cmd.args(["--only", o]);
    }
    if let Some(l) = opts.limit {
        cmd.args(["--limit", &l.to_string()]);
    }
    run(cmd)?;
    let index: Index = serde_json::from_str(&std::fs::read_to_string(dir.join("index.json")).map_err(|e| e.to_string())?)
        .map_err(|e| format!("ue-export index: {e}"))?;
    for e in &index.errors {
        kit.skip(&e.path, &e.error);
    }

    // clips by skeleton
    let mut clips: HashMap<String, Vec<convert::AnimFile>> = HashMap::new();
    for a in index.assets.iter().filter(|a| a.kind == "anim") {
        let p = dir.join("anims").join(format!("{}.json", a.id));
        match read_json(&p) {
            Ok(f) => clips.entry(a.skeleton.clone()).or_default().push(f),
            Err(e) => kit.skip(&a.path, e),
        }
    }
    // game data (DataTables, CurveTables): stats, damage and price curves, levels, loot
    for a in index.assets.iter().filter(|a| a.kind == "table") {
        let p = dir.join("tables").join(format!("{}.json", a.id));
        match read_json::<serde_json::Value>(&p) {
            Ok(mut v) => {
                let rows = plain_keys(v.get_mut("Rows").map(serde_json::Value::take).unwrap_or(v));
                kit.tables.push(Table { name: a.name.clone(), source: a.path.clone(), rows });
            }
            Err(e) => kit.skip(&a.path, e),
        }
    }
    let mut meshes = vec![];
    for a in index.assets.iter().filter(|a| a.kind != "anim" && a.kind != "table") {
        let p = dir.join("meshes").join(format!("{}.json", a.id));
        match read_json::<convert::MeshFile>(&p) {
            Ok(m) => meshes.push((a, m)),
            Err(e) => kit.skip(&a.path, e),
        }
    }
    // rest bones of each skeleton that has clips, for meshes on a compatible skeleton with none of its own
    let rests: HashMap<&str, &[convert::Bone]> = meshes
        .iter()
        .filter(|(_, m)| clips.contains_key(&m.skeleton) && !m.bones.is_empty())
        .map(|(_, m)| (m.skeleton.as_str(), m.bones.as_slice()))
        .collect();
    let mut ids: HashMap<String, usize> = HashMap::new();
    let mut engine = 0;
    for (a, m) in &meshes {
        let (a, m) = (*a, m);
        // the engine's and its plugins' own content (editor gizmos, ControlRig controls, basic shapes) ships in
        // every game; it is not the game's look
        if a.path.starts_with("Engine/") {
            engine += 1;
            continue;
        }
        let own = clips.get(&m.skeleton).map(|v| v.as_slice()).unwrap_or(&[]);
        let lend = (own.is_empty() && m.skinned).then(|| lender(m, &rests, &clips)).flatten();
        let anims = lend.map(|(s, _)| clips[s].as_slice()).unwrap_or(own);
        let borrowed = lend.map(|(from, bones)| convert::Borrowed { from: from.rsplit('.').next().unwrap_or(from), bones });
        let built = match convert::scene(&dir, &a.id, m, anims, borrowed.as_ref()) {
            Ok(b) => b,
            Err(e) => {
                kit.skip(&a.path, e);
                continue;
            }
        };
        for p in &built.problems {
            kit.skip(&a.path, p);
        }
        let bytes = match glb::write(&built.scene) {
            Ok(b) => b,
            Err(e) => {
                kit.skip(&a.path, e);
                continue;
            }
        };
        let base = file_safe(&a.name);
        let n = ids.entry(base.clone()).or_insert(0);
        *n += 1;
        let id = if *n == 1 { base } else { format!("{base}-{n}") };
        let model = out.put(&format!("models/{id}.glb"), &bytes)?;
        let mut tags = vec![format!("triangles:{}", built.triangles)];
        if m.kind == "skeletal" {
            tags.push("skinned".into());
        }
        if !built.scene.animations.is_empty() {
            tags.push("animated".into());
        }
        // Unreal content folders carry the meaning: Characters/Heroes/Knight, FX/Meshes, Weapons/...
        let folders = folders(&a.path);
        let mut e = Entity {
            id,
            name: if folders.is_empty() { a.name.clone() } else { format!("{} ({folders})", a.name) },
            model: Some(model),
            animations: built.scene.animations.iter().map(|x| x.name.clone()).collect(),
            tags,
            source: a.path.clone(),
            ..Default::default()
        };
        classify(&mut e);
        kit.entities.push(e);
    }
    if engine > 0 {
        kit.skip("Engine/", format!("{engine} meshes of the engine's own content left out"));
    }
    Ok(kit)
}

/// One of ue-export's JSON files (the caller names the asset in what it skips).
fn read_json<T: serde::de::DeserializeOwned>(p: &Path) -> Result<T, String> {
    match std::fs::read(p) {
        Ok(bytes) => serde_json::from_slice(&bytes).map_err(|e| e.to_string()),
        Err(e) => Err(e.to_string()),
    }
}

/// A skeleton with clips whose bones include all of this mesh's (UE mannequin-compatible rigs share bone names);
/// the one with the most clips.
fn lender<'a>(m: &convert::MeshFile, rests: &HashMap<&'a str, &'a [convert::Bone]>, clips: &HashMap<String, Vec<convert::AnimFile>>) -> Option<(&'a str, &'a [convert::Bone])> {
    let names: Vec<&str> = m.bones.iter().map(|b| b.name.as_str()).collect();
    // every bone the mesh names is one of the skeleton's
    let covers = |bones: &[convert::Bone]| names.iter().all(|n| bones.iter().map(|b| &b.name).any(|b| b.eq_ignore_ascii_case(n)));
    rests
        .iter()
        .filter(|(_, bones)| covers(bones))
        .max_by_key(|(s, _)| clips.get(**s).map(|c| c.len()).unwrap_or(0))
        .map(|(s, b)| (*s, *b))
}

/// "Game/Content/SampleKnight/Characters/Heroes/Knight/Meshes/Knight.Knight" -> "SampleKnight Characters Heroes Knight"
fn folders(path: &str) -> String {
    let dir = path.rsplit_once('/').map(|(d, _)| d).unwrap_or("");
    let dir = dir.split_once("/Content/").map(|(_, r)| r).unwrap_or(dir);
    dir.split('/').filter(|p| !["Meshes", "Mesh", "SkeletalMeshes", "StaticMeshes", "Models"].contains(p)).collect::<Vec<_>>().join(" ")
}

/// Blueprint struct fields are stored as "<Name>_<n>_<32 hex guid>": keep the name.
fn plain_keys(v: serde_json::Value) -> serde_json::Value {
    use serde_json::Value;
    match v {
        Value::Object(m) => Value::Object(m.into_iter().map(|(k, v)| (plain_key(&k).to_string(), plain_keys(v))).collect()),
        Value::Array(a) => Value::Array(a.into_iter().map(plain_keys).collect()),
        v => v,
    }
}

fn plain_key(k: &str) -> &str {
    let Some((rest, guid)) = k.rsplit_once('_') else { return k };
    let Some((name, n)) = rest.rsplit_once('_') else { return k };
    let hex = guid.len() == 32 && guid.bytes().all(|c| c.is_ascii_hexdigit());
    if hex && !n.is_empty() && n.bytes().all(|c| c.is_ascii_digit()) && !name.is_empty() { name } else { k }
}

#[test]
fn blueprint_keys() {
    assert_eq!(plain_key("NumberOfRooms_2_1AAC06A6446BF52DB3E235A5F6EBED20"), "NumberOfRooms");
    assert_eq!(plain_key("Level_1"), "Level_1");
    assert_eq!(plain_key("Max_Health"), "Max_Health");
}

fn run(mut cmd: Command) -> Result<(), String> {
    let st = cmd.status().map_err(|e| format!("ue-export: {e} (set RAEA_UE_EXPORT to tools/ue-export's build)"))?;
    if st.success() { Ok(()) } else { Err(format!("ue-export exited with {st}")) }
}
