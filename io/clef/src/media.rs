//! The media cut to what the decision model reads (docs/ask.feature AK1b), with raea's own FFmpeg: a window of a video as
//! 480 px H.264 of at most 60 s, its sound as mono 16 kHz MP3 of at most 300 s, a still as JPEG of at most 1,600 px.
//! What a file has (its length, a picture, a sound) comes from ffprobe first, so a question that can't be answered
//! isn't asked.

use std::path::{Path, PathBuf};
use std::process::Command;

use raea_core_ask::limits;

/// What a file holds.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct Probe {
    pub seconds: f64,
    /// a moving picture (a video stream with more than one frame)
    pub video: bool,
    /// a picture that doesn't move (an image, or a video of one frame)
    pub still: bool,
    pub sound: bool,
}

fn tool(name: &str, file: &Path) -> Result<Command, String> {
    let video = file.extension().is_some_and(|e| !matches!(e.to_string_lossy().to_ascii_lowercase().as_str(), "png" | "jpg" | "jpeg" | "webp" | "mp3" | "wav" | "m4a"));
    raea_io_assets::ffmpeg_tool(name, video).map(Command::new)
}

fn run(mut c: Command, what: &str) -> Result<Vec<u8>, String> {
    let out = c.output().map_err(|e| format!("{what}: {e}"))?;
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr);
        return Err(format!("{what}: {}", err.lines().last().unwrap_or("FFmpeg failed").trim()));
    }
    Ok(out.stdout)
}

/// What `file` holds, from ffprobe.
pub fn probe(file: &Path) -> Result<Probe, String> {
    if !file.is_file() {
        return Err(format!("{}: no such file", file.display()));
    }
    let mut c = tool("ffprobe", file)?;
    c.args(["-v", "error", "-show_entries", "stream=codec_type,nb_frames,disposition:format=duration", "-of", "json"]).arg(file);
    let j: serde_json::Value = serde_json::from_slice(&run(c, "ffprobe")?).map_err(|e| format!("ffprobe: {e}"))?;
    let streams = j["streams"].as_array().cloned().unwrap_or_default();
    let seconds = j["format"]["duration"].as_str().and_then(|s| s.parse().ok()).unwrap_or(0.0);
    let pictures: Vec<&serde_json::Value> = streams.iter().filter(|s| s["codec_type"] == "video" && s["disposition"]["attached_pic"] != 1).collect();
    let one_frame = |s: &&serde_json::Value| s["nb_frames"].as_str().is_some_and(|n| n == "1") || seconds == 0.0;
    Ok(Probe {
        seconds,
        video: pictures.iter().any(|s| !one_frame(s)),
        still: !pictures.is_empty() && pictures.iter().all(one_frame),
        sound: streams.iter().any(|s| s["codec_type"] == "audio"),
    })
}

/// A file in the temp folder, removed when dropped.
struct Temp(PathBuf);

impl Temp {
    fn new(ext: &str) -> Temp {
        static N: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        let n = N.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        Temp(std::env::temp_dir().join(format!("raea-ask-{}-{n}.{ext}", std::process::id())))
    }
    fn read(&self) -> Result<Vec<u8>, String> {
        std::fs::read(&self.0).map_err(|e| format!("{}: {e}", self.0.display()))
    }
}

impl Drop for Temp {
    fn drop(&mut self) {
        std::fs::remove_file(&self.0).ok();
    }
}

fn window(from: f64, to: Option<f64>, most: f64) -> Vec<String> {
    let len = to.map(|t| (t - from).max(0.1)).unwrap_or(most).min(most);
    vec!["-ss".into(), format!("{from:.3}"), "-t".into(), format!("{len:.3}")]
}

/// The H.264 this FFmpeg has, small: libx264 at CRF 30, else the system's own at 600 kb/s (raea_io_ffmpeg's choice, which
/// for a clip a person plays is 8 Mb/s, too big for a minute under 16 MiB).
fn small_h264() -> Result<Vec<String>, String> {
    let mut args: Vec<String> = raea_io_ffmpeg::h264().ok_or("this FFmpeg has no H.264 encoder (libx264, VideoToolbox or Media Foundation)")?.into_iter().map(str::to_string).collect();
    match args.iter().position(|a| a == "8M") {
        Some(i) => args[i] = "600k".into(),
        None => args.extend(["-crf", "30", "-preset", "veryfast"].map(String::from)),
    }
    Ok(args)
}

/// The picture from `from` to `to` (at most 60 s), 480 px wide, no sound.
pub fn video(file: &Path, from: f64, to: Option<f64>) -> Result<Vec<u8>, String> {
    let out = Temp::new("mp4");
    let mut c = tool("ffmpeg", file)?;
    c.args(["-nostdin", "-v", "error", "-y"]).args(window(from, to, limits::VIDEO_SECONDS)).arg("-i").arg(file);
    c.args(["-an", "-vf", "scale=480:-2", "-r", "10"]).args(small_h264()?).args(["-movflags", "+faststart"]).arg(&out.0);
    run(c, "cutting the picture")?;
    out.read()
}

/// Windows a pass reads together: those that overlap or sit within this many seconds of each other. Further apart, each
/// stretch is its own pass, so two short windows a minute apart don't decode the minute between them.
const STRETCH_GAP: f64 = 2.0;

/// Each window as seconds from and to, held to 60 s as `video` holds it.
fn spans(windows: &[(f64, Option<f64>)]) -> Vec<(f64, f64)> {
    windows.iter().map(|&(from, to)| (from, from + to.map(|t| (t - from).max(0.1)).unwrap_or(limits::VIDEO_SECONDS).min(limits::VIDEO_SECONDS))).collect()
}

