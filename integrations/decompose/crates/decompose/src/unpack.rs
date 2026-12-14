//! From what the user hands over to what an engine reader opens. Android packages are zips: an .apk holds the game
//! (Unity: assets/bin/Data; Godot: assets/*.pck; Unreal: assets/<Project>/Content/Paks or an .obb), an .apkm/.xapk
//! holds a base .apk plus per-ABI splits. Everything is unpacked under the kit's .work folder.

use std::fs;
use std::path::{Path, PathBuf};

pub enum Source {
    Unity(PathBuf),
    Godot(PathBuf),
    Unreal(PathBuf),
}

pub fn prepare(input: &Path, work: &Path) -> Result<Source, String> {
    if input.is_file() {
        let ext = input.extension().and_then(|e| e.to_str()).unwrap_or("").to_lowercase();
        return match ext.as_str() {
            "pck" => Ok(Source::Godot(input.to_path_buf())),
            "apk" | "apkm" | "xapk" | "zip" | "obb" => {
                let dir = work.join("unpacked");
                unzip_nested(input, &dir)?;
                detect(&dir).ok_or_else(|| format!("{}: no Unity, Godot or Unreal game inside", input.display()))
            }
            _ => Err(format!("{}: don't know a .{ext} file", input.display())),
        };
    }
    detect(input).ok_or_else(|| format!("{}: no Unity, Godot or Unreal game found", input.display()))
}

/// Finds the engine's content under `dir` (searching a few levels down).
pub fn detect(dir: &Path) -> Option<Source> {
    let mut stack = vec![(dir.to_path_buf(), 0)];
    while let Some((d, depth)) = stack.pop() {
        if crate::unity::detect(&d) {
            return Some(Source::Unity(d));
        }
        if crate::godot::detect(&d) {
            return Some(Source::Godot(d));
        }
        let entries: Vec<PathBuf> = fs::read_dir(&d).ok()?.flatten().map(|e| e.path()).collect();
        let with = |exts: &[&str]| entries.iter().find(|p| p.extension().and_then(|e| e.to_str()).is_some_and(|e| exts.contains(&e)));
        if let Some(p) = with(&["pck"]) {
            return Some(Source::Godot(p.clone()));
        }
        if d.file_name().is_some_and(|n| n == "Paks") && with(&["pak", "utoc"]).is_some() {
            return Some(Source::Unreal(d));
        }
        if depth < 6 {
            stack.extend(entries.into_iter().filter(|p| p.is_dir()).map(|p| (p, depth + 1)));
        }
    }
    None
}

/// Unzips `zip` into `dir`, and any .apk/.obb inside it into the same folder (splits merge into one tree).
fn unzip_nested(zip: &Path, dir: &Path) -> Result<(), String> {
    let inner = unzip(zip, dir)?;
    for p in inner {
        if p.extension().is_some_and(|e| e == "apk" || e == "obb") {
            unzip(&p, dir)?;
        }
    }
    Ok(())
}

fn unzip(zip: &Path, dir: &Path) -> Result<Vec<PathBuf>, String> {
    let f = fs::File::open(zip).map_err(|e| format!("{}: {e}", zip.display()))?;
    let mut z = zip::ZipArchive::new(f).map_err(|e| format!("{}: {e}", zip.display()))?;
    let mut out = vec![];
    for i in 0..z.len() {
        let mut entry = z.by_index(i).map_err(|e| e.to_string())?;
        // enclosed_name refuses paths that would escape `dir`
        let Some(rel) = entry.enclosed_name() else { continue };
        let path = dir.join(rel);
        if entry.is_dir() {
            continue;
        }
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let mut w = fs::File::create(&path).map_err(|e| format!("{}: {e}", path.display()))?;
        std::io::copy(&mut entry, &mut w).map_err(|e| format!("{}: {e}", path.display()))?;
        out.push(path);
    }
    Ok(out)
}
