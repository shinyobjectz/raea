//! The baked preset (renderer plan step 3): raea GI's world cache converged and saved as `<shot>.radiance`, then
//! loaded and held, so a game's light costs the probes and the screen pass and no learning rays.
//!   RAEA_GI_BAKE=FILE:N   after N cache updates, every buffer of the cache written to FILE
//!   RAEA_GI_RADIANCE=FILE the cache's buffers written from FILE at its first update and held: no cell ages, learns or
//!                         is forgotten (cache.rs Upkeep's run.w, compact.wesl `decay`)
//! Both use world-fixed cells (a cell's size doesn't double with distance from the eye, RAEA_GI_CELL_DOUBLE's default
//! 15 m, so a camera moving through a baked level reads the cells it was baked with). The file is a line of magic, a
//! header line of JSON (format version, the cell rule, the light key the cells converged under, the buffers' labels
//! and sizes), then each buffer's bytes in order. Loading refuses a file whose cell rule, light or buffers differ from
//! this run's, loudly: a stale bake is never used quietly.

use std::io::{Read, Write};

/// The magic line a radiance file starts with
const MAGIC: &[u8] = b"RAEA RADIANCE 1\n";

/// What the run does with the cache: nothing special, bake it after N updates, or hold a baked one
#[derive(Clone, Debug, PartialEq)]
pub enum Mode {
    Live,
    Bake(String, u32),
    Hold(String),
}

/// RAEA_GI_BAKE / RAEA_GI_RADIANCE, read once (a malformed RAEA_GI_BAKE is refused at once)
pub fn mode() -> &'static Mode {
    static M: std::sync::OnceLock<Mode> = std::sync::OnceLock::new();
    M.get_or_init(|| {
        if let Some(p) = std::env::var("RAEA_GI_RADIANCE").ok().filter(|p| !p.is_empty()) {
            return Mode::Hold(p);
        }
        match std::env::var("RAEA_GI_BAKE").ok().filter(|p| !p.is_empty()) {
            Some(v) => {
                let (p, n) = v.rsplit_once(':').unwrap_or_else(|| panic!("raea: RAEA_GI_BAKE is FILE:N (N the cache updates before it's saved), got {v:?}"));
                Mode::Bake(p.to_string(), n.parse().unwrap_or_else(|_| panic!("raea: RAEA_GI_BAKE's N is a whole number of updates, got {n:?}")))
            }
            None => Mode::Live,
        }
    })
}

/// The cells' size rule: the smallest cell (m), the distance over which a cell's size doubles (m), the most frames a
/// mean holds. A bake and a held cache use world-fixed cells (no doubling) unless RAEA_GI_CELL_DOUBLE says otherwise.
pub fn cell_rule() -> [f32; 3] {
    let env = |name: &str| std::env::var(name).ok().and_then(|v| v.parse::<f32>().ok());
    let fixed = *mode() != Mode::Live;
    [env("RAEA_GI_CELL").unwrap_or(0.5), env("RAEA_GI_CELL_DOUBLE").unwrap_or(if fixed { 1.0e9 } else { 15.0 }), env("RAEA_GI_HISTORY").unwrap_or(32.0).max(1.0)]
}

/// The header a radiance file carries: what the cells mean, and what they were lit by
pub fn header(light: &[u32; 9], layout: &[(&str, u64)]) -> serde_json::Value {
    serde_json::json!({
        "version": 1,
        "cell_rule": cell_rule(),
        "light": light,
        "buffers": layout.iter().map(|(l, n)| serde_json::json!([l, n])).collect::<Vec<_>>(),
    })
}

/// A baked cache written to `path`: MAGIC, the header line, then `data`, each buffer's bytes in the header's order
pub fn save(path: &str, header: &serde_json::Value, data: &[Vec<u8>]) -> std::io::Result<()> {
    let mut f = std::io::BufWriter::new(std::fs::File::create(path)?);
    f.write_all(MAGIC)?;
    f.write_all(header.to_string().as_bytes())?;
    f.write_all(b"\n")?;
    for d in data {
        f.write_all(d)?;
    }
    f.flush()
}

/// A baked cache read from `path`, refused unless its header is `want`'s (the cell rule, the light and the buffers
/// this run has); each buffer's bytes in order
pub fn load(path: &str, want: &serde_json::Value) -> Result<Vec<Vec<u8>>, String> {
    let mut f = std::io::BufReader::new(std::fs::File::open(path).map_err(|e| format!("{path}: {e}"))?);
    let mut magic = vec![0u8; MAGIC.len()];
    f.read_exact(&mut magic).map_err(|e| format!("{path}: {e}"))?;
    if magic != MAGIC {
        return Err(format!("{path} isn't a raea radiance file (its first line isn't {:?})", String::from_utf8_lossy(MAGIC).trim()));
    }
    let mut line = String::new();
    std::io::BufRead::read_line(&mut f, &mut line).map_err(|e| format!("{path}: {e}"))?;
    let got: serde_json::Value = serde_json::from_str(&line).map_err(|e| format!("{path}'s header: {e}"))?;
    for k in ["version", "cell_rule", "buffers", "light"] {
        if got[k] != want[k] {
            return Err(format!("{path} was baked with {k} {} and this run has {}: bake it again (RAEA_GI_BAKE)", got[k], want[k]));
        }
    }
    let sizes: Vec<u64> = got["buffers"].as_array().into_iter().flatten().filter_map(|b| b[1].as_u64()).collect();
    sizes
        .iter()
        .map(|&n| {
            let mut d = vec![0u8; n as usize];
            f.read_exact(&mut d).map(|_| d).map_err(|e| format!("{path} ends early: {e}"))
        })
        .collect()
}

