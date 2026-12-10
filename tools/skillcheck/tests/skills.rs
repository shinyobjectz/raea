//! The skills library's rules, one test each (they were raea-skills' Gherkin scenarios): a skill loads, the plugin
//! lists every skill and nothing else, and taste is flagged for a person to decide.
use raea_skillcheck::{check_repo, Level, Report};
use std::fs;
use std::path::Path;

const GOOD: &str = "---\nname: NAME\ndescription: Cuts footage by its words.\n---\n\n# NAME\n\nRun `raea cut`.\n";

fn skill(root: &Path, name: &str, md: &str) {
    fs::create_dir_all(root.join(name)).unwrap();
    fs::write(root.join(name).join("SKILL.md"), md.replace("NAME", name)).unwrap();
}

fn plugin(root: &Path, manifest: &str) {
    fs::create_dir_all(root.join(".claude-plugin")).unwrap();
    fs::write(root.join(".claude-plugin/plugin.json"), manifest).unwrap();
}

fn listing(skills: &[&str]) -> String {
    let list: Vec<String> = skills.iter().map(|s| format!("\"{s}\"")).collect();
    format!("{{\"name\": \"raea\", \"skills\": [{}]}}", list.join(", "))
}

fn says(r: &Report, level: Level, text: &str) -> bool {
    r.count(level, text) > 0
}

#[test]
fn a_well_formed_skill_passes_with_no_warnings() {
    let d = tempfile::tempdir().unwrap();
    skill(d.path(), "cut-by-words", GOOD);
    let r = check_repo(d.path()).unwrap();
    assert!(r.passed(true), "{:?}", r.findings);
}

#[test]
fn the_name_must_match_the_folder() {
    let d = tempfile::tempdir().unwrap();
    skill(d.path(), "captions", "---\nname: subtitles\ndescription: Captions.\n---\n");
    let r = check_repo(d.path()).unwrap();
    assert!(!r.passed(false) && says(&r, Level::Error, "must match its folder name"));
}

#[test]
fn a_description_is_required() {
    let d = tempfile::tempdir().unwrap();
    skill(d.path(), "captions", "---\nname: captions\n---\n");
    assert!(says(&check_repo(d.path()).unwrap(), Level::Error, "missing `description`"));
}

#[test]
fn a_folder_without_skill_md_fails_and_the_template_is_skipped() {
    let d = tempfile::tempdir().unwrap();
    fs::create_dir_all(d.path().join("half-done")).unwrap();
    fs::create_dir_all(d.path().join("_template")).unwrap();
    let r = check_repo(d.path()).unwrap();
    assert!(says(&r, Level::Error, "no SKILL.md") && r.skills_checked == 1);
}

#[test]
fn fixed_colours_and_prescriptive_phrasing_are_warnings_unless_marked() {
    let d = tempfile::tempdir().unwrap();
    skill(d.path(), "lower-thirds", &format!("{GOOD}Use #ff3366 for the bar.\n"));
    skill(d.path(), "pacing", &format!("{GOOD}Always use a 2s hold.\n"));
    skill(d.path(), "safe-areas", &format!("{GOOD}Always use the platform's safe area. opinion-ok\n"));
    let r = check_repo(d.path()).unwrap();
    assert!(r.passed(false) && !r.passed(true));
    assert!(says(&r, Level::Warn, "fixed color #ff3366") && says(&r, Level::Warn, "prescribes taste"));
    assert!(!r.findings.iter().any(|f| f.skill == "safe-areas"), "{:?}", r.findings);
}

#[test]
fn the_plugin_lists_every_skill_and_nothing_else() {
    let d = tempfile::tempdir().unwrap();
    skill(d.path(), "cut-by-words", GOOD);
    plugin(d.path(), &listing(&["./cut-by-words"]));
    assert!(check_repo(d.path()).unwrap().passed(true));
    skill(d.path(), "captions", GOOD);
    assert!(says(&check_repo(d.path()).unwrap(), Level::Error, "skills/captions isn't in the plugin's skills"));
    plugin(d.path(), &listing(&["./cut-by-words", "./captions", "./gone"]));
    assert!(says(&check_repo(d.path()).unwrap(), Level::Error, "holds no SKILL.md"));
}

#[test]
fn the_plugins_hooks_folder_is_not_a_skill() {
    let d = tempfile::tempdir().unwrap();
    fs::create_dir_all(d.path().join("hooks")).unwrap();
    plugin(d.path(), &listing(&[]));
    let r = check_repo(d.path()).unwrap();
    assert!(r.passed(false) && r.skills_checked == 0, "{:?}", r.findings);
}

#[test]
fn a_manifest_that_doesnt_parse_fails() {
    let d = tempfile::tempdir().unwrap();
    plugin(d.path(), "{ not json");
    assert!(says(&check_repo(d.path()).unwrap(), Level::Error, "doesn't parse"));
}
