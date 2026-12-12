//! Where the index keeps what it found (docs/index.feature IX1, IX15): a SQLite list of sources and items, and one file
//! of f16 rows per model, appended as batches finish, so search reads the first pictures while the rest are going.
//! An item is keyed by where it lives (its source and locator: a path, a Photos asset, a Drive file id); the fast pass
//! never hashes a whole original, and an item gets its sha256 when the dense pass reads it whole, so its rows can be
//! asked for by content (rows). A row's number is its place in the model's file; a removed item's rows stay in the file
//! and are left out of search (compacted later). A model's key ends in its rows' width: `siglip2-p16-224@768`.

use anyhow::{Context, Result};
use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use std::fs::OpenOptions;
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};

/// The fast pass's model, and the name of its rows' file
pub const MODEL: &str = "siglip2-p16-224@768";

/// A model's row width, from its key's `@WIDTH`
pub fn dim(model: &str) -> Result<usize> {
    model.rsplit_once('@').and_then(|(_, d)| d.parse().ok()).filter(|d| *d > 0).ok_or_else(|| anyhow::anyhow!("a model key ends in @WIDTH, not {model:?}"))
}

/// Numbers as little-endian half floats, as the rows' files and a fingerprint's files keep them
pub fn f16s(v: &[f32]) -> Vec<u8> {
    v.iter().flat_map(|x| half::f16::from_f32(*x).to_le_bytes()).collect()
}

/// Little-endian half floats read back
pub fn f32s(b: &[u8]) -> Vec<f32> {
    b.as_chunks::<2>().0.iter().map(|p| f32::from(half::f16::from_le_bytes(*p))).collect()
}

/// One model's rows of an item, in order: each row's moment, and the rows' values back to back
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Vectors {
    pub t: Vec<f64>,
    pub v: Vec<f32>,
}

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS sources (id TEXT PRIMARY KEY, kind TEXT NOT NULL, root TEXT NOT NULL, label TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS items (id INTEGER PRIMARY KEY, source TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE, locator TEXT NOT NULL,
  kind TEXT NOT NULL, name TEXT NOT NULL, size INTEGER NOT NULL, mtime INTEGER NOT NULL, taken INTEGER, w INTEGER, h INTEGER, dur REAL,
  sha256 TEXT, state INTEGER NOT NULL DEFAULT 0, err TEXT, UNIQUE (source, locator));
CREATE INDEX IF NOT EXISTS items_state ON items (source, state);
CREATE INDEX IF NOT EXISTS items_sha ON items (sha256);
CREATE INDEX IF NOT EXISTS items_waiting ON items (source) WHERE state = 0;
CREATE TABLE IF NOT EXISTS rows (model TEXT NOT NULL, row INTEGER NOT NULL, item INTEGER NOT NULL, t REAL NOT NULL DEFAULT 0, PRIMARY KEY (model, row));
CREATE INDEX IF NOT EXISTS rows_item ON rows (item);
CREATE TABLE IF NOT EXISTS dense (item INTEGER PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE, step INTEGER NOT NULL, dur REAL NOT NULL);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);";

/// An item's state: listed, embedded (searchable), or failed with its reason
pub const LISTED: i64 = 0;
pub const DONE: i64 = 1;
pub const FAILED: i64 = 2;

pub struct Store {
    pub dir: PathBuf,
    pub db: Connection,
}

/// A model's rows' file name: its key with `@` as `-`
fn file_of(model: &str) -> String {
    model.replace('@', "-") + ".f16"
}

/// What a source holds, by state
#[derive(Debug, Default, Clone, serde::Serialize)]
pub struct Counts {
    pub found: u64,
    pub done: u64,
    pub failed: u64,
    /// the fast pass's rows
    pub rows: u64,
}

/// A source and what it holds
#[derive(Debug, Clone, serde::Serialize)]
pub struct Source {
    pub id: String,
    pub kind: String,
    pub root: String,
    pub label: String,
    pub found: u64,
    pub done: u64,
    pub failed: u64,
}

/// An item waiting for the fast pass
#[derive(Debug, Clone)]
pub struct Pending {
    pub id: i64,
    pub locator: String,
    pub kind: String,
}

impl Store {
    /// The index in `dir` ($RAEA_INDEX_HOME, else ~/.raea/library/fast), made if it isn't there
    pub fn open(dir: &Path) -> Result<Store> {
        std::fs::create_dir_all(dir.join("thumbs")).with_context(|| format!("making {}", dir.display()))?;
        let db = Connection::open(dir.join("index.db"))?;
        db.execute_batch("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 10000;")?;
        db.execute_batch(SCHEMA)?;
        let mut store = Store { dir: dir.to_path_buf(), db };
        store.renew()?;
        Ok(store)
    }

