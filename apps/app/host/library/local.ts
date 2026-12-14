import { existsSync, mkdirSync, readFileSync } from "node:fs"
import { cloneFile } from "../clonefile.ts"
import os from "node:os"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { fuse, PER_FILE, tuned, type Ranking, type Row } from "./fuse.ts"
import { sha256 } from "./api.ts"
import { MODEL } from "./embed.ts"

// Libraries kept on this machine (raea-platform docs/libraries.feature, "Free keeps its libraries on the device"): the same rows
// raea-api keeps (0012), the vectors and thumbnails it would send to turbopuffer and storage, and the same search,
// fused by the same code (fuse.ts), all in ~/.raea/library. Free accounts and signed-out use get
// this; nothing leaves the machine. It answers the cloud client's calls (call/put/signedIn), so the service and the
// indexer don't care which index they're filling. Ids start loc_ (libraries) and lsrc_ (sources).

const HOME = () => process.env.RAEA_LIBRARY_HOME ?? path.join(os.homedir(), ".raea/library")
const SHA = /^[0-9a-f]{64}$/
const id = (p: string) => `${p}_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`
export const isLocal = (x: string | undefined | null) => !!x && (x.startsWith("loc_") || x.startsWith("lsrc_"))

const SCHEMA = `
CREATE TABLE IF NOT EXISTS libraries (id TEXT PRIMARY KEY, workspace TEXT NOT NULL, name TEXT NOT NULL, created_by TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS library_sources (id TEXT PRIMARY KEY, library_id TEXT NOT NULL REFERENCES libraries(id) ON DELETE CASCADE, kind TEXT NOT NULL,
  device_id TEXT, volume TEXT, root TEXT NOT NULL, connection_id TEXT, label TEXT NOT NULL, online INTEGER NOT NULL DEFAULT 1, scanned_at INTEGER, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS media (sha256 TEXT PRIMARY KEY, kind TEXT NOT NULL, size INTEGER NOT NULL, duration REAL, width INTEGER, height INTEGER, name TEXT NOT NULL,
  thumb TEXT, fragment TEXT, model TEXT, tags TEXT NOT NULL DEFAULT '[]', labels TEXT NOT NULL DEFAULT '[]', segments INTEGER NOT NULL DEFAULT 0, indexed_at INTEGER, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS media_locations (source_id TEXT NOT NULL REFERENCES library_sources(id) ON DELETE CASCADE, path TEXT NOT NULL, sha256 TEXT NOT NULL,
  size INTEGER NOT NULL, mtime INTEGER NOT NULL, seen_at INTEGER NOT NULL, PRIMARY KEY (source_id, path));
CREATE INDEX IF NOT EXISTS media_locations_sha ON media_locations (sha256);
CREATE TABLE IF NOT EXISTS segments (id TEXT PRIMARY KEY, seg TEXT NOT NULL, sha256 TEXT NOT NULL, modality TEXT NOT NULL, vector BLOB NOT NULL,
  t0 REAL NOT NULL, t1 REAL NOT NULL, thumb TEXT, text TEXT NOT NULL DEFAULT '', labels TEXT NOT NULL DEFAULT '[]');
CREATE INDEX IF NOT EXISTS segments_sha ON segments (sha256);`

type Rec = Record<string, unknown>
const fail = (status: number, message: string) => Object.assign(new Error(message), { status })

function f16(b64: string): Float32Array {
  const u = new Uint16Array(new Uint8Array(Buffer.from(b64, "base64")).buffer)
  const out = new Float32Array(u.length)
  for (let i = 0; i < u.length; i++) {
    const h = u[i], s = h >> 15 ? -1 : 1, e = (h >> 10) & 31, m = h & 1023
    out[i] = e === 0 ? s * 2 ** -14 * (m / 1024) : e === 31 ? NaN : s * 2 ** (e - 15) * (1 + m / 1024)
  }
  return out
}
const words = (s: unknown) => (Array.isArray(s) ? s.join(" ") : String(s ?? "")).toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []

