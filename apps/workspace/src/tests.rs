use super::*;

#[test]
fn a_name_is_its_folder() {
    assert_eq!(slug("Shane's Studio"), "shane-s-studio");
    assert_eq!(slug("  CJ / Reel 2 "), "cj-reel-2");
}

#[test]
fn up_finds_the_nearest_marker() {
    let root = dunce::canonicalize(std::env::temp_dir()).unwrap().join(format!("raea-ws-up-{}", std::process::id()));
    let deep = root.join("projects/launch/media");
    std::fs::create_dir_all(&deep).unwrap();
    std::fs::create_dir_all(root.join(".raea")).unwrap();
    std::fs::write(root.join(".raea/workspace"), "").unwrap();
    assert_eq!(up(&deep, ".raea/workspace").as_deref(), Some(root.as_path()));
    assert_eq!(up(&deep, ".raea/project"), None);
    let _ = std::fs::remove_dir_all(&root);
}

fn scratch(name: &str) -> PathBuf {
    let d = std::env::temp_dir().join(format!("raea-ws-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&d);
    std::fs::create_dir_all(&d).unwrap();
    d
}

#[test]
fn next_walks_a_project_from_brief_to_show() {
    let d = scratch("next");
    std::fs::create_dir_all(d.join(".raea")).unwrap();
    std::fs::write(d.join(".raea/project"), "").unwrap();
    let shaped = next::Brief { needs: vec![], modes: vec!["tool".into()] };
    let unshaped = next::Brief { needs: vec!["who it's for (audience)".into()], modes: vec!["pitch".into()] };
    let s = next::steps(&d, &unshaped, 0);
    assert!(s[0].starts_with("shape the brief: who it's for") && s[1].starts_with("plan it") && s[2].starts_with("make the first item"), "{s:?}");
    assert!(next::steps(&d, &shaped, 2)[0].starts_with("raea doctor: 2"));
    std::fs::write(d.join("card.tsx"), "export const Card = () => null;\n").unwrap();
    let s = next::steps(&d, &shaped, 0);
    assert!(s[0].starts_with("connect the project's files: 1 thing(s) aren't connected, first card.tsx:1: isn't a composition"), "{s:?}");
    std::fs::write(d.join("piece.tsx"), "import { Composition, registerRoot } from \"raea\";\nimport { Card } from \"./card\";\nregisterRoot(() => <Composition id=\"piece\" component={Card} width={1080} height={1920} fps={30} durationInFrames={90} />);\n").unwrap();
    assert!(next::steps(&d, &shaped, 0)[0].starts_with("render piece.tsx"), "{:?}", next::steps(&d, &shaped, 0));
    // the rest is read from the project's record (DR3): what each render and check found
    use raea_core_facts::{Finding, Level, record::keep};
    let (piece, video) = (d.join("piece.tsx"), d.join("out/piece.mp4"));
    std::fs::create_dir_all(d.join("out")).unwrap();
    std::fs::write(&video, "").unwrap();
    let clips = Finding::new("clips", Level::Error, "the rider is in the seat", "raea render");
    keep("raea render", &piece, Some(&video), &[clips], vec![], "20261110-160000").unwrap();
    assert!(next::steps(&d, &shaped, 0)[0].starts_with("fix piece.tsx: clips: the rider is in the seat (its render 20261110-160000-piece found it"), "{:?}", next::steps(&d, &shaped, 0));
    keep("raea render", &piece, Some(&video), &[], vec![], "20261110-160001").unwrap();
    assert!(next::steps(&d, &shaped, 0)[0].starts_with("check out/piece.mp4: `raea check out/piece.mp4`"));
    keep("raea check", &video, None, &[Finding::new("clipped", Level::Error, "text clipped at 2 s", "raea check")], vec![], "20261110-160002").unwrap();
    assert_eq!(next::steps(&d, &shaped, 0)[0], "polish out/piece.mp4: clipped: text clipped at 2 s (`raea guide polish`)");
    keep("raea check", &video, None, &[Finding::new("reading", Level::Note, "minor", "raea check")], vec![], "20261110-160003").unwrap();
    assert!(next::steps(&d, &shaped, 0)[0].starts_with("show out/piece.mp4"));
    // stills (or a review) since the video don't replace it
    keep("raea render", &piece, Some(&d.join("out")), &[], vec![], "20261110-160004").unwrap();
    assert!(next::steps(&d, &shaped, 0)[0].starts_with("show out/piece.mp4"), "{:?}", next::steps(&d, &shaped, 0));
    // the composition changed after the videos were made (their entries made old), before the stills: the video again
    for id in ["20261110-160000-piece", "20261110-160001-piece"] {
        let rec = d.join(format!(".raea/record/{id}.json"));
        let mut v: serde_json::Value = serde_json::from_slice(&std::fs::read(&rec).unwrap()).unwrap();
        v["at"] = 1.into();
        std::fs::write(&rec, v.to_string()).unwrap();
    }
    let changed = std::time::UNIX_EPOCH + std::time::Duration::from_secs(100);
    std::fs::File::options().write(true).open(&piece).unwrap().set_modified(changed).unwrap();
    assert_eq!(next::steps(&d, &shaped, 0)[0], "render the video again: piece.tsx changed after 20261110-160001-piece made out/piece.mp4");
    // no video at all: the video next
    for id in ["20261110-160000-piece", "20261110-160001-piece"] {
        std::fs::remove_file(d.join(format!(".raea/record/{id}.json"))).unwrap();
    }
    assert_eq!(next::steps(&d, &shaped, 0)[0], "render the video: `raea render piece.tsx -o out/piece.mp4`");
    let _ = std::fs::remove_dir_all(&d);
}

#[test]
fn doctor_connects_a_projects_files() {
    let d = scratch("doctor-pj8");
    std::fs::create_dir_all(d.join(".raea")).unwrap();
    std::fs::write(d.join(".raea/project"), "").unwrap();
    std::fs::write(d.join("loose.tsx"), "export const Loose = () => null;\n").unwrap();
    let found = doctor::registry_findings(&d);
    let says: Vec<&String> = found.iter().map(|f| &f.says).collect();
    assert_eq!(found.len(), 1, "{says:?}");
    assert!(says[0].contains("loose.tsx:1: isn't a composition") && !found[0].fixable(), "{says:?}");
    // the project file's two missing keys are set; the loose file is only listed
    let out = doctor::doctor(&["--fix".into(), d.display().to_string()], &[], "0.0.1", &|_| Ok(String::new())).unwrap();
    assert!(out.starts_with("APPLIED  2 of 3 fixed") && out.contains("loose.tsx"), "{out}");
    let _ = std::fs::remove_dir_all(&d);
}

// a live project's brief from before 11-29: `make:` where `goal:` is now, which this raea's schema refuses whole
#[test]
fn doctor_fix_renames_a_briefs_make_to_goal() {
    let old = include_str!("fixtures/brief-make.ts");
    let d = scratch("doctor-make");
    std::fs::write(d.join("brief.ts"), old).unwrap();
    let found = doctor::findings(&d, &[], "0.0.1");
    assert_eq!(found.len(), 1, "{:?}", found.iter().map(|f| &f.says).collect::<Vec<_>>());
    assert!(found[0].says.contains("brief.ts:7: names its goal `make:`") && found[0].fixable(), "{}", found[0].says);
    // without --fix nothing is written
    let out = doctor::doctor(&[d.display().to_string()], &[], "0.0.1", &|_| Ok(String::new())).unwrap();
    assert!(out.starts_with("CHECKED  1 to fix (1 by raea doctor --fix)"), "{out}");
    assert_eq!(std::fs::read_to_string(d.join("brief.ts")).unwrap(), old);
    let out = doctor::doctor(&["--fix".into(), d.display().to_string()], &[], "0.0.1", &|_| Ok(String::new())).unwrap();
    assert!(out.starts_with("APPLIED  1 of 1 fixed"), "{out}");
    // the field's name and nothing else: the shot's own `make:` deeper in, the comment and the line endings stay
    assert_eq!(std::fs::read_to_string(d.join("brief.ts")).unwrap(), old.replacen("  make:", "  goal:", 1));
    assert!(doctor::findings(&d, &[], "0.0.1").is_empty(), "a migrated brief has nothing left to fix");
    // a brief with both is the person's to merge: said, never rewritten
    let both = old.replacen("  title:", "  goal: [],\n  title:", 1);
    std::fs::write(d.join("brief.ts"), &both).unwrap();
    let found = doctor::findings(&d, &[], "0.0.1");
    assert!(found.len() == 1 && !found[0].fixable() && found[0].says.contains("has a `goal:` too"), "{:?}", found.iter().map(|f| &f.says).collect::<Vec<_>>());
    doctor::doctor(&["--fix".into(), d.display().to_string()], &[], "0.0.1", &|_| Ok(String::new())).unwrap();
    assert_eq!(std::fs::read_to_string(d.join("brief.ts")).unwrap(), both);
    let _ = std::fs::remove_dir_all(&d);
}

// the same brief's goal as it was written then: the old goal call under the old field name. One --fix renames the field, the function
// (and its import) and the goal's words, so what's left is a brief this raea reads
#[test]
fn doctor_fix_renames_an_old_goal_to_rules_and_aim() {
    let old = include_str!("fixtures/brief-make-goal.ts");
    let d = scratch("doctor-aim");
    std::fs::write(d.join("brief.ts"), old).unwrap();
    let found = doctor::findings(&d, &[], "0.0.1");
    let says: Vec<&String> = found.iter().map(|f| &f.says).collect();
    assert!(found.len() == 2 && found.iter().all(|f| f.fixable()), "{says:?}");
    assert!(says[0].contains("brief.ts:7: names its goal `make:`"), "{says:?}");
    assert!(says[1].contains("brief.ts:7: writes its goal as `goal({ goal, rules })`") && says[1].contains("the field `goal` is `aim`, the function `rules`"), "{says:?}");
    let out = doctor::doctor(&["--fix".into(), d.display().to_string()], &[], "0.0.1", &|_| Ok(String::new())).unwrap();
    assert!(out.starts_with("APPLIED  2 of 2 fixed"), "{out}");
    let new = old.replacen("import { brief, goal }", "import { brief, rules }", 1).replacen("  make:", "  goal:", 1).replacen(" goal({", " rules({", 1).replacen("    goal: \"the booking", "    aim: \"the booking", 1);
    assert_eq!(std::fs::read_to_string(d.join("brief.ts")).unwrap(), new, "three names, and no other byte: the comments and the rule's words stay");
    assert!(doctor::findings(&d, &[], "0.0.1").is_empty(), "a migrated brief has nothing left to fix");
    // a goal laid out another way (here on one line) is said, with its new names, and left to the person
    let flat = "import { brief, goal } from \"raea/brief\";\nexport default brief({\n  title: \"x\",\n  goal: goal({ goal: \"ship\", rules: [] }),\n});\n";
    std::fs::write(d.join("brief.ts"), flat).unwrap();
    let found = doctor::findings(&d, &[], "0.0.1");
    assert!(found.len() == 1 && !found[0].fixable() && found[0].says.contains("brief.ts:4") && found[0].says.contains("rename both yourself"), "{:?}", found.iter().map(|f| &f.says).collect::<Vec<_>>());
    doctor::doctor(&["--fix".into(), d.display().to_string()], &[], "0.0.1", &|_| Ok(String::new())).unwrap();
    assert_eq!(std::fs::read_to_string(d.join("brief.ts")).unwrap(), flat);
    // a brief whose goal is already `rules(...)`, or a kit, has nothing to rename
    std::fs::write(d.join("brief.ts"), new.replacen("rules({", "kit({", 1)).unwrap();
    assert!(doctor::findings(&d, &[], "0.0.1").is_empty());
    let _ = std::fs::remove_dir_all(&d);
}

#[test]
fn doctor_finds_old_skills() {
    let d = scratch("doctor");
    std::fs::create_dir_all(d.join("skills/raea")).unwrap();
    std::fs::write(d.join("skills/raea/SKILL.md"), "---\nname: raea\nversion: 0.0.1\n---\n").unwrap();
    let skills = [("claude", d.join("skills"))];
    let found = doctor::findings(&d, &skills, "0.0.2");
    assert_eq!(found.len(), 1, "{:?}", found.iter().map(|f| &f.says).collect::<Vec<_>>());
    assert!(found[0].says.contains("is 0.0.1, this raea is 0.0.2") && found[0].fixable());
    assert!(doctor::findings(&d, &skills, "0.0.1").is_empty());
    let reinstalled = std::cell::Cell::new(false);
    let out = doctor::doctor(&["--fix".into(), d.display().to_string()], &skills, "0.0.2", &|a| { reinstalled.set(a == "claude"); Ok(String::new()) }).unwrap();
    assert!(reinstalled.get() && out.starts_with("APPLIED  1 of 1 fixed"), "{out}");
    let _ = std::fs::remove_dir_all(&d);
}

#[test]
fn the_root_with_none_set() {
    let home = scratch("home-root");
    assert_eq!(default_root(&home), home.join("Documents/raea"));
    // never ~/Studio, even with a workspace in it (Shane 11-14: "no internal no studio"; raea.root says otherwise)
    std::fs::create_dir_all(home.join("Studio/acme/.raea")).unwrap();
    std::fs::write(home.join("Studio/acme/.raea/workspace"), "").unwrap();
    assert_eq!(default_root(&home), home.join("Documents/raea"));
    // iCloud keeping Documents: ~/raea
    let synced = scratch("home-icloud");
    std::fs::create_dir_all(synced.join("Library/Mobile Documents/com~apple~CloudDocs/Documents")).unwrap();
    assert_eq!(default_root(&synced), synced.join("raea"));
}

#[test]
fn a_workspace_reads_back_through_git() {
    // Windows: canonicalize() gives \\?\C:\..., a path Git for Windows can neither read nor lock, and one that shares no
    // prefix with the C:/... git prints, so the include climbed to the root (../../../../\\?\C:/...) and every git
    // command in the workspace failed; ids were never written and nothing read back (0.1.5, 0.1.6)
    let ws = scratch("plain");
    let made = crate::workspace::workspace(&["adopt".into(), ws.display().to_string(), "--name".into(), "Plain".into()]);
    assert!(made.is_ok(), "{made:?}");
    let git = |dir: &Path, a: &[&str]| {
        let o = std::process::Command::new("git").arg("-C").arg(dir).args(a).output().unwrap();
        (o.status.success(), String::from_utf8_lossy(&o.stdout).trim().to_string(), String::from_utf8_lossy(&o.stderr).trim().to_string())
    };
    let (ok, inc, err) = git(&ws, &["config", "--get-all", "include.path"]);
    assert!(ok && inc == "../.raea/workspace", "include.path {inc:?} {err}");
    let (ok, id, err) = git(&ws, &["config", "workspace.id"]);
    assert!(ok && id.starts_with("ws_"), "workspace.id {id:?} {err}");
    let found = up(&ws.join("projects"), ".raea/workspace").expect("up finds the workspace");
    assert!(!found.to_string_lossy().starts_with(r"\\?\"), "{}", found.display());
    crate::workspace::new_project_in(&found, "Desk", None).unwrap();
    let (ok, pid, err) = git(&ws.join("projects/desk"), &["config", "-f", ".raea/project", "project.id"]);
    assert!(ok && pid.starts_with("pj_"), "project.id {pid:?} {err}");
    let _ = std::fs::remove_dir_all(&ws);
}

#[test]
fn an_include_path_is_relative_with_slashes() {
    use crate::workspace::relative;
    assert_eq!(relative(Path::new("/w/.git"), Path::new("/w/.raea/workspace")), "../.raea/workspace");
    assert_eq!(relative(Path::new("/w/.git/modules/projects/p"), Path::new("/w/projects/p/.raea/project")), "../../../../projects/p/.raea/project");
    #[cfg(windows)]
    {
        // git's C:/... and a plain C:\... are one root; another drive is named whole, not climbed to
        assert_eq!(relative(Path::new("C:/w/.git"), Path::new(r"C:\w\.raea\workspace")), "../.raea/workspace");
        assert_eq!(relative(Path::new(r"C:\w\.git"), Path::new(r"D:\o\.raea\workspace")), "D:/o/.raea/workspace");
    }
}

#[test]
fn a_new_workspace_and_project_have_the_layout() {
    // docs/layout.feature LY1: a folder per kind in the project and in the workspace's shared/, no media/ brand/ parts/
    let ws = scratch("layout");
    crate::workspace::make_workspace(&ws, "Layout", "monorepo").unwrap();
    for k in crate::workspace::KINDS {
        assert!(ws.join("shared").join(k).join(".gitkeep").is_file(), "shared/{k}");
    }
    assert!(!ws.join("controllers").exists() && !ws.join("artifacts").exists());
    let attrs = std::fs::read_to_string(ws.join(".gitattributes")).unwrap();
    assert!(attrs.contains("**/assets/** filter=lfs"), "{attrs}");
    crate::workspace::new_project_in(&ws, "Desk Test", None).unwrap();
    let p = ws.join("projects/desk-test");
    for k in crate::workspace::KINDS.iter().chain(["out"].iter()) {
        assert!(p.join(k).join(".gitkeep").is_file(), "{k}");
    }
    for gone in ["media", "brand", "parts"] {
        assert!(!p.join(gone).exists(), "{gone}");
    }
    assert!(std::fs::read_to_string(p.join("tsconfig.json")).unwrap().contains("\"@shared/*\": [\"../../shared/*\"]"));
    assert!(std::fs::read_to_string(p.join("AGENTS.md")).unwrap().contains("@shared/components/desk"));
    // committed: the workspace's repo has every kept folder
    let tracked = std::process::Command::new("git").args(["ls-files"]).current_dir(&ws).output().unwrap();
    let tracked = String::from_utf8_lossy(&tracked.stdout);
    assert!(tracked.contains("projects/desk-test/components/.gitkeep") && tracked.contains("shared/assets/.gitkeep"), "{tracked}");
    let _ = std::fs::remove_dir_all(&ws);
}

#[test]
fn a_verbatim_include_is_dropped_and_nothing_else() {
    // .git/config as raea 0.1.6 left it on Windows (#169, read off the test PC), with an [includeIf] and a good include
    let text = "[core]\n\trepositoryformatversion = 0\n[include]\n\tpath = ../../../../../../../../\\\\\\\\?\\\\C:/\\\\/Users/you/Documents/raea/acme/.raea/workspace\n[includeIf \"gitdir:~/x/\"]\n\tpath = ../keep?\\\\x\n[include]\n\tpath = ../.raea/workspace\n";
    let (fixed, dropped) = crate::repair::without_verbatim(text);
    assert!(dropped);
    assert_eq!(fixed, "[core]\n\trepositoryformatversion = 0\n[include]\n[includeIf \"gitdir:~/x/\"]\n\tpath = ../keep?\\\\x\n[include]\n\tpath = ../.raea/workspace\n");
    assert_eq!(crate::repair::without_verbatim(&fixed).0, fixed);
    assert!(!crate::repair::without_verbatim("[include]\r\n\tpath = ../.raea/workspace\r\n").1);
}

#[test]
fn a_workspace_0_1_6_broke_is_repaired() {
    // updated from 0.1.6: its include names a \\?\ path; doctor says so, and adopt (as init inside it) puts it right
    let ws = scratch("repair");
    crate::workspace::workspace(&["adopt".into(), ws.display().to_string(), "--name".into(), "Repair".into()]).unwrap();
    let cfg = ws.join(".git/config");
    let bad = "\tpath = ../../../../\\\\\\\\?\\\\C:/\\\\/Users/you/Documents/raea/repair/.raea/workspace\n";
    let text = std::fs::read_to_string(&cfg).unwrap().replace("\tpath = ../.raea/workspace\n", bad);
    std::fs::write(&cfg, text).unwrap();
    // on Windows this is #169 itself: Git for Windows refuses the include, so every git command in the repo fails
    let status = || std::process::Command::new("git").arg("-C").arg(&ws).args(["status", "--short"]).output().unwrap();
    if cfg!(windows) {
        assert!(!status().status.success(), "git ran in a repo whose include names a \\\\?\\ path");
    }
    assert!(crate::repair::has_verbatim_include(&ws));
    let said: Vec<String> = crate::doctor::findings(&ws, &[], "test").into_iter().filter(|f| f.fixable()).map(|f| f.says).collect();
    assert!(said.iter().any(|s| s.contains("Git for Windows can't open")), "{said:?}");
    crate::workspace::workspace(&["adopt".into(), ws.display().to_string()]).unwrap();
    assert!(!crate::repair::has_verbatim_include(&ws));
    let o = std::process::Command::new("git").arg("-C").arg(&ws).args(["config", "--get-all", "include.path"]).output().unwrap();
    assert_eq!(String::from_utf8_lossy(&o.stdout).trim(), "../.raea/workspace");
    assert!(status().status.success(), "git status after the repair: {}", String::from_utf8_lossy(&status().stderr));
    let _ = std::fs::remove_dir_all(&ws);
}

#[test]
fn a_project_names_its_client() {
    // Shane 11-24: projects relate by raea cloud's tags (a client), not by nesting; raea.app files `raea show`'s cards
    // under the client the folder names (host/local-cloud/clients.ts)
    use crate::client::tag_in;
    use crate::workspace::{client_of, new_project_in};
    let ws = scratch("client");
    crate::workspace::make_workspace(&ws, "Clients", "monorepo").unwrap();
    new_project_in(&ws, "Launch", None).unwrap();
    new_project_in(&ws, "Teaser", None).unwrap();
    assert_eq!(client_of(&ws, "launch"), None);
    // named, from inside the project; then by name; cleared
    let inside = ws.join("projects/launch/compositions");
    assert!(tag_in(&ws, &inside, None, Some("Acme"), false, false).unwrap().contains("client Acme"));
    assert_eq!(client_of(&ws, "launch").as_deref(), Some("Acme"));
    let j: serde_json::Value = serde_json::from_str(&tag_in(&ws, &ws, Some("Teaser"), Some(" Acme "), false, true).unwrap()).unwrap();
    assert_eq!(j, serde_json::json!({"project": "teaser", "client": "Acme"}));
    assert!(tag_in(&ws, &ws, Some("nope"), Some("Acme"), false, false).is_err());
    assert!(tag_in(&ws, &ws, Some("launch"), Some("  "), false, false).is_err());
    tag_in(&ws, &ws, Some("launch"), None, true, false).unwrap();
    assert_eq!(client_of(&ws, "launch"), None);
    // committed, so the workspace's history has it
    let log = std::process::Command::new("git").args(["log", "--format=%s"]).current_dir(&ws).output().unwrap();
    let log = String::from_utf8_lossy(&log.stdout);
    assert!(log.contains("project teaser: client Acme") && log.contains("project launch: no client"), "{log}");
    let _ = std::fs::remove_dir_all(&ws);
}
