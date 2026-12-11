//! raea-rune-page: the page the native host keeps from raea's op wire (docs/rune.feature R1-R3): the element tree, its
//! view as Rune elements (style/'s props), the session that lays it out on Rune's virtual clock, and input and events
//! back to the app; the media its elements show (media/), and the page as a check reads it back (look/).

/// an element's CSS and Tailwind classes resolved and mapped to Rune's props (also under these names)
pub mod style;
pub use style::{css, motion, outline, report, runeprops, tailwind, variants};
/// `<img>` and `<video>` sources, and the app's fonts (images also under this name)
pub mod media;
pub use media::images;
/// the element tree Rune drew and each element's look, as Chrome's computed style gives it
pub mod look;

pub mod events;
pub mod input;
pub mod kit;
pub mod layout;
pub mod measure;
pub mod page;
pub mod session;
pub mod state;
pub mod tree;
pub mod view;
