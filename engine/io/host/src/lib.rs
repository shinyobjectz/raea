//! The host calls raea's targets answer, each part behind the feature of its name: the system's own (os: os.open, the
//! clipboard, files the user picks or saves, message dialogs) and the page's net.* calls (calls: fetch, WebSockets,
//! storage), both answered the same on both app targets.

#[cfg(feature = "os")]
pub mod os;
/// The net.* host calls both app targets answer: Bevy-free, keyed by the calling root
#[cfg(feature = "calls")]
pub mod calls;
