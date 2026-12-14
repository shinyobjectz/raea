//! The project's record (docs/check.feature CK7): what each render and each `raea check` found, one JSON file
//! apiece under the project's .raea/record/, with the commit the project was at. raea check keeps its entries through
//! `raea check-source record` (engine/runtime/check source.rs), which sets each new entry against the one before it (compare():
//! what was fixed, what is new, what is carried and since when) for `raea check --json`; `raea goal next` reads what
//! stands. A file with neither a raea project (.raea/project) nor a brief (brief.ts) at or above it has no record.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::Finding;

/// The most entries a project keeps; the oldest go first.
const KEEP: usize = 500;

/// What `--despite` let through, and why.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Despite {
    pub check: String,
    pub why: String,
}

/// One render's or check's findings, as the record keeps them.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Entry {
    /// its name in the record: when (UTC) and of what, `20261110-161530-edit`
    pub id: String,
    /// seconds since 1970, for order
    pub at: u64,
    /// "raea render" or "raea check"
    pub by: String,
    /// what was rendered (the composition) or checked (the video), relative to the project
    pub of: String,
    /// what it wrote, relative to the project when it's in it
    #[serde(default)]
    pub out: Option<String>,
    /// what it is set against others of: "video", "sound", "still", "frames", "review" or "check" (kind())
    #[serde(default)]
    pub kind: String,
    /// the project's commit, "+" after it when the file it's of has changes not committed (None: no git repository)
    #[serde(default)]
    pub commit: Option<String>,
    pub findings: Vec<Finding>,
    #[serde(default)]
    pub despite: Vec<Despite>,
    /// the workflow step it came from, a layer of docs/system/map.md ("cut", "check"), as whoever ran it names it in
    /// RAEA_STEP (raea cloud's harness does); None when nothing named one
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub step: Option<String>,
}

/// The nearest folder at or above `from` that holds `marker` (.raea/workspace, .raea/project). Plain on Windows
/// (C:\..., through dunce): canonicalize() alone gives \\?\C:\..., a path Git for Windows can neither read nor lock, so
/// every id raea kept in git config read back empty and was never written (0.1.5, 0.1.6).
pub fn up(from: &Path, marker: &str) -> Option<PathBuf> {
    let from = dunce::canonicalize(from).ok()?;
    from.ancestors().find(|d| d.join(marker).is_file()).map(Path::to_path_buf)
}

/// The folder whose record is kept for what is at `from`: the nearest raea project at or above it (.raea/project), else
/// the nearest folder with a brief (brief.ts), which is where `raea check` writes its report. raea cloud lays a
/// project's folder out with a brief and no .raea/project, so no cloud project had a record, `raea check` never said
/// new, carried or fixed there, and it said nothing of it.
pub fn home(from: &Path) -> Option<PathBuf> {
    up(from, ".raea/project").or_else(|| up(from, "brief.ts"))
}

/// A path made absolute through its nearest folder that exists (an output may not be written yet).
fn real(p: &Path) -> PathBuf {
    if let Ok(c) = dunce::canonicalize(p) {
        return c;
    }
    match (p.parent().filter(|d| !d.as_os_str().is_empty()), p.file_name()) {
        (Some(d), Some(n)) => real(d).join(n),
        _ => std::env::current_dir().map(|c| c.join(p)).unwrap_or_else(|_| p.to_path_buf()),
    }
}

/// A path as the record names it: relative to the project when it's in it, with '/' between its parts on Windows too (a
/// project's record moves between machines, and `raea goal next` quotes it in commands).
pub fn rel(project: &Path, p: &Path) -> String {
    let full = real(p);
    full.strip_prefix(project).map(|r| r.to_string_lossy().replace(std::path::MAIN_SEPARATOR, "/")).unwrap_or_else(|_| full.display().to_string())
}

