//! `text.*`: words as meaning, for a composition or a game (raea/text-meaning, docs/hear.feature HR4). EmbeddingGemma 2
//! (raea-sys-columns' gemma.rs, the q8 export the library and the fingerprint already keep, ~/.raea/models) on ONNX
//! Runtime's CPU kernels: the same words give the same vector every time, so a game may fold a similarity into its
//! state. Each text's vector is kept for the process, so a fold that asks again every frame costs a map lookup.
//!
//!   text.embed {texts, as?: "query"|"document"}   -> number[][]   each text's vector (768, unit length)
//!   text.similar {a, b, as?}                       -> number[][]   cosine of every a against every b (a.length rows)

use std::collections::HashMap;
use std::sync::Mutex;

use serde_json::{Value, json};

type R<T> = Result<T, String>;

struct Meaning {
    model: Option<raea_sys_columns::gemma::Text>,
    kept: HashMap<String, Vec<f32>>,
}

static MEANING: Mutex<Option<Meaning>> = Mutex::new(None);

/// The text as the model reads it: a query by default (short words, as a person says them), or a document passage
fn framed(t: &str, doc: bool) -> String {
    if doc { raea_sys_columns::gemma::as_document(t, "") } else { raea_sys_columns::gemma::as_query(t) }
}

/// Each text's unit vector, made once per process
fn vectors(texts: &[String], doc: bool) -> R<Vec<Vec<f32>>> {
    let mut g = MEANING.lock().map_err(|_| "text: the model's lock is poisoned")?;
    let m = g.get_or_insert_with(|| Meaning { model: None, kept: HashMap::new() });
    let keys: Vec<String> = texts.iter().map(|t| framed(t.trim(), doc)).collect();
    let missing: Vec<String> = keys.iter().filter(|k| !m.kept.contains_key(*k)).cloned().collect::<std::collections::BTreeSet<_>>().into_iter().collect();
    if !missing.is_empty() {
        if m.model.is_none() {
            let (model, tok) = raea_sys_columns::models::gemma().map_err(|e| format!("EmbeddingGemma 2: {e:#}"))?;
            m.model = Some(raea_sys_columns::gemma::Text::load(&model, &tok).map_err(|e| format!("{e:#}"))?);
        }
        let v = m.model.as_mut().unwrap().embed(&missing).map_err(|e| format!("EmbeddingGemma 2: {e:#}"))?;
        for (k, row) in missing.into_iter().zip(v.chunks(raea_sys_columns::gemma::DIM)) {
            m.kept.insert(k, row.to_vec());
        }
    }
    Ok(keys.iter().map(|k| m.kept[k].clone()).collect())
}

fn strings(v: &Value, k: &str) -> R<Vec<String>> {
    v.get(k).and_then(Value::as_array).ok_or(format!("{k}: a list of texts"))?.iter().map(|t| t.as_str().map(str::to_string).ok_or(format!("{k}: each a string"))).collect()
}

fn doc(v: &Value) -> R<bool> {
    match v.get("as").and_then(Value::as_str).unwrap_or("query") {
        "query" => Ok(false),
        "document" => Ok(true),
        o => Err(format!("as {o:?}: query or document")),
    }
}

/// A number kept to 5 decimals: the JSON stays small and the same on every run
fn r5(x: f32) -> f64 {
    (x as f64 * 1e5).round() / 1e5
}

pub fn register() {
    use raea_native::register as reg;
    reg("text.embed", "{ texts: string[]; as?: \"query\" | \"document\" }", "number[][]", "each text's EmbeddingGemma 2 vector (768 numbers, unit length; pure on the CPU, kept for the process)", |v| {
        let rows = vectors(&strings(v, "texts")?, doc(v)?)?;
        Ok(Value::Array(rows.into_iter().map(|r| json!(r.into_iter().map(r5).collect::<Vec<_>>())).collect()))
    });
    reg("text.similar", "{ a: string[]; b: string[]; as?: \"query\" | \"document\" }", "number[][]", "how close in meaning each of a is to each of b: EmbeddingGemma 2's cosine, -1 to 1, a row per a (pure on the CPU)", |v| {
        let d = doc(v)?;
        let (a, b) = (vectors(&strings(v, "a")?, d)?, vectors(&strings(v, "b")?, d)?);
        Ok(Value::Array(a.iter().map(|x| json!(b.iter().map(|y| r5(x.iter().zip(y).map(|(p, q)| p * q).sum())).collect::<Vec<_>>())).collect()))
    });
}
