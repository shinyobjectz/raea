//! raea-runtime-blitz: HTML, CSS and React pages in Bevy, as one plugin, and a composition's page.
//! The layers under it: raea-sys-page (a Blitz document restyled, laid out and painted by Vello on Bevy's device),
//! raea_runtime_blitz::twins (a page's elements as Bevy entities, and a page over a camera), raea_runtime_blitz::dom (TSX roots on a
//! page: their scripts, events and media) and raea_runtime_blitz::input (pointer and keys to the page they hit). Here: the
//! composition's page (motion.rs, html.rs) and the page handed to a render's encoder (feed.rs).

pub mod feed;
pub mod html;
pub mod motion;
/// What the page asked for and didn't get (#34), said once when a render ends
pub use blitz_dom::not_applied;
/// B3 H11's scenarios: the hooks together
#[cfg(test)]
mod scenarios;
pub mod twins;
pub mod js;
pub mod dom;
pub mod input;
pub mod edit;

use bevy::prelude::*;

/// Pages in an App: the page system, the twins (React roots' op ids from raea_runtime_blitz::dom), a page over a camera, and
/// getComputedStyle answered by the page's own cascade (stylo's).
pub struct PagePlugin;

impl Plugin for PagePlugin {
    fn build(&self, app: &mut App) {
        crate::dom::computed::register();
        crate::edit::register();
        app.add_plugins((
            raea_sys_page::PaintPlugin,
            crate::twins::bridge::BridgePlugin::<crate::dom::host::Roots>::default(),
            crate::twins::overlay::OverlayPlugin,
        ));
    }
}
