//! `raea` in every shell Windows has, a person's and those of the agents that work in it. A .cmd would have cmd read
//! what it's given once more, and run some of it. It's in the installed bin/, and beside sdk/bin/raea.
use std::{env, process};

fn main() {
    let at = env::current_exe().expect("raea's folder").parent().and_then(|bin| bin.parent()).expect("raea's folder").to_path_buf();
    let root = if at.join("cli.mjs").exists() { at.join("..") } else { at.join("share").join("raea") };
    let bin = root.join("bin");
    // its own FFmpeg comes first
    let mut paths = vec![bin.clone()];
    paths.extend(env::split_paths(&env::var_os("PATH").unwrap_or_default()));
    let mut raea = process::Command::new(bin.join("bun.exe"));
    raea.arg(root.join("sdk").join("cli.mjs")).args(env::args_os().skip(1));
    raea.env("PATH", env::join_paths(paths).expect("PATH"));
    process::exit(raea.status().ok().and_then(|is| is.code()).unwrap_or(1));
}
