//! The reader behind a Unity build's 2D scenes: components, census, screens and sprites by key.

use super::*;
use crate::unity::convert::{TexRole, tex_role};
use unity_rs_core::material::{MaterialReadLimits, read_material};
use unity_rs_core::renderer::read_sprite_renderer;

pub(super) struct Reader<'a> {
    pub(super) c: &'a AssetCollection,
    pub(super) arts: HashMap<SceneObjectKey, Option<SpriteArt>>,
    pub(super) comps: HashMap<SceneObjectKey, Vec<Comp>>,
    pub(super) layers: HashMap<i32, i64>,
    pub(super) by_transform: HashMap<SceneObjectKey, SceneObjectKey>,
}

impl<'a> Reader<'a> {
    /// A GameObject's components, resolved, with each MonoBehaviour's script name.
    pub(super) fn comps(&mut self, go: SceneObjectKey) -> Vec<Comp> {
        if let Some(v) = self.comps.get(&go) {
            return v.clone();
        }
        let mut v = vec![];
        let file = &self.c.serialized_files()[go.file_index].file;
        if let Some(oi) = file.objects.iter().position(|o| o.path_id == go.path_id && o.class_id == GAME_OBJECT) {
            if let Ok(g) = unity_rs_core::scene::read_game_object(file, oi, Default::default()) {
                for gc in g.components {
                    let Ok(Some(t)) = resolve_object_reference(self.c, go.file_index, gc.component) else {
                        continue;
                    };
                    let class = t.object.class_id;
                    let script = if class == MONO_BEHAVIOUR {
                        read_mono_behaviour(t.file, t.object_index, MonoBehaviourReadLimits::default())
                            .ok()
                            .and_then(|mb| {
                                resolve_object_reference(
                                    self.c,
                                    t.file_index,
                                    ObjectReference { file_id: mb.script.file_id, path_id: mb.script.path_id },
                                )
                                .ok()
                                .flatten()
                            })
                            .and_then(|s| {
                                read_mono_script(s.file, s.object_index, MonoBehaviourReadLimits::default()).ok()
                            })
                            .map(|m| format!("{}.{}", m.namespace, m.class_name))
                            .unwrap_or_default()
                    } else {
                        String::new()
                    };
                    v.push(Comp { class, file: t.file_index, index: t.object_index, script });
                }
            }
        }
        self.comps.insert(go, v.clone());
        v
    }

    pub(super) fn raw(&self, file: usize, index: usize) -> Option<Vec<u8>> {
        self.c.serialized_files()[file].file.read_object_bytes(index, 64 << 20).ok()
    }

    pub(super) fn census(&mut self, h: &SceneHierarchy, roots: &[SceneObjectKey]) -> Census {
        let mut n = Census::default();
        for k in subtree(h, roots) {
            for c in self.comps(k) {
                match c.class {
                    SPRITE_RENDERER => n.sprites += 1,
                    ANIMATOR => n.animators += 1,
                    MONO_BEHAVIOUR if c.script == "UnityEngine.UI.Image" || c.script == "UnityEngine.UI.RawImage" => {
                        n.images += 1
                    }
                    _ => {}
                }
            }
        }
        n
    }

    /// A scene file's roots, its screen-space canvases taken out as their own screens.
    pub(super) fn split_screens(
        &mut self,
        h: &SceneHierarchy,
        root: SceneObjectKey,
        world: &mut Vec<SceneObjectKey>,
        screens: &mut Vec<SceneObjectKey>,
    ) {
        let mut stack = vec![root];
        let mut has_screen = false;
        let mut found = vec![];
        while let Some(k) = stack.pop() {
            let comps = self.comps(k);
            if let Some(cv) = comps.iter().find(|c| c.class == CANVAS) {
                let mode = self.raw(cv.file, cv.index).and_then(|b| crate::le::at::<i32>(&b, 16));
                if matches!(mode, Some(0 | 1)) {
                    has_screen = true;
                    found.push(k);
                    continue;
                }
            }
            if let Some(n) = h.node(k) {
                stack.extend(n.children.iter().copied());
            }
        }
        screens.extend(found);
        if !has_screen {
            world.push(root);
        } else {
            // the rest of this root, without its screens: its children that hold no screen, kept as roots
            let mut stack = vec![root];
            while let Some(k) = stack.pop() {
                let Some(n) = h.node(k) else { continue };
                if screens.contains(&k) {
                    continue;
                }
                let holds = subtree(h, &[k]).iter().any(|s| screens.contains(s));
                if !holds {
                    world.push(k);
                } else {
                    stack.extend(n.children.iter().copied());
                }
            }
        }
    }

