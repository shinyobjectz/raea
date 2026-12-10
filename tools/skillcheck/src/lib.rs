//! skillcheck: the gate every raea skill passes before it lands.
//!
//! Two kinds of check, in plain words:
//! 1. **Format**  — is the SKILL.md shaped so an agent can load it, and does the plugin list every skill?
//! 2. **Opinion** — does it smuggle in taste (fixed colors, "always use…") that would
//!    flatten raea's non-determinism? These are warnings: a human decides.
//!
//! Drift (a verb or flag the skill names that raea no longer has) is tools/skills.sh check's, against the live CLI.

use anyhow::{Context, Result};
use serde::Deserialize;

use std::fmt;
use std::fs;
use std::path::Path;

/// A line containing this marker is skipped by the opinion check.
pub const OPINION_OK: &str = "opinion-ok";

/// Phrases that usually mean a skill is prescribing taste instead of describing a tool.
pub const OPINION_PHRASES: &[&str] = &[
    "always use",
    "never use",
    "the best ",
    "must look",
    "should feel",
    "the right look",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Level {
    Error,
    Warn,
}

#[derive(Debug, Clone)]
pub struct Finding {
    pub level: Level,
    pub skill: String,
    pub message: String,
}

impl fmt::Display for Finding {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let tag = match self.level {
            Level::Error => "FAIL",
            Level::Warn => "warn",
        };
        write!(f, "{tag} {}: {}", self.skill, self.message)
    }
}

#[derive(Debug, Default)]
pub struct Report {
    pub findings: Vec<Finding>,
    pub skills_checked: usize,
}

impl Report {
    /// How many findings at `level`, and those of them whose message says `text` ("" for all).
    pub fn count(&self, level: Level, text: &str) -> usize {
        self.findings.iter().filter(|f| f.level == level && f.message.contains(text)).count()
    }
    pub fn passed(&self, strict: bool) -> bool {
        self.count(Level::Error, "") == 0 && (!strict || self.count(Level::Warn, "") == 0)
    }
}

#[derive(Debug, Deserialize)]
struct Front {
    name: Option<String>,
    description: Option<String>,
}

/// Splits a SKILL.md into (frontmatter yaml, body). None if there is no frontmatter.
pub fn split_frontmatter(text: &str) -> Option<(&str, &str)> {
    let rest = text
        .strip_prefix("---\n")
        .or_else(|| text.strip_prefix("---\r\n"))?;
    let end = rest.find("\n---")?;
    let yaml = &rest[..end];
    let after = &rest[end + 4..];
    let body = after.split_once('\n').map(|(_, b)| b).unwrap_or("");
    Some((yaml, body))
}

fn valid_name(name: &str) -> bool {
    (1..=64).contains(&name.len())
        && name.bytes().all(|c| matches!(c, b'a'..=b'z' | b'0'..=b'9' | b'-'))
        && !name.starts_with('-')
        && !name.ends_with('-')
}

/// Finds 6-digit hex colors like #1b1b1f.
fn hex_colors(line: &str) -> Vec<String> {
    let bytes = line.as_bytes();
    let mut out = Vec::new();
    for (i, b) in bytes.iter().enumerate() {
        if *b != b'#' {
            continue;
        }
        if i > 0 && bytes[i - 1].is_ascii_alphanumeric() {
            continue;
        }
        let digits = bytes[i + 1..]
            .iter()
            .take_while(|c| c.is_ascii_hexdigit())
            .count();
        let next = bytes.get(i + 1 + digits);
        if digits == 6 && !next.is_some_and(|c| c.is_ascii_alphanumeric()) {
            out.push(line[i..i + 7].to_string());
        }
    }
    out
}

/// Checks one skill folder (skills/NAME/).
pub fn check_skill(dir: &Path) -> Vec<Finding> {
    let folder = dir
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_default();
    let mut out = Vec::new();
    let mut push = |level, message: String| {
        out.push(Finding {
            level,
            skill: folder.clone(),
            message,
        })
    };

    let path = dir.join("SKILL.md");
    let Ok(text) = fs::read_to_string(&path) else {
        push(Level::Error, "no SKILL.md in this folder".into());
        return out;
    };
    let Some((yaml, body)) = split_frontmatter(&text) else {
        push(
            Level::Error,
            "SKILL.md has no frontmatter (it must start with a --- block)".into(),
        );
        return out;
    };
    let front: Front = match serde_yaml::from_str(yaml) {
        Ok(f) => f,
        Err(e) => {
            push(Level::Error, format!("frontmatter is not valid YAML: {e}"));
            return out;
        }
    };

    // 1. Format
    match front.name.as_deref() {
        None => push(Level::Error, "frontmatter is missing `name`".into()),
        Some(n) if !valid_name(n) => push(
            Level::Error,
            format!("name `{n}` must be lowercase letters, digits and hyphens, at most 64"),
        ),
        Some(n) if n != folder => push(
            Level::Error,
            format!("name `{n}` must match its folder name `{folder}`"),
        ),
        _ => {}
    }
    match front.description.as_deref().map(str::trim) {
        None | Some("") => push(Level::Error, "frontmatter is missing `description`".into()),
        Some(d) if d.chars().count() > 1024 => push(
            Level::Error,
            format!(
                "description is {} characters; the limit is 1024",
                d.chars().count()
            ),
        ),
        _ => {}
    }

    // 2. Opinion creep    // 2. Opinion creep (warnings; a human decides)
    for (n, line) in body.lines().enumerate() {
        if line.contains(OPINION_OK) {
            continue;
        }
        let lower = line.to_lowercase();
        for phrase in OPINION_PHRASES {
            if lower.contains(phrase) {
                push(
                    Level::Warn,
                    format!(
                        "opinion? line {}: \"{}\" prescribes taste; describe the choice instead, or mark the line `{OPINION_OK}`",
                        n + 1,
                        phrase.trim()
                    ),
                );
            }
        }
        for hex in hex_colors(line) {
            push(
                Level::Warn,
                format!(
                    "opinion? line {}: fixed color {hex}; colors belong to the person's taste or brand, not the skill",
                    n + 1
                ),
            );
        }
    }

    out
}

