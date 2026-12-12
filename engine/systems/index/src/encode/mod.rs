//! The encoders (docs/index.feature IX15, docs/fingerprint.feature FP1a): a file read once by frozen models that run
//! on the person's own machine, every one an ONNX model on ONNX Runtime's CPU kernels (the zoo's ml), never Core ML's
//! GPU, which computes SigLIP wrong on this Mac. The fast pass reads SigLIP 2 alone; the dense pass (dense.rs) reads
//! all of them, and every fingerprint reads the rows it keeps:
//!
//! - picture: SigLIP 2 base p16-224 per frame at 4 fps, its pooled vector (L2-normalised); the 14 x 14 patch tokens
//!   are made on demand for FP12's heatmaps, never kept
//! - look: luminance histogram, contrast, saturation, local contrast and sharpness per frame (look.rs)
//! - sound: CLAP htsat-unfused per 2 s window, 1 s hop (L2-normalised); YAMNet per 0.48 s
//! - level: the sound's RMS in dBFS per 0.1 s, for checks, the sheet and the timeline
//! - text: EmbeddingGemma 2 per passage of a script, brief or page (FP1b), a passage a step; a still is one frame
//!
//! The text towers (SigLIP's, CLAP's, EmbeddingGemma's) turn a search's or an axis's words into vectors (IX3, FP2e).

mod clap;
mod clap_text;
mod gemma;
pub mod look;
pub mod media;
pub mod models;
pub mod pieces;
pub mod siglip;
mod yamnet;

use anyhow::{Context, Result};
use std::collections::BTreeMap;
use std::path::Path;

/// Frames a second in the picture column
pub const FPS: f64 = 4.0;
/// CLAP's window and hop, seconds
pub const CLAP_WIN: f64 = 2.0;
pub const CLAP_HOP: f64 = 1.0;
/// YAMNet's hop, seconds
pub const YAM_HOP: f64 = 0.48;
pub const SIG: usize = 768;
pub const CLAP: usize = 512;
pub const YAM: usize = 1024;
pub const TEXT: usize = gemma::DIM;

/// A file's columns, row-major, each row one step of its column: what the dense pass keeps as the file's rows.
#[derive(Clone, Debug, Default)]
pub struct Columns {
    /// the file's sha256
    pub media: String,
    pub dur: f64,
    pub sig: Vec<f32>,
    pub look: Vec<f32>,
    pub clap: Vec<f32>,
    pub yam: Vec<f32>,
    pub level: Vec<f32>,
    /// one EmbeddingGemma 2 row per passage of a text piece (FP1b); empty for pictures and sound
    pub text: Vec<f32>,
}

impl Columns {
    pub fn clap_windows(&self) -> usize {
        self.clap.len() / CLAP
    }
}

/// The encoders, each loaded on its first use: a reader of content the index has already read whole loads none, and
/// the resident `raea index serve` keeps one for its reads (serve.rs), so it loads each model once.
#[derive(Default)]
pub struct Encoders {
    files: Option<models::Files>,
    vision: Option<siglip::Vision>,
    clap: Option<clap::Audio>,
    yam: Option<yamnet::Yamnet>,
    vision_text: Option<siglip::Text>,
    clap_text: Option<clap_text::Text>,
    gemma: Option<gemma::Text>,
}

/// The model in `slot`, loaded from this machine's files (located, and fetched once, on the first model's load) the
/// first time it's asked for
fn get<'a, T>(files: &mut Option<models::Files>, slot: &'a mut Option<T>, load: impl FnOnce(&models::Files) -> Result<T>) -> Result<&'a mut T> {
    if slot.is_none() {
        *slot = Some(load(located(files)?)?);
    }
    Ok(slot.as_mut().expect("loaded"))
}

/// This machine's encoder files, located on first need
fn located(files: &mut Option<models::Files>) -> Result<&models::Files> {
    if files.is_none() {
        *files = Some(models::locate()?);
    }
    Ok(files.as_ref().expect("located"))
}

