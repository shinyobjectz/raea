//! The decision model, called one way for every caller (docs/ask.feature AK1b): a call's body and its answers
//! (`client`), the media cut to what it reads (`media`), the route it takes, the person's plan first (`route`), and the
//! answers kept by request (`cache`). `raea ask` (apps/ask) and `raea judge` call it. Through an agent key, a call about
//! a window of a video can name the video kept on raea-api instead of sending its clips (`by_reference`).

pub mod by_reference;
pub mod cache;
pub mod client;
pub mod critic;
pub mod media;
pub mod route;

pub use by_reference::{ByReference, Source};
pub use client::{Answered, Call, Fail, Http, Media, Transport};
pub use route::Route;

/// One call, by the routes open on this computer.
pub fn ask(call: &Call) -> Result<Answered, Fail> {
    route::ask(&Http, call, &route::open())
}

/// One call by reference (a window of a video kept on raea-api), by the routes open on this computer. `Fail::Next`
/// means it can't go that way: cut the clips here and `ask`.
pub fn ask_by_reference(call: &ByReference) -> Result<Answered, Fail> {
    by_reference::ask(&Http, call, &route::open())
}

#[cfg(test)]
mod tests;