    /// When the fast pass's model isn't the one the store was last opened with (or the store is older than that record),
    /// an item of a person's sources counts as done only with rows under MODEL: every other goes back to waiting, so the
    /// pass that embeds new items (a start-up's or an add's) embeds it again, and search counts it as waiting until then.
    /// The older models' fast rows and their files go, and with the default index, the per-file cache it replaced.
    fn renew(&mut self) -> Result<()> {
        const HAD: &str = "SELECT value FROM meta WHERE key = 'fast'";
        if self.db.query_row(HAD, [], |r| r.get::<_, String>(0)).optional()?.as_deref() == Some(MODEL) {
            return Ok(());
        }
        let tx = self.db.transaction_with_behavior(TransactionBehavior::Immediate)?;
        // another opener renewed it while this one waited
        if tx.query_row(HAD, [], |r| r.get::<_, String>(0)).optional()?.as_deref() == Some(MODEL) {
            return Ok(());
        }
        let old: Vec<String> = {
            let mut q = tx.prepare("SELECT DISTINCT model FROM rows WHERE model != ?1 AND model NOT LIKE 'dense-%'")?;
            q.query_map([MODEL], |r| r.get(0))?.collect::<rusqlite::Result<_>>()?
        };
        let again = tx.execute(
            "UPDATE items SET state = 0, err = NULL WHERE state = 1 AND source NOT IN (SELECT id FROM sources WHERE kind = 'files')
             AND NOT EXISTS (SELECT 1 FROM rows r WHERE r.item = items.id AND r.model = ?1)",
            [MODEL],
        )?;
        tx.execute("DELETE FROM rows WHERE model != ?1 AND model NOT LIKE 'dense-%'", [MODEL])?;
        tx.execute("INSERT OR REPLACE INTO meta (key, value) VALUES ('fast', ?1)", [MODEL])?;
        tx.commit()?;
        let mut gone: Vec<PathBuf> = old.iter().map(|m| self.vectors(m)).collect();
        if self.dir == Store::default_dir() {
            gone.extend(raea_io_home::user_home().map(|h| h.join(".cache/raea-fingerprint")));
        }
        for p in gone {
            let r = if p.is_dir() { std::fs::remove_dir_all(&p) } else { std::fs::remove_file(&p) };
            match r {
                Err(e) if e.kind() != std::io::ErrorKind::NotFound => eprintln!("the index: {} is no longer read but couldn't be removed: {e}", p.display()),
                _ => {}
            }
        }
        if again > 0 {
            eprintln!("the index: {again} items have no rows under {MODEL}; they wait for the fast pass to embed them again");
        }
        Ok(())
    }

    /// $RAEA_INDEX_HOME, else ~/.raea/library/fast
    pub fn default_dir() -> PathBuf {
        raea_io_home::env_path("RAEA_INDEX_HOME", ".raea/library/fast")
    }

    pub fn vectors(&self, model: &str) -> PathBuf {
        self.dir.join(file_of(model))
    }

    pub fn thumb(&self, item: i64) -> PathBuf {
        self.dir.join("thumbs").join(format!("{}/{item}.jpg", item % 256))
    }

    /// A source by its kind and root; the same root again is the same source
    pub fn source(&self, kind: &str, root: &str, label: &str) -> Result<String> {
        if let Some(id) = self.db.query_row("SELECT id FROM sources WHERE kind = ?1 AND root = ?2", params![kind, root], |r| r.get(0)).optional()? {
            return Ok(id);
        }
        // never a removed source's id again
        let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
        let id = format!("ix{}-{stamp:x}", kind.chars().next().unwrap_or('s'));
        self.db.execute("INSERT INTO sources (id, kind, root, label, created) VALUES (?1, ?2, ?3, ?4, strftime('%s','now'))", params![id, kind, root, label])?;
        Ok(id)
    }

