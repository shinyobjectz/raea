//! raea.app as a Tauri app (docs/app-tauri.md): the feed's host (Node, host.mjs) started on a free port of this
//! computer, and one window whose webview shows the page that host serves: raea cloud's dashboard with the desktop's
//! own places (v3/build.mjs V3_TARGET=tauri). Closing the window stops the host.
//!
//! Where things are: beside the app (its resources: feed/, node/, raea/), or named by the environment for a run from
//! a checkout:
//!   RAEA_FEED_APP    the feed's folder (host.mjs, or host/node.ts in a checkout; public/)
//!   RAEA_FEED_PAGE   the built page's folder (index.html, app.js, app.css)
//!   RAEA_APP_NODE    the Node to run the host with
//!   RAEA_PAGE_HOST   a host already running ("http://127.0.0.1:PORT": the Mac app's launcher starts it, and stops it
//!                    and swaps in an update once this window closes); none is started or stopped here
//!   RAEA_APP_START_HASH   the page it opens on ("#/settings"; a check)
//!   RAEA_APP_HEADLESS=1   the window is never shown (a check)
//!   RAEA_APP_PROBE=FILE   what the page looks like from inside, written there twice a second (a check); and
//!                         FILE.do, when a check writes one, is JavaScript run once in the page (a page opened, a
//!                         button pressed), then removed
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod log;
mod native;

use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Manager, RunEvent, WebviewUrl, WebviewWindowBuilder};

/// The feed's host, while it runs.
struct Host(Mutex<Option<Child>>);

fn env_path(name: &str) -> Option<PathBuf> {
    std::env::var_os(name).filter(|v| !v.is_empty()).map(PathBuf::from)
}

fn home() -> PathBuf {
    env_path("HOME").or_else(|| env_path("USERPROFILE")).unwrap_or_else(|| PathBuf::from("."))
}

/// A port nothing listens on, on this computer only.
fn free_port() -> std::io::Result<u16> {
    Ok(TcpListener::bind("127.0.0.1:0")?.local_addr()?.port())
}

/// Starts the feed's host; its output goes to the app's log.
fn start_host(res: &Path, port: u16) -> Result<Child, String> {
    let feed = env_path("RAEA_FEED_APP").unwrap_or_else(|| res.join("feed"));
    // the app's own Node (node/bin/node; node\node.exe on Windows), else the one on PATH
    let bundled = [res.join("node/bin/node"), res.join("node/node.exe")].into_iter().find(|f| f.exists());
    let node = env_path("RAEA_APP_NODE").or(bundled).unwrap_or_else(|| PathBuf::from("node"));
    let script = [feed.join("host.mjs"), feed.join("host/node.ts")].into_iter().find(|f| f.exists()).ok_or_else(|| format!("no host in {}", feed.display()))?;
    let logs = env_path("RAEA_LOGS").unwrap_or_else(|| if cfg!(target_os = "macos") { home().join("Library/Logs/raea") } else { home().join(".raea/logs") });
    std::fs::create_dir_all(&logs).map_err(|e| format!("{}: {e}", logs.display()))?;
    // the log is kept to a size (log.rs, raea #239): the host writes to the app, which writes the file
    let log = log::Capped::open(&logs, log::Capped::limit()).map_err(|e| format!("the app's log: {e}"))?;
    let mut cmd = Command::new(&node);
    cmd.arg(&script).arg("--port").arg(port.to_string()).env("RAEA_FEED_APP", &feed).stdin(Stdio::null());
    cmd.stdout(Stdio::piped()).stderr(Stdio::piped());
    // on Windows a console program started by a windowed one opens a console of its own unless told not to
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    // the engine beside the app, where the host and its agents look for it
    let raea = res.join("raea");
    if raea.join("bin").exists() {
        let path = std::env::var_os("PATH").unwrap_or_default();
        let mut dirs = vec![raea.join("bin"), res.join("node/bin")];
        dirs.extend(std::env::split_paths(&path));
        cmd.env("PATH", std::env::join_paths(dirs).map_err(|e| e.to_string())?);
        cmd.env("RAEA_BIN", raea.join("bin").join(if cfg!(windows) { "raea.exe" } else { "raea" }));
        if std::env::var_os("RAEA_HOME").is_none() {
            cmd.env("RAEA_HOME", raea.join("share/raea"));
        }
    }
    if std::env::var_os("RAEA_FEED_PAGE").is_none() {
        cmd.env("RAEA_FEED_PAGE", feed.join("page"));
    }
    let mut child = cmd.spawn().map_err(|e| format!("{} {}: {e}", node.display(), script.display()))?;
    log::pump(&mut child, std::sync::Arc::new(Mutex::new(log)));
    Ok(child)
}

