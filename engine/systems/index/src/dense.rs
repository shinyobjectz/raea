//! The dense pass (docs/index.feature IX15): a file read whole on demand by every encoder (encode/: SigLIP 2 at 4 fps,
//! the look, CLAP, YAMNet, the level, EmbeddingGemma 2's passages), its rows kept in the index beside the fast pass's,
//! one model a column, and the file's item given its sha256 so the rows are found by content. A fingerprint reads a
//! file's rows through here (columns, Encoders::columns), and the app through `raea index serve`'s read and rows ops;
//! a file read before is never read again, wherever it has moved, unless the encoders that read it were replaced
//! (renew): rows are pinned to the encoders that made them, as a fingerprint's heads are.
//!
//! A file read whole is an item of the `files:` source, keyed by its path. When a listed folder's item is that file
//! (same path, size and time), it gets the sha256 too, so its fast rows are found by content as well.

use crate::encode::{CLAP, CLAP_HOP, Columns, Encoders, FPS, SIG, TEXT, YAM, YAM_HOP, look::LOOK, media, same_encoders};
use crate::store::{Store, put};
use anyhow::Result;
use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use std::collections::BTreeMap;
use std::path::Path;

/// How a column is made: a change to any of them bumps it, and every file is read again
pub const STEP: i64 = 1;
/// The source the dense pass's own items are in
pub const FILES: &str = "files:";

/// Each column's model key (its width after `@`), the seconds between its rows, and its width, in the order of a
/// file's columns (sig, look, clap, yam, level, text): the keys `raea index serve`'s rows op takes
pub const KEYS: [(&str, f64, usize); 6] = [
    ("dense-siglip2-p16-224@768", 1.0 / FPS, SIG),
    ("dense-look@16", 1.0 / FPS, LOOK),
    ("dense-clap-htsat-unfused@512", CLAP_HOP, CLAP),
    ("dense-yamnet@1024", YAM_HOP, YAM),
    ("dense-level@1", 0.1, 1),
    ("dense-embeddinggemma-2@768", 1.0, TEXT),
];

fn column(c: &Columns, i: usize) -> &Vec<f32> {
    [&c.sig, &c.look, &c.clap, &c.yam, &c.level, &c.text][i]
}

/// The kind a file read whole is listed as
fn kind(c: &Columns) -> &'static str {
    match (c.text.is_empty(), c.sig.is_empty(), c.clap.is_empty()) {
        (false, _, _) => "text",
        (_, true, _) => "sound",
        (_, false, true) => "picture",
        _ => "video",
    }
}

/// A file's columns kept as its rows, in one write: its item in `files:` made or brought up to date, the rows of an
/// older read dropped, each column appended as its own model, and the item marked read at STEP. Two readers of one file
/// at once (`raea index serve`'s reader and a verb) write one after the other, the second's rows replacing the first's.
/// Returns the item.
pub fn save(store: &mut Store, file: &Path, c: &Columns) -> Result<i64> {
    let source = store.source("files", FILES, "Files read whole")?;
    let path = dunce::canonicalize(file)?;
    let meta = std::fs::metadata(&path)?;
    let mtime = meta.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map_or(0, |d| d.as_secs() as i64);
    let (loc, name) = (path.to_string_lossy().into_owned(), path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default());
    let tx = store.db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let item: i64 = tx.query_row(
        "INSERT INTO items (source, locator, kind, name, size, mtime, dur, sha256, state) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 1)
         ON CONFLICT (source, locator) DO UPDATE SET kind = excluded.kind, size = excluded.size, mtime = excluded.mtime, dur = excluded.dur,
           sha256 = excluded.sha256, state = 1, err = NULL RETURNING id",
        params![source, loc, kind(c), name, meta.len() as i64, mtime, c.dur, c.media],
        |r| r.get(0),
    )?;
    // the same file listed by the fast pass is the same content
    tx.execute("UPDATE items SET sha256 = ?1 WHERE locator = ?2 AND size = ?3 AND mtime = ?4 AND sha256 IS NULL", params![c.media, loc, meta.len() as i64, mtime])?;
    tx.execute("DELETE FROM rows WHERE item = ?1 AND model LIKE 'dense-%'", [item])?;
    for (i, (key, hop, width)) in KEYS.iter().enumerate() {
        let rows: Vec<(i64, f64, Vec<f32>)> = column(c, i).chunks_exact(*width).enumerate().map(|(n, v)| (item, n as f64 * hop, v.to_vec())).collect();
        if !rows.is_empty() {
            put(&tx, &store.dir, key, &rows)?;
        }
    }
    tx.execute("INSERT OR REPLACE INTO dense (item, step, dur) VALUES (?1, ?2, ?3)", params![item, STEP, c.dur])?;
    tx.commit()?;
    Ok(item)
}