    /// Lists items in one transaction: new ones as LISTED, a changed one (size or mtime) back to LISTED with its old
    /// rows dropped; the rest kept. Returns how many were new and how many changed.
    pub fn list(&mut self, source: &str, items: &[crate::Found]) -> Result<(usize, usize)> {
        let tx = self.db.transaction()?;
        let (mut added, mut changed) = (0, 0);
        {
            let mut had = tx.prepare_cached("SELECT id, size, mtime FROM items WHERE source = ?1 AND locator = ?2")?;
            let mut add = tx.prepare_cached("INSERT INTO items (source, locator, kind, name, size, mtime, taken, w, h, dur) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)")?;
            let mut redo = tx.prepare_cached("UPDATE items SET size = ?2, mtime = ?3, sha256 = NULL, state = 0, err = NULL WHERE id = ?1")?;
            let mut drop = tx.prepare_cached("DELETE FROM rows WHERE item = ?1")?;
            let mut undense = tx.prepare_cached("DELETE FROM dense WHERE item = ?1")?;
            for f in items {
                match had.query_row(params![source, f.locator], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?, r.get::<_, i64>(2)?))).optional()? {
                    None => added += add.execute(params![source, f.locator, f.kind, f.name, f.size as i64, f.mtime, f.taken, f.w, f.h, f.dur])?,
                    Some((id, size, mtime)) if size != f.size as i64 || mtime != f.mtime => {
                        drop.execute([id])?;
                        undense.execute([id])?;
                        changed += redo.execute(params![id, f.size as i64, f.mtime])?;
                    }
                    Some(_) => {}
                }
            }
        }
        tx.commit()?;
        Ok((added, changed))
    }

    pub fn pending(&self, source: &str, limit: usize) -> Result<Vec<Pending>> {
        let mut q = self.db.prepare_cached("SELECT id, locator, kind FROM items WHERE source = ?1 AND state = 0 ORDER BY taken DESC, id LIMIT ?2")?;
        let rows = q.query_map(params![source, limit as i64], |r| Ok(Pending { id: r.get(0)?, locator: r.get(1)?, kind: r.get(2)? }))?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// One batch's vectors: appended to the model's file, each row tied to its item and moment, the items marked done
    /// with their sizes (the fast pass)
    pub fn append(&mut self, model: &str, batch: &[(i64, f64, Vec<f32>)], dims: &[(i64, u32, u32)]) -> Result<()> {
        let tx = self.db.transaction_with_behavior(TransactionBehavior::Immediate)?;
        put(&tx, &self.dir, model, batch)?;
        {
            let mut done = tx.prepare_cached("UPDATE items SET state = 1, w = COALESCE(w, ?2), h = COALESCE(h, ?3) WHERE id = ?1")?;
            for (item, w, h) in dims {
                done.execute(params![item, w, h])?;
            }
        }
        tx.commit()?;
        Ok(())
    }


    /// One model's rows of an item, in order, those whose moment is in [a, b) when a span is given
    pub fn item_rows(&self, item: i64, model: &str, span: Option<(f64, f64)>) -> Result<Vectors> {
        let (a, b) = span.unwrap_or((f64::MIN, f64::MAX));
        let mut q = self.db.prepare_cached("SELECT row, t FROM rows WHERE item = ?1 AND model = ?2 AND t >= ?3 AND t < ?4 ORDER BY row")?;
        let found: Vec<(i64, f64)> = q.query_map(params![item, model, a, b], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<rusqlite::Result<_>>()?;
        let (Some(first), Some(last)) = (found.first(), found.last()) else { return Ok(Vectors::default()) };
        // an item's rows sit together in the file: one read from its first to its last
        let row = dim(model)? * 2;
        let mut raw = vec![0u8; (last.0 - first.0 + 1) as usize * row];
        let mut f = std::fs::File::open(self.vectors(model))?;
        f.seek(SeekFrom::Start(first.0 as u64 * row as u64))?;
        f.read_exact(&mut raw)?;
        let v = found.iter().flat_map(|(r, _)| f32s(&raw[(r - first.0) as usize * row..(r - first.0 + 1) as usize * row])).collect();
        Ok(Vectors { t: found.iter().map(|(_, t)| *t).collect(), v })
    }

    /// One model's rows of the content with this sha256 (docs/index.feature IX15), in order, within [a, b) seconds when
    /// a span is given. Copies of one file in two places are one content: the first item with rows of the model answers.
    pub fn rows(&self, sha: &str, model: &str, span: Option<(f64, f64)>) -> Result<Vectors> {
        let item: Option<i64> = self
            .db
            .query_row("SELECT r.item FROM rows r JOIN items i ON i.id = r.item WHERE i.sha256 = ?1 AND r.model = ?2 LIMIT 1", params![sha, model], |r| r.get(0))
            .optional()?;
        match item {
            Some(item) => self.item_rows(item, model, span),
            None => Ok(Vectors::default()),
        }
    }

    /// Where the content with this sha256 is now: the path of an item that has it, still a file of the size it had
    /// when it was read (a fingerprint's waiting rows are read again from it, docs/fingerprint.feature FP8c)
    pub fn locate(&self, sha: &str) -> Result<Option<PathBuf>> {
        let mut q = self.db.prepare_cached("SELECT locator, size FROM items WHERE sha256 = ?1")?;
        let found: Vec<(String, i64)> = q.query_map([sha], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<rusqlite::Result<_>>()?;
        Ok(found.into_iter().map(|(l, n)| (PathBuf::from(l), n)).find(|(p, n)| std::fs::metadata(p).is_ok_and(|m| m.is_file() && m.len() as i64 == *n)).map(|(p, _)| p))
    }

    /// How many items wait for the fast pass, in one source or all: search leaves them out until they're embedded. Every
    /// search asks, so it reads the small items_waiting index (only the waiting items), never the whole list.
    pub fn waiting(&self, source: Option<&str>) -> Result<u64> {
        let n: i64 = self.db.query_row("SELECT COUNT(*) FROM items WHERE state = 0 AND (?1 IS NULL OR source = ?1)", [source], |r| r.get(0))?;
        Ok(n as u64)
    }

    pub fn fail(&self, item: i64, why: &str) -> Result<()> {
        self.db.execute("UPDATE items SET state = 2, err = ?2 WHERE id = ?1", params![item, why])?;
        Ok(())
    }

    /// Every source a person added, with what it holds, oldest first: the dense pass's own files (dense.rs) aren't one
    pub fn sources(&self) -> Result<Vec<Source>> {
        let mut q = self.db.prepare(
            "SELECT s.id, s.kind, s.root, s.label, COUNT(i.id), COALESCE(SUM(i.state = 1), 0), COALESCE(SUM(i.state = 2), 0)
             FROM sources s LEFT JOIN items i ON i.source = s.id WHERE s.kind != 'files' GROUP BY s.id ORDER BY s.created, s.id",
        )?;
        let rows = q.query_map([], |r| {
            Ok(Source { id: r.get(0)?, kind: r.get(1)?, root: r.get(2)?, label: r.get(3)?, found: r.get::<_, i64>(4)? as u64, done: r.get::<_, i64>(5)? as u64, failed: r.get::<_, i64>(6)? as u64 })
        })?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// A source by its id, or by its root (the folder someone added)
    pub fn find(&self, id_or_root: &str) -> Result<Option<String>> {
        Ok(self.db.query_row("SELECT id FROM sources WHERE id = ?1 OR root = ?1", [id_or_root], |r| r.get(0)).optional()?)
    }

    /// A source gone from the index: its items, their rows (left in the vectors' file, out of search) and thumbnails
    pub fn remove(&mut self, source: &str) -> Result<u64> {
        let ids: Vec<i64> = {
            let mut q = self.db.prepare("SELECT id FROM items WHERE source = ?1")?;
            q.query_map([source], |r| r.get(0))?.collect::<rusqlite::Result<_>>()?
        };
        let tx = self.db.transaction()?;
        tx.execute("DELETE FROM rows WHERE item IN (SELECT id FROM items WHERE source = ?1)", [source])?;
        tx.execute("DELETE FROM items WHERE source = ?1", [source])?;
        tx.execute("DELETE FROM sources WHERE id = ?1", [source])?;
        tx.commit()?;
        for id in &ids {
            let _ = std::fs::remove_file(self.thumb(*id));
        }
        Ok(ids.len() as u64)
    }

    pub fn counts(&self, source: Option<&str>) -> Result<Counts> {
        let (w, p) = match source {
            Some(s) => ("WHERE source = ?1", vec![s.to_string()]),
            None => ("", vec![]),
        };
        let q = format!("SELECT COUNT(*), SUM(state = 1), SUM(state = 2) FROM items {w}");
        let (found, done, failed): (i64, Option<i64>, Option<i64>) = self.db.query_row(&q, rusqlite::params_from_iter(p.iter()), |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?;
        let rows: i64 = self.db.query_row("SELECT COUNT(*) FROM rows WHERE model = ?1", [MODEL], |r| r.get(0))?;
        Ok(Counts { found: found as u64, done: done.unwrap_or(0) as u64, failed: failed.unwrap_or(0) as u64, rows: rows as u64 })
    }
}

/// Rows appended to a model's file in `dir` and listed in `tx`, which the caller began IMMEDIATE and commits: a second
/// writer, in this process or another, waits for it, so two never number their rows from the same end of the file. A
/// torn tail (a write cut short) is padded to a whole row first.
pub fn put(tx: &rusqlite::Transaction, dir: &Path, model: &str, rows: &[(i64, f64, Vec<f32>)]) -> Result<()> {
    let d = dim(model)?;
    let mut f = OpenOptions::new().create(true).append(true).open(dir.join(file_of(model)))?;
    let (len, row) = (f.metadata()?.len(), (d * 2) as u64);
    let start = len.div_ceil(row);
    let mut bytes = vec![0u8; (start * row - len) as usize];
    for (_, _, v) in rows {
        anyhow::ensure!(v.len() == d, "{model} rows are {d} wide, not {}", v.len());
        bytes.extend(f16s(v));
    }
    f.write_all(&bytes)?;
    f.sync_data()?;
    let mut list = tx.prepare_cached("INSERT OR REPLACE INTO rows (model, row, item, t) VALUES (?1, ?2, ?3, ?4)")?;
    for (i, (item, t, _)) in rows.iter().enumerate() {
        list.execute(params![model, start as i64 + i as i64, item, t])?;
    }
    Ok(())
}
