//! What the page asks of the shell (tauri/wire.ts `call`, by the names raea's own window used: src/lib/native.ts,
//! v3/chrome.ts, v3/scheme.ts). A name not here is an error, which the page takes as "couldn't".

use std::sync::Mutex;

use serde_json::{json, Value};
use tauri::{AppHandle, Manager, Theme, WebviewWindow};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

/// raea:// links that arrived, until the page asks for them (`app.urls`).
#[derive(Default)]
pub struct Links(pub Mutex<Vec<String>>);

/// The page's saved state (its localStorage), kept in a file as raea's own window kept it: `local.json`, one object
/// of strings, in the feed's data folder. The webview's own store is tied to the page's address, and the host's port
/// is a new one each start.
pub struct Storage(pub std::path::PathBuf);

impl Storage {
    /// What was saved, as the JSON object it is ("{}" when there's none, or it isn't one).
    pub fn read(&self) -> String {
        let text = std::fs::read_to_string(&self.0).unwrap_or_default();
        match serde_json::from_str::<Value>(&text) {
            Ok(v) if v.is_object() => v.to_string(),
            _ => "{}".into(),
        }
    }

    fn write(&self, items: &Value) -> std::io::Result<()> {
        if let Some(dir) = self.0.parent() {
            std::fs::create_dir_all(dir)?;
        }
        // whole or not at all: a file half written as the app quits would lose every setting
        let tmp = self.0.with_extension("json.part");
        std::fs::write(&tmp, items.to_string())?;
        std::fs::rename(tmp, &self.0)
    }
}

/// Where a check's probe is written (RAEA_APP_PROBE), when there is one.
pub struct Probe(pub Option<std::path::PathBuf>);

fn text(args: &Value, key: &str) -> String {
    args.get(key).and_then(Value::as_str).unwrap_or_default().to_string()
}

#[tauri::command]
pub async fn native(app: AppHandle, window: WebviewWindow, name: String, args: Value) -> Result<Value, String> {
    let e = |e: &dyn std::fmt::Display| format!("{name}: {e}");
    match name.as_str() {
        // a link in the person's browser: http(s) and mailto only, never a file or another app's scheme
        "app.open" => {
            let url = text(&args, "url");
            if !(url.starts_with("https://") || url.starts_with("http://") || url.starts_with("mailto:")) {
                return Err(format!("app.open: not a link raea opens: {}", url.chars().take(80).collect::<String>()));
            }
            app.opener().open_url(url, None::<&str>).map_err(|x| e(&x))?;
            Ok(json!(true))
        }
        // a file shown where it is, selected, in the system's file manager: what a share starts from on every system
        // (raea's own window opened the Mac's share sheet; a webview has none to open for a file by its path)
        "app.share" | "app.reveal" => {
            let paths: Vec<String> = args.get("paths").and_then(Value::as_array).map(|v| v.iter().filter_map(|p| p.as_str().map(String::from)).collect()).unwrap_or_default();
            let Some(first) = paths.first().filter(|p| std::path::Path::new(p).is_absolute()) else {
                return Err("app.share: paths are the files' absolute paths".into());
            };
            app.opener().reveal_item_in_dir(first).map_err(|x| e(&x))?;
            Ok(json!(true))
        }
        // a folder the person picks in the system's own chooser: its path, or null when they cancel
        "folder.choose" => {
            let mut d = app.dialog().file().set_title(text(&args, "prompt"));
            let from = text(&args, "from");
            if !from.is_empty() && std::path::Path::new(&from).is_dir() {
                d = d.set_directory(from);
            }
            Ok(d.blocking_pick_folder().and_then(|f| f.into_path().ok()).map_or(Value::Null, |p| json!(p.to_string_lossy())))
        }
        // a line for the app's log from the page
        "native.log" => {
            println!("raea page: {}", text(&args, "text").chars().take(2000).collect::<String>());
            Ok(json!(true))
        }
        "app.urls" => Ok(json!(std::mem::take(&mut *app.state::<Links>().0.lock().unwrap()))),
        "clipboard.write" => {
            app.clipboard().write_text(text(&args, "text")).map_err(|x| e(&x))?;
            Ok(json!(true))
        }
        "clipboard.read" => Ok(json!(app.clipboard().read_text().unwrap_or_default())),
        "window.drag" => window.start_dragging().map(|_| json!(true)).map_err(|x| e(&x)),
        "window.zoom" => {
            let big = window.is_maximized().map_err(|x| e(&x))?;
            if big { window.unmaximize() } else { window.maximize() }.map(|_| json!(true)).map_err(|x| e(&x))
        }
        "window.scheme" => {
            let theme = match text(&args, "pick").as_str() {
                "dark" => Some(Theme::Dark),
                "light" => Some(Theme::Light),
                _ => None,
            };
            window.set_theme(theme).map(|_| json!(true)).map_err(|x| e(&x))
        }
        "dock.badge" => {
            // the dock's badge on a Mac, the launcher's count on Linux; Windows' taskbar has none of its own
            let label = text(&args, "text");
            #[cfg(target_os = "macos")]
            return window.set_badge_label((!label.is_empty()).then_some(label)).map(|_| json!(true)).map_err(|x| e(&x));
            #[cfg(target_os = "linux")]
            return window.set_badge_count(label.parse::<i64>().ok()).map(|_| json!(true)).map_err(|x| e(&x));
            #[cfg(not(any(target_os = "macos", target_os = "linux")))]
            {
                let _ = (label, &window);
                Ok(json!(false))
            }
        }
        "storage.save" => match args.get("items") {
            Some(items) if items.is_object() => app.state::<Storage>().write(items).map(|_| json!(true)).map_err(|x| e(&x)),
            _ => Err("storage.save: no items".into()),
        },
        "notify.permission" => {
            use tauri_plugin_notification::{NotificationExt, PermissionState};
            let n = app.notification();
            let state = match n.permission_state().map_err(|x| e(&x))? {
                PermissionState::Granted => PermissionState::Granted,
                PermissionState::Denied => PermissionState::Denied,
                _ => n.request_permission().map_err(|x| e(&x))?,
            };
            Ok(json!(state == PermissionState::Granted))
        }
        "notify" => {
            use tauri_plugin_notification::NotificationExt;
            app.notification().builder().title(text(&args, "title")).body(text(&args, "body")).show().map(|_| json!(true)).map_err(|x| e(&x))
        }
        // a check's probe (main.rs): what the page looks like from inside, written where the check reads it
        "probe.report" => match &app.state::<Probe>().0 {
            Some(file) => std::fs::write(file, args.to_string()).map(|_| json!(true)).map_err(|x| e(&x)),
            None => Err("probe.report: no probe was asked for".into()),
        },
        _ => Err(format!("{name}: not a call this shell knows")),
    }
}