/// Checks every skill under `skills_dir` (folders starting with `_` or `.` are skipped, and so are the plugin's own
/// folders when `skills_dir` is a Claude plugin), then the plugin's manifest.
pub fn check_repo(skills_dir: &Path) -> Result<Report> {
    let mut report = Report::default();
    if !skills_dir.exists() {
        return Ok(report);
    }
    let plugin = skills_dir.join(PLUGIN_MANIFEST).is_file();
    let mut dirs: Vec<_> = fs::read_dir(skills_dir)
        .with_context(|| format!("reading {}", skills_dir.display()))?
        .filter_map(|e| e.ok())
        .map(|e| e.path())
        .filter(|p| p.is_dir())
        .filter(|p| {
            let n = p.file_name().unwrap_or_default().to_string_lossy();
            !n.starts_with('_')
                && !n.starts_with('.')
                && !(plugin && PLUGIN_DIRS.contains(&n.as_ref()))
        })
        .collect();
    dirs.sort();
    let mut names = Vec::new();
    for dir in dirs {
        report.skills_checked += 1;
        report.findings.extend(check_skill(&dir));
        names.push(
            dir.file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .to_string(),
        );
    }
    if plugin {
        report.findings.extend(check_plugin(skills_dir, &names));
    }
    Ok(report)
}

/// The manifest that makes the skills folder a Claude plugin, relative to it.
pub const PLUGIN_MANIFEST: &str = ".claude-plugin/plugin.json";
/// The plugin's own folders beside the skills, which aren't skills.
pub const PLUGIN_DIRS: &[&str] = &["hooks"];

/// Checks the plugin manifest: it parses, has a name, and its `skills` lists every skill folder and nothing else, so
/// no skill is left out of the plugin and no entry points at a skill that's gone.
pub fn check_plugin(skills_dir: &Path, skills: &[String]) -> Vec<Finding> {
    let mut out = Vec::new();
    let mut fail = |message: String| {
        out.push(Finding {
            level: Level::Error,
            skill: "plugin".into(),
            message,
        })
    };
    let path = skills_dir.join(PLUGIN_MANIFEST);
    let manifest: serde_yaml::Value = match fs::read_to_string(&path)
        .map_err(|e| e.to_string())
        .and_then(|t| serde_yaml::from_str(&t).map_err(|e| e.to_string()))
    {
        Ok(v) => v,
        Err(e) => {
            fail(format!("{PLUGIN_MANIFEST} doesn't parse: {e}"));
            return out;
        }
    };
    if manifest
        .get("name")
        .and_then(|n| n.as_str())
        .is_none_or(str::is_empty)
    {
        fail(format!("{PLUGIN_MANIFEST} has no `name`"));
    }
    let listed: Vec<&str> = match manifest.get("skills") {
        Some(serde_yaml::Value::String(s)) => vec![s.as_str()],
        Some(serde_yaml::Value::Sequence(v)) => v.iter().filter_map(|s| s.as_str()).collect(),
        _ => Vec::new(),
    };
    let folder = |entry: &str| {
        entry
            .trim_start_matches("./")
            .trim_end_matches('/')
            .to_string()
    };
    for name in skills {
        if !listed.iter().any(|e| folder(e) == *name) {
            fail(format!(
                "skills/{name} isn't in the plugin's skills ({PLUGIN_MANIFEST}): add \"./{name}\", or the plugin ships without it"
            ));
        }
    }
    for entry in listed {
        if !skills_dir.join(folder(entry)).join("SKILL.md").is_file() {
            fail(format!(
                "the plugin's skills list {entry:?}, which holds no SKILL.md"
            ));
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_six_digit_hex_only() {
        assert_eq!(hex_colors("bg #1b1b1f here"), vec!["#1b1b1f"]);
        assert!(hex_colors("see issue #123 and #12345678").is_empty());
    }
}
