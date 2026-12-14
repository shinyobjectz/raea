//! Godot: a shipped Godot 4 game -> a kit, with no Godot editor. Reads the pack, the binary resources
//! (exported scenes, imported models, materials, animations) and compressed textures, in the formats core/io and
//! scene/resources write. Every scene with geometry becomes an entity; game scenes instance the imported models,
//! so a character comes with its scripts, effects and clips.

pub mod anim;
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

use crate::kit::{Engine, Entity, Game, Kit, Out, classify, file_safe, glb};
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
        let model = out.put(&format!("models/{id}.glb"), &bytes)?;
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
