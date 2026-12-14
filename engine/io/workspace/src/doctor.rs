//! `raea doctor [--fix]`: drift between a project's files and what this raea reads. A
//! workspace or project file missing what this version writes (or not included from the repo's git config), and an
//! agent's copy of the raea skill from another version. `raea context` runs the same checks and prints CONTEXT_STALE
//! when any finds something, so they stay cheap: file reads and git config, no engine.
//! It also lists what in the project isn't connected to raea's project system (docs/projects.feature PJ8, registry.rs):
//! `--fix` registers a default export, as a commit. A brief that still names its goal `make:` (the field `goal:`
//! replaced) is refused whole by this raea; `--fix` renames the field, and a goal still written `goal({ goal, rules })`
//! as `rules({ aim, rules })`. A brief that imports from "raea/goal", raea/brief's old name (an alias for one release),
//! is said, and `--fix` imports from "raea/brief".
use super::*;
use crate::workspace::{get, git, include, new_id, set};

/// One thing doctor found, and whether `--fix` can fix it.
pub struct Finding {
    pub says: String,
    fix: Fix,
}

enum Fix {
    No,
    /// a key missing from a git-config file: (file, key, value)
    Set(PathBuf, String, String),
    /// the include in a repo's config that makes `git config` read its committed file: (repo, file)
    Include(PathBuf, PathBuf),
    /// an agent's skills reinstalled from this raea
    Skills(String),
    /// a brief.ts whose retired `make:` field (its line, from 0) is renamed `goal:`
    Rename(PathBuf, usize),
    /// a brief.ts whose goal is still written `goal({ goal, rules })`, rewritten `rules({ aim, rules })` (`aimed`)
    Aim(PathBuf),
    /// a brief.ts that imports from "raea/goal", importing from "raea/brief"
    Import(PathBuf),
    /// a project file connected to raea's project system (PJ8)
    Registry(crate::registry::Fix),
}

impl Finding {
    pub fn fixable(&self) -> bool {
        !matches!(self.fix, Fix::No)
    }
}

/// A committed git-config file's keys this version writes, and its include from the repo's config.
fn format(repo: &Path, file: &Path, keys: &[(&str, String)], out: &mut Vec<Finding>) {
    for (k, v) in keys {
        if get(file, k).is_none() {
            out.push(Finding { says: format!("{}: no {k} (an older format); --fix sets it to {v}", file.display()), fix: Fix::Set(file.to_path_buf(), k.to_string(), v.clone()) });
        }
    }
    // only a folder that is its own repo includes its file (a workspace, a split project); an inline project shares
    // the workspace's repo, whose config must not take one project's keys
    let own = git(repo, &["rev-parse", "--show-toplevel"]).ok().and_then(|t| dunce::canonicalize(Path::new(&t)).ok()) == dunce::canonicalize(repo).ok();
    let first = keys.first().map(|(k, _)| *k).unwrap_or_default();
    let read = git(repo, &["config", first]).ok().filter(|v| !v.is_empty());
    if own && read.is_none() && get(file, first).is_some() {
        out.push(Finding { says: format!("{}: git config doesn't read it (no include in the repo's config); --fix adds it", file.display()), fix: Fix::Include(repo.to_path_buf(), file.to_path_buf()) });
    }
}

/// Whether a line of brief.ts opens the field `key` (`key:` or `"key":`), and how far it's indented.
fn field(line: &str, key: &str) -> Option<usize> {
    let t = line.trim_start();
    let named = t.strip_prefix(key).or_else(|| t.strip_prefix('"').and_then(|r| r.strip_prefix(key)).and_then(|r| r.strip_prefix('"')));
    named.is_some_and(|r| r.trim_start().starts_with(':')).then(|| line.len() - t.len())
}

/// A brief.ts that still names its goal `make:`: its schema has no such field, so `raea spec`, `raea
/// check` and `raea context` refuse the whole brief. The value is a goal as it was (`scene()`, `kit()`, `shot()`,
/// `cut()`), so the fix is the field's name; a brief that has a `goal:` beside it is the person's to merge.
fn briefs_with_make(base: &Path, out: &mut Vec<Finding>) {
    let f = base.join("brief.ts");
    let Ok(text) = std::fs::read_to_string(&f) else { return };
    // the brief's own fields open their lines as far in as its `title` does (a `make:` deeper in is something else's)
    let Some(indent) = text.lines().find_map(|l| field(l, "title")) else { return };
    let Some(at) = text.lines().position(|l| field(l, "make") == Some(indent)) else { return };
    if text.lines().any(|l| field(l, "goal") == Some(indent)) {
        let says = format!("{}:{}: names its goal `make:`, which raea no longer reads (it is `goal:`), and has a `goal:` too; move what `make:` still holds into `goal:` and delete it", f.display(), at + 1);
        out.push(Finding { says, fix: Fix::No });
    } else {
        let says = format!("{}:{}: names its goal `make:`, which raea no longer reads, so the whole brief is refused; --fix renames the field to `goal:` (`raea spec brief.ts` then says what else in it is from an older raea)", f.display(), at + 1);
        out.push(Finding { says, fix: Fix::Rename(f, at) });
    }
}

