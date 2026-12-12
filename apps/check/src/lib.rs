//! raea check's Rust sources (source.rs, `raea check-source ID ...`), and the first of them, the floor: its measurable
//! lines on an export (docs/craft-system.md, I; skills/raea/craft/floor.md). Each issue is ranked P0 (breaks the piece)
//! to P3 (polish), with where it is and what to do. Rules on the file alone: loudness and true peak, a steady sound that
//! stops dead (a source run out, a cut with no fade), stretches where nothing changes, encoder blotching in dark areas.
//! With the transcript (`--words`): a stretch with no voice louder than the voice, and a bed under the voice closer than
//! 12 dB to it. With the render's manifest (`raea render … --manifest render.json`): text clipped off the frame, text in
//! the platform's UI zones, text held too briefly to read, caption contrast against the pixels behind it. With the
//! transcript too: captions that come on away from the word they carry. With the face's place (`--perception`, the
//! perception.json `raea cut` writes): text over more than 8% of the face.
use serde_json::{Value, json};
use raea_core_facts::{Finding, Level, finding};
use std::process::Command;

mod sound;
use sound::*;
mod picture;
use picture::*;
mod flashing;
use flashing::*;
mod defects;
use defects::*;
/// what a render's text breaks, from its manifest (a module of its own: a render holds its own text to it)
pub mod text;
use text::*;
/// who can fix what it finds: the encode's or the picture's own, carried from an earlier export, a source
pub mod cause;
/// a video read through FFmpeg, or raea's own decoders where it isn't installed
pub mod read;
use read::Probe;
/// the flashing screen (WCAG 2.3.1): a pure measure of the decoded pixels flashing.rs feeds it
pub mod flash;
pub mod hook;
/// what the person sent from the raea app, handed to the agent
pub mod inbox;
/// the Stop gate for a `make` job (docs/goal.feature MK2)
pub mod make;
/// `raea check-source ID ...`: the sources run.ts runs, by id (the floor, the record)
pub mod source;
#[cfg(test)]
mod tests;


/// A command's words: its arguments that are neither flags nor a flag's value (`takes`: the flags that take one).
/// What a check checks is its first; `raea workspace` and `raea project` read theirs the same way.
pub fn words<'a>(args: &'a [String], takes: &[&str]) -> Vec<&'a str> {
    args.iter().enumerate().filter(|(i, a)| !a.starts_with('-') && !(*i > 0 && takes.contains(&args[i - 1].as_str()))).map(|(_, a)| a.as_str()).collect()
}

fn flag<'a>(args: &'a [String], name: &str) -> Option<&'a str> {
    args.iter().position(|a| a == name).and_then(|i| args.get(i + 1)).map(String::as_str)
}

pub const USAGE: &str = "raea check-source floor VIDEO.mp4 [--manifest render.json] [--words W.json] [--perception P.json] [--shape 16:9|9:16|4:5|1:1] [--platform tiktok|reels|shorts] [-o floor.json]   (an export against the floor: clipped text, contrast, safe areas, freezes, flashing, cues, loudness, blotching, a placeholder brand kit; its findings errors, warns and notes; `raea floor` is its old name)";

/// A rule held on the video itself: a form raea can measure (loudness, still-max), its value, and the line it stands for.
#[derive(Clone, Debug, PartialEq)]
struct Taste {
    form: &'static str,
    value: f64,
    line: String,
}

fn taste_of<'a>(rules: &'a [Taste], form: &str) -> Option<&'a Taste> {
    rules.iter().rev().find(|r| r.form == form)
}

/// the floor's flags that take a value
const TAKES: [&str; 6] = ["--manifest", "--words", "--perception", "--shape", "--platform", "-o"];

/// The floor source (`raea check-source floor VIDEO ...`): the video's findings, worst first, each an earlier export of
/// the same composition already had saying so (what changed between them didn't move it), and what passed.
fn floor_source(args: &[String]) -> R<source::Ran> {
    let (video, issues, passed, fps) = measured(args, Vec::new())?;
    let mut found = findings_of(issues, fps);
    if let Some(e) = cause::earlier(std::path::Path::new(&video)) {
        cause::carried(&mut found, &e, fps);
    }
    let lines = found.iter().map(Finding::line).chain(passed.iter().map(|p| format!("ok {p}"))).chain([format!("raea check-source floor {video}: {}", finding::count(&found))]).collect();
    Ok(source::Ran { bad: found.iter().any(|f| f.severity == Level::Error), report: json!({"file": video, "fps": fps, "findings": found, "passed": passed}), lines })
}