/// The windows (by index) gathered into stretches read in one pass each.
fn stretches(spans: &[(f64, f64)]) -> Vec<Vec<usize>> {
    let mut order: Vec<usize> = (0..spans.len()).collect();
    order.sort_by(|a, b| spans[*a].0.total_cmp(&spans[*b].0));
    let mut out: Vec<Vec<usize>> = Vec::new();
    let mut end = f64::NEG_INFINITY;
    for i in order {
        match out.last_mut() {
            Some(s) if spans[i].0 <= end + STRETCH_GAP => s.push(i),
            _ => out.push(vec![i]),
        }
        end = if out.last().is_some_and(|s| s.len() > 1) { end.max(spans[i].1) } else { spans[i].1 };
    }
    out
}

/// Several windows of one file's picture, as `video` cuts each (480 px wide, 10 frames a second, no sound), in the
/// windows' order: each stretch of nearby windows decoded once, scaled once and split to each window's own encode,
/// rather than decoded again for every window (12-04: a raea cloud box asked 18 windows of six cuts, each decoded on its
/// own).
pub fn videos(file: &Path, windows: &[(f64, Option<f64>)]) -> Result<Vec<Vec<u8>>, String> {
    let spans = spans(windows);
    let mut out: Vec<Option<Vec<u8>>> = vec![None; windows.len()];
    for s in stretches(&spans) {
        if let &[i] = s.as_slice() {
            out[i] = Some(video(file, windows[i].0, windows[i].1)?);
            continue;
        }
        let start = s.iter().map(|&i| spans[i].0).fold(f64::INFINITY, f64::min);
        let end = s.iter().map(|&i| spans[i].1).fold(f64::NEG_INFINITY, f64::max);
        let outs: Vec<Temp> = s.iter().map(|_| Temp::new("mp4")).collect();
        let mut graph = format!("[0:v]scale=480:-2,fps=10,split={}", s.len());
        for n in 0..s.len() {
            graph += &format!("[s{n}]");
        }
        for (n, &i) in s.iter().enumerate() {
            graph += &format!(";[s{n}]trim=start={:.3}:end={:.3},setpts=PTS-STARTPTS[v{n}]", spans[i].0 - start, spans[i].1 - start);
        }
        let mut c = tool("ffmpeg", file)?;
        c.args(["-nostdin", "-v", "error", "-y", "-ss", &format!("{start:.3}"), "-t", &format!("{:.3}", end - start)]).arg("-i").arg(file);
        c.args(["-filter_complex", &graph]);
        let enc = small_h264()?;
        for (n, t) in outs.iter().enumerate() {
            c.args(["-map", &format!("[v{n}]"), "-an"]).args(&enc).args(["-movflags", "+faststart"]).arg(&t.0);
        }
        run(c, "cutting the pictures")?;
        for (&i, t) in s.iter().zip(&outs) {
            out[i] = Some(t.read()?);
        }
    }
    Ok(out.into_iter().map(Option::unwrap_or_default).collect())
}

/// The sound from `from` to `to` (at most 300 s), mono 16 kHz MP3.
pub fn sound(file: &Path, from: f64, to: Option<f64>) -> Result<Vec<u8>, String> {
    let out = Temp::new("mp3");
    let mut c = tool("ffmpeg", file)?;
    c.args(["-nostdin", "-v", "error", "-y"]).args(window(from, to, limits::SOUND_SECONDS)).arg("-i").arg(file);
    c.args(["-vn", "-ac", "1", "-ar", "16000", "-c:a", "libmp3lame", "-b:a", "64k"]).arg(&out.0);
    run(c, "cutting the sound").map_err(|e| if e.contains("libmp3lame") { "this FFmpeg can't write MP3 (libmp3lame)".into() } else { e })?;
    out.read()
}

/// A still: an image file as it is, or a video's frame at `at` seconds, as JPEG at most 1,600 px wide.
pub fn still(file: &Path, at: Option<f64>) -> Result<Vec<u8>, String> {
    let out = Temp::new("jpg");
    let mut c = tool("ffmpeg", file)?;
    c.args(["-nostdin", "-v", "error", "-y"]);
    if let Some(t) = at {
        c.args(["-ss", &format!("{t:.3}")]);
    }
    c.arg("-i").arg(file).args(["-frames:v", "1", "-vf", "scale='min(1600,iw)':-2", "-q:v", "4"]).arg(&out.0);
    run(c, "taking the still")?;
    out.read()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_window_is_held_to_the_limit() {
        assert_eq!(window(5.0, Some(20.0), 60.0), ["-ss", "5.000", "-t", "15.000"]);
        assert_eq!(window(0.0, None, 60.0), ["-ss", "0.000", "-t", "60.000"]);
        assert_eq!(window(0.0, Some(400.0), 300.0)[3], "300.000");
    }

    #[test]
    fn nearby_windows_are_read_in_one_pass_and_far_ones_apart() {
        // a cut's beats, one after another, and a window to its end; one more a minute later
        let w = [(0.0, Some(3.5)), (3.5, Some(7.2)), (7.2, Some(12.0)), (5.0, None), (90.0, Some(94.0))];
        let s = spans(&w);
        assert_eq!(s[3], (5.0, 65.0), "a window to the end is held to 60 s");
        assert_eq!(stretches(&s), [vec![0, 1, 3, 2], vec![4]]);
        assert_eq!(stretches(&spans(&[(0.0, Some(1.0)), (2.5, Some(3.0)), (6.0, Some(7.0))])), [vec![0, 1], vec![2]]);
    }
}
