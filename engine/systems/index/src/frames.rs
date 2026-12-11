//! A video's frames for the fast pass on a Mac (docs/index.feature IX2): one for each `EVERY` seconds, at most `FRAMES`
//! spread over the whole video (fast.rs moments), each the keyframe nearest its moment so nothing between keyframes is
//! decoded. The first is the video's thumbnail. Each frame is a row with its moment, so a hit says where in the video
//! it is.

use crate::apple::{squash, write_jpeg};
use crate::encode::media::Rgb;
use crate::fast::{SMALL, moments};
use objc2_av_foundation::{AVAssetImageGenerator, AVURLAsset};
use objc2_core_foundation::CGSize;
use objc2_core_graphics::CGImage;
use objc2_core_media::{CMTime, kCMTimePositiveInfinity};
use objc2_foundation::{NSString, NSURL};
use std::path::Path;

/// A video's frames squashed for the model, each with its moment in seconds, and the size of its small copy
pub struct Frames {
    pub px: Vec<(Rgb, f64)>,
    pub w: u32,
    pub h: u32,
}

pub fn video(path: &Path, thumb: Option<&Path>) -> Result<Frames, String> {
    objc2::rc::autoreleasepool(|_| {
        let url = NSURL::fileURLWithPath(&NSString::from_str(&path.to_string_lossy()));
        let asset = unsafe { AVURLAsset::URLAssetWithURL_options(&url, None) };
        let dur = unsafe { asset.duration().seconds() };
        let generator = unsafe { AVAssetImageGenerator::assetImageGeneratorWithAsset(&asset) };
        unsafe {
            generator.setAppliesPreferredTrackTransform(true);
            generator.setMaximumSize(CGSize::new(SMALL as f64, SMALL as f64));
            // the nearest keyframe, however far: the fast pass never decodes between keyframes
            generator.setRequestedTimeToleranceBefore(kCMTimePositiveInfinity);
            generator.setRequestedTimeToleranceAfter(kCMTimePositiveInfinity);
        }
        let mut f = Frames { px: Vec::new(), w: 0, h: 0 };
        let (mut last, mut why) = (f64::NAN, None);
        for t in moments(dur) {
            let want = unsafe { CMTime::with_seconds(t, 600) };
            let mut got = want;
            #[allow(deprecated)]
            let img = match unsafe { generator.copyCGImageAtTime_actualTime_error(want, &mut got) } {
                Ok(img) => img,
                Err(e) => {
                    why = Some(e.localizedDescription().to_string());
                    continue;
                }
            };
            let at = unsafe { got.seconds() };
            // keyframes further apart than the stretches give the same one again
            if at == last {
                continue;
            }
            last = at;
            if f.px.is_empty() {
                (f.w, f.h) = (CGImage::width(Some(&img)) as u32, CGImage::height(Some(&img)) as u32);
                if let Some(to) = thumb {
                    let _ = write_jpeg(&img, to);
                }
            }
            f.px.push((squash(&img)?, at));
        }
        if f.px.is_empty() {
            return Err(why.unwrap_or_else(|| "no frames in it".into()));
        }
        Ok(f)
    })
}
