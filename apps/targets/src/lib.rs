//! raea-app-targets: an app is React TSX on @raea/ui's wire, hosted by Blitz on Bevy (the web target); the app's own
//! file says its window (T0a), and `raea app check` runs it headless (verbs.rs, webcheck.rs).

pub mod brp;
pub mod config;
pub mod literal;
pub mod steps;
pub mod verbs;
pub mod web;
pub mod webcheck;

pub use config::{AppConfig, read};
pub use verbs::command;
