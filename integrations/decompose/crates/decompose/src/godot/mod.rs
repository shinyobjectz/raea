//! Godot: a shipped Godot 4 game -> a kit, with no Godot editor. Reads the pack, the binary resources
//! (exported scenes, imported models, materials, animations) and compressed textures, in the formats core/io and
//! scene/resources write. Every scene with geometry becomes an entity; game scenes instance the imported models,
//! so a character comes with its scripts, effects and clips.

pub mod anim;
pub mod canvas;
pub mod data;
pub mod load;
pub mod material;
pub mod mesh;
pub mod packed;
pub mod pck;
pub mod primitive;
pub mod rsrc;
pub mod scene;
pub mod texture;
pub mod xform;

use crate::kit::{Engine, Entity, Game, Kind, Kit, Out, SceneEntry, ScenePoint, classify, file_safe, glb, stage};
use std::collections::HashMap;
use std::path::Path;

#[derive(Clone, Debug, Default)]
pub struct Options {
    /// Only scenes whose project path contains this (case-insensitive).
    pub only: Option<String>,
    /// Stop after this many models.
    pub limit: Option<usize>,
}

/// True when `dir` is an exported Godot game folder (an Android package's assets/, or a folder holding a .pck).
pub fn detect(dir: &Path) -> bool {
    dir.join("project.binary").exists() || dir.join(".godot").is_dir()
}

pub fn decompose(input: &Path, game: &str, out: &Out, opts: &Options) -> Result<Kit, String> {
    let files = pck::Files::open(input)?;
    let loader = load::Loader::new(&files);
    let mut kit = Kit::new(Game {
        name: game.to_string(),
        engine: Engine::Godot,
        engine_version: files.engine_version.clone(),
        source: input.display().to_string(),
    });
    for e in &files.encrypted {
        kit.skip(e, "encrypted in the pack (needs the game's key)");
    }
    let only = opts.only.as_ref().map(|s| s.to_lowercase());
    let scenes: Vec<String> = files
        .paths()
        .filter(|p| p.ends_with(".scn") && (p.starts_with(".godot/exported/") || p.starts_with(".godot/imported/")))
        .map(String::from)
        .collect();
    let mut ids: HashMap<String, usize> = HashMap::new();
    let mut written = 0;
    for file in scenes {
        let source = loader.source(&file);
        if only.as_ref().is_some_and(|o| !source.to_lowercase().contains(o)) {
            continue;
        }
        if opts.limit.is_some_and(|l| written >= l) {
            break;
        }
        let mut notes = vec![];
        let nodes = match scene::flatten(&loader, &source, 0, &mut notes) {
            Ok(n) => n,
            Err(e) => {
                kit.skip(&source, e);
                continue;
            }
        };
        let stem = source.rsplit('/').next().unwrap_or(&source);
        let stem = stem.split('.').next().unwrap_or(stem).to_string();
        let built = scene::build(&loader, &stem, &nodes);
        for p in notes.into_iter().chain(built.problems.iter().cloned()) {
            kit.skip(&source, p);
        }
        if built.scene.meshes.is_empty() {
            continue; // menus, levels of pure logic, UI
        }
        let game_scene = file.starts_with(".godot/exported/");
        let two_d = built.pictures > 0;
        let bytes = match glb::write(&built.scene) {
            Ok(b) => b,
            Err(e) => {
                kit.skip(&source, e);
                continue;
            }
        };
        let base = file_safe(&stem);
        let n = ids.entry(base.clone()).or_insert(0);
        *n += 1;
        let id = if *n == 1 { base } else { format!("{base}-{n}") };
        // a 2D scene is a scene, not a model; a 3D game scene is both
        let model = out.put(&format!("{}/{id}.glb", if two_d { "scenes" } else { "models" }), &bytes)?;
        if game_scene {
            let folders = source.rsplit_once('/').map(|(d, _)| d.replace('/', " ")).unwrap_or_default();
            kit.scenes.push(entry(&id, &stem, &folders, &model, &source, &nodes, &built, out)?);
        }
        if two_d {
            written += 1;
            continue;
        }
        let mut tags = vec![format!("triangles:{}", built.triangles)];
        if built.skinned {
            tags.push("skinned".into());
        }
        if !built.scene.animations.is_empty() {
            tags.push("animated".into());
        }
        if built.particles {
            tags.push("particles".into());
        }
        if file.starts_with(".godot/imported/") {
            tags.push("imported-model".into());
        }
        tags.extend(built.scripts.iter().map(|s| format!("script:{s}")));
        // the folder names say a lot in Godot projects (enemies/red_robot, player/...)
        let folders = source.rsplit_once('/').map(|(d, _)| d.replace('/', " ")).unwrap_or_default();
        let mut e = Entity {
            id,
            name: if folders.is_empty() { stem.clone() } else { format!("{stem} ({folders})") },
            model: Some(model),
            animations: built.scene.animations.iter().map(|a| a.name.clone()).collect(),
            tags,
            source: source.clone(),
            ..Default::default()
        };
        classify(&mut e);
        kit.entities.push(e);
        written += 1;
    }
    let mut skips = vec![];
    kit.tables = data::tables(&loader, only.as_deref(), &mut skips);
    for (p, e) in skips {
        kit.skip(p, e);
    }
    Ok(kit)
}

