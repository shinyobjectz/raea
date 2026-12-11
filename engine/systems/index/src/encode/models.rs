//! Where the encoders' files are, and their pins. SigLIP 2 and YAMNet are read from perception's models folder
//! ($RAEA_MODELS, else ~/.local/share/raea-models) when they're there; CLAP (and SigLIP 2 on a machine without
//! perception's copy) is fetched once from Hugging Face into raea's model cache (raea-zoo's ml/models.rs), so the fast
//! pass and search need nothing installed by hand. YAMNet has no public ONNX source: on a machine without perception's
//! copy it is fetched once from the public repo's models-1 release (Google's model, Apache-2.0, as ONNX) and checked
//! against its sha256, so every machine has the same encoders and a fingerprint kept with a project judges on a
//! teammate's fresh install (before 0.1.3 only machines with perception's copy had YAMNet, and a fingerprint trained on
//! one refused the others).

use anyhow::{Context, Result};
use raea_zoo::ml::models::{Spec, ensure, ensure_url};
use raea_zoo::raea::{clap, embeddinggemma_2, siglip2_224};
use std::path::{Path, PathBuf};

/// CLAP at full precision: its ONNX Runtime outputs match transformers.js's at cosine 1.00000 (FP1a), where the q8
/// export's differ by runtime build (worst 0.998), so only this one is read
const CLAP: Spec = Spec {
    name: "clap-htsat-unfused-fp32",
    files: &[
        (clap::HF, "onnx/audio_model.onnx", "audio.onnx"),
        (clap::HF, "onnx/text_model.onnx", "text.onnx"),
        (clap::HF, "tokenizer.json", "tokenizer.json"),
    ],
};

const SIGLIP: Spec = Spec {
    name: "siglip2-base-p16-224",
    files: &[
        (siglip2_224::HF, "onnx/vision_model.onnx", "vision_model.onnx"),
        (siglip2_224::HF, "onnx/text_model_fp16.onnx", "text_model_fp16.onnx"),
        (siglip2_224::HF, "tokenizer.json", "tokenizer.json"),
    ],
};

/// EmbeddingGemma 2's text model (FP1b): the q8 export the app's library also runs
const GEMMA: Spec = Spec {
    name: "embeddinggemma-2",
    files: &[
        (embeddinggemma_2::HF, "onnx/model_quantized.onnx", "model_quantized.onnx"),
        (embeddinggemma_2::HF, "onnx/model_quantized.onnx_data", "model_quantized.onnx_data"),
        (embeddinggemma_2::HF, "tokenizer.json", "tokenizer.json"),
    ],
};

/// EmbeddingGemma 2's model and tokenizer where they already are: the app's library's copy (~/.raea/models), else
/// raea's model cache
pub fn gemma_here() -> Option<(PathBuf, PathBuf)> {
    let lib = raea_io_home::env_path("RAEA_LIBRARY_MODELS", ".raea/models").join(embeddinggemma_2::HF);
    let lib = (lib.join("onnx/model_quantized.onnx"), lib.join("tokenizer.json"));
    let cached = raea_zoo::ml::models::root().join(GEMMA.name);
    let cached = (cached.join("model_quantized.onnx"), cached.join("tokenizer.json"));
    [lib, cached].into_iter().find(|(m, t)| m.is_file() && m.with_extension("onnx_data").is_file() && t.is_file())
}

/// EmbeddingGemma 2's model and tokenizer, fetched once (850 MB) when neither copy is here
pub fn gemma() -> Result<(PathBuf, PathBuf)> {
    if let Some(h) = gemma_here() {
        return Ok(h);
    }
    let d = ensure(&GEMMA, &mut say).context("EmbeddingGemma 2")?;
    Ok((d.join("model_quantized.onnx"), d.join("tokenizer.json")))
}

/// SigLIP 2's files: the image tower, the text tower and its tokenizer
#[derive(Clone, Debug)]
pub struct Siglip {
    pub vision: PathBuf,
    pub text: PathBuf,
    pub tokenizer: PathBuf,
}

/// The encoders' files on this machine
#[derive(Clone, Debug)]
pub struct Files {
    pub sig: Siglip,
    pub clap_audio: PathBuf,
    pub clap_text: PathBuf,
    pub clap_tokenizer: PathBuf,
    pub yam: PathBuf,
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

/// Every encoder's files, fetching what's missing
pub fn locate() -> Result<Files> {
    let c = ensure(&CLAP, &mut say).context("CLAP")?;
    Ok(Files { sig: siglip()?, clap_audio: c.join("audio.onnx"), clap_text: c.join("text.onnx"), clap_tokenizer: c.join("tokenizer.json"), yam: yamnet(&perception_dir())? })
}

impl Files {
    pub fn pins(&self) -> Vec<(String, String)> {
        vec![
            ("siglip2-base-p16-224/vision_model.onnx".to_string(), pin(&self.sig.vision)),
            ("clap-htsat-unfused/audio.onnx".to_string(), pin(&self.clap_audio)),
            ("yamnet/yamnet.onnx".to_string(), pin(&self.yam)),
        ]
    }
}

/// A model file's sha256, worked out once and kept in the index's folder, keyed by its path, size and time
pub fn pin(file: &Path) -> String {
    let Ok(meta) = std::fs::metadata(file) else { return "missing".into() };
    let stamp = meta.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_secs()).unwrap_or(0);
    let key = format!("{}:{}:{stamp}", file.display(), meta.len());
    let home = crate::store::Store::default_dir();
    let book = home.join("pins.json");
    let mut pins: serde_json::Map<String, serde_json::Value> = std::fs::read(&book).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    if let Some(h) = pins.get(&key).and_then(|v| v.as_str()) {
        return h.to_string();
    }
    let h = super::media::sha256(file).unwrap_or_else(|_| "unreadable".into());
    pins.insert(key, h.clone().into());
    let _ = std::fs::create_dir_all(&home);
    let _ = std::fs::write(&book, serde_json::to_vec_pretty(&pins).unwrap_or_default());
    h
}

/// YAMNet's ONNX export, where every machine gets it (models-1, uploaded 11-13 from perception's copy)
const YAMNET_URL: &str = "https://github.com/shinyobjectz/raea/releases/download/models-1/yamnet.onnx";
/// its sha256: perception's copy, so fingerprints trained where it was keep their pins
const YAMNET_SHA256: &str = "8e4e21d5b46cfbab9082ff15aaa43065a920d31d5572834a769f77dd5e3a14ed";

/// YAMNet's model: perception's copy when it's here, else the one fetched once into raea's model cache, checked
fn yamnet(perception: &Path) -> Result<PathBuf> {
    let here = perception.join("yamnet/yamnet.onnx");
    if here.is_file() {
        return Ok(here);
    }
    let cached = raea_zoo::ml::models::root().join("yamnet/yamnet.onnx");
    let fresh = !cached.is_file();
    let f = ensure_url("yamnet", "yamnet.onnx", YAMNET_URL, &mut say).context("YAMNet")?;
    if fresh {
        let got = super::media::sha256(&f)?;
        if got != YAMNET_SHA256 {
            let _ = std::fs::remove_file(&f);
            anyhow::bail!("YAMNet from {YAMNET_URL} has sha256 {got}, not {YAMNET_SHA256}; removed it");
        }
    }
    Ok(f)
}
