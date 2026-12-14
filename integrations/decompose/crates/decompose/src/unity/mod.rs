//! Unity: a shipped Unity game (a player's Data folder, or bundles) -> a kit, with no Unity editor. Reading
//! is unity-rs (vendored, MIT): it parses serialized files, bundles and their built-in classes for Unity 3 to 6.
//! This crate picks what an ad can use (every prefab with geometry) and converts each to a glb with its textures
//! and clips, tagged for the classifier.

mod bones;
mod convert;
pub mod data;
mod effects;
mod export;

pub use export::export;

use crate::kit::{Engine, Entity, Game, Kit, Out, classify, file_safe, glb};
use std::collections::{HashMap, HashSet};
use std::path::Path;
use unity_rs_core::animation_graph::{AnimationGraphLimits, build_animation_graph};
use unity_rs_core::image_export::ImageFormat;
use unity_rs_core::model_animation::{ModelAnimationLimits, ModelAnimationSet, build_model_animations};
use unity_rs_core::model_export::{ModelExportPlanLimits, plan_split_object_exports};
use unity_rs_core::model_ir::{ModelIrLimits, build_model_ir_for_game_object};
use unity_rs_core::scene_hierarchy::{SceneHierarchy, SceneHierarchyLimits, SceneObjectKey};
use unity_rs_core::scene_textures::{SceneTextureLimits, SceneTextureSet};
use unity_rs_core::studio::Studio;

#[derive(Clone, Debug, Default)]
pub struct Options {
    /// Only prefabs whose name contains this (case-insensitive).
    pub only: Option<String>,
    /// Stop after this many models (a quick look at a big game).
    pub limit: Option<usize>,
    /// A MonoBehaviour schema document (tools/unity-schema.sh) for builds whose TypeTrees were stripped.
    pub schema: Option<std::path::PathBuf>,
}

/// True when `dir` looks like a Unity player's data: globalgamemanagers, data.unity3d or a bundle.
pub fn detect(dir: &Path) -> bool {
    ["globalgamemanagers", "data.unity3d", "mainData", "unity default resources"]
        .iter()
        .any(|f| dir.join(f).exists())
        || dir.join("Resources/unity_builtin_extra").exists()
}

pub fn decompose(input: &Path, game: &str, out: &Out, opts: &Options) -> Result<Kit, String> {
    let studio = Studio::open(input).map_err(|e| format!("{}: {e}", input.display()))?;
    let version = studio.files().map(|f| f.unity_version().to_string()).max().unwrap_or_default();
    let mut kit = Kit::new(Game {
        name: game.to_string(),
        engine: Engine::Unity,
        engine_version: version,
        source: input.display().to_string(),
    });
    for d in studio.load_diagnostics() {
        kit.skip(format!("{d:?}").chars().take(200).collect::<String>(), "load diagnostic");
    }
    let collection = studio.collection();
    let hierarchy = studio.scene_hierarchy(SceneHierarchyLimits::default()).map_err(|e| e.to_string())?;
    let graph = match build_animation_graph(collection, &hierarchy, AnimationGraphLimits::default()) {
        Ok(g) => Some(g),
        Err(e) => {
            kit.skip("animation graph", format!("{e}: models come without clips"));
            None
        }
    };
    let particles = effects::particle_game_objects(&studio);
    let candidates =
        plan_split_object_exports(&hierarchy, ModelExportPlanLimits::default()).map_err(|e| e.to_string())?;
    let only = opts.only.as_ref().map(|s| s.to_lowercase());
    let mut ids: HashMap<String, usize> = HashMap::new();
    let mut written = 0;

    for c in candidates {
        if only.as_ref().is_some_and(|o| !c.name.to_lowercase().contains(o)) {
            continue;
        }
        if opts.limit.is_some_and(|l| written >= l) {
            break;
        }
        let source = format!("{}#{}:{}", c.name, c.game_object.file_index, c.game_object.path_id);
        let ir = match build_model_ir_for_game_object(collection, &hierarchy, c.game_object, ModelIrLimits::default()) {
            Ok(ir) => ir,
            Err(e) => {
                kit.skip(&source, e);
                continue;
            }
        };
        let clips = match &graph {
            Some(g) => build_model_animations(collection, &ir, g, ModelAnimationLimits::default()).unwrap_or_else(|e| {
                kit.skip(&source, format!("clips: {e}"));
                ModelAnimationSet::default()
            }),
            None => ModelAnimationSet::default(),
        };
        let tex = SceneTextureSet::from_model(collection, &ir, ImageFormat::Png, SceneTextureLimits::default())
            .unwrap_or_else(|e| {
                kit.skip(&source, format!("textures: {e}"));
                SceneTextureSet::default()
            });
        let (scene, notes) = convert::scene(&c.name, &ir, &clips, &tex);
        for p in notes.problems {
            kit.skip(&source, p);
        }
        if scene.meshes.is_empty() {
            kit.skip(&source, "no mesh converted");
            continue;
        }
        let bytes = match glb::write(&scene) {
            Ok(b) => b,
            Err(e) => {
                kit.skip(&source, e);
                continue;
            }
        };
        let base = file_safe(&c.name);
        let n = ids.entry(base.clone()).or_insert(0);
        *n += 1;
        let id = if *n == 1 { base } else { format!("{base}-{n}") };
        let model = out.put(&format!("models/{id}.glb"), &bytes)?;
        let mut tags = vec![format!("triangles:{}", notes.triangles)];
        if notes.skinned {
            tags.push("skinned".into());
        }
        if !scene.animations.is_empty() {
            tags.push("animated".into());
        }
        if subtree(&hierarchy, c.game_object).iter().any(|k| particles.contains(k)) {
            tags.push("particles".into());
        }
        let mut e = Entity {
            id,
            name: c.name.clone(),
            model: Some(model),
            animations: scene.animations.iter().map(|a| a.name.clone()).collect(),
            tags,
            source,
            ..Default::default()
        };
        classify(&mut e);
        kit.entities.push(e);
        written += 1;
    }
    let mut skips = vec![];
    kit.tables = data::tables(&studio, opts.schema.as_deref(), &mut skips);
    for (p, e) in skips {
        kit.skip(p, e);
    }
    Ok(kit)
}

fn subtree(h: &SceneHierarchy, root: SceneObjectKey) -> HashSet<SceneObjectKey> {
    let mut seen = HashSet::new();
    let mut stack = vec![root];
    while let Some(k) = stack.pop() {
        if seen.insert(k) {
            if let Some(n) = h.node(k) {
                stack.extend(n.children.iter().copied());
            }
        }
    }
    seen
}
