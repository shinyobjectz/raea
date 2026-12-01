//! A file of raea's own importing a package raea ships finds it in the React runtime's node_modules (#278): a release has
//! no node_modules above sdk/app, so `raea goal check` ended every render "Cannot find package 'react'". Its own test
//! binary: raea's home is read once a process.
#![cfg(feature = "modules")]
use std::fs;

#[test]
fn raeas_own_file_finds_the_react_raea_ships() {
    let home = std::env::temp_dir().join(format!("raea-native-shipped-{}", std::process::id()));
    let (pkg, own, theirs) = (home.join("sdk/react/js/node_modules/react"), home.join("sdk/app/src"), std::env::temp_dir().join("raea-native-elsewhere"));
    for d in [&pkg, &own] {
        fs::create_dir_all(d).unwrap();
    }
    fs::write(pkg.join("package.json"), r#"{"name":"react","main":"index.js"}"#).unwrap();
    fs::write(pkg.join("index.js"), "module.exports = {}").unwrap();
    // SAFETY: the one test here, before anything reads the environment
    unsafe { std::env::set_var("RAEA_HOME", &home) };
    assert_eq!(raea_native::node::resolve_file("react", &own, true).unwrap(), pkg.join("index.js"));
    // a project's own file never reaches into raea's packages
    assert!(raea_native::node::resolve_file("react", &theirs, true).unwrap_err().contains("Cannot find package 'react'"));
    fs::remove_dir_all(&home).ok();
}