/// Renames the `make` that opens line `at` of a brief.ts to `goal`, every other byte as it was.
fn rename_make(file: &Path, at: usize) -> R<()> {
    let text = std::fs::read_to_string(file).map_err(|e| format!("{}: {e}", file.display()))?;
    let renamed: String = text.split_inclusive('\n').enumerate().map(|(i, l)| if i == at && field(l, "make").is_some() { l.replacen("make", "goal", 1) } else { l.to_string() }).collect();
    if renamed == text {
        return Err(format!("{}: line {} no longer opens `make:`", file.display(), at + 1));
    }
    std::fs::write(file, renamed).map_err(|e| format!("{}: {e}", file.display()))
}

/// A brief.ts that imports from "raea/goal": its presets are raea/brief's, and the old name goes after one release.
fn briefs_from_goal(base: &Path, out: &mut Vec<Finding>) {
    let f = base.join("brief.ts");
    let Some(at) = std::fs::read_to_string(&f).ok().and_then(|t| t.lines().position(|l| l.contains("\"raea/goal\""))) else { return };
    out.push(Finding { says: format!("{}:{}: imports from \"raea/goal\", raea/brief's old name, which goes after this release; --fix imports from \"raea/brief\"", f.display(), at + 1), fix: Fix::Import(f) });
}

/// Where the word `w` stands alone in `s` (no letter, digit, `_` or `$` on either side).
fn word(s: &str, w: &str) -> Option<usize> {
    let ident = |c: char| c.is_alphanumeric() || c == '_' || c == '$';
    s.match_indices(w).map(|(i, _)| i).find(|&i| !s[..i].chars().next_back().is_some_and(ident) && !s[i + w.len()..].chars().next().is_some_and(ident))
}

/// A brief.ts whose goal is written as an older raea wrote it, `goal({ goal: "the words", rules: [...] })` (under `goal:`, or
/// under `make:`, which `rename_make` renames first): the line that opens it (from 0), and the text as this raea reads
/// it, `rules({ aim: "the words", rules: [...] })`, every other byte as it was; or why it's the person's to rewrite.
/// Three names change, and only where each is certain: the one call of `goal(` in the file, its own `goal:` field on a
/// line of its own (as far in as the call's first field), and `goal` in the import from "raea/brief" or "raea/goal".
fn aimed(text: &str) -> Option<(usize, Result<String, &'static str>)> {
    let lines: Vec<&str> = text.split_inclusive('\n').collect();
    let depth = |l: &str| l.len() - l.trim_start().len();
    let indent = lines.iter().find_map(|l| field(l, "title"))?;
    let opens = |l: &str| ["goal", "make"].iter().any(|k| field(l, k) == Some(indent)) && l.split_once(':').unwrap_or((l, "")).1.trim_start().starts_with("goal(");
    let at = lines.iter().position(|l| opens(l))?;
    // the call ends at the first line no deeper than the one that opens it
    let end = lines[at + 1..].iter().position(|l| !l.trim().is_empty() && depth(l) <= indent).map_or(lines.len(), |n| at + 1 + n);
    let inner = lines[at + 1..end].iter().find(|l| !l.trim().is_empty()).map(|l| depth(l));
    let aim = inner.and_then(|n| (at + 1..end).find(|&i| field(lines[i], "goal") == Some(n)));
    let names = |l: &str| l.trim_start().starts_with("import") && (l.contains("\"raea/brief\"") || l.contains("\"raea/goal\""));
    let import = lines.iter().position(|l| names(l) && l.split(" from ").next().is_some_and(|l| word(l, "goal").is_some()));
    let (Some(aim), Some(import), 1) = (aim, import, text.matches("goal(").count()) else {
        return Some((at, Err("it isn't laid out as raea wrote it (one `goal(` call, its `goal:` field on a line of its own, `goal` imported from \"raea/brief\" on one line)")));
    };
    let mut out: Vec<String> = lines.iter().map(|l| l.to_string()).collect();
    let (key, value) = lines[at].split_once(':').unwrap_or((lines[at], ""));
    out[at] = format!("{key}:{}", value.replacen("goal(", "rules(", 1));
    out[aim] = lines[aim].replacen("goal", "aim", 1);
    // the import's `goal` becomes `rules`, unless `rules` is imported already (`goal` is still exported: it stays)
    let (head, from) = lines[import].split_once(" from ").unwrap_or((lines[import], ""));
    if word(head, "rules").is_none() {
        let i = word(head, "goal").unwrap_or(0);
        out[import] = format!("{}rules{} from {from}", &head[..i], &head[i + 4..]);
    }
    Some((at, Ok(out.concat())))
}