/// The project's commit, with "+" when `of` (a path from the project; "." for all of it) differs from it.
pub fn commit(project: &Path, of: &str) -> Option<String> {
    let git = |a: &[&str]| {
        let o = std::process::Command::new("git").arg("-C").arg(project).args(a).output().ok()?;
        o.status.success().then_some(String::from_utf8_lossy(&o.stdout).trim().to_string())
    };
    let head = git(&["rev-parse", "--short", "HEAD"])?;
    let changed = git(&["status", "--porcelain", "--", of]).is_some_and(|s| !s.is_empty());
    Some(if changed { format!("{head}+") } else { head })
}

/// What a run wrote, as what its entries are set against: a check, a review (a folder holding review.json), a video, a
/// sound, a still or a folder of frames. A review's tiles against the video before it would read as fixed.
pub fn kind(by: &str, out: Option<&Path>) -> String {
    let ext = out.and_then(Path::extension).map(|x| x.to_string_lossy().to_lowercase()).unwrap_or_default();
    let k = match ext.as_str() {
        _ if by == "raea check" => "check",
        _ if out.is_none() => "run",
        _ if out.is_some_and(|o| o.join("review.json").is_file()) => "review",
        "mp4" | "mov" | "webm" | "mkv" => "video",
        "wav" => "sound",
        "png" | "jpg" | "jpeg" => "still",
        _ => "frames",
    };
    k.into()
}

/// What `by` found of `file` (writing `out`) kept in its project's record, named by `stamp` (UTC, 20261110-161530)
/// and the file's name: the entry, or None where no record is kept (home()), and for a run inside another (RAEA_RECORD=off: a review's
/// tiles, a check's own render), which leaves the entry to that one.
pub fn keep(by: &str, file: &Path, out: Option<&Path>, findings: &[Finding], despite: Vec<Despite>, stamp: &str) -> Option<Entry> {
    let var = |k: &str| std::env::var(k).unwrap_or_default();
    if var("RAEA_RECORD") == "off" {
        return None;
    }
    // made absolute first: a bare name's parent is "", which names no folder
    let project = home(real(file).parent()?)?;
    let dir = project.join(".raea/record");
    std::fs::create_dir_all(&dir).ok()?;
    let at = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    let of = rel(&project, file);
    let base = format!("{stamp}-{}", file.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default());
    let id = (1..100).map(|n| if n == 1 { base.clone() } else { format!("{base}-{n}") }).find(|id| !dir.join(format!("{id}.json")).exists())?;
    let entry = Entry { id: id.clone(), at, by: by.into(), commit: commit(&project, &of), of, out: out.map(|o| rel(&project, o)), kind: kind(by, out), findings: findings.to_vec(), despite, step: Some(var("RAEA_STEP").trim().chars().take(60).collect::<String>()).filter(|v| !v.is_empty()) };
    std::fs::write(dir.join(format!("{id}.json")), serde_json::to_vec_pretty(&entry).ok()?).ok()?;
    // the oldest past KEEP go (the names sort by time)
    let mut names: Vec<PathBuf> = std::fs::read_dir(&dir).into_iter().flatten().flatten().map(|e| e.path()).filter(|p| p.extension().is_some_and(|x| x == "json")).collect();
    names.sort();
    for p in names.iter().take(names.len().saturating_sub(KEEP)) {
        let _ = std::fs::remove_file(p);
    }
    Some(entry)
}

/// The project's record, oldest first.
pub fn read(project: &Path) -> Vec<Entry> {
    let mut v: Vec<Entry> = std::fs::read_dir(project.join(".raea/record")).into_iter().flatten().flatten().filter_map(|e| serde_json::from_slice(&std::fs::read(e.path()).ok()?).ok()).collect();
    v.sort_by(|a, b| (a.at, &a.id).cmp(&(b.at, &b.id)));
    v
}

/// Between two entries of one thing, each finding by its id (the same while it stands, wherever it moves): what was
/// fixed (found before, not now), what is new, what is carried, and what was renamed (before, now): gone under one name
/// and new under another with the same source, frames and measure.
pub struct Changes<'a> {
    pub fixed: Vec<&'a Finding>,
    pub new: Vec<&'a Finding>,
    pub carried: Vec<&'a Finding>,
    pub renamed: Vec<(&'a Finding, &'a Finding)>,
}