/// Waits until the host answers on its port (it loads for a second or two), or says why it never did.
fn wait_for(port: u16, host: &Mutex<Option<Child>>) -> Result<(), String> {
    let (at, began) = (SocketAddr::from(([127, 0, 0, 1], port)), Instant::now());
    loop {
        if TcpStream::connect_timeout(&at, Duration::from_millis(200)).is_ok() {
            return Ok(());
        }
        if let Some(child) = host.lock().unwrap().as_mut() {
            if let Ok(Some(status)) = child.try_wait() {
                return Err(format!("the host stopped as it started ({status}): see the app's log"));
            }
        }
        if began.elapsed() > Duration::from_secs(90) {
            return Err("the host didn't answer in 90 seconds: see the app's log".into());
        }
        std::thread::sleep(Duration::from_millis(100));
    }
}

/// What the window says about itself to the page, as raea's own window did (globalThis.__raea_window), and what a
/// check's probe counts: set before any of the page's scripts run.
fn before_page(probe: bool, saved: &str) -> String {
    let os = if cfg!(target_os = "macos") { "macos" } else if cfg!(windows) { "windows" } else { "linux" };
    // on a Mac the page fills the window under a clear title bar: the traffic lights' box, and the bar's height
    let window = if cfg!(target_os = "macos") { format!(r#"{{chrome:"inset",os:"{os}",bar:28,lights:{{x:13,y:6,w:56,h:16}}}}"#) } else { format!(r#"{{chrome:"native",os:"{os}"}}"#) };
    let mut js = format!("globalThis.__raea_window = {window};");
    // the page's saved state put back, and saved again a moment after each change (native.rs Storage)
    js.push_str(&format!(
        r#"(() => {{
  if (window.top !== window) return;
  const saved = {saved};
  try {{ localStorage.clear(); for (const k in saved) if (typeof saved[k] === "string") localStorage.setItem(k, saved[k]); }} catch {{ return; }}
  let due = 0;
  const save = () => {{
    due = 0;
    const items = {{}};
    for (let i = 0; i < localStorage.length; i++) {{ const k = localStorage.key(i); items[k] = localStorage.getItem(k); }}
    globalThis.__TAURI__?.core.invoke("native", {{ name: "storage.save", args: {{ items }} }}).catch(() => {{}});
  }};
  const later = () => {{ due ||= setTimeout(save, 300); }};
  for (const m of ["setItem", "removeItem", "clear"]) {{
    const was = Storage.prototype[m];
    Storage.prototype[m] = function (...a) {{ const r = was.apply(this, a); if (this === localStorage) later(); return r; }};
  }}
  addEventListener("pagehide", () => due && save());
}})();"#
    ));
    if probe {
        js.push_str(
            r#"globalThis.__raea_probe = { errors: [] };
addEventListener("error", (e) => __raea_probe.errors.push(String(e.message || e.error || e).slice(0, 300)));
addEventListener("unhandledrejection", (e) => __raea_probe.errors.push("rejected: " + String(e.reason && (e.reason.stack || e.reason.message) || e.reason).slice(0, 300)));"#,
        );
    }
    js
}

/// What a check reads of the page: its marks (data-testid), where it is, how much it drew, what went wrong.
const PROBE: &str = r##"(() => {
  const say = (m) => { if (document.title !== m) document.title = m; };
  const t = globalThis.__TAURI__; if (!globalThis.__raea_probe) return say("probe: the page has no probe");
  if (!t) return say("probe: no __TAURI__ on " + location.origin);
  const ids = [...document.querySelectorAll("[data-testid]")].slice(0, 400).map((e) => e.getAttribute("data-testid"));
  const view = document.querySelector("#view");
  t.core.invoke("native", { name: "probe.report", args: {
    at: Date.now(), href: location.href, title: document.title, ready: document.readyState,
    testids: ids, elements: document.querySelectorAll("*").length, view: view ? view.children.length : -1,
    text: (document.body && document.body.innerText || "").replace(/\s+/g, " ").slice(0, 1500),
    errors: __raea_probe.errors.slice(0, 40), desktop: !!globalThis.raeaDesktop,
    size: [innerWidth, innerHeight], visible: document.visibilityState,
    heap: performance.memory ? performance.memory.usedJSHeapSize : -1,
  } }).catch((e) => say("probe: " + String(e).slice(0, 200)));
})()"##;

