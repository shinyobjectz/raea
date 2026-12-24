//! Intel's video hardware in ffmpeg's place (RAEA_QSV: off, encode, decode or both), as a workspace's own render server
//! sets it. A machine asked for it and without it fails: nothing goes back to libx264 unsaid.
use crate::codec::R;

/// The one render node a job is given, and Quick Sync on it
pub(super) const DEVICE: [&str; 4] = ["-init_hw_device", "vaapi=va:/dev/dri/renderD128", "-init_hw_device", "qsv=qs@va"];

pub(super) const ENCODER: [&str; 4] = ["-c:v", "h264_qsv", "-preset", "medium"];

pub(super) fn asked(mode: &str, enc: bool) -> R<bool> {
    match mode {
        "" | "off" => Ok(false),
        "encode" => Ok(enc),
        "decode" => Ok(!enc),
        "both" => Ok(true),
        _ => Err(format!("RAEA_QSV={mode}")),
    }
}

/// Whether this run encodes (`enc`) or decodes on it
pub(super) fn on(enc: bool) -> R<bool> {
    asked(&std::env::var("RAEA_QSV").unwrap_or_default(), enc)
}

/// Decoding goes through VA-API, never h264_qsv or hevc_qsv: after a seek those gave frames 5 and 3 too early (UHD 770,
/// FFmpeg 7.1, 2026-12-24), so a cut's picture ran ahead of its sound. VA-API gave software's own frames at each seek.
pub(super) fn decode(codec: &str) -> &'static [&'static str] {
    match codec {
        "h264" | "hevc" => &["-init_hw_device", "vaapi=va:/dev/dri/renderD128", "-hwaccel", "vaapi", "-hwaccel_device", "va"],
        _ => &[],
    }
}