/// Whether rows read by the encoders `had` pinned are rows of the encoders `here` pins: every one of them unchanged.
/// An encoder added since (EmbeddingGemma 2, fetched for a first script) changes none of the rows read before it.
pub fn same_encoders(had: &BTreeMap<String, String>, here: &BTreeMap<String, String>) -> bool {
    had.keys().all(|k| had.get(k) == here.get(k))
}

impl Encoders {
    /// Each encoder's id and its file's sha256: a fingerprint's heads and the dense pass's rows are pinned to these
    pub fn pins(&mut self) -> Result<BTreeMap<String, String>> {
        let mut p: BTreeMap<String, String> = located(&mut self.files)?.pins().into_iter().collect();
        // EmbeddingGemma 2 is pinned once it's on this machine: a fingerprint made before it keeps working (FP1b)
        if let Some((m, _)) = models::gemma_here() {
            p.insert("embeddinggemma-2/model_quantized.onnx_data".into(), models::pin(&m.with_extension("onnx_data")));
        }
        Ok(p)
    }

    /// A file read whole by every encoder (the dense pass's work; dense.rs keeps the rows and reads them back): a script,
    /// brief or page as passages, a still as one frame (FP1b), a video or a sound at FPS and the sound's windows
    pub fn read(&mut self, file: &Path) -> Result<Columns> {
        if let Some(passages) = pieces::passages(file)? {
            let title = file.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
            let texts: Vec<String> = passages.iter().map(|p| gemma::as_document(p, &title)).collect();
            let text = self.gemma()?.embed(&texts)?;
            return Ok(Columns { dur: passages.len().max(1) as f64, text, ..Default::default() });
        }
        if let Some(still) = pieces::still(file)? {
            let (sig, look) = self.picture(&[still])?;
            return Ok(Columns { dur: 1.0, sig, look, ..Default::default() });
        }
        let dur = media::duration(file)?;
        let frames = media::frames(file, FPS, 0.0, dur)?;
        let (pcm16, pcm48) = (media::sound(file, 16_000)?, media::sound(file, clap::RATE)?);
        self.of(&frames, &pcm16, &pcm48, dur)
    }

    /// Columns of frames (at FPS) and sound given directly: a damaged window (damage.rs) or a span already decoded
    pub fn of(&mut self, frames: &[media::Rgb], pcm16: &[f32], pcm48: &[f32], dur: f64) -> Result<Columns> {
        let (sig, look) = self.picture(frames)?;
        let (clap, yam) = self.sound(pcm16, pcm48)?;
        Ok(Columns { media: String::new(), dur, sig, look, clap, yam, level: media::levels(pcm16, 16_000), text: Vec::new() })
    }

    fn vision(&mut self) -> Result<&mut siglip::Vision> {
        get(&mut self.files, &mut self.vision, |f| siglip::Vision::load(&f.sig.vision))
    }

    /// The picture columns of frames at FPS: SigLIP 2's pooled vectors and each frame's look
    pub fn picture(&mut self, frames: &[media::Rgb]) -> Result<(Vec<f32>, Vec<f32>)> {
        let sig = self.vision()?.embed(frames)?;
        Ok((sig, frames.iter().flat_map(|f| look::look(f)).collect()))
    }

    /// Each frame's 196 patch tokens, L2-normalised (siglip.rs tower): FP12's patch heads read them. An export that
    /// gives another count (a class token first, another grid) is refused, since a patch's place would be wrong
    pub fn patches(&mut self, frames: &[media::Rgb]) -> Result<Vec<f32>> {
        let v = self.vision()?.tower(frames, "last_hidden_state")?;
        anyhow::ensure!(v.len() == frames.len() * 196 * SIG, "SigLIP 2 gave {} patch values for {} frames, not 196 x {SIG} each", v.len(), frames.len());
        Ok(v)
    }