/// A brief.ts whose goal is still `goal({ goal, rules })`: this raea's `goal()` adds no kind and its schema has no
/// `goal` field in a goal, so the brief is refused (`raea spec` says which names are old).
fn briefs_with_old_goal(base: &Path, out: &mut Vec<Finding>) {
    let f = base.join("brief.ts");
    let Some((at, new)) = std::fs::read_to_string(&f).ok().and_then(|t| aimed(&t)) else { return };
    let says = format!("{}:{}: writes its goal as `goal({{ goal, rules }})`, which raea no longer reads (it is `rules({{ aim, rules }})`: the field `goal` is `aim`, the function `rules`), so the whole brief is refused", f.display(), at + 1);
    match new {
        Ok(_) => out.push(Finding { says: format!("{says}; --fix renames both"), fix: Fix::Aim(f) }),
        Err(why) => out.push(Finding { says: format!("{says}; rename both yourself: {why}"), fix: Fix::No }),
    }
}

/// Rewrites a brief.ts's `goal({ goal, rules })` as `rules({ aim, rules })` (`aimed`).
fn rename_aim(file: &Path) -> R<()> {
    let text = std::fs::read_to_string(file).map_err(|e| format!("{}: {e}", file.display()))?;
    match aimed(&text) {
        Some((_, Ok(new))) => std::fs::write(file, new).map_err(|e| format!("{}: {e}", file.display())),
        Some((_, Err(why))) => Err(format!("{}: {why}", file.display())),
        None => Err(format!("{}: its goal is no longer written `goal({{ ... }})`", file.display())),
    }
}

/// The `version:` in a SKILL.md's front matter.
fn skill_version(md: &Path) -> Option<String> {
    let text = std::fs::read_to_string(md).ok()?;
    let front = text.strip_prefix("---\n")?.split("\n---\n").next()?;
    front.lines().find_map(|l| l.strip_prefix("version:")).map(|v| v.trim().to_string())
}

/// What doctor finds from a folder: `skills` are (agent, its skills folder), `version` this raea's.
pub fn findings(from: &Path, skills: &[(&str, PathBuf)], version: &str) -> Vec<Finding> {
    let mut out = Vec::new();
    let ws = up(from, ".raea/workspace");
    let project = up(from, ".raea/project");
    let base = project.clone().or_else(|| ws.clone()).unwrap_or_else(|| from.to_path_buf());
    briefs_with_make(&base, &mut out);
    briefs_with_old_goal(&base, &mut out);
    briefs_from_goal(&base, &mut out);
    if let Some(ws) = &ws {
        let name = ws.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        let keys = [("workspace.id", new_id("ws")), ("workspace.name", name), ("workspace.layout", "monorepo".to_string())];
        format(ws, &ws.join(".raea/workspace"), &keys, &mut out);
    }
    if let Some(p) = &project {
        let name = p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        let keys = [("project.id", new_id("pj")), ("project.name", name)];
        format(p, &p.join(".raea/project"), &keys, &mut out);
    }
    for (agent, dir) in skills {
        let md = dir.join("raea/SKILL.md");
        if !md.is_file() {
            continue;
        }
        let have = skill_version(&md).unwrap_or_else(|| "unversioned".into());
        if have != version {
            out.push(Finding { says: format!("{}: the raea skill {agent} reads is {have}, this raea is {version}; --fix reinstalls it", md.display()), fix: Fix::Skills(agent.to_string()) });
        }
    }
    out
}

/// The folder a registry scan reads from here: the project, else the folder itself unless it's the workspace's root
/// (whose projects are each scanned in their own).
pub fn registry_dir(from: &Path) -> Option<PathBuf> {
    if let Some(p) = up(from, ".raea/project") {
        return Some(p);
    }
    let from = dunce::canonicalize(from).unwrap_or_else(|_| from.to_path_buf());
    (up(&from, ".raea/workspace").as_deref() != Some(from.as_path())).then_some(from)
}