/// raea's floor on a video (`args` as raea check takes them) as Findings, printed and kept nowhere: `raea check
/// EDIT.tsx` runs it on the composition's newest render beside its other checks (apps/direction, DR4). `held`: the
/// rules of the named checks it measures on the video itself (loudness, still-max), each its form, value and line.
/// `without`: its own rules that a named check holds there instead (`reading`, which text-read holds against when
/// a text can be read, not when it's on: DR28).
pub fn floor(args: &[String], held: &[(&'static str, f64, String)], without: &[&str]) -> R<Vec<Finding>> {
    let held = held.iter().map(|(form, value, line)| Taste { form: *form, value: *value, line: line.clone() }).collect();
    let (_, mut issues, _, fps) = measured(args, held)?;
    issues.retain(|i| without.iter().all(|w| *w != i.rule));
    Ok(findings_of(issues, fps))
}

/// The video's issues and what passed, measured, and its frame rate.
fn measured(args: &[String], taste: Vec<Taste>) -> R<(String, Vec<Issue>, Vec<String>, f64)> {
    let video = words(args, &TAKES).first().map(|v| v.to_string()).ok_or(USAGE)?;
    if !std::path::Path::new(&video).exists() {
        return Err(format!("no file at {video}\n{USAGE}"));
    }
    let probe = read::probe(&video)?;
    let (mut issues, mut passed) = (Vec::new(), Vec::new());
    let manifest: Option<Value> = match flag(args, "--manifest") {
        Some(m) => Some(serde_json::from_str(&std::fs::read_to_string(m).map_err(|e| format!("{m}: {e}"))?).map_err(|e| format!("{m}: {e}"))?),
        None => None,
    };
    let fps = manifest.as_ref().and_then(|m| m["fps"].as_f64()).unwrap_or(30.0);
    let words = flag(args, "--words").map(|p| transcript(p, fps)).transpose()?;
    if probe.audio {
        loudness(&video, taste_of(&taste, "loudness"), &mut issues, &mut passed)?;
        sound(&video, words.as_deref(), &mut issues, &mut passed)?;
    }
    picture_rules(&video, &probe, taste_of(&taste, "still-max"), &mut issues, &mut passed)?;
    brand_kit(&[flag(args, "--manifest").unwrap_or(""), video.as_str()], &mut issues, &mut passed);
    // a take or a download isn't a delivery: the mix sets the delivery's level, so its own is said, not held to the target
    if cause::is_source(std::path::Path::new(&video)) {
        for i in issues.iter_mut().filter(|i| i.rule == "loudness") {
            (i.p, i.says) = (3, format!("a source, not a delivery: {} (the mix sets the delivery's level)", i.says));
        }
    }
    if let Some(manifest) = &manifest {
        let runs = text_runs(manifest);
        let (w, h) = (manifest["width"].as_f64().unwrap_or(probe.w), manifest["height"].as_f64().unwrap_or(probe.h));
        text_rules(&runs, words.as_deref(), w, h, flag(args, "--shape"), flag(args, "--platform"), &mut issues, &mut passed);
        contrast(&video, &runs, w, h, &probe, &mut issues, &mut passed);
        if let Some(words) = &words {
            cues(&runs, words, &mut issues, &mut passed);
        }
        if let Some(p) = flag(args, "--perception") {
            let faces = faces_of(&serde_json::from_str(&std::fs::read_to_string(p).map_err(|e| format!("{p}: {e}"))?).map_err(|e| format!("{p}: {e}"))?, fps);
            face_cover(&runs, &faces, &mut issues, &mut passed);
        }
    }
    Ok((video, issues, passed, fps))
}

/// The issues as Findings (docs/direction.feature DR3: P0 and P1 errors, P2 a warn, P3 a note; a time is its frame at
/// `fps`), worst first then by time.
fn findings_of(mut issues: Vec<Issue>, fps: f64) -> Vec<Finding> {
    issues.sort_by(|a, b| a.p.cmp(&b.p).then(a.at.unwrap_or(0.0).total_cmp(&b.at.unwrap_or(0.0))));
    finding::ranked(issues.iter().map(|i| i.finding("raea check", fps)).collect())
}