fn open_window(app: &AppHandle, url: &str, headless: bool, probe: Option<PathBuf>) -> Result<(), String> {
    let drive = probe.as_ref().map(|f| PathBuf::from(format!("{}.do", f.display())));
    let probe = probe.is_some();
    let saved = app.state::<native::Storage>().read();
    let url = url.parse().map_err(|e| format!("{url}: {e}"))?;
    let mut w = WebviewWindowBuilder::new(app, "main", WebviewUrl::External(url)).title("raea").inner_size(1440.0, 900.0).min_inner_size(720.0, 480.0).visible(!headless).disable_drag_drop_handler().initialization_script(&before_page(probe, &saved)).on_page_load(|_, load| {
        if matches!(load.event(), tauri::webview::PageLoadEvent::Finished) {
            println!("raea page loaded: {}", load.url());
        }
    });
    #[cfg(target_os = "macos")]
    {
        w = w.title_bar_style(tauri::TitleBarStyle::Overlay).hidden_title(true);
    }
    if probe {
        // a probe that can't reach the shell says why in the page's title
        w = w.on_document_title_changed(|_, title| println!("raea page title: {title}"));
    }
    // The microphone, for the host's own page and nothing else, without the webview's prompt (Ideate talks through the
    // page's getUserMedia; the page's address has a new port each start, so a webview's own "remember this" never
    // holds). The system still asks the person once for raea itself (the Mac's microphone privacy prompt, Windows'
    // microphone setting); everything else a page could ask a webview for stays the webview's default.
    w = w.on_permission_request(|webview, kind| {
        let own = webview.url().is_ok_and(|u| u.scheme() == "http" && u.host_str() == Some("127.0.0.1"));
        match kind {
            tauri::webview::PermissionKind::Microphone if own => tauri::webview::PermissionResponse::Allow,
            _ => tauri::webview::PermissionResponse::Default,
        }
    });
    let window = w.build().map_err(|e| format!("the window: {e}"))?;
    // WebKitGTK ships with the page's microphone off altogether (no navigator.mediaDevices): on for this window
    #[cfg(target_os = "linux")]
    {
        let _ = window.with_webview(|v| {
            use webkit2gtk::{SettingsExt, WebViewExt};
            if let Some(settings) = v.inner().settings() {
                settings.set_enable_media_stream(true);
            }
        });
    }
    if probe {
        std::thread::spawn(move || loop {
            std::thread::sleep(Duration::from_millis(500));
            // a check's own step first, so the report after it shows what it did; what it throws is a page error
            if let Some(js) = drive.as_ref().and_then(|f| std::fs::read_to_string(f).ok().map(|js| (f, js))).map(|(f, js)| {
                let _ = std::fs::remove_file(f);
                js
            }) {
                let _ = window.eval(format!("try {{ {js}\n }} catch (e) {{ __raea_probe.errors.push('do: ' + String(e && e.message || e).slice(0, 300)) }}"));
            }
            if window.eval(PROBE).is_err() {
                break;
            }
        });
    }
    Ok(())
}

