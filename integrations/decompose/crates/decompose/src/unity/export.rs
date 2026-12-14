//! `raea-decompose export INPUT OUT [--class N]... [--wav]`: a Unity build's objects of the given classes written
//! as files (Sprites 213 and Texture2Ds 28 as PNG, AudioClips 83 as WAV with --wav), as unity-rs's own export does.
//! raea-game-kit takes a game's 2D art and sounds this way, beside the 3D kit.

use std::path::Path;
use unity_rs_core::export::{AudioExportFormat, ExportOptions, ExportPlan, export_collection_with_plan};
use unity_rs_core::loader::{AssetCollection, AssetLoadOptions, LoadFailurePolicy};

/// What was written, failed and declined, one line each, then a summary line. An object that failed is an error
/// only when nothing was written.
pub fn export(input: &Path, out: &Path, classes: &[i32], wav: bool) -> Result<String, String> {
    let options = AssetLoadOptions { failure_policy: LoadFailurePolicy::SkipInput, ..AssetLoadOptions::default() };
    let collection = AssetCollection::load_path_with_options(input, options).map_err(|e| format!("{}: {e}", input.display()))?;
    let mut log = String::new();
    for d in &collection.diagnostics {
        log += &format!("skipped {}: {}\n", d.path, d.message);
    }
    let options = ExportOptions { audio_format: if wav { AudioExportFormat::Wav } else { AudioExportFormat::Auto }, ..ExportOptions::default() };
    let plan = ExportPlan { mono_schemas: None, classes: (!classes.is_empty()).then_some(classes) };
    let report = export_collection_with_plan(&collection, out, options, plan).map_err(|e| format!("export: {e}"))?;
    for r in &report.exported {
        log += &format!("exported {}::{} (class {}) -> {}\n", r.source, r.path_id, r.class_id, r.output_path.display());
    }
    for f in report.failures.iter().chain(&report.unsupported) {
        log += &format!("not exported {}::{} (class {}): {}\n", f.source, f.path_id, f.class_id, f.error);
    }
    log += &format!("export: {} written, {} unsupported, {} failed\n", report.exported.len(), report.unsupported.len(), report.failures.len());
    if report.exported.is_empty() && !report.failures.is_empty() {
        return Err(log);
    }
    Ok(log)
}
