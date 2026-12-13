//! Where SigLIP 2's files are: perception's models folder ($RAEA_MODELS, else ~/.local/share/raea-models) when they're
//! there, else fetched once from Hugging Face into raea's model cache (raea-zoo's ml/models.rs), so the fast pass and
//! search need nothing installed by hand.

use anyhow::{Context, Result};
use raea_zoo::ml::models::{Spec, ensure};
use raea_zoo::raea::siglip2_224;
use std::path::PathBuf;

const SIGLIP: Spec = Spec {
    name: "siglip2-base-p16-224",
    files: &[
        (siglip2_224::HF, "onnx/vision_model.onnx", "vision_model.onnx"),
        (siglip2_224::HF, "onnx/text_model_fp16.onnx", "text_model_fp16.onnx"),
        (siglip2_224::HF, "tokenizer.json", "tokenizer.json"),
    ],
};

/// SigLIP 2's files: the image tower, the text tower and its tokenizer
#[derive(Clone, Debug)]
pub struct Siglip {
    pub vision: PathBuf,
    pub text: PathBuf,
    pub tokenizer: PathBuf,
}

/// perception's models folder
pub fn perception_dir() -> PathBuf {
    raea_io_home::env_path("RAEA_MODELS", ".local/share/raea-models")
}

fn say(file: &str, n: u64) {
    // a line each 32 MB (the fetch reports every 64 KB)
    if n % (32 << 20) < (1 << 16) && n > (1 << 16) {
        eprintln!("fetching {file}: {} MB", n >> 20);
    }
}

/// SigLIP 2's files: perception's copy when it's here, else fetched once
pub fn siglip() -> Result<Siglip> {
    let local = perception_dir().join(SIGLIP.name);
    if local.join("onnx/vision_model.onnx").is_file() {
        return Ok(Siglip { vision: local.join("onnx/vision_model.onnx"), text: local.join("onnx/text_model_fp16.onnx"), tokenizer: local.join("tokenizer.json") });
    }
    let d = ensure(&SIGLIP, &mut say).context("SigLIP 2")?;
    Ok(Siglip { vision: d.join("vision_model.onnx"), text: d.join("text_model_fp16.onnx"), tokenizer: d.join("tokenizer.json") })
}
