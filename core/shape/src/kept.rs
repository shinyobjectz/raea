//! Solids kept on disk between runs. An expression's mesh is the same every time this build makes it, and making it
//! is the cost: the boolean cuts of a furnished set were a quarter of the seconds its scene took to open, every time
//! it opened (a launch-film set, 11-10). A kept mesh is named by the expression and by this build (the running
//! program's size and time: another build may cut differently), and read back as the bytes that were written, so
//! what is drawn from it is what would have been made. RAEA_SHAPE_CACHE=0 turns it off, =DIR moves it from raea's
//! caches folder (shapes/ in it).
//!
//! The kept folders (shapes/ here, buffers/ for buffer.rs's kept BufferMesh text) are pruned once a process, at its
//! first write into each: the least recently used files go until the folder holds KEEP_BYTES, and none read or written
//! in the last IN_USE goes. Every read touches its file, so a buffer a running scene names stays. Unpruned, buffers/
//! grew by an animated BufferMesh's ~10 MB a frame and filled the disk.

use crate::Tris;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

/// What each kept folder holds before its least recently used files go.
const KEEP_BYTES: u64 = 4 << 30;

/// A kept file read or written this recently stays, whatever its folder holds: a render reads its buffers as its frames
/// draw, and none may go mid-render. Two hours, as a render's work folder is kept (raea-runtime-bundle's sweep).
const IN_USE: Duration = Duration::from_secs(2 * 3600);

/// A kept file just used: its time moved on, so the prune takes the least recently used first.
pub(crate) fn touch(p: &Path) {
    let _ = std::fs::File::options().append(true).open(p).and_then(|f| f.set_modified(SystemTime::now()));
}

/// `dir` pruned (prune), the first time this process writes into it.
pub(crate) fn prune_once(dir: &Path) {
    static DONE: std::sync::Mutex<Vec<PathBuf>> = std::sync::Mutex::new(Vec::new());
    {
        let mut done = DONE.lock().unwrap_or_else(|e| e.into_inner());
        if done.iter().any(|d| d == dir) {
            return;
        }
        done.push(dir.to_path_buf());
    }
    prune(dir, KEEP_BYTES, SystemTime::now());
}

/// Whether a file's name is one this cache writes: a shape (`<hex>-<hex>.tris`), a buffer (`<32 hex>.json`), or either's
/// write cut short (`.<that>.<pid>.part`). RAEA_SHAPE_CACHE may name a folder that holds other files: the prune never
/// takes those.
pub(crate) fn ours(name: &str) -> bool {
    let hex = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_hexdigit());
    let kept = |n: &str| {
        n.strip_suffix(".tris").and_then(|b| b.split_once('-')).is_some_and(|(a, b)| hex(a) && hex(b))
            || n.strip_suffix(".json").is_some_and(|b| b.len() == 32 && hex(b))
    };
    match name.strip_prefix('.').and_then(|n| n.strip_suffix(".part")).and_then(|n| n.rsplit_once('.')) {
        Some((n, pid)) => pid.bytes().all(|b| b.is_ascii_digit()) && (kept(n) || hex(n)),
        None => kept(name),
    }
}

/// The cache's own files in `dir` (ours; a write cut short too) removed least recently used first while they hold more
/// than `keep` bytes, stopping at the first used within IN_USE of `now`.
pub(crate) fn prune(dir: &Path, keep: u64, now: SystemTime) {
    let mut files: Vec<(SystemTime, u64, PathBuf)> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| ours(&e.file_name().to_string_lossy()))
        .filter_map(|e| {
            let m = e.metadata().ok().filter(|m| m.is_file())?;
            Some((m.modified().ok()?, m.len(), e.path()))
        })
        .collect();
    files.sort();
    let mut held: u64 = files.iter().map(|f| f.1).sum();
    for (t, n, p) in files {
        if held <= keep || !now.duration_since(t).is_ok_and(|age| age >= IN_USE) {
            break;
        }
        if std::fs::remove_file(&p).is_ok() {
            held -= n;
        }
    }
}

/// raea's caches folder, as raea-io-home names it (this crate is below it): ~/Library/Caches/raea on macOS,
/// %LOCALAPPDATA%\raea\cache on Windows, $XDG_CACHE_HOME/raea or ~/.cache/raea elsewhere.
pub(crate) fn caches() -> Option<PathBuf> {
    let base = PathBuf::from(std::env::var_os(if cfg!(windows) { "LOCALAPPDATA" } else { "HOME" })?);
    if base.as_os_str().is_empty() {
        return None;
    }
    if cfg!(windows) {
        return Some(base.join("raea").join("cache"));
    }
    if cfg!(target_os = "macos") {
        return Some(base.join("Library/Caches/raea"));
    }
    let xdg = std::env::var_os("XDG_CACHE_HOME").map(PathBuf::from);
    Some(match xdg {
        Some(d) if d.is_absolute() => d,
        _ => base.join(".cache"),
    }
    .join("raea"))
}

