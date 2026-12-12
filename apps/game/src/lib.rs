//! `raea-game`, an exported game's player (sdk/react/docs/game-export.md): the deployable that `raea export-game`
//! (raea_runtime_live::game) puts beside the game it packages, reading that package's manifest and fonts.
//!
//! The player is `raea-game` (src/bin/raea-game.rs, feature `player`): it opens a window and plays the package's game at
//! its rate with keys and pointer, its sound on the one mixer core and its 3D on raea-render's engine. F11, Cmd+F or Ctrl+Cmd+F
//! toggles fullscreen; Cmd+Q or Cmd+W quits.
//!
//!   raea-game [--game DIR]                                     play (the package's own game by default)
//!   raea-game --selftest 5s [--snapshot S OUT.png]... [--input-log F] [--json F] [--keys SETS]
//!
//! --selftest plays offscreen (no window, nothing shown, the sound mixed and kept silent) with scripted keys and pointer,
//! then prints what it measured: frames presented and missed, input changes stepped into the game, sound mixed (peak and
//! RMS of the mixer's own output) and panics. Its last line is PASS or FAIL.

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};

use serde_json::{Value, json};

use raea_core_args::flag;
use raea_runtime_live::Live;
use raea_runtime_live::game::{DEFAULT_KEYS, FONTS, MANIFEST, fonts_in};

mod player;
use player::*;
pub use player::player_main;
mod window;
use window::*;

type R<T> = Result<T, String>;