fn stop_host(app: &AppHandle) {
    let Some(mut child) = app.state::<Host>().0.lock().unwrap().take() else { return };
    // asked to stop first (it closes its agents and its box server), then stopped
    #[cfg(unix)]
    unsafe {
        libc::kill(child.id() as i32, libc::SIGTERM);
    }
    let began = Instant::now();
    while began.elapsed() < Duration::from_secs(3) {
        if matches!(child.try_wait(), Ok(Some(_))) {
            return;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    let _ = child.kill();
    let _ = child.wait();
}

/// Where the app's launcher leaves what a later start was asked to open (the platform's linux/launch.sh and
/// win/launch.ps1): one file a link in `links/` beside the page's saved state, and `app.pid` there says an app is
/// running. On Windows and Linux a raea:// link starts the launcher again (the Mac hands it to the running app itself,
/// RunEvent::Opened); the launcher writes the link here and goes away, and the running app takes it within half a
/// second and comes forward. "raea://open" is a plain second start: the window comes forward and the page hears nothing.
fn watch_links(app: tauri::AppHandle, dir: PathBuf, headless: bool) {
    let inbox = dir.join("links");
    let _ = std::fs::create_dir_all(&inbox);
    let pid = dir.join("app.pid");
    if !headless {
        let _ = std::fs::write(&pid, std::process::id().to_string());
    }
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_millis(500));
        let Ok(found) = std::fs::read_dir(&inbox) else { continue };
        let mut files: Vec<PathBuf> = found.filter_map(|f| f.ok().map(|f| f.path())).filter(|p| p.extension().is_some_and(|x| x == "url")).collect();
        if files.is_empty() {
            continue;
        }
        files.sort();
        let mut links = Vec::new();
        for f in files {
            if let Ok(text) = std::fs::read_to_string(&f) {
                let link = text.trim().to_string();
                // a link is one line of printable ASCII, as a browser hands it over
                if link.starts_with("raea:") && link.len() <= 2048 && link.bytes().all(|b| (0x21..=0x7e).contains(&b)) {
                    links.push(link);
                }
            }
            let _ = std::fs::remove_file(&f);
        }
        if links.is_empty() {
            continue;
        }
        links.retain(|l| l != "raea://open");
        app.state::<native::Links>().0.lock().unwrap().extend(links);
        // (a check's copy takes the link and stays where it is: it never comes to the front)
        if headless {
            continue;
        }
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.unminimize();
            let _ = w.show();
            let _ = w.set_focus();
        }
    });
}

fn main() {
    let headless = std::env::var("RAEA_APP_HEADLESS").is_ok_and(|v| v == "1");
    let storage = env_path("BEVY_TSX_STORAGE").unwrap_or_else(|| env_path("RAEA_FEED_DATA").unwrap_or_else(|| home().join(".raea/feed")).join("storage"));
    let (links_dir, pid_file) = (storage.clone(), storage.join("app.pid"));
    let probe = env_path("RAEA_APP_PROBE");
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(Host(Mutex::new(None)))
        .manage(native::Links::default())
        .manage(native::Storage(storage.join("local.json")))
        .manage(native::Probe(probe))
        .invoke_handler(tauri::generate_handler![native::native])
        .setup(move |app| {
            watch_links(app.handle().clone(), links_dir.clone(), headless);
            #[cfg(target_os = "macos")]
            if headless {
                // a check's copy has no dock icon and never comes to the front
                app.set_activation_policy(tauri::ActivationPolicy::Accessory);
            }
            let given = std::env::var("RAEA_PAGE_HOST").ok().and_then(|u| u.trim_end_matches('/').rsplit(':').next()?.parse::<u16>().ok());
            let port = match given {
                Some(port) => port,
                None => {
                    let res = app.path().resource_dir().map_err(|e| format!("the app's resources: {e}"))?;
                    let port = free_port().map_err(|e| format!("no free port: {e}"))?;
                    let child = start_host(&res, port)?;
                    println!("raea host {} on http://127.0.0.1:{port}", child.id());
                    *app.state::<Host>().0.lock().unwrap() = Some(child);
                    port
                }
            };
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                let up = wait_for(port, &handle.state::<Host>().0);
                let main = handle.clone();
                let _ = handle.run_on_main_thread(move || {
                    let opened = up.and_then(|_| open_window(&main, &format!("http://127.0.0.1:{port}/{}", std::env::var("RAEA_APP_START_HASH").unwrap_or_default()), headless, main.state::<native::Probe>().0.clone()));
                    if let Err(e) = opened {
                        eprintln!("raea.app: {e}");
                        stop_host(&main);
                        main.exit(1);
                    }
                });
            });
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("raea.app didn't start");
    // asked to stop from outside (an update's restart, a check): the same way out as closing the window, so the host
    // is stopped too
    let asked = app.handle().clone();
    let _ = ctrlc::set_handler(move || asked.exit(0));
    app.run(move |app, event| match event {
        RunEvent::Exit => {
            // only this app's own mark: a second copy started beside it wrote its own over it
            if std::fs::read_to_string(&pid_file).is_ok_and(|p| p.trim() == std::process::id().to_string()) {
                let _ = std::fs::remove_file(&pid_file);
            }
            stop_host(app)
        }
        // a raea:// link opened on a Mac: kept until the page asks (native.rs app.urls), and the window comes forward
        #[cfg(target_os = "macos")]
        RunEvent::Opened { urls } => {
            app.state::<native::Links>().0.lock().unwrap().extend(urls.iter().map(|u| u.to_string()).filter(|u| u.starts_with("raea:")));
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.set_focus();
            }
        }
        _ => {}
    });
}
