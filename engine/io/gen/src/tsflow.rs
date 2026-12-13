//! A TypeScript flow (the flow as its default export, or a function giving it) read with bun under the SDK's import
//! names. Those are sdk/tsconfig.base.json's `paths`, relative to the SDK's folder, so a flow outside raea's tree
//! couldn't resolve them with that file as it is: the runner hands bun its own override, the SDK's file with the SDK's
//! folder as `baseUrl`. (raea/gen, the private authoring SDK whose `flow()` these files once imported, was cut 12-13.)

use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};

use serde_json::{Value as J, json};

/// The override bun reads for a flow: the SDK's tsconfig with `baseUrl` the SDK's folder (the override is written
/// elsewhere, and `paths` are relative). None when the SDK's file can't be read as JSON; the caller then passes that
/// file as it is.
pub fn override_for(sdk: &Path) -> Option<J> {
    let text = std::fs::read_to_string(sdk.join(raea_io_home::sdk::LIST)).ok()?;
    let mut j: J = serde_json::from_str(&text).ok()?;
    let opts = j.as_object_mut()?.entry("compilerOptions").or_insert_with(|| json!({})).as_object_mut()?;
    opts.insert("baseUrl".into(), json!(sdk.display().to_string()));
    Some(j)
}

/// The flow file's default export as JSON (called first when it's a function), run with bun under the SDK at `sdk`.
pub fn run(file: &Path, sdk: &Path) -> Result<J, String> {
    static SEQ: AtomicU64 = AtomicU64::new(0);
    let id = format!("{}-{}", std::process::id(), SEQ.fetch_add(1, Ordering::Relaxed));
    let tmp = std::env::temp_dir();
    let entry = tmp.join(format!("raea-gen-flow-{id}.ts"));
    let js = "const m = await import(process.argv[2]);\nconst f = typeof m.default === \"function\" ? await m.default() : await m.default;\nconsole.log(JSON.stringify(f));\n";
    std::fs::write(&entry, js).map_err(|e| format!("{}: {e}", entry.display()))?;
    let config = override_for(sdk).and_then(|j| {
        let c = tmp.join(format!("raea-gen-tsconfig-{id}.json"));
        std::fs::write(&c, j.to_string()).ok().map(|()| c)
    });
    let out = std::process::Command::new("bun")
        .arg("--tsconfig-override")
        .arg(config.clone().unwrap_or_else(|| sdk.join(raea_io_home::sdk::LIST)))
        .arg(&entry)
        .arg(file)
        .output();
    let _ = std::fs::remove_file(&entry);
    if let Some(c) = config {
        let _ = std::fs::remove_file(c);
    }
    let out = out.map_err(|e| format!("a TypeScript flow runs with bun, which didn't start ({e})"))?;
    // bun reports an override that isn't the file's own folder as an internal error; it isn't one
    let err: String = String::from_utf8_lossy(&out.stderr).lines().filter(|l| !l.contains("directory mismatch")).collect::<Vec<_>>().join("\n");
    if !out.status.success() {
        return Err(err.trim().to_string());
    }
    serde_json::from_slice(&out.stdout).map_err(|e| format!("its default export isn't a flow ({e})"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    /// A folder of its own under the temp dir, emptied first.
    fn dir(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("raea-gen-tsflow-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    /// An SDK with one public name, `raea/kit`: a `flow` that hands back what it's given.
    fn sdk(name: &str) -> PathBuf {
        let d = dir(name);
        std::fs::write(d.join(raea_io_home::sdk::LIST), r#"{"compilerOptions":{"strict":true,"paths":{"raea/kit":["./kit/src/index.ts"]}}}"#).unwrap();
        std::fs::create_dir_all(d.join("kit/src")).unwrap();
        std::fs::write(d.join("kit/src/index.ts"), "export const flow = (f: () => unknown) => f;\n").unwrap();
        d
    }

    #[test]
    fn the_override_is_the_sdks_file_with_its_folder_as_base() {
        let s = sdk("with");
        let o = override_for(&s).unwrap();
        let opts = &o["compilerOptions"];
        assert_eq!(opts["baseUrl"], json!(s.display().to_string()));
        assert_eq!(opts["paths"]["raea/kit"], json!(["./kit/src/index.ts"]));
        assert_eq!(opts["strict"], json!(true));
        // a file that isn't JSON: none, and the caller passes it as it is
        let bad = dir("bad");
        std::fs::write(bad.join(raea_io_home::sdk::LIST), "{ not json").unwrap();
        assert!(override_for(&bad).is_none());
    }

    #[test]
    fn a_flow_outside_raeas_tree_imports_the_sdks_names() {
        if std::process::Command::new("bun").arg("--version").output().is_err() {
            eprintln!("skipped: no bun on this machine");
            return;
        }
        let s = sdk("run");
        let project = dir("project");
        let file = project.join("kite.flow.ts");
        std::fs::write(&file, "import { flow } from \"raea/kit\";\nexport default flow(() => ({ flow: 1, steps: {}, out: [] }));\n").unwrap();
        assert_eq!(run(&file, &s).unwrap(), json!({ "flow": 1, "steps": {}, "out": [] }));
        // an import name the SDK hasn't: bun's own error, said
        std::fs::write(&file, "import { flow } from \"raea/nothing\";\nexport default flow;\n").unwrap();
        assert!(run(&file, &s).unwrap_err().contains("raea/nothing"));
    }
}
