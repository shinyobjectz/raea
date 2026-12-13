//! T0b: the check reads the app's window from its file (flags win), and the removed native target is refused.
use std::path::PathBuf;

use raea_app_targets::config::NATIVE_GONE;
use raea_app_targets::steps::{self, Step};
use raea_app_targets::verbs::{command, parse};

fn app(src: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("raea-targets-verbs-{}-{}", std::process::id(), src.len()));
    std::fs::create_dir_all(&dir).unwrap();
    let f = dir.join("app.tsx");
    std::fs::write(&f, src).unwrap();
    f
}

fn s(v: &[&str]) -> Vec<String> {
    v.iter().map(|x| x.to_string()).collect()
}

#[test]
fn the_app_says_its_window_and_flags_win() {
    let f = app("export const app = { title: \"Tally\", size: [390, 844] };\nexport default function A() { return null }\n");
    let p = f.display().to_string();
    let a = parse(&s(&["check", &p, "--png", "o"])).unwrap();
    assert_eq!((a.size, a.config.title.as_deref()), ((390, 844), Some("Tally")));
    let a = parse(&s(&["check", &p, "--target", "web", "--size", "640x480"])).unwrap();
    assert_eq!(a.size, (640, 480));
    // a window of its own and a Mac app are gone: check is the one verb
    assert!(parse(&s(&["run", &p])).unwrap_err().contains("no verb \"run\""));
    assert!(parse(&s(&["bundle", &p])).unwrap_err().contains("no verb \"bundle\""));
}

#[test]
fn the_native_target_is_refused_naming_the_web_target() {
    let f = app("export default function A() { return null }\n");
    let p = f.display().to_string();
    assert_eq!(parse(&s(&["check", &p, "--target", "native"])).unwrap_err(), NATIVE_GONE);
    assert_eq!(command(&s(&["rune", "run", &p])).unwrap_err(), NATIVE_GONE);
    let n = app("export const app = { target: \"native\" };\n");
    assert!(parse(&s(&["check", &n.display().to_string()])).unwrap_err().contains(NATIVE_GONE));
    assert!(NATIVE_GONE.contains("web target (Blitz on Bevy)"));
    // the native host's own flags are no options now
    assert!(parse(&s(&["check", &p, "--video", "x.mp4"])).unwrap_err().contains("no option --video"));
}

#[test]
fn a_script_is_the_checks_steps() {
    let v = steps::parse(r#"[{"press":"add","name":"press-add"},{"type":"Tacos","into":"what"},{"wheel":"list","dy":120},{"key":"Enter"},{"frames":30}]"#).unwrap();
    assert_eq!(v, vec![Step::Press("add".into()), Step::Type { text: "Tacos".into(), into: "what".into() }, Step::Wheel { over: "list".into(), dy: 120.0 }, Step::Key("Enter".into()), Step::Frames(30)]);
    assert_eq!(steps::name(&v[0]), "press-add");
    assert!(steps::parse(r#"[{"tap":"x"}]"#).unwrap_err().contains("step 1"));
}