pub fn changes<'a>(before: &'a [Finding], now: &'a [Finding]) -> Changes<'a> {
    let has = |fs: &[Finding], f: &Finding| fs.iter().any(|g| g.id == f.id);
    let mut fixed: Vec<&Finding> = before.iter().filter(|f| !has(now, f)).collect();
    let mut renamed = Vec::new();
    // a part renamed is no fix: the same finding, measured the same on the same frames, under a new name
    let new = now.iter().filter(|f| !has(before, f)).filter(|n| match fixed.iter().position(|g| g.source == n.source && g.r#where.frames == n.r#where.frames && g.evidence.measure.is_some() && g.evidence.measure == n.evidence.measure) {
        Some(at) => {
            renamed.push((fixed.remove(at), *n));
            false
        }
        None => true,
    });
    let new = new.collect();
    Changes { fixed, new, carried: now.iter().filter(|f| has(before, f)).collect(), renamed }
}

/// The latest of one thing's entries (oldest first) set against the one before it, or the earlier one `since` names
/// (its id, else the newest whose id starts with it): that entry, and what changed.
pub struct Compared<'a> {
    pub against: Option<&'a Entry>,
    pub changes: Changes<'a>,
}

pub fn compare<'a>(entries: &[&'a Entry], since: Option<&str>) -> Option<Compared<'a>> {
    let (now, earlier) = entries.split_last()?;
    let against = match since {
        // the entry named, else the newest that starts so (a time names the run of that minute)
        Some(id) => earlier.iter().rev().find(|e| e.id == id).or_else(|| earlier.iter().rev().find(|e| e.id.starts_with(id))).copied(),
        None => earlier.last().copied(),
    };
    let now: &'a Entry = *now;
    Some(Compared { against, changes: changes(against.map_or(&[][..], |b| &b.findings), &now.findings) })
}

