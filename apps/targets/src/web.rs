//! The web target: the app on @raea/ui's React adapter in DOM mode, bundled by raea's own bundler (Rolldown, in
//! process) with Tailwind's CSS for the classes it uses, on a Blitz page in Bevy: raea-page-host, as the feed is.

use std::path::{Path, PathBuf};

use crate::verbs::find;

const HOST: &str = "raea-page-host";

/// The page host beside raea, on PATH, or built in the checkout
pub fn bin() -> Result<PathBuf, String> {
    let home = raea_io_home::home();
    find(HOST, &[home.join("target/release").join(HOST), home.join("target/debug").join(HOST)])
}

/// The app's page, built: its script and its stylesheet, in `dir`
pub struct Built {
    pub js: PathBuf,
    pub css: PathBuf,
}

/// `app` bundled into `dir` (made if missing): app.js and app.css (Tailwind's, for the classes the app's folder uses, after
/// any CSS the app imports)
pub fn build(app: &Path, dir: &Path) -> Result<Built, String> {
    let app = raea_io_home::plain(dunce::canonicalize(&app).map_err(|e| format!("{}: {e}", app.display()))?);
    std::fs::create_dir_all(dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    let (js, imported) = raea_runtime_bundle::inproc::app::bundle(&app, &raea_io_home::home(), raea_runtime_bundle::inproc::app::WINDOW)?;
    let folder = app.parent().unwrap_or(Path::new("."));
    let tw = raea_runtime_bundle::styles::tailwind(folder)?;
    let built = Built { js: dir.join("app.js"), css: dir.join("app.css") };
    std::fs::write(&built.js, js).map_err(|e| format!("{}: {e}", built.js.display()))?;
    std::fs::write(&built.css, format!("{imported}\n{tw}")).map_err(|e| format!("{}: {e}", built.css.display()))?;
    Ok(built)
}
