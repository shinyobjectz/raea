//! The fast pass's pictures on a Mac (docs/index.feature IX1): a picture's small copy from ImageIO (the embedded
//! preview when it is big enough, else the file decoded at a reduced size), a 256 px JPEG thumbnail written beside it,
//! and the copy squashed to the encoders' 224 x 224 RGB as SigLIP's processor resizes. SigLIP 2 itself runs on ONNX
//! Runtime's CPU kernels (encode/siglip.rs), the same everywhere.

use crate::encode::media::{Rgb, SIDE};
use crate::fast::SMALL;
use objc2_core_foundation::{CFBoolean, CFDictionary, CFNumber, CFRetained, CFString, CFType, CFURL};
use objc2_core_graphics::{CGBitmapContextCreate, CGColorSpace, CGContext, CGImage, CGInterpolationQuality};
use objc2_image_io::{
    CGImageDestination, CGImageSource, kCGImageDestinationLossyCompressionQuality, kCGImageSourceCreateThumbnailFromImageAlways,
    kCGImageSourceCreateThumbnailFromImageIfAbsent, kCGImageSourceCreateThumbnailWithTransform, kCGImageSourceShouldCache,
    kCGImageSourceShouldCacheImmediately, kCGImageSourceThumbnailMaxPixelSize,
};
use std::path::Path;

fn dict(pairs: &[(&CFString, &CFType)]) -> CFRetained<CFDictionary<CFString, CFType>> {
    let (k, v): (Vec<&CFString>, Vec<&CFType>) = pairs.iter().copied().unzip();
    CFDictionary::from_slices(&k, &v)
}

fn thumbnail(src: &CGImageSource, max: i32, always: bool) -> Option<CFRetained<CGImage>> {
    let n = CFNumber::new_i32(max);
    let yes = CFBoolean::new(true);
    let from = if always { unsafe { kCGImageSourceCreateThumbnailFromImageAlways } } else { unsafe { kCGImageSourceCreateThumbnailFromImageIfAbsent } };
    let d = dict(&[
        (from, yes.as_ref()),
        (unsafe { kCGImageSourceThumbnailMaxPixelSize }, n.as_ref()),
        (unsafe { kCGImageSourceCreateThumbnailWithTransform }, yes.as_ref()),
        (unsafe { kCGImageSourceShouldCacheImmediately }, yes.as_ref()),
    ]);
    unsafe { src.thumbnail_at_index(0, Some(d.as_opaque())) }
}

/// A picture file's small copy at `SMALL`, its thumbnail written to `thumb`, squashed for the encoders: the embedded
/// preview when it's at least `SMALL` on its long side, else the file decoded at a reduced size
pub fn picture(path: &Path, thumb: Option<&Path>) -> Result<(Rgb, u32, u32), String> {
    let url = CFURL::from_file_path(path).ok_or("not a file path")?;
    let no = CFBoolean::new(false);
    let opts = dict(&[(unsafe { kCGImageSourceShouldCache }, no.as_ref())]);
    let src = unsafe { CGImageSource::with_url(&url, Some(opts.as_opaque())) }.ok_or("ImageIO can't read it")?;
    let side = SMALL as i32;
    let img = thumbnail(&src, side, false)
        .filter(|i| CGImage::width(Some(i)).max(CGImage::height(Some(i))) >= SMALL)
        .or_else(|| thumbnail(&src, side, true))
        .ok_or("no picture in it")?;
    let (w, h) = (CGImage::width(Some(&img)) as u32, CGImage::height(Some(&img)) as u32);
    if let Some(t) = thumb {
        let _ = write_jpeg(&img, t);
    }
    Ok((squash(&img)?, w, h))
}

/// The picture drawn into a SIDE x SIDE RGB frame, stretched to the square, as the encoders read frames
pub fn squash(img: &CGImage) -> Result<Rgb, String> {
    let mut px = vec![0u8; SIDE * SIDE * 4];
    let space = CGColorSpace::new_device_rgb();
    // RGBX in memory: no alpha, the skipped byte last (kCGImageAlphaNoneSkipLast)
    let info = 5u32;
    let ctx = unsafe { CGBitmapContextCreate(px.as_mut_ptr().cast(), SIDE, SIDE, 8, SIDE * 4, space.as_deref(), info) }.ok_or("no bitmap context")?;
    CGContext::set_interpolation_quality(Some(&ctx), CGInterpolationQuality::Medium);
    CGContext::draw_image(Some(&ctx), objc2_core_foundation::CGRect::new(objc2_core_foundation::CGPoint::new(0.0, 0.0), objc2_core_foundation::CGSize::new(SIDE as f64, SIDE as f64)), Some(img));
    drop(ctx);
    Ok(px.chunks_exact(4).flat_map(|p| [p[0], p[1], p[2]]).collect())
}

/// A JPEG of the picture at quality 0.7
pub fn write_jpeg(img: &CGImage, to: &Path) -> Result<(), String> {
    if let Some(d) = to.parent() {
        std::fs::create_dir_all(d).map_err(|e| e.to_string())?;
    }
    let url = CFURL::from_file_path(to).ok_or("not a file path")?;
    let kind = CFString::from_static_str("public.jpeg");
    let dest = unsafe { CGImageDestination::with_url(&url, &kind, 1, None) }.ok_or("ImageIO can't write there")?;
    let q = CFNumber::new_f64(0.7);
    let props = dict(&[(unsafe { kCGImageDestinationLossyCompressionQuality }, q.as_ref())]);
    unsafe { dest.add_image(img, Some(props.as_opaque())) };
    if unsafe { dest.finalize() } { Ok(()) } else { Err("the JPEG wasn't written".into()) }
}
