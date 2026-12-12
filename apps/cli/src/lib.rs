//! raea's command line, which the `raea` binary (main.rs) and a plugin build (bin/raea-bevy-sdk.rs) both run: the
//! dispatch and the help (cli.rs, usage.rs), the guides and a project's context (guide.rs), the small verbs (verbs.rs)
//! and the verbs of raea's app crates.
use std::collections::HashMap;
use std::path::{Path, PathBuf};

use raea_runtime_react::scene::{self as motion, *};
use raea_runtime_export::*;
use raea_app_tools as tools;
use serde_json::json;
use raea_neural as neural;
use raea_light as light;

mod cli;
/// raea goal's verbs: the loop's runner, the render moment, and what the person typed regrouped
pub mod goal;
mod guide;
/// what a refused render changed since the last refusal of the same file, so a fix that strays is seen
mod refused;
mod skill;
/// a render's sound alone (-o OUT.wav), or a video's sound beside it (--audio OUT.wav)
pub mod sound;
mod spec;
mod tests;
mod usage;
mod verbs;
pub use cli::cli;
use guide::*;
use usage::*;
use verbs::*;

/// The `raea` process after its allocator (main.rs, and a build that installs a signer first): its exit code.
pub fn main() -> i32 {
    raea_core_alloc::init();
    raea_core_alloc::init_sites();
    raea_runtime_react::startup_mark("main");
    let args = match usage::regroup(std::env::args().skip(1).collect()) {
        Ok(a) => a,
        Err(why) => {
            eprintln!("raea: {why}");
            return 2;
        }
    };
    // `floor VIDEO.mp4 …` is `check-source floor` under its old name, which raea cloud's farm calls (sdk/cloud farm.py)
    let args = if args.first().is_some_and(|a| a == "floor") { [vec!["check-source".to_string()], args].concat() } else { args };
    match args.first().map(String::as_str) {
        // `ci …`: the gates' sound measurements and lightspeed's process measurements
        Some("ci") => raea_sys_measure::ci::cli(&args[1..]),
        _ => {
            raea_runtime_react::CLI.get_or_init(|| cli);
            raea_runtime_react::start();
            cli(&args)
        }
    }
}
