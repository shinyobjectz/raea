//! What the SDK's import names mean: sdk/tsconfig.base.json's `paths`, the one list tsc, bun and both bundlers read
//! (docs/sdk.feature S1d). `raea` is the umbrella's prelude, `raea/<module>` a module, `@raea/<package>` a package.

use std::path::{Path, PathBuf};

/// The list itself, file and key, in sdk/ (`sdk` is the folder holding tsconfig.base.json)
pub const LIST: &str = "tsconfig.base.json";

/// `paths` as (pattern, target relative to `sdk`), in the file's order; empty when the file can't be read
pub fn paths(sdk: &Path) -> Vec<(String, String)> {
    let Ok(text) = std::fs::read_to_string(sdk.join(LIST)) else { return vec![] };
    let Ok(json) = serde_json::from_str::<serde_json::Value>(&text) else { return vec![] };
    let Some(map) = json["compilerOptions"]["paths"].as_object() else { return vec![] };
    map.iter().filter_map(|(k, v)| Some((k.clone(), v.get(0)?.as_str()?.trim_start_matches("./").to_string()))).collect()
}

/// `spec`'s file as tsc resolves it from the list: an exact key first, else the `prefix/*` key with the longest
/// prefix, its `*` taking the rest; then the target as given, with .ts or .tsx, or its folder's index
pub fn resolve(sdk: &Path, spec: &str) -> Option<PathBuf> {
    let list = paths(sdk);
    let target = match list.iter().find(|(k, _)| k == spec) {
        Some((_, t)) => t.clone(),
        None => {
            // (the prefix's length, the target) of each `prefix*` key `spec` extends, the longest prefix taken
            let wild = list.iter().filter_map(|(k, t)| k.strip_suffix('*').filter(|p| spec.len() > p.len() && spec.starts_with(p)).map(|p| (p.len(), t)));
            let (n, t) = wild.max_by_key(|&(n, _)| n)?;
            t.replacen('*', &spec[n..], 1)
        }
    };
    let base = sdk.join(&target);
    [base.clone(), sdk.join(format!("{target}.ts")), sdk.join(format!("{target}.tsx")), base.join("index.ts"), base.join("index.tsx")].into_iter().find(|p| p.is_file())
}

/// The packages the list names (`@raea/<name>` keys), each as (name, its source folder relative to `sdk`):
/// what a composition's bundle copies beside the umbrella
pub fn packages(sdk: &Path) -> Vec<(String, String)> {
    paths(sdk)
        .into_iter()
        .filter(|(k, _)| k.starts_with("@raea/") && !k.contains('*'))
        .filter_map(|(k, t)| Some((k, Path::new(&t).parent()?.to_string_lossy().into_owned())))
        .collect()
}

/// The `raea/<module>` names the list holds: its own keys, and for a `raea/…*` key each file in the folder it points
/// at, sorted
pub fn modules(sdk: &Path) -> Vec<String> {
    let mut out = vec![];
    for (k, t) in paths(sdk) {
        if !k.starts_with("raea/") {
            continue;
        }
        let (Some(prefix), Some(dir)) = (k.strip_suffix('*'), t.strip_suffix('*')) else {
            out.push(k);
            continue;
        };
        let Ok(rd) = std::fs::read_dir(sdk.join(dir)) else { continue };
        for f in rd.flatten() {
            let name = f.file_name().to_string_lossy().into_owned();
            let stem = match name.strip_suffix(".tsx") {
                Some(s) => s,
                None => name.strip_suffix(".ts").unwrap_or(""),
            };
            // a module's file: not a declaration (x.d.ts) or a test (x.test.ts)
            if !stem.is_empty() && !stem.contains('.') {
                out.push(format!("{prefix}{stem}"));
            }
        }
    }
    out.sort();
    out.dedup();
    out
}

/// The modules nearest a `raea/<module>` name the list hasn't got: those whose name holds it, or that it holds (raea/post:
/// raea/post_process), at most five
pub fn nearest(sdk: &Path, spec: &str) -> Vec<String> {
    let want = spec.strip_prefix("raea/").unwrap_or(spec).to_lowercase();
    let mut out = vec![];
    for m in modules(sdk) {
        let have = m.trim_start_matches("raea/").to_lowercase();
        if !want.is_empty() && out.len() < 5 && (have.contains(&want) || want.contains(&have)) {
            out.push(m);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sdk() -> PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../sdk")
    }

    #[test]
    fn a_module_the_list_hasnt_got_resolves_to_nothing_and_names_its_nearest() {
        assert!(resolve(&sdk(), "raea/3d").is_some());
        assert!(resolve(&sdk(), "raea/post").is_none());
        assert!(nearest(&sdk(), "raea/post").contains(&"raea/post_process".to_string()));
        assert!(modules(&sdk()).contains(&"raea/words".to_string()));
    }
}
