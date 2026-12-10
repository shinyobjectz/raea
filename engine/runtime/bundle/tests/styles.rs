//! styles.gen.ts's Tailwind compile on whichever JS engine the build has (docs/ports.feature PT2): JavaScriptCore on a
//! Mac, QuickJS on Linux or with `raea-native/portable`, the same CSS from each. RAEA_CSS_OUT=FILE writes the
//! module there, to compare one machine's against another's.

#![cfg(feature = "modules")]

use raea_runtime_bundle as b;

/// The checkout set as raea's home (the same value by every test), or false when its Tailwind package isn't installed.
fn home() -> bool {
    let home = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../..");
    // SAFETY: set before anything reads it, to the same value by every test here
    unsafe { std::env::set_var("RAEA_HOME", &home) };
    home.join("sdk/react/tw/node_modules/tailwindcss").is_dir() || { eprintln!("skipped: no Tailwind package (`bun install` in sdk/react/tw)"); false }
}

/// A folder holding an edit that imports styles.gen and uses `classes`.
fn edit(name: &str, classes: &str) -> std::path::PathBuf {
    let dir = std::env::temp_dir().join(format!("raea-styles-test-{}-{name}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(dir.join("edit.tsx"), format!("import {{ css }} from \"./styles.gen\";\nexport default () => <div className=\"{classes}\"><style>{{css}}</style></div>;\n")).unwrap();
    dir
}

#[test]
fn tailwind_compiles_the_classes_used() {
    let Some(dir) = home().then(|| edit("one", "flex p-4 text-red-500 hover:underline")) else { return };
    let (made, left) = (b::styles::module(&dir), std::fs::read_dir(&dir).map(|d| d.count()).unwrap_or(0));
    let _ = std::fs::remove_dir_all(&dir);
    let written = made.unwrap().expect("the edit imports styles.gen");
    [".flex", ".p-4", ".text-red-500", ".hover\\\\:underline"].map(|c| assert!(written.contains(c), "{c} missing from styles.gen.ts"));
    assert_eq!(left, 1, "the edit's folder is only read: nothing written beside edit.tsx");
    if let Some(out) = std::env::var_os("RAEA_CSS_OUT") { std::fs::write(out, &written).unwrap() }
}

/// Eight edits bundled at once on threads of one process, each in its own work folder, each with only its own class.
#[test]
fn bundles_side_by_side_each_get_their_own_css() {
    if !home() || b::inproc::lib().is_err() { return eprintln!("skipped: no bundler library") }
    let one = |i: usize| {
        let (dir, o) = (edit(&format!("side-{i}"), &format!("p-{i}")), b::comp_opts(&[]).unwrap());
        let js = dir.with_extension("js");
        let r = b::bundle_fresh(&dir.join("edit.tsx"), &js, &o, None).and_then(|_| std::fs::read_to_string(&js).map_err(|e| e.to_string()));
        let _ = (std::fs::remove_dir_all(&dir), std::fs::remove_file(&js));
        r.unwrap_or_else(|e| panic!("edit {i}: {e}"))
    };
    let made: Vec<String> = std::thread::scope(|s| (1..=8).map(|i| s.spawn(move || one(i))).collect::<Vec<_>>().into_iter().map(|t| t.join().unwrap()).collect());
    made.iter().zip(1..=8).for_each(|(js, i)| (1..=8).for_each(|j| assert_eq!(js.contains(&format!(".p-{j}")), i == j, "edit {i}'s bundle and .p-{j}")));
}
