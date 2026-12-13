//! `raea app run|check|bundle APP.tsx` (docs/targets.feature T0b): an app on the web target, Blitz on Bevy
//! (raea-page-host), its window read from the app's own `export const app` (T0a).
//!
//!   run      a window of its own (raea-page-host's window build)
//!   check    headless (R4b): the mount and each step of `--script` (or the app's own `export const steps`, T5a) written as
//!            PNGs to `--png DIR`, with tree.json (each frame's elements by data-testid)
//!   bundle   a Mac app, `-o App.app` (the file's name when left out)
//!
//! The native target is gone: asking for it (by the app's `target`, by `--target` or by the `rune` verb) is refused, and
//! the refusal names the web target.

use std::path::{Path, PathBuf};

use crate::AppConfig;
use crate::config::NATIVE_GONE;

pub const USAGE: &str = "usage: raea app run APP.tsx [--size WxH]\n       raea app check APP.tsx [--script steps.json] [--png DIR] [--size WxH] [--settle N]\n       raea app bundle APP.tsx [-o App.app] [--size WxH] [--identity NAME] [--notarize PROFILE]";

/// What a verb was asked for
#[derive(Clone, Debug)]
pub struct Ask {
    pub verb: Verb,
    pub app: PathBuf,
    pub config: AppConfig,
    /// `--size WxH`, over the app's own
    pub size: (u32, u32),
    pub title: String,
    pub script: Option<PathBuf>,
    pub png: PathBuf,
    pub settle: u32,
    pub out: Option<PathBuf>,
    /// bundle: `--identity NAME` (or RAEA_SIGN_IDENTITY) and `--notarize PROFILE` (T1d)
    pub sign: crate::sign::Signing,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Verb {
    Run,
    Check,
    Bundle,
}

/// `raea app ...` (or the removed native target's verb, refused): the exit's message (empty on success) or the error.
pub fn command(args: &[String]) -> Result<String, String> {
    let (first, rest) = args.split_first().ok_or(USAGE)?;
    match first.as_str() {
        "app" => crate::web::run(&parse(rest)?),
        "rune" => Err(NATIVE_GONE.into()),
        _ => Err(USAGE.into()),
    }
}

pub fn parse(args: &[String]) -> Result<Ask, String> {
    let mut it = args.iter();
    let verb = match it.next().map(String::as_str) {
        Some("run") => Verb::Run,
        Some("check") => Verb::Check,
        Some("bundle") => Verb::Bundle,
        Some("-h" | "--help" | "help") | None => return Err(USAGE.into()),
        Some(v) => return Err(format!("no verb {v:?}\n{USAGE}")),
    };
    let (mut app, mut size, mut script, mut png, mut settle, mut out) = (None, None, None, PathBuf::from("out"), 12, None);
    let (mut identity, mut notarize) = (None, None);
    while let Some(a) = it.next() {
        let mut val = || it.next().cloned().ok_or_else(|| format!("{a} needs a value"));
        match a.as_str() {
            "--target" => crate::config::target(&val()?)?,
            "--size" => size = Some(wxh(&val()?)?),
            "--script" => script = Some(PathBuf::from(val()?)),
            "--png" => png = PathBuf::from(val()?),
            "--settle" => settle = val()?.parse().map_err(|_| "--settle is a number of frames")?,
            "-o" | "--out" => out = Some(PathBuf::from(val()?)),
            "--identity" => identity = Some(val()?),
            "--notarize" => notarize = Some(val()?),
            s if s.starts_with('-') => return Err(format!("no option {s}\n{USAGE}")),
            s if app.is_none() => app = Some(PathBuf::from(s)),
            s => return Err(format!("one app at a time ({s:?} too)")),
        }
    }
    let app = app.ok_or(USAGE)?;
    let config = crate::read(&app)?;
    let size = size.or(config.size.map(|(w, h)| (w.round() as u32, h.round() as u32))).unwrap_or((800, 600));
    let title = config.title.clone().unwrap_or_else(|| stem(&app));
    if (identity.is_some() || notarize.is_some()) && verb != Verb::Bundle {
        return Err("--identity and --notarize sign a Mac app: they're `raea app bundle`'s".into());
    }
    if verb == Verb::Check && script.is_none() {
        script = exported_steps(&app)?;
    }
    let sign = crate::sign::Signing::new(identity, notarize);
    Ok(Ask { verb, app, config, size, title, script, png, settle, out, sign })
}

/// The app's own `export const steps`, written out as the check's script, when it has them
fn exported_steps(app: &Path) -> Result<Option<PathBuf>, String> {
    let src = std::fs::read_to_string(app).map_err(|e| format!("{}: {e}", app.display()))?;
    let Some(json) = crate::config::steps(&src).map_err(|e| format!("{}:{}: {}", app.display(), e.line, e.why))? else { return Ok(None) };
    let file = std::env::temp_dir().join(format!("raea-app-steps-{}.json", std::process::id()));
    std::fs::write(&file, json).map_err(|e| format!("{}: {e}", file.display()))?;
    Ok(Some(file))
}

pub fn wxh(v: &str) -> Result<(u32, u32), String> {
    let bad = || format!("--size {v}: WxH");
    let (w, h) = v.split_once('x').ok_or_else(bad)?;
    Ok((w.trim().parse().map_err(|_| bad())?, h.trim().parse().map_err(|_| bad())?))
}

pub fn stem(p: &Path) -> String {
    p.file_stem().map_or("app".into(), |s| s.to_string_lossy().into_owned())
}

/// A binary of raea's by `name`: beside this one, on PATH, or built in the checkout's `built` target folders.
pub fn find(name: &str, built: &[PathBuf]) -> Result<PathBuf, String> {
    // name.exe on Windows (T1f: the Windows archive's hosts)
    let exe = |p: PathBuf| {
        let mut s = p.into_os_string();
        s.push(std::env::consts::EXE_SUFFIX);
        PathBuf::from(s)
    };
    let beside = std::env::current_exe().ok().map(|e| dunce::canonicalize(&e).unwrap_or(e)).and_then(|e| e.parent().map(|d| d.join(name)));
    let on_path = std::env::var_os("PATH").map(|p| std::env::split_paths(&p).map(|d| d.join(name)).collect::<Vec<_>>()).unwrap_or_default();
    beside.into_iter().chain(on_path).chain(built.iter().cloned()).map(exe).find(|p| p.is_file()).ok_or(format!("no {name}: put it beside raea or on PATH (in a checkout, build it)"))
}