    /// The sound columns of mono sound at 16 and 48 kHz: CLAP per CLAP_WIN window every CLAP_HOP (one window at
    /// least), and YAMNet's
    pub fn sound(&mut self, pcm16: &[f32], pcm48: &[f32]) -> Result<(Vec<f32>, Vec<f32>)> {
        let mut clips: Vec<&[f32]> = Vec::new();
        let (win, hop) = ((CLAP_WIN * clap::RATE as f64) as usize, (CLAP_HOP * clap::RATE as f64) as usize);
        let mut s = 0;
        while s == 0 || s + win <= pcm48.len() {
            clips.push(&pcm48[s.min(pcm48.len())..(s + win).min(pcm48.len())]);
            s += hop;
        }
        let clap = self.clap_clips(&clips)?;
        let yam = get(&mut self.files, &mut self.yam, |f| Ok(yamnet::Yamnet(raea_zoo::ml::session(&f.yam).context("YAMNet")?)))?;
        Ok((clap, yam.embed(pcm16)?))
    }

    /// EmbeddingGemma 2's text model, loaded on first use (fetched once when the app's library hasn't it)
    fn gemma(&mut self) -> Result<&mut gemma::Text> {
        if self.gemma.is_none() {
            let (m, t) = models::gemma()?;
            self.gemma = Some(gemma::Text::load(&m, &t)?);
        }
        Ok(self.gemma.as_mut().unwrap())
    }

    /// Words as EmbeddingGemma 2 query vectors (text axes, FP1b), one row each
    pub fn words_text(&mut self, texts: &[String]) -> Result<Vec<f32>> {
        let q: Vec<String> = texts.iter().map(|t| gemma::as_query(t)).collect();
        self.gemma()?.embed(&q)
    }

    /// Words as CLAP text vectors (sound axes), L2-normalised, one row each
    pub fn words_sound(&mut self, texts: &[String]) -> Result<Vec<f32>> {
        get(&mut self.files, &mut self.clap_text, |f| clap_text::Text::load(&f.clap_text, &f.clap_tokenizer))?.embed(texts)
    }

    /// CLAP text vectors padded to `len` tokens: only for checking against a padded batch (tests)
    pub fn words_sound_padded(&mut self, texts: &[String], len: usize) -> Result<Vec<f32>> {
        self.words_sound(&[])?;
        self.clap_text.as_mut().unwrap().embed_padded(texts, len)
    }

    /// Words as SigLIP 2 text vectors (picture axes), L2-normalised, one row each
    pub fn words_picture(&mut self, texts: &[String]) -> Result<Vec<f32>> {
        get(&mut self.files, &mut self.vision_text, |f| siglip::Text::load(&f.sig))?.embed(texts)
    }

    /// CLAP on clips of 48 kHz sound given directly (a test against the reference, or a damaged clip)
    pub fn clap_clips(&mut self, clips: &[&[f32]]) -> Result<Vec<f32>> {
        get(&mut self.files, &mut self.clap, |f| clap::Audio::load(&f.clap_audio))?.embed(clips)
    }
}

/// A text model's session and its tokenizer
pub(crate) fn text_model(model: &Path, tokenizer: &Path, what: &str) -> Result<(ort::session::Session, tokenizers::Tokenizer)> {
    let tok = tokenizers::Tokenizer::from_file(tokenizer).map_err(|e| anyhow::anyhow!("{what}'s tokenizer: {e}"))?;
    Ok((raea_zoo::ml::session(model).context(what.to_string())?, tok))
}

/// Rows scaled to unit length in place
pub fn normalise(v: &mut [f32], dim: usize) {
    for row in v.chunks_mut(dim) {
        let n = row.iter().map(|x| x * x).sum::<f32>().sqrt().max(1e-6);
        row.iter_mut().for_each(|x| *x /= n);
    }
}

#[cfg(test)]
mod tests;
