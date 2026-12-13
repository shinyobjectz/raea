# raea.app as a Tauri app

raea.app's window is the system's webview (WKWebView on a Mac, WebView2 on Windows, WebKitGTK on Linux), held by a
small Tauri 2 shell (`src-tauri`). Until 0.1.10 the window was raea's own page runtime (raea-page-host's window, deleted 12-13:
Blitz, raea's DOM and its JS engine), and most of the app's own crashes, leaks and Windows and Linux reports came from
there. Nothing else about the app changes: the page is still raea cloud's dashboard with the desktop's own places
(docs/app-v3.md), and the feed's host (Node, `host/node.ts`) still runs beside it and is this computer's own raea cloud.

## The pieces

- **The shell** (`src-tauri`): starts the host on a free port (or takes one its launcher started, `RAEA_PAGE_HOST`),
  opens one window on `http://127.0.0.1:PORT/`, and answers the page's native calls (`native.rs`: links, clipboard,
  the title bar's drag and zoom, light and dark, the dock badge, notifications). It keeps the page's saved state in
  `storage/local.json`, the file raea's window kept it in, because the webview's own store is tied to an address
  whose port is new each start.
- **The page** (`V3_TARGET=tauri node v3/build.mjs`, into `v3/out-tauri`): the same sources as the window's page, with
  React DOM itself, the dashboard's stylesheets as they are, and `tauri/` standing in for raea's window: `wire.ts`
  (the native calls), `react.tsx` (mounting the desktop's places), `empty.ts` (what a webview already has).
- **The host** serves the page: `RAEA_FEED_PAGE` names its folder (`host/node.ts`).

## The live stage

raea's window drew a composition, a game or a model's preview natively inside the page (`stage.*`:
src/compositions/live.tsx, src/detail/views/Play.tsx, src/preview). A webview's picture is its own, so here the engine
draws the stage in a program of its own and the page is sent its frames (`host/stage/run.ts`):

- The program is the engine's `raea-page-host` with no window, on a page that is one `<img data-raea-stage>`
  (`host/stage/page.ts`). Every release ships it, so nothing of the engine changed. The host starts it at the first
  `stage.show`, at that show's size, and stops it a minute after the last show ended.
- The page's `stage.*` calls go to `POST /host/stage/call` (`tauri/wire.ts`), which passes them to that page.
- Each `<img data-raea-stage>` on the app's page is given `/host/stage/frames` as its `src`: a picture after a picture
  (`multipart/x-mixed-replace`), which every webview shows as a moving one.

Frames are read back as PNGs over the page host's MCP, about 15 a second at 640x360 on an M5 Pro: enough for an
editor's preview, short of a game's 60. A faster stream needs the engine to send frames itself (JPEG or a video
codec, from the stage's own image), which is the next step and an engine change.

## Run it from a checkout

    V3_TARGET=tauri RAEA_PLATFORM=~/raea-platform node v3/build.mjs
    (cd src-tauri && cargo build)
    RAEA_FEED_APP=$PWD RAEA_FEED_PAGE=$PWD/v3/out-tauri src-tauri/target/debug/raea-app

`RAEA_APP_HEADLESS=1` never shows the window, and `RAEA_APP_PROBE=FILE` has the shell write there, twice a second,
what its page shows: its marks (`data-testid`), its text, and every error and rejected promise. That is how a check
reads the page; there is no MCP in this window. `RAEA_APP_START_HASH="#/settings"` opens it on a page.

## Packaged

raea-platform's `tools/raea-app` builds the apps. The Mac's `build.sh` builds the shell itself; Windows' and Linux's
take one built there (`RAEA_APP_SHELL_BIN`; this repo's `shell` workflow builds both). In all three the launcher still
starts the host and then the window, so updates, logs and the checks work as they did.

## Links, folders and a second start

- **raea:// links.** The Mac hands a link to the running app itself. On Windows and Linux a link starts the app's
  launcher again (the installer registers `raea.exe` for them under the person's own registry keys; `install.sh` makes
  `launch.sh` the desktop's handler), and the launcher leaves the link as a file in `storage/links/` beside the page's
  saved state. The shell reads that folder twice a second, gives the link to the page (`app.urls`) and brings the
  window forward. `storage/app.pid` says an app is running: a second start with no link leaves `raea://open`, which
  only brings the window forward, and ends before it touches anything the running app is using.
- **Folders.** The shell's `folder.choose` opens the system's own chooser (Settings, General, "Where raea keeps your
  work": `host/local-cloud/home.ts`). The library's chooser is the host's (`host/library/service.ts`): AppleScript on a
  Mac, Windows' folder dialog through PowerShell, zenity or kdialog on Linux.
- **Sharing a file.** `app.share` shows the file selected in the system's file manager on every system. The Mac's share
  sheet belonged to raea's own window and is not in the webview.
- **Dropped files and file inputs** are the webview's own, as in a browser.

## Not here yet

- **Windows without PowerShell.** The shell can start the host itself, which would retire `launch.ps1`.
- **The Mac's share sheet** (AirDrop, Messages) for a file.
- **Seen by a person.** Every check is headless. The Windows and Linux folder dialogs, a link clicked in a browser and
  the microphone in the webview have run on no screen yet.