/// The columns of the content with this sha256, when the dense pass has read it at STEP
pub fn load(store: &Store, sha: &str) -> Result<Option<Columns>> {
    let mut st = store.db.prepare("SELECT d.item, d.dur FROM dense d JOIN items i ON i.id = d.item WHERE i.sha256 = ?1 AND d.step = ?2 LIMIT 1")?;
    let mut found = st.query(params![sha, STEP])?;
    let Some(r) = found.next()? else { return Ok(None) };
    let (item, dur): (i64, f64) = (r.get(0)?, r.get(1)?);
    let mut cols = Vec::with_capacity(KEYS.len());
    for (key, _, _) in KEYS {
        cols.push(store.item_rows(item, key, None)?.v);
    }
    let mut it = cols.into_iter();
    let mut next = || it.next().unwrap_or_default();
    Ok(Some(Columns { media: sha.to_string(), dur, sig: next(), look: next(), clap: next(), yam: next(), level: next(), text: next() }))
}

/// The encoders the dense rows were read by: their pins, kept as JSON in the store's meta under 'dense'
fn read_by(db: &Connection) -> Result<Option<BTreeMap<String, String>>> {
    let v: Option<String> = db.query_row("SELECT value FROM meta WHERE key = 'dense'", [], |r| r.get(0)).optional()?;
    Ok(v.and_then(|v| serde_json::from_str(&v).ok()))
}

/// The dense rows held to the encoders `here` pins. When the ones that read them aren't these (an encoder replaced, or
/// a store from before the record), every file's dense rows go, said once, and each file is read again the next time
/// it's asked for, so no head is ever handed rows of other encoders. An encoder added since changes nothing.
pub fn renew(store: &mut Store, here: &BTreeMap<String, String>) -> Result<()> {
    if read_by(&store.db)?.as_ref() == Some(here) {
        return Ok(());
    }
    let tx = store.db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let was = read_by(&tx)?;
    if was.as_ref() == Some(here) {
        return Ok(());
    }
    let gone = if was.as_ref().is_some_and(|w| same_encoders(w, here)) {
        0
    } else {
        tx.execute("DELETE FROM rows WHERE model LIKE 'dense-%'", [])?;
        tx.execute("DELETE FROM dense", [])?
    };
    tx.execute("INSERT OR REPLACE INTO meta (key, value) VALUES ('dense', ?1)", [serde_json::to_string(here)?])?;
    tx.commit()?;
    if gone > 0 {
        eprintln!("the index: {gone} files were read whole by other encoders than this machine's; each is read again the next time it's asked for");
    }
    Ok(())
}

/// A file's columns: its rows in `store` when the dense pass has read its content with this machine's encoders, else
/// read whole now (the encoders load on this first need) and kept
pub fn columns(store: &mut Store, enc: &mut Encoders, file: &Path) -> Result<Columns> {
    let sha = media::sha256(file)?;
    renew(store, &enc.pins()?)?;
    if let Some(c) = load(store, &sha)? {
        return Ok(c);
    }
    let mut c = enc.read(file)?;
    c.media = sha;
    save(store, file, &c)?;
    Ok(c)
}