use bevy::render::render_resource::{BufferDescriptor, BufferUsages, CommandEncoderDescriptor, MapMode};
use bevy::render::renderer::{RenderDevice, RenderQueue};

/// Whether the baked preset's one-time steps have run this render: the hold and the bake
#[derive(Default)]
pub(crate) struct Done {
    held: bool,
    baked: bool,
}

impl Done {
    /// A <shot>.radiance written into the buffers once, before this frame's passes read them (queue writes land before
    /// the frame's commands), held from then on (cache.rs Upkeep)
    pub(crate) fn hold(&mut self, queue: &RenderQueue, cells: &crate::cache::Buffers, light: &[u32; 9]) {
        let Mode::Hold(path) = mode() else { return };
        if std::mem::replace(&mut self.held, true) {
            return;
        }
        let data = load(path, &header(light, &crate::cache::layout_of())).unwrap_or_else(|e| panic!("raea: REFUSED the baked radiance: {e}"));
        for (b, d) in cells.all.iter().zip(&data) {
            queue.write_buffer(b, 0, d);
        }
        eprintln!("raea gi: held the baked radiance {path} ({} MB)", data.iter().map(Vec::len).sum::<usize>() >> 20);
    }

    /// The bake saved once its update comes (RAEA_GI_BAKE=FILE:N)
    pub(crate) fn bake(&mut self, device: &RenderDevice, queue: &RenderQueue, cells: &crate::cache::Buffers, frame: u32, light: &[u32; 9]) {
        let Mode::Bake(path, at) = mode() else { return };
        if self.baked || frame < *at {
            return;
        }
        self.baked = true;
        save_cells(device, queue, cells, path, light);
    }
}

/// The cache's buffers read back and saved as a baked radiance file at `path` (RAEA_GI_BAKE, bake.rs), lit by `light`
fn save_cells(device: &RenderDevice, queue: &RenderQueue, cells: &crate::cache::Buffers, path: &str, light: &[u32; 9]) {
    let layout = crate::cache::layout_of();
    let total: u64 = layout.iter().map(|(_, n)| n).sum();
    let read = device.create_buffer(&BufferDescriptor { label: Some("raea gi bake"), size: total, usage: BufferUsages::MAP_READ | BufferUsages::COPY_DST, mapped_at_creation: false });
    let mut enc = device.create_command_encoder(&CommandEncoderDescriptor { label: Some("raea gi bake") });
    let mut at = 0;
    for (b, (_, n)) in cells.all.iter().zip(&layout) {
        enc.copy_buffer_to_buffer(b, 0, &read, at, *n);
        at += n;
    }
    queue.submit([enc.finish()]);
    read.slice(..).map_async(MapMode::Read, |_| ());
    if let Err(e) = device.wgpu_device().poll(wgpu::PollType::wait_indefinitely()) {
        panic!("raea: the bake's readback failed waiting for the GPU: {e}");
    }
    let view = read.slice(..).get_mapped_range().unwrap_or_else(|e| panic!("raea: the bake's readback failed: {e}"));
    let mut data = Vec::with_capacity(layout.len());
    let mut at = 0usize;
    for (_, n) in &layout {
        data.push(view[at..at + *n as usize].to_vec());
        at += *n as usize;
    }
    drop(view);
    match save(path, &header(light, &layout), &data) {
        Ok(()) => eprintln!("raea gi: baked the radiance into {path} ({} MB)", total >> 20),
        Err(e) => panic!("raea: the bake couldn't write {path}: {e}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_saved_cache_loads_back_and_a_stale_one_is_refused() {
        let dir = std::env::temp_dir().join(format!("raea-bake-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("shot.radiance").display().to_string();
        let layout = [("a", 4u64), ("b", 8u64)];
        let h = header(&[1; 9], &layout);
        let data = vec![vec![1u8, 2, 3, 4], vec![9u8; 8]];
        save(&path, &h, &data).unwrap();
        assert_eq!(load(&path, &h).unwrap(), data);
        let other = header(&[2; 9], &layout);
        let err = load(&path, &other).unwrap_err();
        assert!(err.contains("light") && err.contains("bake it again"), "{err}");
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
