//! Index (docs/index.feature): every picture and video a person has, searchable in minutes, and the one place raea's
//! encoders run and keep what they read. The fast pass: sources are listed (walk.rs), each picture's small copy
//! decoded and embedded by SigLIP 2 base p16-224 (fast.rs) while the next ones decode, its row appended as its batch
//! finishes (store.rs), and rows searched by words through SigLIP 2's text tower (search.rs). The dense pass (dense.rs):
//! a file read whole on demand by every encoder (encode/), its rows kept by the file's sha256 for every fingerprint to
//! read (store.rs rows). Libraries' deep pass (EmbeddingGemma 2 per shot, sound and words) follows in the feed's host.

#[cfg(target_vendor = "apple")]
pub mod apple;
pub mod cli;
#[cfg(target_vendor = "apple")]
pub mod cloud;
pub mod dense;
pub mod encode;
pub mod export;
pub mod fast;
#[cfg(target_vendor = "apple")]
pub mod frames;
#[cfg(target_vendor = "apple")]
pub mod photos;
pub mod search;
pub mod serve;
pub mod store;
pub mod walk;

pub use encode::{CLAP, CLAP_HOP, CLAP_WIN, Columns, Encoders, FPS, SIG, TEXT, YAM, YAM_HOP, look, media, models, pieces, same_encoders};

use anyhow::Result;
use std::path::{Path, PathBuf};
use std::time::Instant;
use store::Store;

/// A picture or a video a source holds, before the fast pass reads it
#[derive(Debug, Clone, Default)]
pub struct Found {
    /// where it lives in its source: a path, a Photos asset id, a Drive file id
    pub locator: String,
    /// "picture" or "video"
    pub kind: String,
    pub name: String,
    pub size: u64,
    /// seconds since 1970
    pub mtime: i64,
    pub taken: Option<i64>,
    pub w: Option<u32>,
    pub h: Option<u32>,
    pub dur: Option<f64>,
}

/// How a run is going, said as it goes
#[derive(Debug, Clone, Default, serde::Serialize)]
pub struct Progress {
    pub source: String,
    pub found: u64,
    pub done: u64,
    pub failed: u64,
    /// pictures embedded a second since the fast pass started
    pub per_sec: f64,
    pub seconds: f64,
    /// the items finished since the last report, newest last, for the wall of thumbnails
    pub newest: Vec<i64>,
    /// pictures and videos the listing left out because their bytes are only in a cloud other than iCloud (walk.rs
    /// cloud_only; Google Drive's or Dropbox's online-only files): reading one would download its original. iCloud's go
    /// in from Quick Look (cloud.rs)
    pub cloud: u64,
    pub stage: &'static str,
}

/// What an add names for Apple Photos (photos.rs), and the root its source keeps
pub const PHOTOS: &str = "photos:";

/// What an add names: Apple Photos (`photos:`), or a folder or a drive, made absolute
pub fn root_of(path: &str) -> Result<PathBuf> {
    if path == PHOTOS {
        return Ok(PathBuf::from(PHOTOS));
    }
    let root = dunce::canonicalize(path).map_err(|e| anyhow::anyhow!("{path}: {e}"))?;
    anyhow::ensure!(root.is_dir(), "{path} isn't a folder");
    Ok(root)
}

/// Lists the source an add named (root_of)
pub fn list_root(store: &mut Store, root: &Path, on: &mut dyn FnMut(&Progress)) -> Result<Listed> {
    #[cfg(target_vendor = "apple")]
    if root == Path::new(PHOTOS) {
        return list_photos(store, on);
    }
    list_folder(store, root, on)
}

/// What listing a source found
#[derive(Debug, Clone, Default)]
pub struct Listed {
    pub source: String,
    pub found: u64,
    pub added: u64,
    /// items whose file changed since the last listing: their old rows are gone
    pub changed: u64,
    /// items left out as only in a cloud other than iCloud (Progress::cloud)
    pub cloud: u64,
}

/// Lists a folder or a drive into the index: new files added, changed ones put back in line
pub fn list_folder(store: &mut Store, root: &Path, on: &mut dyn FnMut(&Progress)) -> Result<Listed> {
    let label = root.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| root.display().to_string());
    let each = |f: &mut dyn FnMut(Vec<Found>)| Ok(walk::walk(root, 2000, f).1);
    list_source(store, ("folder", &root.to_string_lossy(), &label), each, on)
}

/// Lists Apple Photos into the index (photos.rs): its root is `photos:`, each item an asset
#[cfg(target_vendor = "apple")]
pub fn list_photos(store: &mut Store, on: &mut dyn FnMut(&Progress)) -> Result<Listed> {
    list_source(store, ("photos", PHOTOS, "Apple Photos"), |f| photos::list(2000, f).map(|_| 0).map_err(anyhow::Error::msg), on)
}

/// Lists a source (its kind, root and label) as `each` hands its items over a batch at a time and then says how many
/// it left out as only in the cloud
fn list_source(store: &mut Store, (kind, root, label): (&str, &str, &str), each: impl FnOnce(&mut dyn FnMut(Vec<Found>)) -> Result<u64>, on: &mut dyn FnMut(&Progress)) -> Result<Listed> {
    let source = store.source(kind, root, label)?;
    let started = Instant::now();
    let mut l = Listed { source: source.clone(), ..Listed::default() };
    let mut err = None;
    l.cloud = each(&mut |batch| {
        l.found += batch.len() as u64;
        match store.list(&source, &batch) {
            Ok((a, c)) => {
                l.added += a as u64;
                l.changed += c as u64;
            }
            Err(e) => {
                err.get_or_insert(e);
            }
        }
        on(&Progress { source: source.clone(), found: l.found, stage: "listing", seconds: started.elapsed().as_secs_f64(), ..Progress::default() });
    })?;
    if let Some(e) = err {
        return Err(e);
    }
    if l.cloud > 0 {
        on(&Progress { source: source.clone(), found: l.found, cloud: l.cloud, stage: "listing", seconds: started.elapsed().as_secs_f64(), ..Progress::default() });
    }
    Ok(l)
}
