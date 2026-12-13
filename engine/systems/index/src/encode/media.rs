//! A file's frames the way SigLIP 2 reads them: squashed to 224 x 224 RGB (as SigLIP's processor does, bicubic).
//! Decoding goes through the media plane's preferred backends (VideoToolbox on Apple, then the portable decoders, then
//! the ffmpeg CLI).

use anyhow::{Result, anyhow};
use std::path::Path;

pub const SIDE: usize = 224;
/// A frame as SIDE x SIDE RGB8, row-major
pub type Rgb = Vec<u8>;

/// The file's picture, opened by the first backend that can
pub fn video(file: &Path) -> Result<Box<dyn raea_io_media::VideoDecoder>> {
    let mut why = Vec::new();
    for b in raea_io_media::preferred() {
        match b.open_video(file) {
            Ok(d) => return Ok(d),
            Err(e) => why.push(format!("{}: {e}", b.name())),
        }
    }
    Err(anyhow!("{}: no decoder opened it ({})", file.display(), why.join("; ")))
}

/// RGBA8 at w x h to SIDE x SIDE RGB8, bicubic (Catmull-Rom)
pub fn squash(rgba: &[u8], w: usize, h: usize) -> Rgb {
    let Some(img) = image::RgbaImage::from_raw(w as u32, h as u32, rgba.to_vec()) else { return vec![0; SIDE * SIDE * 3] };
    let small = image::imageops::resize(&img, SIDE as u32, SIDE as u32, image::imageops::FilterType::CatmullRom);
    small.pixels().flat_map(|p| [p[0], p[1], p[2]]).collect()
}