/** BM25 (k1 1.2, b 0.75) of `query` over each doc, idf from the docs given */
function bm25(docs: string[][], query: string): number[] {
  const n = docs.filter((d) => d.length).length
  const avg = docs.reduce((s, d) => s + d.length, 0) / Math.max(1, n)
  const q = [...new Set(words(query))]
  const df = new Map(q.map((w) => [w, docs.filter((d) => d.includes(w)).length]))
  return docs.map((d) => q.reduce((s, w) => {
    const f = d.filter((x) => x === w).length
    if (!f) return s
    const idf = Math.log(1 + (n - df.get(w)! + 0.5) / (df.get(w)! + 0.5))
    return s + (idf * f * 2.2) / (f + 1.2 * (0.25 + (0.75 * d.length) / avg))
  }, 0))
}

export function localIndex() {
  let db: DatabaseSync | null = null
  const open = () => {
    if (db) return db
    mkdirSync(path.join(HOME(), "blobs"), { recursive: true })
    db = new DatabaseSync(path.join(HOME(), "local.db"))
    db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;")
    db.exec(SCHEMA)
    return db
  }
  const all = (sql: string, ...a: unknown[]) => open().prepare(sql).all(...(a as never[])) as Rec[]
  const one = (sql: string, ...a: unknown[]) => open().prepare(sql).get(...(a as never[])) as Rec | undefined
  const run = (sql: string, ...a: unknown[]) => open().prepare(sql).run(...(a as never[]))
  const blob = (k: string) => path.join(HOME(), "blobs", k)
  // the vectors, in memory while they're unchanged: every segment row with its file (rebuilt after a fragment)
  let rows: (Row & { vec: Float32Array; tags: string[]; kind?: unknown })[] | null = null

  const library = (lid: string) => one("SELECT * FROM libraries WHERE id = ?", lid) ?? (() => { throw fail(404, "no such library") })()
  const source = (sid: string) => one("SELECT * FROM library_sources WHERE id = ?", sid) ?? (() => { throw fail(404, "no such source") })()
  const shown = (s: Rec) => ({ ...s, online: !!s.online })

  function list(workspace: string | null) {
    const libs = workspace ? all("SELECT * FROM libraries WHERE workspace = ? ORDER BY name", workspace) : all("SELECT * FROM libraries ORDER BY name")
    return {
      libraries: libs.map((l) => ({
        ...l, where: "local",
        sources: all("SELECT * FROM library_sources WHERE library_id = ? ORDER BY created_at", l.id).map(shown),
        ...one(`SELECT COUNT(DISTINCT m.sha256) AS files, COUNT(DISTINCT CASE WHEN x.model = ? THEN m.sha256 END) AS indexed
                FROM media_locations m JOIN library_sources s ON s.id = m.source_id LEFT JOIN media x ON x.sha256 = m.sha256 WHERE s.library_id = ?`, MODEL, l.id),
      })),
    }
  }

  function files(s: Rec, b: { upsert?: Rec[]; remove?: string[]; online?: boolean }) {
    const now = Date.now()
    const up = b.upsert ?? []
    for (const f of up) {
      if (typeof f.path !== "string" || !SHA.test(String(f.sha256))) throw fail(400, `bad file ${JSON.stringify(f).slice(0, 200)}`)
      run("INSERT INTO media (sha256, kind, size, name, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (sha256) DO NOTHING", f.sha256, f.kind, Number(f.size) || 0, f.path.split("/").pop(), now)
      run(`INSERT INTO media_locations (source_id, path, sha256, size, mtime, seen_at) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT (source_id, path) DO UPDATE SET sha256 = excluded.sha256, size = excluded.size, mtime = excluded.mtime, seen_at = excluded.seen_at`,
        s.id, f.path, f.sha256, Number(f.size) || 0, Number(f.mtime) || 0, now)
    }
    for (const p of b.remove ?? []) run("DELETE FROM media_locations WHERE source_id = ? AND path = ?", s.id, p)
    run("UPDATE library_sources SET scanned_at = ?, online = ? WHERE id = ?", now, b.online === false ? 0 : 1, s.id)
    forgetOrphans()
    const need = [...new Set(up.map((f) => String(f.sha256)))].filter((h) => one("SELECT model FROM media WHERE sha256 = ?", h)?.model !== MODEL)
    return { index: need }
  }

  /** files no source holds any more leave the index */
  function forgetOrphans() {
    const gone = all("SELECT sha256 FROM media WHERE sha256 NOT IN (SELECT sha256 FROM media_locations)")
    for (const g of gone) {
      run("DELETE FROM segments WHERE sha256 = ?", g.sha256)
      run("DELETE FROM media WHERE sha256 = ?", g.sha256)
    }
    if (gone.length) rows = null
  }

  function listFiles(l: Rec, after: string) {
    const fs = all(`SELECT s.label || '/' || m.path AS path, s.id AS source, s.kind AS source_kind, s.online, m.sha256, x.kind, x.size, x.duration, x.width, x.height, x.thumb, x.tags, x.labels, x.model
      FROM media_locations m JOIN library_sources s ON s.id = m.source_id JOIN media x ON x.sha256 = m.sha256
      WHERE s.library_id = ? AND s.label || '/' || m.path > ? ORDER BY 1 LIMIT 200`, l.id, after)
    const out = fs.map((r) => ({ ...r, online: !!r.online, tags: JSON.parse(String(r.tags)), labels: JSON.parse(String(r.labels)), indexed: r.model === MODEL, thumb_url: r.thumb ? `/host/library/thumb?k=${r.thumb}` : null }))
    return { files: out, next: out.length === 200 ? String(fs[199].path) : null }
  }

  function fragment(key: string) {
    const f = JSON.parse(readFileSync(blob(key), "utf8"))
    if (f.model !== MODEL) throw fail(400, `this index is ${MODEL}`)
    if (!one("SELECT 1 AS x FROM media WHERE sha256 = ?", f.sha256)) throw fail(404, "the file must be in a library first")
    run("DELETE FROM segments WHERE sha256 = ?", f.sha256)
    for (const s of f.segments) {
      const seg = `${f.sha256.slice(0, 40)}:${s.i}`
      for (const m of ["v", "a", "t"] as const) {
        if (!s[m]) continue
        run("INSERT INTO segments (id, seg, sha256, modality, vector, t0, t1, thumb, text, labels) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
          `${seg}:${m}`, seg, f.sha256, m, new Uint8Array(f16(s[m]).buffer), Number(s.t0) || 0, Number(s.t1) || 0, s.thumb ?? f.thumb ?? null,
          // a sound row carries the segment's sound labels (search's sound mode), the words row every label
          m === "t" ? (s.text ?? "") : "", JSON.stringify(m === "t" ? (s.labels ?? []) : m === "a" ? (s.sound ?? []) : []))
      }
    }
    run("UPDATE media SET kind = ?, duration = ?, width = ?, height = ?, thumb = ?, fragment = ?, model = ?, labels = ?, segments = ?, indexed_at = ? WHERE sha256 = ?",
      f.kind, f.duration ?? null, f.width ?? null, f.height ?? null, f.thumb ?? null, key, f.model, JSON.stringify((f.labels ?? []).slice(0, 50)), f.segments.length, Date.now(), f.sha256)
    rows = null
    return { sha256: f.sha256, segments: f.segments.length }
  }

  function loaded() {
    if (rows) return rows
    const tags = new Map(all("SELECT sha256, tags, kind FROM media").map((m) => [m.sha256 as string, m]))
    rows = all("SELECT * FROM segments").map((r) => {
      const b = r.vector as Uint8Array
      return {
        seg: r.seg as string, sha256: r.sha256 as string, modality: r.modality as string, t0: r.t0 as number, t1: r.t1 as number,
        thumb: (r.thumb as string) ?? undefined, text: r.text as string, labels: JSON.parse(r.labels as string),
        vec: new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4), tags: JSON.parse(String(tags.get(r.sha256 as string)?.tags ?? "[]")),
        kind: tags.get(r.sha256 as string)?.kind,
      }
    })
    return rows
  }

  function search(b: Rec) {
    const libs = (Array.isArray(b.libraries) && b.libraries.length ? (b.libraries as string[]) : all("SELECT id FROM libraries WHERE workspace = ?", b.workspace).map((l) => l.id as string)).filter(isLocal)
    if (!libs.length) return { hits: [] }
    const limit = Math.min(200, Math.max(1, Number(b.limit) || 40))
    const inLibs = all(`SELECT m.sha256, m.path FROM media_locations m JOIN library_sources s ON s.id = m.source_id WHERE s.library_id IN (${libs.map(() => "?").join(",")})`, ...libs)
    // path globs as turbopuffer's: ** any depth, * within a folder
    const glob = typeof b.path === "string" && b.path ? new RegExp(`^${b.path.split("**").map((p) => p.split("*").map((x) => x.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("[^/]*")).join(".*")}$`) : null
    const scope = new Set(inLibs.filter((m) => !glob || glob.test(String(m.path))).map((m) => m.sha256 as string))
    const kinds = Array.isArray(b.kind) ? b.kind : typeof b.kind === "string" ? [b.kind] : []
    const want = Array.isArray(b.tags) ? (b.tags as string[]) : []
    // sound mode: a described sound ranks only the sound rows, by vector and by their sound labels (raea-api search.ts)
    const sound = b.sound === true
    const pool = loaded().filter((r) => scope.has(r.sha256) && (!sound || r.modality === "a") && (!kinds.length || kinds.includes(String(r.kind))) && (!want.length || want.some((t) => r.tags.includes(t))))
    const { W, margin } = tuned(b.tune)
    const n = Math.min(500, limit * 4)
    const rankings: Ranking[] = []
    if (typeof b.vector === "string") {
      const q = f16(b.vector)
      for (const [m, why] of sound ? ([["a", "sound"]] as const) : ([["v", "picture"], ["a", "sound"], ["t", "words"]] as const)) {
        const scored = pool.filter((r) => r.modality === m).map((r) => {
          let d = 0
          for (let i = 0; i < q.length; i++) d += q[i] * r.vec[i]
          return { ...r, $dist: 1 - d }
        }).sort((x, y) => x.$dist - y.$dist)
        const per = new Map<string, number>()
        const kept = scored.filter((r) => { const c = per.get(r.sha256) ?? 0; per.set(r.sha256, c + 1); return c < PER_FILE * 2 }).slice(0, n)
        rankings.push({ rows: kept, weight: W[m], why })
      }
    }
    const said = typeof b.words === "string" ? b.words.trim() : ""
    if (said) {
      const t = bm25(pool.map((r) => words(r.text)), said), l = bm25(pool.map((r) => words(r.labels)), said), g = bm25(pool.map((r) => words(r.tags)), said)
      const scored = pool.map((r, i) => ({ r, s: (sound ? 0 : t[i]) + l[i] + 2 * g[i] })).filter((x) => x.s > 0).sort((x, y) => y.s - x.s).slice(0, n).map((x) => x.r)
      rankings.push({ rows: scored, weight: W.bm25, why: sound ? "sound labels" : "text" })
    }
    const picked = fuse(rankings, limit, margin)
    const hits = picked.map((e) => {
      const m = one("SELECT sha256, kind, name, duration, width, height, tags, labels FROM media WHERE sha256 = ?", e.hit.sha256)
      const locations = all(`SELECT s.id AS source, s.kind, s.label, s.root, s.volume, s.device_id, s.online, s.library_id, m.path FROM media_locations m JOIN library_sources s ON s.id = m.source_id WHERE m.sha256 = ?`, e.hit.sha256)
        .filter((x) => libs.includes(x.library_id as string)).map((x) => ({ ...x, online: !!x.online, here: true }))
      return {
        seg: e.hit.seg, sha256: e.hit.sha256, t0: e.hit.t0 ?? 0, t1: e.hit.t1 ?? 0, score: Math.round(e.score * 1e5) / 1e5, matched: [...new Set(e.why)],
        text: e.text ?? "", labels: e.labels ?? [], thumb_url: e.hit.thumb ? `/host/library/thumb?k=${e.hit.thumb}` : null, where: "local",
        file: m ? { ...m, tags: JSON.parse(String(m.tags)), labels: JSON.parse(String(m.labels)), locations } : null,
      }
    })
    return { hits }
  }

  async function call<T>(method: string, p: string, body?: unknown): Promise<T> {
    const b = (body ?? {}) as Rec
    const url = new URL(p, "http://local")
    const at = url.pathname
    const now = Date.now()
    let x: RegExpExecArray | null
    const out = ((): unknown => {
      if (at === "/v1/libraries" && method === "GET") return list(url.searchParams.get("workspace"))
      if (at === "/v1/libraries" && method === "POST") {
        if (typeof b.workspace !== "string" || typeof b.name !== "string" || !b.name.trim()) throw fail(400, "workspace and name are needed")
        const l = { id: id("loc"), workspace: b.workspace, name: b.name.trim().slice(0, 120), created_by: typeof b.by === "string" ? b.by : "local" }
        run("INSERT INTO libraries (id, workspace, name, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)", l.id, l.workspace, l.name, l.created_by, now, now)
        return { ...l, where: "local", sources: [], files: 0, indexed: 0 }
      }
      if (at === "/v1/libraries/fragments" && method === "POST") return fragment(String(b.fragment))
      if (at === "/v1/libraries/search" && method === "POST") return search(b)
      if ((x = /^\/v1\/libraries\/media\/([0-9a-f]{64})\/tags$/.exec(at))) {
        const tags = [...new Set(((b.tags as string[]) ?? []).map((t) => t.trim()).filter(Boolean))].slice(0, 50)
        if (!run("UPDATE media SET tags = ? WHERE sha256 = ?", JSON.stringify(tags), x[1]).changes) throw fail(404, "no such file")
        rows = null
        return { tags }
      }
      if ((x = /^\/v1\/libraries\/sources\/([\w-]+)(\/files)?$/.exec(at))) {
        const s = source(x[1])
        if (x[2] && method === "POST") return files(s, b)
        if (!x[2] && method === "DELETE") {
          run("DELETE FROM library_sources WHERE id = ?", s.id)
          forgetOrphans()
          return { ok: true }
        }
      }
      if ((x = /^\/v1\/libraries\/([\w-]+)(\/sources|\/files)?$/.exec(at))) {
        const l = library(x[1])
        if (x[2] === "/sources" && method === "POST") {
          const s = { id: id("lsrc"), library_id: l.id, kind: String(b.kind), device_id: "local", volume: b.kind === "volume" ? String(b.volume) : null, root: String(b.root ?? ""), label: String(b.label || b.root || b.kind) }
          if (s.kind !== "folder" && s.kind !== "volume") throw fail(400, "a library on this machine holds folders and drives; cloud and Drive sources need a cloud library")
          run("INSERT INTO library_sources (id, library_id, kind, device_id, volume, root, label, online, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)", s.id, s.library_id, s.kind, s.device_id, s.volume, s.root, s.label, now)
          return { ...s, online: true }
        }
        if (x[2] === "/files" && method === "GET") return listFiles(l, url.searchParams.get("after") ?? "")
        if (!x[2] && method === "PATCH") {
          run("UPDATE libraries SET name = ?, updated_at = ? WHERE id = ?", String(b.name ?? "").trim().slice(0, 120) || l.name, now, l.id)
          return library(String(l.id))
        }
        if (!x[2] && method === "DELETE") {
          run("DELETE FROM libraries WHERE id = ?", l.id)
          forgetOrphans()
          return { ok: true }
        }
      }
      throw fail(404, `${method} ${at} isn't kept on this machine`)
    })()
    return out as T
  }

  /** A file into the local blob store (posters, fragments); its sha256, as storage would answer. */
  async function put(file: string): Promise<string> {
    const h = await sha256(file)
    if (!existsSync(blob(h))) {
      open()
      cloneFile(file, blob(h))
    }
    return h
  }

  return {
    call, put, signedIn: async () => true,
    /** the bytes of a kept blob (a poster), for /host/library/thumb */
    blobPath: (k: string) => (SHA.test(k) && existsSync(blob(k)) ? blob(k) : null),
    close: () => db?.close(),
  }
}
export type LocalIndex = ReturnType<typeof localIndex>
