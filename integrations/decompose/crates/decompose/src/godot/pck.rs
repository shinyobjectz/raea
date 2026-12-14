//! A Godot game's files, from a .pck (alone, or appended to the executable) or from an exported folder (an Android
//! package's assets/). Paths are Godot's, without "res://".

use std::collections::BTreeMap;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

const MAGIC: u32 = 0x4350_4447; // "GDPC"
const PACK_DIR_ENCRYPTED: u32 = 1;
const PACK_REL_FILEBASE: u32 = 2;
const FILE_ENCRYPTED: u32 = 1;
const FILE_REMOVAL: u32 = 2;

pub struct Files {
    source: Source,
    /// path -> (offset, size) inside the pack, or (0, size) for a folder
    entries: BTreeMap<String, (u64, u64)>,
    pub engine_version: String,
    /// Files Godot encrypted (they need the game's key, which is not ours to guess).
    pub encrypted: Vec<String>,
}

enum Source {
    Pack(PathBuf),
    Folder(PathBuf),
}

fn u32le(f: &mut File) -> std::io::Result<u32> {
    let mut b = [0; 4];
    f.read_exact(&mut b)?;
    Ok(u32::from_le_bytes(b))
}

fn u64le(f: &mut File) -> std::io::Result<u64> {
    let mut b = [0; 8];
    f.read_exact(&mut b)?;
    Ok(u64::from_le_bytes(b))
}

impl Files {
    pub fn open(path: &Path) -> Result<Files, String> {
        if path.is_dir() {
            return Ok(Files::folder(path));
        }
        Files::pack(path).map_err(|e| format!("{}: {e}", path.display()))
    }

    fn folder(dir: &Path) -> Files {
        let mut entries = BTreeMap::new();
        let mut stack = vec![dir.to_path_buf()];
        while let Some(d) = stack.pop() {
            let Ok(rd) = std::fs::read_dir(&d) else { continue };
            for e in rd.flatten() {
                let p = e.path();
                if p.is_dir() {
                    stack.push(p);
                } else if let Ok(rel) = p.strip_prefix(dir) {
                    let size = e.metadata().map(|m| m.len()).unwrap_or(0);
                    entries.insert(rel.to_string_lossy().replace('\\', "/"), (0, size));
                }
            }
        }
        Files { source: Source::Folder(dir.to_path_buf()), entries, engine_version: String::new(), encrypted: vec![] }
    }

    fn pack(path: &Path) -> std::io::Result<Files> {
        let bad = |m: &str| std::io::Error::new(std::io::ErrorKind::InvalidData, m.to_string());
        let mut f = File::open(path)?;
        let mut start = 0u64;
        if u32le(&mut f)? != MAGIC {
            // appended to an executable: ... pck, u64 size, "GDPC"
            f.seek(SeekFrom::End(-12))?;
            let size = u64le(&mut f)?;
            if u32le(&mut f)? != MAGIC {
                return Err(bad("not a Godot pack"));
            }
            start = f.seek(SeekFrom::End(-12))? - size;
            f.seek(SeekFrom::Start(start))?;
            if u32le(&mut f)? != MAGIC {
                return Err(bad("embedded pack header missing"));
            }
        }
        let version = u32le(&mut f)?;
        let (major, minor, patch) = (u32le(&mut f)?, u32le(&mut f)?, u32le(&mut f)?);
        let (mut flags, mut file_base) = (0, 0);
        if version >= 2 {
            flags = u32le(&mut f)?;
            file_base = u64le(&mut f)?;
            if version >= 3 || flags & PACK_REL_FILEBASE != 0 {
                file_base += start;
            }
        }
        if version >= 3 {
            let dir = u64le(&mut f)? + start;
            f.seek(SeekFrom::Start(dir))?;
        } else {
            f.seek(SeekFrom::Current(16 * 4))?;
        }
        if flags & PACK_DIR_ENCRYPTED != 0 {
            return Err(bad("the pack's directory is encrypted (the game's script key is needed)"));
        }
        let count = u32le(&mut f)?;
        let (mut entries, mut encrypted) = (BTreeMap::new(), vec![]);
        for _ in 0..count {
            let len = u32le(&mut f)? as usize;
            let mut name = vec![0; len];
            f.read_exact(&mut name)?;
            let name = String::from_utf8_lossy(&name).trim_end_matches('\0').to_string();
            let name = name.strip_prefix("res://").unwrap_or(&name).to_string();
            let (ofs, size) = (u64le(&mut f)?, u64le(&mut f)?);
            f.seek(SeekFrom::Current(16))?; // md5
            let fl = if version >= 2 { u32le(&mut f)? } else { 0 };
            if fl & FILE_REMOVAL != 0 {
                continue;
            }
            if fl & FILE_ENCRYPTED != 0 {
                encrypted.push(name);
                continue;
            }
            entries.insert(name, (file_base + ofs, size));
        }
        Ok(Files {
            source: Source::Pack(path.to_path_buf()),
            entries,
            engine_version: format!("{major}.{minor}.{patch}"),
            encrypted,
        })
    }

    pub fn paths(&self) -> impl Iterator<Item = &str> {
        self.entries.keys().map(|s| s.as_str())
    }

    pub fn has(&self, path: &str) -> bool {
        self.entries.contains_key(clean(path))
    }

    pub fn read(&self, path: &str) -> Result<Vec<u8>, String> {
        let path = clean(path);
        let &(ofs, size) = self.entries.get(path).ok_or_else(|| format!("{path}: not in the game"))?;
        match &self.source {
            Source::Folder(d) => std::fs::read(d.join(path)).map_err(|e| format!("{path}: {e}")),
            Source::Pack(p) => {
                let mut f = File::open(p).map_err(|e| e.to_string())?;
                f.seek(SeekFrom::Start(ofs)).map_err(|e| e.to_string())?;
                let mut b = vec![0; size as usize];
                f.read_exact(&mut b).map_err(|e| format!("{path}: {e}"))?;
                Ok(b)
            }
        }
    }

    pub fn read_text(&self, path: &str) -> Result<String, String> {
        Ok(String::from_utf8_lossy(&self.read(path)?).into_owned())
    }
}

pub fn clean(path: &str) -> &str {
    path.strip_prefix("res://").unwrap_or(path)
}
