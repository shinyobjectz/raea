//! A Unity game's 2D world and screens, rebuilt: every scene file and every prefab that draws sprites (a level, a
//! character, a tile) becomes one glb of its GameObject hierarchy, each SpriteRenderer and uGUI Image a textured quad
//! in its place, stacked in the game's own sort order, with its Animator's clips; and a manifest (scenes/ID.json)
//! that names its camera, its play area and every node, for a raea scene that re-stages it (DC4).
//!
//! Release builds strip the TypeTrees of built-in components and of uGUI's scripts, so the few fields read here are
//! read by their fixed layout, and every read is checked against the object's length: a layout this reader doesn't
//! know is a skip with its reason, never a guess drawn wrong.
//!
//! Axes: glTF's, by mirroring Unity's Z (not X, as the 3D models are), so a camera on +Z looking down -Z sees the
//! game as its player does: X right, Y up.

use crate::kit::scene::{self, Channel, Interpolation, Node, Path, Scene};
use crate::kit::stage::{self, Picture};
use crate::kit::{Entity, Kind, Kit, Out, SceneEntry, ScenePoint, classify, file_safe, glb};
use std::collections::{BTreeMap, HashMap, HashSet};
use unity_rs_core::animation_graph::AnimationGraph;
use unity_rs_core::image_export::flip_rgba_rows;
use unity_rs_core::loader::AssetCollection;
use unity_rs_core::model_animation::{ModelAnimationLimits, build_model_animations};
use unity_rs_core::model_ir::{ModelIr, ModelIrLimits, build_model_ir_for_game_object};
use unity_rs_core::monobehaviour::{MonoBehaviourReadLimits, read_mono_behaviour, read_mono_script};
use unity_rs_core::project_settings::ProjectSettingsReadLimits;
use unity_rs_core::scene::{ObjectReference, resolve_object_reference};
use unity_rs_core::scene_hierarchy::{SceneHierarchy, SceneObjectKey};
use unity_rs_core::sprite::{SpriteReadLimits, decode_sprite_rgba8_by_file_index, read_sprite};
use unity_rs_core::studio::Studio;
use unity_rs_core::texture::{TextureReadLimits, read_texture2d};

mod build;
mod layout;
mod reader;

use layout::*;
use reader::Reader;

const GAME_OBJECT: i32 = 1;
const CAMERA: i32 = 20;
const ANIMATOR: i32 = 95;
const MONO_BEHAVIOUR: i32 = 114;
const PARTICLES: i32 = 198;
const MATERIAL: i32 = 21;
const TEXTURE_2D: i32 = 28;
const SPRITE_RENDERER: i32 = 212;
const SPRITE: i32 = 213;
const CANVAS: i32 = 223;
const RECT_TRANSFORM: i32 = 224;
const CANVAS_GROUP: i32 = 225;

/// What a scene's reader found: one component of a GameObject, resolved.
#[derive(Clone)]
struct Comp {
    class: i32,
    file: usize,
    index: usize,
    /// a MonoBehaviour's script, "Namespace.Class"
    script: String,
}

/// A Sprite, decoded once per kit: its picture and where its pivot is.
struct SpriteArt {
    name: String,
    png: std::rc::Rc<Vec<u8>>,
    /// px
    size: [f32; 2],
    /// 0..1 from the bottom left
    pivot: [f32; 2],
    ppu: f32,
    /// px: left, bottom, right, top
    border: [f32; 4],
}

/// A decoded sprite as a stage picture's image, shared by key.
fn art_image(sa: &SpriteArt, key: SceneObjectKey) -> stage::Art {
    stage::Art {
        key: format!("{}:{}", key.file_index, key.path_id),
        name: sa.name.clone(),
        png: sa.png.clone(),
        px: sa.size,
    }
}

