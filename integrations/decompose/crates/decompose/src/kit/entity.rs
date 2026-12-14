//! The kit: what a decomposed game holds, as `kit.json` beside its files. Every reader writes the same shape, so a
//! raea composition (or an agent picking ad material) never needs to know which engine the game was made in.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

/// 2: kits carry the game's scenes (DC4). 3: a sprite a material draws over shows that material's texture.
/// Raised whenever a kit made before would be wrong: raea-game-kit remakes one older than `raea-decompose --schema`.
pub const SCHEMA: u32 = 3;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Engine {
    Unity,
    Unreal,
    Godot,
}

/// What an entity is to an ad: what to showcase, and how.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Character,
    Skin,
    Accessory,
    Weapon,
    Vehicle,
    Effect,
    Upgrade,
    Pickup,
    Prop,
    Environment,
    Ui,
    Audio,
    Unknown,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Game {
    pub name: String,
    pub engine: Engine,
    pub engine_version: String,
    /// What was read (an APK, a data folder, a .pck, a Paks folder), as given.
    pub source: String,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct Entity {
    /// Stable within the kit: the engine's own path or id, made file-safe.
    pub id: String,
    pub name: String,
    pub kind: Option<Kind>,
    /// Why it got its kind (the rule that matched), so a wrong guess is easy to see and fix.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub why: String,
    /// Kit-relative files.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub images: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub audio: Option<String>,
    /// Animation names inside `model`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub animations: Vec<String>,
    /// Particle systems and other effects, in the engine's own terms (kept raw until raea has an emitter to map to).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub effect: Option<serde_json::Value>,
    /// Facts the classifier and composer use: "skinned", "animated", "particles", "rarity:epic", "price:500"...
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tags: Vec<String>,
    /// Where it came from inside the game.
    pub source: String,
}

/// The game's own data: catalogs of skins and upgrades, level tables, tuning (Unity ScriptableObjects, Unreal
/// DataTables, Godot .tres resources). The mechanics an ad can stage come from here: costs, multipliers, speeds.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Table {
    pub name: String,
    pub source: String,
    pub rows: serde_json::Value,
}

/// Rows as a reader gathers them: table name -> (its source, rows by key).
pub type Rows = BTreeMap<String, (String, serde_json::Map<String, serde_json::Value>)>;

impl Table {
    /// One table per name, from the rows gathered.
    pub fn all(by: Rows) -> Vec<Table> {
        by.into_iter().map(|(name, (source, rows))| Table { name, source, rows: rows.into() }).collect()
    }
}

/// A place in a scene, by its node's path from the scene's root, at rest.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ScenePoint {
    pub path: String,
    pub position: [f32; 3],
}

/// A scene of the game rebuilt (DC4): a level, a character or a screen as the game lays it out, one glb of its node
/// hierarchy with its pictures or meshes in place and its clips, and a manifest (scenes/ID.json) of every node.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct SceneEntry {
    pub id: String,
    pub name: String,
    /// "scene" (a whole scene file's world), "screen" (a screen of UI), "level", "character", "prop" or "effect"
    pub role: String,
    /// Kit-relative glb and manifest.
    pub model: String,
    pub manifest: String,
    /// "2d" (pictures in a plane, seen down -Z) or "3d"
    pub view: String,
    /// What it draws, at rest, in its own units: min x, min y, max x, max y (2d), or min and max x, y, z (3d).
    pub bounds: Vec<f32>,
    /// The game's own camera for it, when the scene has one ({ position, orthographic, height, fov, background }), or
    /// a screen's canvas size ({ screen: [w, h] }).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub camera: Option<serde_json::Value>,
    /// Clip names inside `model`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub animations: Vec<String>,
    /// How many pictures (or meshes) it draws.
    pub pictures: usize,
    /// Named places it marks (spawns, slots, lanes, targets): where characters go. The manifest has every node.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub points: Vec<ScenePoint>,
    /// Text nodes left out (the game sets their words at run time): the manifest says where each is.
    #[serde(default)]
    pub texts: usize,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tags: Vec<String>,
    pub source: String,
}

/// Something the reader saw and couldn't take, with the reason: a kit says what it is missing.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Skipped {
    pub source: String,
    pub reason: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Kit {
    pub schema: u32,
    pub game: Game,
    pub entities: Vec<Entity>,
    /// The game's scenes rebuilt: levels, characters and screens as it lays them out (DC4).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub scenes: Vec<SceneEntry>,
    #[serde(default)]
    pub tables: Vec<Table>,
    #[serde(default)]
    pub skipped: Vec<Skipped>,
}

impl Kit {
    pub fn new(game: Game) -> Kit {
        Kit { schema: SCHEMA, game, entities: vec![], scenes: vec![], tables: vec![], skipped: vec![] }
    }

    pub fn skip(&mut self, source: impl Into<String>, reason: impl ToString) {
        self.skipped.push(Skipped { source: source.into(), reason: reason.to_string() });
    }

    /// What a step made; or, when it failed, the step's default, with "`what`: why" skipped against `source`.
    pub fn or_skip<T: Default, E: std::fmt::Display>(&mut self, source: &str, what: &str, made: Result<T, E>) -> T {
        made.unwrap_or_else(|e| {
            self.skip(source, format!("{what}: {e}"));
            T::default()
        })
    }

    pub fn load(dir: &Path) -> Result<Kit, String> {
        let p = dir.join("kit.json");
        let text = std::fs::read_to_string(&p).map_err(|e| format!("{}: {e}", p.display()))?;
        serde_json::from_str(&text).map_err(|e| format!("{}: {e}", p.display()))
    }

    /// Writes kit.json (entities sorted by kind, then name).
    pub fn save(&mut self, dir: &Path) -> Result<(), String> {
        self.entities.sort_by(|a, b| (a.kind, &a.name).cmp(&(b.kind, &b.name)));
        self.scenes.sort_by(|a, b| (&a.role, &a.name).cmp(&(&b.role, &b.name)));
        let text = serde_json::to_string_pretty(self).map_err(|e| e.to_string())?;
        std::fs::write(dir.join("kit.json"), text).map_err(|e| e.to_string())
    }
}

/// The kit's output folder, with a file written into a kit-relative path (folders made as needed).
pub struct Out {
    pub dir: PathBuf,
}

impl Out {
    pub fn new(dir: impl Into<PathBuf>) -> Result<Out, String> {
        let dir = dir.into();
        std::fs::create_dir_all(&dir).map_err(|e| format!("{}: {e}", dir.display()))?;
        Ok(Out { dir })
    }

    pub fn put(&self, rel: &str, bytes: &[u8]) -> Result<String, String> {
        let p = self.dir.join(rel);
        if let Some(parent) = p.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        std::fs::write(&p, bytes).map_err(|e| format!("{}: {e}", p.display()))?;
        Ok(rel.to_string())
    }
}

/// A name made safe for a file: letters, digits, '-', '_' and '.', the rest folded to '_'.
pub fn file_safe(name: &str) -> String {
    let s: String = name
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.') { c } else { '_' })
        .collect();
    let s = s.trim_matches('_').to_string();
    if s.is_empty() { "unnamed".into() } else { s.chars().take(120).collect() }
}
