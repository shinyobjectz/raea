//! raea-app-targets: the app target of docs/targets.feature. An app is React TSX on @raea/ui's wire, hosted by Blitz on
//! Bevy (the web target); the app's own file says its window (T0a), and `raea app run|check|bundle` run it (T0b:
//! verbs.rs).

pub mod brp;
pub mod config;
pub mod literal;
pub mod macapp;
pub mod sign;
pub mod steps;
pub mod verbs;
pub mod web;
pub mod webcheck;

pub use config::{AppConfig, read};
pub use verbs::command;