/// What isn't connected to raea's project system (PJ8's warnings; its notes are `raea project scan`'s), as findings.
pub fn registry_findings(from: &Path) -> Vec<Finding> {
    let Some(dir) = registry_dir(from) else { return vec![] };
    let reg = crate::registry::scan(&dir);
    reg.warnings()
        .map(|l| {
            let at = if l.file.is_empty() { reg.dir.display().to_string() } else { reg.dir.join(&l.file).display().to_string() };
            let at = if l.line > 0 { format!("{at}:{}", l.line) } else { at };
            Finding { says: format!("{at}: {} ({})", l.says, l.fix), fix: l.action.clone().map_or(Fix::No, Fix::Registry) }
        })
        .collect()
}

/// A commit of the files a registry fix touched, in the repo that holds them, naming only them.
fn commit_touched(paths: &[PathBuf]) {
    let Some(first) = paths.iter().find_map(|p| p.parent().filter(|d| d.is_dir())) else { return };
    let Ok(top) = git(first, &["rev-parse", "--show-toplevel"]) else { return };
    let top = PathBuf::from(top);
    let rel: Vec<String> = paths.iter().map(|p| p.strip_prefix(&top).unwrap_or(p).display().to_string()).collect();
    let mut add = vec!["add", "-A", "--"];
    add.extend(rel.iter().map(String::as_str));
    let mut changed = vec!["diff", "--cached", "--quiet", "--"];
    changed.extend(rel.iter().map(String::as_str));
    if git(&top, &add).is_ok() && git(&top, &changed).is_err() {
        let mut c = vec!["commit", "-q", "-m", "raea: doctor --fix fixed the project's files", "--"];
        c.extend(rel.iter().map(String::as_str));
        let _ = git(&top, &c);
    }
}

/// `raea doctor [--fix] [DIR]`: what it found and, with --fix, what it fixed. `reinstall` puts an agent's skills back
/// (the raea CLI's `skills install`).
pub fn doctor(args: &[String], skills: &[(&str, PathBuf)], version: &str, reinstall: &dyn Fn(&str) -> R<String>) -> R<String> {
    let fix = args.iter().any(|a| a == "--fix");
    let from = PathBuf::from(args.iter().find(|a| !a.starts_with("--")).map(String::as_str).unwrap_or("."));
    let mut found = findings(&from, skills, version);
    found.extend(registry_findings(&from));
    if found.is_empty() {
        return Ok("CHECKED  nothing to fix: this folder's files and the agents' raea skill match this raea, and its compositions and components are connected".into());
    }
    let mut touched = Vec::new();
    let mut lines = Vec::new();
    let mut fixed = 0;
    for f in &found {
        let done = match (&f.fix, fix) {
            (Fix::Set(file, k, v), true) => set(file, k, v).map(|_| true),
            (Fix::Include(repo, file), true) => include(repo, file).map(|_| true),
            (Fix::Skills(agent), true) => reinstall(agent).map(|_| true),
            (Fix::Rename(file, at), true) => {
                touched.push(file.clone());
                rename_make(file, *at).map(|_| true)
            }
            (Fix::Aim(file), true) => {
                touched.push(file.clone());
                rename_aim(file).map(|_| true)
            }
            (Fix::Import(file), true) => {
                touched.push(file.clone());
                std::fs::read_to_string(file).and_then(|t| std::fs::write(file, t.replace("\"raea/goal\"", "\"raea/brief\""))).map(|_| true).map_err(|e| format!("{}: {e}", file.display()))
            }
            (Fix::Registry(r), true) => {
                let crate::registry::Fix::Register { file, .. } = r;
                touched.push(file.clone());
                crate::registry::apply(r).map(|_| true)
            }
            _ => Ok(false),
        };
        match done {
            Ok(true) => {
                fixed += 1;
                lines.push(format!("  fixed  {}", f.says));
            }
            Ok(false) => lines.push(format!("  {}  {}", if f.fixable() { "fix  " } else { "by hand" }, f.says)),
            Err(e) => lines.push(format!("  failed {}: {e}", f.says)),
        }
    }
    // a workspace's own files changed: commit them, as every change raea makes there is
    if fix && fixed > 0 {
        for marker in [".raea/workspace", ".raea/project"] {
            if let Some(repo) = up(&from, marker) {
                let _ = crate::workspace::commit(&repo, &[marker], "doctor --fix");
            }
        }
        commit_touched(&touched);
    }
    let can = found.iter().filter(|f| f.fixable()).count();
    let head = if fix { format!("APPLIED  {fixed} of {} fixed", found.len()) } else { format!("CHECKED  {} to fix ({can} by raea doctor --fix)", found.len()) };
    Ok(format!("{head}\n{}", lines.join("\n")))
}
