//! raea's media plane: one seam (`Backend`) and several implementations, so the edit's clips, voice and music
//! never depend on one tool. A decoder answers "the frame showing at t" as an as-of lookup on presentation times
//! (the latest frame with pts <= t), so any order of requests gives the same frames. Every backend hands back
//! elementary streams; muxing is pure Rust (muxide) everywhere.
//!
//!   ffmpeg  the ffmpeg CLI (the baseline)
//!   soft    portable software: openh264 (H.264, the h264 half), re_mp4 (demux), muxide (mux), Symphonia (audio), Opus (soft-audio)
//!   apple   platform hardware on Apple: AVFoundation / VideoToolbox (decode HEVC and H.264, encode H.264/HEVC + AAC)
//!   av1     royalty-free AV1: dav1d decode, rav1e encode
//!
//! Other platforms (Android MediaCodec, Linux VA-API / NVDEC) slot in behind the same trait.
//!
//! This crate is that one name: the seam (codec, re-exported here), the backends compiled in (by feature), and alpha,
//! transparent movies written natively, so callers say `raea_io_media::backend("apple")`.
//!
//! The Apple backend is compiled only for Apple targets with the `apple` feature; elsewhere that feature adds nothing.
//! On Apple it reads sound back through the portable decoders (soft, without H.264) and muxes through codec's remux, so
//! those two are compiled for it there even without `soft-audio` or `mux`.

/// the seam: decoders, encoders and backends as traits, frames, audio as columns, YUV, resampling, loudness, muxing
pub mod codec;
pub use codec::*;
/// platform hardware on Apple: AVFoundation and VideoToolbox
#[cfg(all(feature = "apple", target_vendor = "apple"))]
pub mod apple;
/// royalty-free AV1: rav1d decode, rav1e encode
#[cfg(feature = "av1")]
pub mod av1;
/// the ffmpeg command line, the baseline
pub mod ffmpeg;
/// portable software: re_mp4, Symphonia, Opus, muxide, and openh264 with `h264`
#[cfg(any(feature = "soft-audio", all(feature = "apple", target_vendor = "apple")))]
pub mod soft;
/// transparent video written natively: ProRes 4444 and HEVC with alpha on Apple, QuickTime Animation and PNG movies
/// everywhere (integrations/capcut/specs/capcut.feature CC1)
#[cfg(feature = "alpha")]
pub mod alpha;
/// a source's sound in 4 s blocks, decoded just ahead of whoever reads it (the mixer's voices)
#[cfg(feature = "soft-audio")]
pub mod pcm;
/// optimized copies of long-GOP sources: where they are and how they're made
pub mod mezz;
/// a render's video as shot segments, each its own encode, joined into one MP4 by stream copy
#[cfg(any(feature = "mux", all(feature = "apple", target_vendor = "apple")))]
pub mod segments;

use std::path::Path;

/// The sound through the AAC encoder a render's file is written with, and back: what mastering holds to its ceiling, as
/// AAC can put the true peak a few tenths over a limiter's
pub fn aac_round_trip(a: &codec::Audio) -> R<codec::Audio> {
    #[cfg(all(feature = "apple", target_vendor = "apple"))]
    return apple::aac_round_trip(a);
    #[cfg(not(all(feature = "apple", target_vendor = "apple")))]
    ffmpeg::aac_round_trip(a)
}

/// `secs` seconds of a file's sound from `start` (decode_audio's time): a seek and a short decode, for streaming a long
/// take as it plays.
#[cfg(feature = "soft-audio")]
pub fn decode_audio_window(path: &Path, start: f64, secs: f64) -> R<Audio> {
    soft::decode_audio_window_symphonia(path, start, secs)
}

/// How long a file's sound is, from its container, without decoding it.
#[cfg(feature = "soft-audio")]
pub fn probe_seconds(path: &Path) -> Option<f64> {
    soft::probe_seconds_symphonia(path)
}

/// Straight RGBA8 as a PNG at `path`: the default deflate, or with `fast` no filtering and the fastest deflate, for a PNG
/// written to be read straight back (video stills, pages: the default spent 12 ms a page and as long again on every video
/// still, for files that live a few seconds).
pub fn write_png(path: &Path, rgba: &[u8], w: u32, h: u32, fast: bool) -> R<()> {
    let f = std::fs::File::create(path).map_err(|e| format!("{}: {e}", path.display()))?;
    png_to(std::io::BufWriter::new(f), rgba, w, h, fast).map_err(|e| format!("{}: {e}", path.display()))
}

/// Straight RGBA8 as PNG into `out` (write_png).
pub fn png_to(out: impl std::io::Write, rgba: &[u8], w: u32, h: u32, fast: bool) -> R<()> {
    use image::ImageEncoder;
    use image::codecs::png::{CompressionType, FilterType, PngEncoder};
    if rgba.len() as u64 != w as u64 * h as u64 * 4 {
        return Err(format!("{} bytes are not a {w}x{h} RGBA picture", rgba.len()));
    }
    let enc = if fast { PngEncoder::new_with_quality(out, CompressionType::Fast, FilterType::NoFilter) } else { PngEncoder::new(out) };
    enc.write_image(rgba, w, h, image::ExtendedColorType::Rgba8).map_err(|e| e.to_string())
}

/// The backends compiled into this build, by name.
pub fn backends() -> Vec<Box<dyn Backend>> {
    #[allow(unused_mut)] // with no backend features, nothing is pushed
    let mut v: Vec<Box<dyn Backend>> = vec![Box::new(ffmpeg::Ffmpeg)];
    #[cfg(feature = "soft-audio")]
    v.push(Box::new(soft::Soft));
    #[cfg(all(feature = "apple", target_vendor = "apple"))]
    v.push(Box::new(apple::Apple));
    #[cfg(feature = "av1")]
    v.push(Box::new(av1::Av1));
    v
}


/// `file`'s decoder: the first of `preferred` that opens it, else what each said. A WebM is read by ffmpeg alone (#113:
/// it was refused, "no video track", where the platform's was the only one asked).
pub fn open_video(file: &Path) -> Result<Box<dyn VideoDecoder>, String> {
    let mut why = Vec::new();
    let d = preferred().into_iter().find_map(|b| b.open_video(file).map_err(|e| why.push(format!("{}: {e}", b.name()))).ok());
    d.ok_or_else(|| format!("{}: no backend reads it ({})", file.display(), why.join("; ")))
}

/// The backends to try for a file, in order: RAEA_MEDIA's, the platform's, the portable one, then the ffmpeg CLI
/// (which reads what the others don't: VP9 WebM).
pub fn preferred() -> Vec<Box<dyn Backend>> {
    let mut names: Vec<String> = std::env::var("RAEA_MEDIA").into_iter().collect();
    names.extend(["apple", "soft", "ffmpeg"].map(String::from));
    let mut all = backends();
    let mut out = vec![];
    for n in names {
        if let Some(i) = all.iter().position(|b| b.name() == n) {
            out.push(all.remove(i));
        }
    }
    out
}

/// The backend named.
pub fn backend(name: &str) -> R<Box<dyn Backend>> {
    backends().into_iter().find(|b| b.name() == name).ok_or(format!("no backend {name:?} in this build"))
}

