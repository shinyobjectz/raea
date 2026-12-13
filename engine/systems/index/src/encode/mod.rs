//! The encoder the index runs (docs/index.feature): SigLIP 2 base p16-224, an ONNX model on ONNX Runtime's CPU kernels
//! (the zoo's ml), never Core ML's GPU, which computes SigLIP wrong on this Mac. Its image tower embeds each picture's
//! small copy and a few frames of each video (the fast pass, fast.rs), its text tower a search's words (search.rs).

pub mod media;
pub mod models;
pub mod siglip;

use anyhow::{Context, Result};
use std::path::Path;

/// SigLIP 2's width
pub const SIG: usize = 768;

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
