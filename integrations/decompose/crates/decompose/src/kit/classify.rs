//! What an entity is for an ad, from what every engine gives: its name and path, and the facts its reader tagged
//! (skinned, animated, particles, sprite, audio...). First matching rule wins; each rule names itself in `why`.
//! Game data (a catalog row naming the prefab as a skin, say) overrides this later through `Kit` tables.

use super::entity::{Entity, Kind};

const RULES: &[(&str, Kind, &[&str])] = &[
    ("fx name", Kind::Effect, &["vfx", "fx", "particle", "explosion", "spark", "smoke", "trail", "burst",
                                  "confetti", "impact", "glow", "aura", "magic", "fire", "splash", "hit"]),
    ("skin name", Kind::Skin, &["skin", "outfit", "costume", "variant"]),
    ("accessory name", Kind::Accessory, &["hat", "cap", "helmet", "glasses", "mask", "hair", "accessory", "backpack",
                                          "cape", "wing", "crown", "pet"]),
    ("weapon name", Kind::Weapon, &["weapon", "gun", "sword", "rifle", "pistol", "bow", "blade", "axe", "cannon",
                                    "launcher", "shield"]),
    ("vehicle name", Kind::Vehicle, &["car", "truck", "vehicle", "bike", "kart", "boat", "plane", "tank"]),
    ("upgrade name", Kind::Upgrade, &["upgrade", "boost", "booster", "powerup", "power_up", "perk", "level_up",
                                      "multiplier", "gate", "card"]),
    ("pickup name", Kind::Pickup, &["coin", "gem", "pickup", "collectible", "chest", "reward", "loot", "crate"]),
    ("character name", Kind::Character, &["character", "player", "hero", "enemy", "mob", "npc", "boss", "unit",
                                          "champion", "creature", "monster", "robot", "avatar", "soldier", "troop", "warrior",
                                          "zombie"]),
    ("environment name", Kind::Environment, &["level", "stage", "map", "terrain", "ground", "floor", "wall", "env_", "arena",
                                              "building", "tree", "rock", "sky", "world", "island", "env"]),
    ("ui name", Kind::Ui, &["ui", "button", "icon", "panel", "popup", "hud", "menu", "badge", "frame"]),
];

/// Lowercased name and source path, split into words on separators and camelCase, for keyword tests.
fn words(e: &Entity) -> String {
    let mut out = String::from(" ");
    for s in [&e.name, &e.source] {
        let mut prev_lower = false;
        for c in s.chars() {
            if c.is_ascii_uppercase() && prev_lower {
                out.push('_');
            }
            prev_lower = c.is_ascii_lowercase();
            out.push(if c.is_ascii_alphanumeric() { c.to_ascii_lowercase() } else { '_' });
        }
        out.push(' ');
    }
    out
}

/// A keyword matches a whole word ("cap" never fires on "capture"), its plural, or, for keywords of five letters
/// or more, a word it starts ("particles", "explosions"); keywords with '_' match across words ("power_up").
fn matches(w: &str, tokens: &[&str], k: &str) -> bool {
    if k.contains('_') {
        return w.contains(&format!("_{k}_")) || w.contains(&format!(" {k}_")) || w.contains(&format!("_{k} "));
    }
    tokens.iter().any(|t| *t == k || *t == format!("{k}s") || *t == format!("{k}es") || (k.len() >= 5 && t.starts_with(k)))
}

fn has_tag(e: &Entity, t: &str) -> bool {
    e.tags.iter().any(|x| x == t)
}

/// Sets `kind` and `why` on an entity that has no kind yet.
pub fn classify(e: &mut Entity) {
    if e.kind.is_some() {
        return;
    }
    let (kind, why) = rule(e);
    e.kind = Some(kind);
    e.why = why;
}

fn rule(e: &Entity) -> (Kind, String) {
    if has_tag(e, "audio") {
        return (Kind::Audio, "audio clip".into());
    }
    if has_tag(e, "particles") {
        return (Kind::Effect, "has a particle system".into());
    }
    let w = words(e);
    let tokens: Vec<&str> = w.split(|c| c == '_' || c == ' ').filter(|t| !t.is_empty()).collect();
    for (name, kind, keys) in RULES {
        if let Some(k) = keys.iter().find(|k| matches(&w, &tokens, k)) {
            return (*kind, format!("{name}: {k}"));
        }
    }
    if has_tag(e, "skinned") && has_tag(e, "animated") {
        return (Kind::Character, "skinned and animated".into());
    }
    if has_tag(e, "skinned") {
        return (Kind::Character, "skinned mesh".into());
    }
    if has_tag(e, "sprite") {
        return (Kind::Ui, "sprite".into());
    }
    if e.model.is_some() {
        return (Kind::Prop, "a model with no other signal".into());
    }
    (Kind::Unknown, "no signal".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ent(name: &str, tags: &[&str]) -> Entity {
        Entity { name: name.into(), tags: tags.iter().map(|t| t.to_string()).collect(), model: Some("m.glb".into()),
                 ..Default::default() }
    }

    #[test]
    fn kinds() {
        for (name, tags, kind) in [
            ("Mob_Blue", &[][..], Kind::Character),
            ("ChampionSkin_Ninja", &[][..], Kind::Skin),
            ("FX_GatePop", &[][..], Kind::Effect),
            ("Anything", &["particles"][..], Kind::Effect),
            ("Capture_Point", &[][..], Kind::Prop),
            ("Robot", &[][..], Kind::Character),
            ("Bob", &["skinned", "animated"][..], Kind::Character),
            ("PirateHat", &[][..], Kind::Accessory),
            ("Gate_x2", &[][..], Kind::Upgrade),
        ] {
            let mut e = ent(name, tags);
            classify(&mut e);
            assert_eq!(e.kind, Some(kind), "{name}: {}", e.why);
        }
    }
}