fn this_build() -> (u64, u128) {
    static BUILD: std::sync::OnceLock<(u64, u128)> = std::sync::OnceLock::new();
    *BUILD.get_or_init(|| {
        let m = std::env::current_exe().and_then(std::fs::metadata).ok();
        let t = m.as_ref().and_then(|m| m.modified().ok()).and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_nanos()).unwrap_or(0);
        (m.map(|m| m.len()).unwrap_or(0), t)
    })
}

/// Where the mesh for `expr` is kept, or None when nothing is (off, or no caches folder here).
pub fn place(expr: &str) -> Option<PathBuf> {
    let root = match std::env::var("RAEA_SHAPE_CACHE") {
        Ok(v) if v == "0" => return None,
        Ok(v) if !v.is_empty() => PathBuf::from(v),
        _ => caches()?.join("shapes"),
    };
    let (len, time) = this_build();
    let files = files_read(expr);
    let mut key: u64 = 0xcbf2_9ce4_8422_2325;
    for b in expr.as_bytes().iter().chain(&len.to_le_bytes()).chain(&time.to_le_bytes()).chain(&files) {
        key = (key ^ *b as u64).wrapping_mul(0x100_0000_01b3);
    }
    Some(root.join(format!("{key:016x}-{:x}.tris", expr.len())))
}

/// The mesh files an expression reads (obj("..."), glb("..."), wherever they sit in it), each as its length and its
/// modified time. They go into the key, so a file written again at the same path is read again rather than drawn as
/// the mesh kept from the file it replaced (a scan remeshed in place kept drawing its first mesh, gambit, 11-17).
pub(crate) fn files_read(expr: &str) -> Vec<u8> {
    let mut out = Vec::new();
    for tag in ["obj(\"", "glb(\""] {
        for (i, _) in expr.match_indices(tag) {
            let rest = &expr[i + tag.len()..];
            let Some(end) = rest.find("\")") else { continue };
            // the path as the expression quotes it ({:?}): a backslash is written doubled
            let m = std::fs::metadata(rest[..end].replace("\\\\", "\\")).ok();
            let t = m.as_ref().and_then(|m| m.modified().ok()).and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_nanos()).unwrap_or(0);
            out.extend_from_slice(&m.map(|m| m.len()).unwrap_or(0).to_le_bytes());
            out.extend_from_slice(&t.to_le_bytes());
        }
    }
    out
}

const MAGIC: &[u8; 8] = b"raeatri1";

/// The mesh kept at `p` (touched: used now): None when there is none or it isn't whole (a write that was cut short).
pub fn read(p: &Path) -> Option<Tris> {
    let b = std::fs::read(p).ok()?;
    let n = u64::from_le_bytes(b.get(8..16)?.try_into().ok()?) as usize;
    if &b[..8] != MAGIC || b.len() != 16 + n * 24 {
        return None;
    }
    touch(p);
    let f = |at: usize| f32::from_le_bytes(b[at..at + 4].try_into().unwrap());
    let run = |from: usize| (0..n).map(|i| [f(from + i * 12), f(from + i * 12 + 4), f(from + i * 12 + 8)]).collect::<Vec<_>>();
    Some(Tris { positions: run(16), normals: run(16 + n * 12) })
}

/// `t` kept at `p`, written beside it and moved into place so a reader never sees half of it. Failing is fine: the
/// mesh is made again next time.
pub fn write(p: &Path, t: &Tris) {
    if t.positions.len() != t.normals.len() {
        return;
    }
    let mut b = Vec::with_capacity(16 + t.positions.len() * 24);
    b.extend_from_slice(MAGIC);
    b.extend_from_slice(&(t.positions.len() as u64).to_le_bytes());
    for v in t.positions.iter().chain(&t.normals) {
        for x in v {
            b.extend_from_slice(&x.to_le_bytes());
        }
    }
    let Some(dir) = p.parent() else { return };
    prune_once(dir);
    let part = dir.join(format!(".{}.{}.part", p.file_name().unwrap_or_default().to_string_lossy(), std::process::id()));
    if std::fs::create_dir_all(dir).is_ok() && std::fs::write(&part, b).is_ok() && std::fs::rename(&part, p).is_err() {
        let _ = std::fs::remove_file(&part);
    }
}
