//! What ue-export needs to know about a game it cannot ask: the engine version (from the build string the shipped
//! executable carries), CUE4Parse's name for it, a mappings file for that version, and where ue-export itself is.

use std::path::{Path, PathBuf};
use std::process::Command;

/// "5.4" or "4.27", from "++UE5+Release-5.4" in the game's executable (or a library beside it), searched from the
/// Paks folder's game root.
pub fn version(paks: &Path) -> Option<String> {
    let root = paks.ancestors().nth(3)?; // <root>/<Project>/Content/Paks
    let mut stack = vec![(root.to_path_buf(), 0)];
    while let Some((d, depth)) = stack.pop() {
        let Ok(rd) = std::fs::read_dir(&d) else { continue };
        for e in rd.flatten() {
            let p = e.path();
            if p.is_dir() {
                if depth < 5 && !p.ends_with("Content") {
                    stack.push((p, depth + 1));
                }
                continue;
            }
            let ext = p.extension().and_then(|x| x.to_str()).unwrap_or("").to_lowercase();
            if !["exe", "so", "dll", "dylib", ""].contains(&ext.as_str()) || e.metadata().map(|m| m.len() < 4 << 20).unwrap_or(true) {
                continue;
            }
            if let Some(v) = std::fs::read(&p).ok().and_then(|b| find_release(&b)) {
                return Some(v);
            }
        }
    }
    None
}

fn find_release(b: &[u8]) -> Option<String> {
    // the build string is ASCII in some binaries and UTF-16 (a TCHAR literal) in Windows ones
    for wide in [false, true] {
        for tag in ["+UE5+Release-", "+UE4+Release-"] {
            let pat: Vec<u8> = if wide { tag.bytes().flat_map(|c| [c, 0]).collect() } else { tag.bytes().collect() };
            let Some(i) = b.windows(pat.len()).position(|w| w == pat.as_slice()) else { continue };
            let step = if wide { 2 } else { 1 };
            let v: String = b[i + pat.len()..]
                .iter()
                .step_by(step)
                .take_while(|c| c.is_ascii_digit() || **c == b'.')
                .map(|&c| c as char)
                .collect();
            if !v.is_empty() {
                return Some(v);
            }
        }
    }
    None
}

#[cfg(test)]
mod tests {
    #[test]
    fn release_strings() {
        assert_eq!(super::find_release(b"xx++UE4+Release-4.27\0").as_deref(), Some("4.27"));
        let wide: Vec<u8> = "++UE5+Release-5.4".bytes().flat_map(|c| [c, 0]).chain([0, 0]).collect();
        assert_eq!(super::find_release(&wide).as_deref(), Some("5.4"));
        assert_eq!(super::egame("5.4"), "GAME_UE5_4");
    }
}

/// CUE4Parse's EGame for an engine version.
pub fn egame(v: &str) -> String {
    let mut it = v.split('.');
    let (major, minor) = (it.next().unwrap_or("5"), it.next().unwrap_or("0"));
    format!("GAME_UE{major}_{minor}")
}

/// A mappings file for this engine version: RAEA_UE_MAPPINGS/<version>.usmap. Engine classes (meshes, animations,
/// textures, materials) have the same layout in every game on one version, so any game's dump serves.
pub fn mappings(v: &str) -> Option<PathBuf> {
    let dir = std::env::var_os("RAEA_UE_MAPPINGS").map(PathBuf::from)?;
    let p = dir.join(format!("{v}.usmap"));
    p.exists().then_some(p)
}

/// ue-export: RAEA_UE_EXPORT (its .dll, run through dotnet, or a self-contained binary).
pub fn exporter() -> Result<Command, String> {
    let p = std::env::var_os("RAEA_UE_EXPORT").map(PathBuf::from).ok_or("set RAEA_UE_EXPORT to tools/ue-export's UeExport.dll")?;
    Ok(if p.extension().is_some_and(|e| e == "dll") {
        let mut c = Command::new("dotnet");
        c.arg(p);
        c
    } else {
        Command::new(p)
    })
}
