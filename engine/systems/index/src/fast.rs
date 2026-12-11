//! The fast pass (docs/index.feature IX1, IX2): a source's pictures and videos that wait for it decoded on every core
//! but two (a picture as its small copy, a video as a few frames), embedded by SigLIP 2 on ONNX Runtime a batch at a
//! time, each batch's rows written as it finishes. On a Mac the small copies come from ImageIO, PhotoKit, Quick Look
//! and AVFoundation (apple.rs, photos.rs, cloud.rs, frames.rs); elsewhere from the image crate and the media plane.

use crate::Progress;
use crate::encode::media::Rgb;
use crate::encode::{SIG, models, siglip};
use crate::store::{self, MODEL, Store};
use anyhow::Result;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::AtomicBool;
use std::time::Instant;

/// The small copy's side, pixels: what a picture is decoded to and its thumbnail's long side
pub const SMALL: usize = 256;
/// seconds of video for each frame, and the most frames a video gives
pub const EVERY: f64 = 4.0;
pub const FRAMES: usize = 16;

/// The moments to take: the middle of each stretch, the stretches `EVERY` seconds long, or longer so a long video
/// gives `FRAMES`. A video whose length can't be read gives its first frame.
pub fn moments(dur: f64) -> Vec<f64> {
    if dur.is_nan() || dur <= 0.0 || dur.is_infinite() {
        return vec![0.0];
    }
    let n = ((dur / EVERY).ceil() as usize).clamp(1, FRAMES);
    let step = dur / n as f64;
    (0..n).map(|i| step * (i as f64 + 0.5)).collect()
}

/// SigLIP 2's image tower, fetched once when this machine hasn't it
pub fn vision() -> Result<siglip::Vision> {
    siglip::Vision::load(&models::siglip()?.vision)
}

/// What embeds the fast pass's frames, one L2-normalised SIG-wide row each: SigLIP 2's image tower (a test's stand-in)
pub trait Embed {
    fn embed(&mut self, frames: &[Rgb]) -> Result<Vec<f32>>;
}

impl Embed for siglip::Vision {
    fn embed(&mut self, frames: &[Rgb]) -> Result<Vec<f32>> {
        siglip::Vision::embed(self, frames)
    }
}

/// A frame ready for the model: its item, its moment, its pixels and the size of its small copy
pub struct Ready {
    pub item: i64,
    pub t: f64,
    pub px: Rgb,
    pub w: u32,
    pub h: u32,
}

/// An item's frames read for the fast pass, or the item and why it couldn't be read
type Decoded = Result<Vec<Ready>, (i64, String)>;

/// One item's frames: a Photos asset, a picture or a file kept only in iCloud gives one small copy (photos.rs,
/// apple.rs, cloud.rs), a video file its keyframes (frames.rs)
#[cfg(target_vendor = "apple")]
fn frames_of(p: &store::Pending, thumb: &Path) -> Decoded {
    use crate::{PHOTOS, apple, cloud, frames, photos};
    let file = Path::new(&p.locator);
    let one = match p.locator.strip_prefix(PHOTOS) {
        Some(id) => Some(photos::picture(id, Some(thumb))),
        None if cloud::wants(file) => Some(cloud::picture(file, Some(thumb))),
        None if p.kind == "video" => None,
        None => Some(apple::picture(file, Some(thumb))),
    };
    let r = match one {
        Some(r) => r.map(|(px, w, h)| vec![Ready { item: p.id, t: 0.0, px, w, h }]),
        None => frames::video(file, Some(thumb)).map(|f| f.px.into_iter().map(|(px, t)| Ready { item: p.id, t, px, w: f.w, h: f.h }).collect()),
    };
    r.map_err(|e| (p.id, e))
}