/// The oldest entry of the unbroken run up to the latest that all found `f`.
pub fn carried_since(entries: &[&Entry], f: &Finding) -> String {
    let run = entries.iter().rev().take_while(|e| e.findings.iter().any(|g| g.id == f.id));
    run.last().map(|e| e.id.clone()).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Level;

    #[test]
    fn a_render_is_kept_in_its_projects_record_and_compared_with_the_one_before() {
        let root = std::env::temp_dir().join(format!("raea-record-{}", std::process::id()));
        if root.exists() {
            std::fs::remove_dir_all(&root).unwrap();
        }
        std::fs::create_dir_all(root.join(".raea")).unwrap();
        std::fs::write(root.join(".raea/project"), "").unwrap();
        std::fs::write(root.join("edit.tsx"), "").unwrap();
        let clips = Finding::new("clips", Level::Error, "rider in seat", "raea render").about("rider", None).about("seat", None).frames(10, 20);
        let tilt = Finding::new("tilted", Level::Warn, "vase leans", "raea render").about("vase", None);
        let a = keep("raea render", &root.join("edit.tsx"), Some(&root.join("out/edit.mp4")), &[clips.clone(), tilt.clone()], vec![], "20261110-160000").unwrap();
        // the same clip on other frames is the same finding
        let b = keep("raea render", &root.join("edit.tsx"), None, &[clips.frames(12, 22)], vec![], "20261110-160000").unwrap();
        assert_eq!((a.id.as_str(), b.id.as_str(), a.of.as_str(), a.out.as_deref()), ("20261110-160000-edit", "20261110-160000-edit-2", "edit.tsx", Some("out/edit.mp4")));
        // what each run wrote is the kind it's set against: the video, frames, a review's folder, a check
        std::fs::create_dir_all(root.join("review")).unwrap();
        std::fs::write(root.join("review/review.json"), "{}").unwrap();
        let k = |by: &str, o: &str| kind(by, Some(&root.join(o)));
        assert_eq!((a.kind.as_str(), b.kind.as_str(), k("raea render", "review"), k("raea render", "frames/"), k("raea check", "out/edit.mp4")), ("video", "run", "review".into(), "frames".into(), "check".into()));
        let all = read(&root);
        assert_eq!(all.len(), 2);
        let ch = changes(&all[0].findings, &all[1].findings);
        assert_eq!((ch.fixed.len(), ch.new.len(), ch.carried.len()), (1, 0, 1));
        assert_eq!(ch.fixed[0].source, "tilted");
        // outside a project, nothing is kept
        assert!(keep("raea render", &std::env::temp_dir().join("loose.tsx"), None, &[], vec![], "x").is_none());
        // a video copied from the export cache says what was found when it was drawn (finding::keep_to, replay)
        let _held = crate::finding::SAYING.lock().unwrap_or_else(|e| e.into_inner());
        crate::finding::said(std::slice::from_ref(&tilt));
        assert!(crate::finding::keep_to(&root.join("cached.findings")));
        let _ = crate::finding::taken();
        crate::finding::replay(&root.join("cached.findings"));
        assert_eq!(crate::finding::taken(), vec![tilt]);
        std::fs::remove_dir_all(&root).unwrap();
    }

    fn entry(id: &str, fs: Vec<Finding>) -> Entry {
        Entry { id: id.into(), at: 0, by: "raea check".into(), of: "edit.tsx".into(), out: None, kind: "check".into(), commit: None, findings: fs, despite: vec![], step: None }
    }

    #[test]
    fn the_latest_entry_against_the_one_before_says_fixed_new_and_carried_since_when() {
        let clips = Finding::new("clips", Level::Error, "rider in seat", "raea check").about("rider", None);
        let tilt = Finding::new("tilted", Level::Warn, "vase leans", "raea check").about("vase", None);
        let float = Finding::new("floats", Level::Error, "lamp floats", "raea check").about("lamp", None);
        let es = [entry("a", vec![clips.clone(), tilt.clone()]), entry("b", vec![clips.clone(), tilt]), entry("c", vec![clips.clone(), float])];
        let refs: Vec<&Entry> = es.iter().collect();
        let c = compare(&refs, None).unwrap();
        assert_eq!((c.against.map(|e| e.id.as_str()), c.changes.new[0].source.as_str(), c.changes.fixed[0].source.as_str()), (Some("b"), "floats", "tilted"));
        assert_eq!((c.changes.carried[0].source.as_str(), carried_since(&refs, &clips)), ("clips", "a".to_string()));
        // against a named entry
        let c = compare(&refs, Some("a")).unwrap();
        assert_eq!((c.against.map(|e| e.id.as_str()), c.changes.fixed.len()), (Some("a"), 1));
        // a part renamed, measured the same on the same frames, is no fix
        let crate_ = Finding::new("clips", Level::Error, "crate in pillar", "raea check").about("crate", None).frames(0, 30).measure("depth", 0.241, "m", None);
        let boxed = Finding::new("clips", Level::Error, "box in pillar", "raea check").about("box", None).frames(0, 30).measure("depth", 0.241, "m", None);
        let es = [entry("a", vec![crate_]), entry("b", vec![boxed])];
        let c = compare(&es.iter().collect::<Vec<_>>(), None).unwrap();
        assert_eq!((c.changes.fixed.len(), c.changes.new.len(), c.changes.renamed[0].0.r#where.about[0].name.as_str()), (0, 0, "crate"));
        // the step it came from is kept when one was named, and left out of the file when none was
        let named = Entry { step: Some("cut".into()), ..entry("d", vec![]) };
        let back: Entry = serde_json::from_slice(&serde_json::to_vec(&named).unwrap()).unwrap();
        assert_eq!((back.step.as_deref(), serde_json::to_value(entry("e", vec![])).unwrap().get("step")), (Some("cut"), None));
    }
}