/// The 2D scenes of a Unity build into `kit`: returns how many it wrote.
pub fn export(
    studio: &Studio,
    hierarchy: &SceneHierarchy,
    graph: Option<&AnimationGraph>,
    out: &Out,
    kit: &mut Kit,
    only: Option<&str>,
) -> usize {
    let c = studio.collection();
    let mut r = Reader {
        c,
        arts: HashMap::new(),
        comps: HashMap::new(),
        layers: sorting_layers(studio),
        by_transform: HashMap::new(),
    };
    let scene_names = scene_names(studio);
    let mut by_file: BTreeMap<usize, Vec<SceneObjectKey>> = BTreeMap::new();
    for root in &hierarchy.roots {
        by_file.entry(root.file_index).or_default().push(*root);
    }
    let mut ids: HashMap<String, usize> = HashMap::new();
    let mut written = 0;
    let mut quiet_ui = 0;
    for (file, roots) in by_file {
        let path = c.serialized_files()[file].path.clone();
        let level =
            path.rsplit("::").next().and_then(|n| n.strip_prefix("level")).and_then(|n| n.parse::<usize>().ok());
        // a scene file: its world as one scene, each screen-space canvas as one more; a prefab: itself
        let mut groups: Vec<(String, Vec<SceneObjectKey>, bool)> = vec![];
        if let Some(n) = level {
            let name = scene_names.get(n).cloned().unwrap_or_else(|| format!("level{n}"));
            let (mut world, mut screens) = (vec![], vec![]);
            for root in roots {
                r.split_screens(hierarchy, root, &mut world, &mut screens);
            }
            if !world.is_empty() {
                groups.push((name.clone(), world, true));
            }
            for s in screens {
                let cn = hierarchy.node(s).map(|n| n.name.clone()).unwrap_or_default();
                groups.push((format!("{name} {cn}"), vec![s], true));
            }
        } else {
            for root in roots {
                let name = hierarchy.node(root).map(|n| n.name.clone()).unwrap_or_default();
                groups.push((name, vec![root], false));
            }
        }
        for (name, roots, from_scene) in groups {
            if only.is_some_and(|o| !name.to_lowercase().contains(&o.to_lowercase())) {
                continue;
            }
            let census = r.census(hierarchy, &roots);
            if census.sprites + census.images == 0 {
                continue;
            }
            // a prefab of screen UI alone (a popup, a button) is in art/ already: only an animated one is a scene
            if !from_scene && census.sprites == 0 && (census.animators == 0 || census.images < 2) {
                quiet_ui += 1;
                continue;
            }
            let source = format!("{name}#{}:{}", roots[0].file_index, roots[0].path_id);
            match r.build(hierarchy, graph, &name, &roots) {
                Ok(mut b) => {
                    let base = file_safe(&name).to_lowercase();
                    let n = ids.entry(base.clone()).or_insert(0);
                    *n += 1;
                    let id = if *n == 1 { base } else { format!("{base}-{n}") };
                    for p in b.problems.drain(..) {
                        kit.skip(&source, p);
                    }
                    let bytes = match glb::write(&b.scene) {
                        Ok(bytes) => bytes,
                        Err(e) => {
                            kit.skip(&source, e);
                            continue;
                        }
                    };
                    let (Ok(model), Ok(_)) = (
                        out.put(&format!("scenes/{id}.glb"), &bytes),
                        out.put(&format!("scenes/{id}.json"), &b.manifest(&id)),
                    ) else {
                        kit.skip(&source, "couldn't write its files");
                        continue;
                    };
                    // the name decides first: a level with a sprinkler's spray is still a level
                    let mut probe = Entity { name: name.clone(), source: path.clone(), ..Default::default() };
                    classify(&mut probe);
                    if matches!(probe.kind, Some(Kind::Unknown))
                        && b.tags.iter().any(|t| t == "particles")
                        && b.scene.animations.is_empty()
                    {
                        probe.kind = Some(Kind::Effect);
                    }
                    let role = if from_scene {
                        if census.sprites == 0 { "screen" } else { "scene" }
                    } else {
                        match probe.kind {
                            Some(Kind::Environment) => "level",
                            Some(Kind::Character) => "character",
                            Some(Kind::Effect) => "effect",
                            Some(Kind::Ui) => "screen",
                            // a panel of UI a screen tall (a chapter card, a shop page), not a character drawn in UI
                            _ if census.sprites == 0
                                && b.bounds.get(3).zip(b.bounds.get(1)).is_some_and(|(t, d)| t - d > 1200.0) =>
                            {
                                "screen"
                            }
                            _ if b.scene.animations.is_empty() => "prop",
                            _ => "character",
                        }
                    };
                    kit.scenes.push(SceneEntry {
                        id: id.clone(),
                        name: name.clone(),
                        role: role.into(),
                        model,
                        manifest: format!("scenes/{id}.json"),
                        view: "2d".into(),
                        bounds: b.bounds,
                        camera: b.camera.clone(),
                        animations: b.scene.animations.iter().map(|a| a.name.clone()).collect(),
                        pictures: b.draws,
                        points: b.points.iter().take(40).cloned().collect(),
                        texts: b.texts.len(),
                        tags: b.tags.clone(),
                        source,
                    });
                    written += 1;
                }
                Err(e) => kit.skip(&source, e),
            }
        }
    }
    if quiet_ui > 0 {
        kit.skip("2D scenes", format!("{quiet_ui} prefabs of screen UI with no animation (popups, buttons, cards) are not scenes: their pictures are in art/"));
    }
    written
}

#[derive(Default)]
struct Census {
    sprites: usize,
    images: usize,
    animators: usize,
}

struct Built {
    scene: Scene,
    bounds: Vec<f32>,
    camera: Option<serde_json::Value>,
    points: Vec<ScenePoint>,
    texts: Vec<ScenePoint>,
    effects: Vec<ScenePoint>,
    nodes: Vec<serde_json::Value>,
    draws: usize,
    tags: Vec<String>,
    problems: Vec<String>,
}

impl Built {
    fn manifest(&self, id: &str) -> Vec<u8> {
        stage::manifest(
            id,
            &self.scene,
            &self.bounds,
            self.camera.as_ref(),
            &self.texts,
            &self.effects,
            &self.nodes,
            "the game's world units (a sprite's pixels / its pixels-per-unit); a screen's are its canvas px",
        )
    }
}



#[derive(Clone, Copy)]
struct Rect {
    size: [f32; 2],
    pivot: [f32; 2],
}

fn subtree(h: &SceneHierarchy, roots: &[SceneObjectKey]) -> Vec<SceneObjectKey> {
    let mut out = vec![];
    let mut stack = roots.to_vec();
    while let Some(k) = stack.pop() {
        out.push(k);
        if let Some(n) = h.node(k) {
            stack.extend(n.children.iter().copied());
        }
    }
    out
}

fn norm(q: [f32; 4]) -> [f32; 4] {
    let l = q.iter().map(|v| v * v).sum::<f32>().sqrt();
    if l > 0.0 { q.map(|v| v / l) } else { [0.0, 0.0, 0.0, 1.0] }
}

// ---- fixed layouts, each checked against the object's length ----