impl Encoders {
    /// A file's columns in the default index ($RAEA_INDEX_HOME, else ~/.raea/library/fast): columns()
    pub fn columns(&mut self, file: &Path) -> Result<Columns> {
        columns(&mut Store::open(&Store::default_dir())?, self, file)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::dim;

    fn rows(n: usize, width: usize, seed: f32) -> Vec<f32> {
        (0..n * width).map(|i| ((i as f32 * 0.37 + seed).sin() * 0.5).round() / 8.0).collect()
    }

    #[test]
    fn every_key_says_its_columns_width() {
        for (key, _, width) in KEYS {
            assert_eq!(dim(key).unwrap(), width, "{key}");
        }
    }

    /// IX15: a file's columns kept as rows come back the same by its content, a span of one model comes back with its
    /// moments, the same rows go out as JSON, and a second read of the file replaces the first
    #[test]
    fn a_files_rows_round_trip_by_its_content() {
        let dir = std::env::temp_dir().join(format!("raea-dense-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let mut store = Store::open(&dir.join("home")).unwrap();
        let file = dir.join("clip.mp4");
        std::fs::write(&file, b"not really a video").unwrap();
        let c = Columns { media: "abc".into(), dur: 3.0, sig: rows(12, SIG, 0.1), look: rows(12, LOOK, 0.2), clap: rows(2, CLAP, 0.3), yam: rows(6, YAM, 0.4), level: rows(30, 1, 0.5), text: vec![] };
        assert!(load(&store, "abc").unwrap().is_none());
        let item = save(&mut store, &file, &c).unwrap();
        assert!(store.sources().unwrap().is_empty(), "the files read whole aren't a source a person added");
        let back = load(&store, "abc").unwrap().expect("read before");
        assert_eq!((back.media.as_str(), back.dur, back.text.len()), ("abc", 3.0, 0));
        // values a quarter apart or finer survive f16 exactly
        assert_eq!((back.sig, back.look, back.clap, back.yam, back.level), (c.sig.clone(), c.look.clone(), c.clap.clone(), c.yam.clone(), c.level.clone()));
        // frames 4 to 7 are the span [1 s, 2 s) at 4 fps
        let span = store.rows("abc", KEYS[0].0, Some((1.0, 2.0))).unwrap();
        assert_eq!(span.t, vec![1.0, 1.25, 1.5, 1.75]);
        assert_eq!(span.v, c.sig[4 * SIG..8 * SIG].to_vec());
        let json = crate::export::rows_of(&store, "abc", KEYS[2].0, None).unwrap();
        assert_eq!(json["rows"].as_array().unwrap().len(), 2);
        assert_eq!(json["rows"][1]["t"], 1.0);
        assert_eq!(json["rows"][0]["vector"].as_str().unwrap(), crate::export::vector_b64(&c.clap[..CLAP]));
        // the file read again (a new STEP, or a read cut short): one item, its rows replaced, nothing left of the first
        let again = Columns { sig: rows(4, SIG, 0.9), ..c.clone() };
        assert_eq!(save(&mut store, &file, &again).unwrap(), item);
        assert_eq!(load(&store, "abc").unwrap().unwrap().sig, again.sig);
        assert!(store.rows("nothing", KEYS[0].0, None).unwrap().t.is_empty());
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Rows are pinned to the encoders that read them: a store from before the record and an encoder replaced have every
    /// file read again, an encoder added keeps them
    #[test]
    fn rows_of_other_encoders_are_read_again() {
        let dir = std::env::temp_dir().join(format!("raea-dense-pins-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let mut store = Store::open(&dir.join("home")).unwrap();
        let file = dir.join("still.png");
        std::fs::write(&file, b"not really a picture").unwrap();
        let c = Columns { media: "abc".into(), dur: 1.0, sig: rows(1, SIG, 0.1), look: rows(1, LOOK, 0.2), ..Columns::default() };
        let pins = |v: &[(&str, &str)]| v.iter().map(|(k, x)| (k.to_string(), x.to_string())).collect::<BTreeMap<_, _>>();
        save(&mut store, &file, &c).unwrap();
        renew(&mut store, &pins(&[("siglip", "a")])).unwrap();
        assert!(load(&store, "abc").unwrap().is_none(), "rows nobody pinned could be any encoder's");
        save(&mut store, &file, &c).unwrap();
        renew(&mut store, &pins(&[("siglip", "a"), ("gemma", "g")])).unwrap();
        assert_eq!(load(&store, "abc").unwrap().map(|c| c.sig), Some(c.sig.clone()), "an encoder added changes none of the rows");
        renew(&mut store, &pins(&[("siglip", "b"), ("gemma", "g")])).unwrap();
        assert!(load(&store, "abc").unwrap().is_none(), "a replaced encoder's rows are never handed out");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
