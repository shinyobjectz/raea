// The shell's one command is named to the build, so the window's capability can allow it: the page comes from this
// computer's own host (a remote origin to Tauri, which allows such a page only what its capability lists).
fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(&["native"]))).expect("the Tauri build step failed")
}