    pub(super) fn art(&mut self, key: SceneObjectKey) -> Option<&SpriteArt> {
        if !self.arts.contains_key(&key) {
            let made = (|| {
                let file = &self.c.serialized_files()[key.file_index].file;
                let oi = file.objects.iter().position(|o| o.path_id == key.path_id && o.class_id == SPRITE)?;
                let s = read_sprite(file, oi, SpriteReadLimits::default()).ok()?;
                let mut img = decode_sprite_rgba8_by_file_index(
                    self.c,
                    key.file_index,
                    &s,
                    SpriteReadLimits::default(),
                    TextureReadLimits::default(),
                )
                .ok()?;
                flip_rgba_rows(&mut img).ok()?;
                let png = scene::png_rgba(img.width, img.height, &img.pixels).ok()?;
                Some(SpriteArt {
                    name: s.name.clone(),
                    png: std::rc::Rc::new(png),
                    size: [s.rect.width, s.rect.height],
                    pivot: [s.pivot.x, s.pivot.y],
                    ppu: if s.pixels_to_units > 0.0 { s.pixels_to_units } else { 100.0 },
                    border: [s.border.x, s.border.y, s.border.z, s.border.w],
                })
            })();
            self.arts.insert(key, made);
        }
        self.arts.get(&key).and_then(|a| a.as_ref())
    }

    /// The picture a SpriteRenderer's material draws in place of its sprite: a shader that samples its own texture
    /// (a Shader Graph tiling a tread over Unity's plain Square) shows that texture, not the sprite. Its first
    /// material's first picture-like texture, when the material has no _MainTex for the sprite to fill, by key.
    pub(super) fn drawn_with(&mut self, file: usize, index: usize) -> Option<SceneObjectKey> {
        let files = self.c.serialized_files();
        let r = read_sprite_renderer(&files[file].file, index, Default::default()).ok()?;
        let m = resolve_object_reference(self.c, file, *r.materials.first()?).ok().flatten()?;
        if m.object.class_id != MATERIAL {
            return None;
        }
        let mat = read_material(m.file, m.object_index, MaterialReadLimits::default()).ok()?;
        let envs = &mat.saved_properties.texture_environments;
        // a shader with a _MainTex reads the sprite (an outline, burn or glow beside it is an effect, not the picture)
        if envs.iter().any(|e| e.name == "_MainTex") {
            return None;
        }
        for env in envs {
            if env.value.texture.path_id == 0 {
                continue;
            }
            let Some(t) = resolve_object_reference(self.c, m.file_index, env.value.texture).ok().flatten() else {
                continue;
            };
            let key = SceneObjectKey { file_index: t.file_index, path_id: t.object.path_id };
            if t.object.class_id != TEXTURE_2D {
                continue;
            }
            let Ok(tex) = read_texture2d(self.c, t.file, t.object_index, TextureReadLimits::default()) else {
                continue;
            };
            // a dissolve's noise or a mask beside the sprite isn't what's drawn: by the property's and the file's name
            if !matches!(tex_role(&env.name, &tex.name, None), TexRole::Albedo(_)) {
                continue;
            }
            if !self.arts.contains_key(&key) {
                let made = (|| {
                    let mut img = tex.decode_mip_rgba8(0, TextureReadLimits::default()).ok()?;
                    flip_rgba_rows(&mut img).ok()?;
                    let png = scene::png_rgba(img.width, img.height, &img.pixels).ok()?;
                    let size = [img.width as f32, img.height as f32];
                    let (name, png) = (tex.name.clone(), std::rc::Rc::new(png));
                    Some(SpriteArt { name, png, size, pivot: [0.5; 2], ppu: 100.0, border: [0.0; 4] })
                })();
                self.arts.insert(key, made);
            }
            return Some(key);
        }
        None
    }

    /// A GameObject's children in its Transform's order (the hierarchy's own lists them in object order).
    pub(super) fn ordered_children(&mut self, h: &SceneHierarchy, k: SceneObjectKey) -> Vec<SceneObjectKey> {
        let Some(n) = h.node(k) else { return vec![] };
        if self.by_transform.is_empty() {
            self.by_transform =
                h.nodes.iter().filter_map(|n| n.transform.as_ref().map(|t| (t.component, n.object))).collect();
        }
        let declared: Vec<SceneObjectKey> = n
            .transform
            .as_ref()
            .map(|t| t.declared_children.iter().flatten().filter_map(|tc| self.by_transform.get(tc).copied()).collect())
            .unwrap_or_default();
        if declared.len() == n.children.len() { declared } else { n.children.clone() }
    }

    /// The Sprite a reference names, when it is one.
    pub(super) fn target(&self, file: usize, r: ObjectReference) -> Option<SceneObjectKey> {
        let t = resolve_object_reference(self.c, file, r).ok().flatten()?;
        (t.object.class_id == SPRITE).then_some(SceneObjectKey { file_index: t.file_index, path_id: t.object.path_id })
    }
}