/// One item's frames: a picture decoded whole, a video's frames at its moments through the media plane's decoders;
/// the first is the thumbnail
#[cfg(not(target_vendor = "apple"))]
fn frames_of(p: &store::Pending, thumb: &Path) -> Decoded {
    use crate::encode::media;
    let file = Path::new(&p.locator);
    let read = || -> Result<Vec<Ready>, String> {
        let shots: Vec<(image::RgbaImage, f64)> = if p.kind == "video" {
            let mut d = media::video(file).map_err(|e| e.to_string())?;
            let dur = d.info().duration;
            let mut out = Vec::new();
            for t in moments(dur) {
                let f = d.frame_at(t.min((dur - 1e-3).max(0.0))).map_err(|e| format!("frame at {t:.2} s: {e}"))?;
                out.push((image::RgbaImage::from_raw(f.width, f.height, f.rgba).ok_or("a frame of the wrong size")?, t));
            }
            out
        } else {
            vec![(image::open(file).map_err(|e| e.to_string())?.to_rgba8(), 0.0)]
        };
        let first = &shots.first().ok_or("no frames in it")?.0;
        // the thumbnail's long side is SMALL
        let s = SMALL as f64 / first.width().max(first.height()).max(1) as f64;
        let small = image::imageops::thumbnail(first, ((first.width() as f64 * s).round() as u32).max(1), ((first.height() as f64 * s).round() as u32).max(1));
        let _ = std::fs::create_dir_all(thumb.parent().unwrap_or(Path::new(".")));
        let _ = image::DynamicImage::ImageRgba8(small).to_rgb8().save_with_format(thumb, image::ImageFormat::Jpeg);
        Ok(shots.iter().map(|(img, t)| Ready { item: p.id, t: *t, px: media::squash(img.as_raw(), img.width() as usize, img.height() as usize), w: img.width(), h: img.height() }).collect())
    };
    read().map_err(|e| (p.id, e))
}

/// A batch's frames embedded, their rows written and their items marked searchable
fn flush(batch: &mut Vec<Ready>, prog: &mut Progress, store: &mut Store, vision: &mut dyn Embed) -> Result<()> {
    if batch.is_empty() {
        return Ok(());
    }
    // the batch emptied: its frames to embed, and what each one is
    let (pxs, what): (Vec<Rgb>, Vec<(i64, f64, u32, u32)>) = batch.drain(..).map(|r| (r.px, (r.item, r.t, r.w, r.h))).unzip();
    let vs = vision.embed(&pxs)?;
    // each frame's row and its item's size, in one pass
    let (rows, dims): (Vec<(i64, f64, Vec<f32>)>, Vec<(i64, u32, u32)>) = what.iter().zip(vs.chunks_exact(SIG)).map(|(&(item, t, w, h), v)| ((item, t, v.to_vec()), (item, w, h))).unzip();
    store.append(MODEL, &rows, &dims)?;
    // an item's frames sit together: one count and one tile each
    let mut items: Vec<i64> = dims.iter().map(|d| d.0).collect();
    items.dedup();
    prog.done += items.len() as u64;
    prog.newest.extend(items);
    Ok(())
}

