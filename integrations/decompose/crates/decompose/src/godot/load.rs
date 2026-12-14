//! Resources by their res:// path, the way an exported game finds them: X.remap and X.import point at the file
//! the export really holds (.godot/exported/..., .godot/imported/...). Parsed files are cached.

use crate::godot::pck::{Files, clean};
use crate::godot::rsrc::{self, Resource, Var};
use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

pub struct Loader<'a> {
    pub files: &'a Files,
    cache: RefCell<HashMap<String, Rc<Resource>>>,
    /// exported/imported file -> the project path it came from
    pub sources: HashMap<String, String>,
}

/// What a resource-valued property points at.
pub enum Target {
    /// Resource `index` of a parsed file.
    Res(Rc<Resource>, usize),
    /// A file that is not a binary resource (a texture, a script, audio), by its project path.
    File { class: String, path: String },
}

impl<'a> Loader<'a> {
    pub fn new(files: &'a Files) -> Loader<'a> {
        let mut sources = HashMap::new();
        for p in files.paths() {
            for ext in [".remap", ".import"] {
                if let Some(src) = p.strip_suffix(ext) {
                    if let Some(t) = redirect(&files.read_text(p).unwrap_or_default()) {
                        sources.insert(t, src.to_string());
                    }
                }
            }
        }
        Loader { files, cache: RefCell::new(HashMap::new()), sources }
    }

    /// The file the export holds for a project path.
    pub fn target(&self, path: &str) -> String {
        let p = clean(path);
        for ext in [".remap", ".import"] {
            let r = format!("{p}{ext}");
            if self.files.has(&r) {
                if let Some(t) = redirect(&self.files.read_text(&r).unwrap_or_default()) {
                    return t;
                }
            }
        }
        p.to_string()
    }

    /// The project path an exported file came from (or the path itself).
    pub fn source(&self, file: &str) -> String {
        self.sources.get(file).cloned().unwrap_or_else(|| file.to_string())
    }

    pub fn resource(&self, path: &str) -> Result<Rc<Resource>, String> {
        let t = self.target(path);
        if let Some(r) = self.cache.borrow().get(&t) {
            return Ok(r.clone());
        }
        let r = Rc::new(rsrc::parse(&self.files.read(&t)?).map_err(|e| format!("{t}: {e}"))?);
        self.cache.borrow_mut().insert(t, r.clone());
        Ok(r)
    }

    /// Follow a resource-valued property from the file it was read in.
    pub fn follow(&self, ctx: &Rc<Resource>, v: &Var) -> Option<Target> {
        let (class, path) = match v {
            Var::Sub(i) => return (*i < ctx.resources.len()).then(|| Target::Res(ctx.clone(), *i)),
            Var::Ext(i) => {
                let e = ctx.external.get(*i)?;
                (e.class.clone(), e.path.clone())
            }
            Var::ExtPath { kind, path } => (kind.clone(), path.clone()),
            _ => return None,
        };
        let t = self.target(&path);
        if t.ends_with(".ctex") || t.ends_with(".gd") || t.ends_with(".gdc") || t.ends_with(".gdshader") {
            return Some(Target::File { class, path: clean(&path).to_string() });
        }
        match self.resource(&path) {
            Ok(r) if !r.resources.is_empty() => {
                let last = r.resources.len() - 1;
                Some(Target::Res(r, last))
            }
            _ => Some(Target::File { class, path: clean(&path).to_string() }),
        }
    }

    /// A texture property -> PNG bytes and the project path (for de-duplication and naming).
    pub fn texture(&self, ctx: &Rc<Resource>, v: &Var) -> Result<(String, Vec<u8>), String> {
        match self.follow(ctx, v) {
            Some(Target::File { path, .. }) => {
                let t = self.target(&path);
                let (png, _, _) = crate::godot::texture::png_from_ctex(&self.files.read(&t)?).map_err(|e| format!("{path}: {e}"))?;
                Ok((path, png))
            }
            Some(Target::Res(r, i)) => {
                // an embedded or wrapped texture: ImageTexture's image, or a CompressedTexture2D's load_path
                let res = &r.resources[i];
                if let Some(p) = res.get("load_path").and_then(|v| v.str()) {
                    let (png, _, _) = crate::godot::texture::png_from_ctex(&self.files.read(clean(p))?)?;
                    return Ok((p.to_string(), png));
                }
                Err(format!("{} textures are not decoded yet", res.class))
            }
            None => Err("no texture".into()),
        }
    }
}

/// The path= line of a .remap or .import file (the s3tc variant first: it is what desktop exports carry).
fn redirect(text: &str) -> Option<String> {
    let mut found = None;
    for l in text.lines() {
        for key in ["path.s3tc=", "path.bptc=", "path.etc2=", "path.astc=", "path="] {
            if let Some(v) = l.strip_prefix(key) {
                let v = clean(v.trim().trim_matches('"')).to_string();
                if key == "path.s3tc=" || found.is_none() {
                    found = Some(v);
                }
            }
        }
    }
    found
}
