//! How a value moves between two keys, as a pure function of time (forked from Animato 1.7.1, MIT OR Apache-2.0,
//! Aarambh Dev Hub; see NOTICE, and rebuilt to be frame-pure): `easing`'s curves (with text names, `reverse()` and
//! stretched springs), `spring`'s damped oscillator in closed form, `color`'s CSS colours blended in Oklab, and
//! `interpolate`, what a keyframed value has to do; and `num`, numbers that come out the same on every machine and in
//! every build (FNV-1a, the lowbias32 hash, decimal rounding for numbers written out).
//!
//! And raea's declared animations: `track`, keyframe tracks held or repeated past their keys, and `spec`, the wire format
//! `<Animate>` sends once, compiled and `sample`d per frame (with the `bevy` feature, `animate`'s plugin samples them
//! from raea's frame clock). Every value is a function of the frame: a seek gives exactly what a play-through gives.

#[cfg(feature = "bevy")]
pub mod animate;
pub mod color;
pub mod easing;
pub mod interpolate;
pub mod num;
mod sample;
pub mod spec;
pub mod spring;
pub mod track;

pub use spec::{Animation, Compiled, compile};

/// The logistic curve, 1 / (1 + e^-z): a score in log-odds as a chance (a learnt model's), or a stored logit as an opacity.
pub fn sigmoid(z: f32) -> f32 {
    1.0 / (1.0 + (-z).exp())
}

/// 0 below `a`, 1 above `b`, and between them the cubic Hermite ease (WGSL's smoothstep), for a value that fades in
/// over a range rather than a key's time.
pub fn smoothstep(a: f32, b: f32, x: f32) -> f32 {
    let t = ((x - a) / (b - a)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}