/// The fast pass over a source's pictures and videos that wait for it (new ones, changed ones, and those an older model
/// embedded: Store::open puts them back in line): decoded on every core but two (a video as a few
/// frames), embedded about 32 frames at a time, each batch's rows written as it finishes. An item's frames go in one
/// batch, so an item counts as searchable once all of its rows are written. Files kept only in iCloud follow the local
/// ones, from Quick Look's thumbnail (cloud.rs), a few asked for at once.
pub fn embed_pictures(store: &mut Store, vision: &mut dyn Embed, source: &str, stop: &Arc<AtomicBool>, on: &mut dyn FnMut(&Progress)) -> Result<Progress> {
    use rayon::prelude::*;
    use std::sync::atomic::Ordering;
    use std::sync::mpsc::RecvTimeoutError;
    use std::time::Duration;
    const BATCH: usize = 32;
    // how many of iCloud's thumbnails are asked for at once
    const ICLOUD: usize = 8;
    #[cfg(target_vendor = "apple")]
    let slow = |p: &store::Pending| !p.locator.starts_with(crate::PHOTOS) && crate::cloud::wants(Path::new(&p.locator));
    #[cfg(not(target_vendor = "apple"))]
    let slow = |_: &store::Pending| false;
    let (in_cloud, all): (Vec<store::Pending>, Vec<store::Pending>) = store.pending(source, usize::MAX)?.into_iter().partition(slow);
    let base = store.counts(Some(source))?;
    let (tx, rx) = std::sync::mpsc::sync_channel::<Decoded>(BATCH * 8);
    let thumbs: Vec<PathBuf> = all.iter().map(|p| store.thumb(p.id)).collect();
    let cloud_thumbs: Vec<PathBuf> = in_cloud.iter().map(|p| store.thumb(p.id)).collect();
    let threads = std::thread::available_parallelism().map(|n| n.get().saturating_sub(2).max(2)).unwrap_or(4);
    let halt = stop.clone();
    let decoder = std::thread::spawn(move || {
        let each = |tx: &mut std::sync::mpsc::SyncSender<Decoded>, (p, thumb): (&store::Pending, &PathBuf)| {
            if !halt.load(Ordering::Relaxed) {
                let _ = tx.send(frames_of(p, thumb));
            }
        };
        // the local files on every core but two, then iCloud's: each of those waits on the network, so a few at a time
        let stages = [(threads, all, thumbs, tx.clone()), (ICLOUD, in_cloud, cloud_thumbs, tx)];
        for (n, items, thumbs, tx) in stages {
            let pool = rayon::ThreadPoolBuilder::new().num_threads(n).build().expect("a decoding pool");
            pool.install(|| items.par_iter().zip(thumbs.par_iter()).for_each_with(tx, each));
        }
    });
    let started = Instant::now();
    let mut last = Instant::now();
    let mut prog = Progress { source: source.into(), found: base.found, done: base.done, failed: base.failed, stage: "embedding", ..Progress::default() };
    let mut batch: Vec<Ready> = Vec::with_capacity(BATCH + FRAMES);
    // when the batch's first frame came: a slow source (iCloud's thumbnails) still lands its pictures within a second
    let mut waiting = Instant::now();
    loop {
        let r = match rx.recv_timeout(Duration::from_millis(250)) {
            Ok(r) => Some(r),
            Err(RecvTimeoutError::Timeout) => None,
            Err(RecvTimeoutError::Disconnected) => break,
        };
        if stop.load(Ordering::Relaxed) {
            prog.stage = "stopped";
            break;
        }
        match r {
            Some(Ok(item)) => {
                if batch.is_empty() {
                    waiting = Instant::now();
                }
                batch.extend(item);
                if batch.len() >= BATCH {
                    flush(&mut batch, &mut prog, store, vision)?;
                }
            }
            Some(Err((item, why))) => {
                store.fail(item, &why)?;
                prog.failed += 1;
            }
            None => {}
        }
        if !batch.is_empty() && waiting.elapsed() >= Duration::from_secs(1) {
            flush(&mut batch, &mut prog, store, vision)?;
        }
        if last.elapsed().as_millis() >= 250 {
            prog.seconds = started.elapsed().as_secs_f64();
            prog.per_sec = (prog.done - base.done) as f64 / prog.seconds.max(1e-3);
            on(&prog);
            prog.newest.clear();
            last = Instant::now();
        }
    }
    flush(&mut batch, &mut prog, store, vision)?;
    let _ = decoder.join();
    prog.seconds = started.elapsed().as_secs_f64();
    prog.per_sec = (prog.done - base.done) as f64 / prog.seconds.max(1e-3);
    if prog.stage != "stopped" {
        prog.stage = "done";
    }
    on(&prog);
    prog.newest.clear();
    Ok(prog)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_frame_for_each_four_seconds_up_to_sixteen_spread_over_the_whole() {
        assert_eq!(moments(3.0), vec![1.5]);
        assert_eq!(moments(10.0).len(), 3);
        let long = moments(3600.0);
        assert_eq!(long.len(), FRAMES);
        assert!(long[0] > 100.0 && *long.last().unwrap() > 3400.0);
        assert_eq!(moments(f64::NAN), vec![0.0]);
    }

    /// A stand-in for SigLIP 2's image tower: every frame the same unit row
    struct Stub;

    impl Embed for Stub {
        fn embed(&mut self, frames: &[Rgb]) -> Result<Vec<f32>> {
            Ok(frames.iter().flat_map(|_| (0..SIG).map(|i| if i == 0 { 1.0 } else { 0.0 })).collect())
        }
    }

    /// A library an older model embedded: on opening, its items wait again and its rows and their file are gone, a search
    /// says how many wait instead of answering nothing, and the same pass that embeds new items embeds them again
    #[test]
    fn items_an_older_model_embedded_are_embedded_again_by_the_pass_and_search_says_how_many_wait() {
        use crate::search::{Rows, search};
        const OLD: &str = "siglip2-older@768";
        let dir = std::env::temp_dir().join(format!("raea-renew-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let (pictures, home) = (dir.join("pictures"), dir.join("home"));
        std::fs::create_dir_all(&pictures).unwrap();
        // noise, so each file is over the kilobyte the listing skips below
        for i in 0..2u32 {
            let px = image::RgbImage::from_fn(64, 48, |x, y| image::Rgb([(x * 37 + y * 91 + i * 53) as u8, (x * y * 13 + i) as u8, (x ^ y).wrapping_mul(29) as u8]));
            px.save(pictures.join(format!("{i}.png"))).unwrap();
        }
        let source = {
            let mut store = Store::open(&home).unwrap();
            let l = crate::list_folder(&mut store, &pictures, &mut |_| {}).unwrap();
            let items: Vec<i64> = store.pending(&l.source, 10).unwrap().iter().map(|p| p.id).collect();
            assert_eq!(items.len(), 2);
            let rows: Vec<(i64, f64, Vec<f32>)> = items.iter().map(|&i| (i, 0.0, vec![0.5; SIG])).collect();
            store.append(OLD, &rows, &items.iter().map(|&i| (i, 64, 48)).collect::<Vec<_>>()).unwrap();
            // as a store from before the model was recorded
            store.db.execute("DELETE FROM meta", []).unwrap();
            assert_eq!(store.waiting(None).unwrap(), 0);
            l.source
        };
        let old_file = home.join("siglip2-older-768.f16");
        assert!(old_file.exists());
        let mut store = Store::open(&home).unwrap();
        assert_eq!(store.waiting(Some(&source)).unwrap(), 2, "rows under another model don't make an item done");
        assert!(!old_file.exists(), "the older model's rows' file is gone");
        let none: i64 = store.db.query_row("SELECT COUNT(*) FROM rows WHERE model = ?1", [OLD], |r| r.get(0)).unwrap();
        assert_eq!(none, 0);
        let q: Vec<f32> = (0..SIG).map(|i| if i == 0 { 1.0 } else { 0.0 }).collect();
        let found = search(&store, &Rows::load(&store, MODEL).unwrap(), &q, 10, None).unwrap();
        assert_eq!((found.hits.len(), found.waiting), (0, 2), "an empty answer says what waits");
        let p = embed_pictures(&mut store, &mut Stub, &source, &Arc::new(AtomicBool::new(false)), &mut |_| {}).unwrap();
        assert_eq!((p.done, p.failed), (2, 0));
        let found = search(&store, &Rows::load(&store, MODEL).unwrap(), &q, 10, Some(&source)).unwrap();
        assert_eq!((found.hits.len(), found.waiting), (2, 0));
        drop(store);
        assert_eq!(Store::open(&home).unwrap().waiting(None).unwrap(), 0, "opened again, nothing more to embed");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