/// A Godot game scene's entry and manifest (DC4): its camera, its marked places, what it draws and where every node
/// stands.
#[allow(clippy::too_many_arguments)]
fn entry(id: &str, stem: &str, folders: &str, model: &str, source: &str, nodes: &[scene::FNode], built: &scene::Built, out: &Out) -> Result<SceneEntry, String> {
    let sc = &built.scene;
    let world = stage::world(sc);
    let parent = stage::parents(sc);
    let pos = |i: usize| stage::at(&world[i]);
    let at = |i: usize| ScenePoint { path: stage::path(sc, &parent, i), position: pos(i) };
    let f = |n: &scene::FNode, k: &str| n.get(k).and_then(|(v, _)| v.float());
    let camera = nodes.iter().enumerate().find(|(_, n)| n.class == "Camera3D" || n.class == "Camera2D").map(|(i, n)| {
        if n.class == "Camera2D" {
            let zoom = n.get("zoom").and_then(|(v, _)| v.reals()).map(|r| r.to_vec()).unwrap_or(vec![1.0, 1.0]);
            serde_json::json!({ "node": stage::path(sc, &parent, i), "position": pos(i), "orthographic": true, "zoom": zoom })
        } else {
            let ortho = n.get("projection").and_then(|(v, _)| v.int()) == Some(1);
            serde_json::json!({ "node": stage::path(sc, &parent, i), "position": pos(i), "orthographic": ortho,
                "height": if ortho { f(n, "size").unwrap_or(1.0) } else { 0.0 }, "fov": f(n, "fov").unwrap_or(75.0) })
        }
    });
    let marked = |n: &scene::FNode| {
        let w = n.name.to_lowercase();
        n.class.starts_with("Marker") || n.class.starts_with("Position") || n.class == "Path3D" || n.class == "Path2D"
            || ["spawn", "checkpoint", "start", "finish", "goal", "target", "waypoint"].iter().any(|k| w.contains(k))
    };
    let pick = |keep: &dyn Fn(&scene::FNode) -> bool| -> Vec<ScenePoint> { nodes.iter().enumerate().filter(|(_, n)| keep(n)).map(|(i, _)| at(i)).collect() };
    let points = pick(&marked);
    let texts = pick(&|n| n.class.starts_with("Label") || n.class == "RichTextLabel");
    let effects = pick(&|n| n.class.contains("Particles"));
    let bounds = match &built.bounds2d {
        Some(b) => b.clone(),
        None => {
            let mut b = [f32::MAX, f32::MAX, f32::MAX, f32::MIN, f32::MIN, f32::MIN];
            for (i, n) in sc.nodes.iter().enumerate() {
                let Some(m) = n.mesh else { continue };
                for p in &sc.meshes[m].positions {
                    let w = stage::apply(&world[i], *p);
                    for a in 0..3 {
                        b[a] = b[a].min(w[a]);
                        b[a + 3] = b[a + 3].max(w[a]);
                    }
                }
            }
            b.to_vec()
        }
    };
    let node_list: Vec<serde_json::Value> = (0..nodes.len())
        .map(|i| serde_json::json!({ "path": stage::path(sc, &parent, i), "class": nodes[i].class, "position": pos(i) }))
        .collect();
    let two_d = built.bounds2d.is_some();
    let units = if two_d { "the scene's px (Godot's 2D, Y turned up)" } else { "metres" };
    let manifest = format!("scenes/{id}.json");
    out.put(&manifest, &stage::manifest(id, sc, &bounds, camera.as_ref(), &texts, &effects, &node_list, units))?;
    let mut probe = Entity { name: stem.to_string(), source: format!("{folders} {stem}"), ..Default::default() };
    classify(&mut probe);
    let role = match probe.kind {
        Some(Kind::Environment) => "level",
        Some(Kind::Character) => "character",
        Some(Kind::Effect) => "effect",
        Some(Kind::Ui) => "screen",
        _ if camera.is_some() => "scene",
        _ if !sc.animations.is_empty() => "character",
        _ => "prop",
    };
    Ok(SceneEntry {
        id: id.to_string(),
        name: if folders.is_empty() { stem.to_string() } else { format!("{stem} ({folders})") },
        role: role.into(),
        model: model.to_string(),
        manifest,
        view: if two_d { "2d" } else { "3d" }.into(),
        bounds,
        camera,
        animations: sc.animations.iter().map(|a| a.name.clone()).collect(),
        pictures: if two_d { built.pictures } else { sc.nodes.iter().filter(|n| n.mesh.is_some()).count() },
        points: points.into_iter().take(40).collect(),
        texts: texts.len(),
        tags: vec![],
        source: source.to_string(),
    })
}
