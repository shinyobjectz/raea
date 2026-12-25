// A GPU job's media by hash, on the agent VM's side. When the project is a raea repo (its
// .lfsconfig points at raea's LFS) and this agent VM is signed in (RAEA_AGENT_KEY, an agent key with the repos scope, or
// RAEA_TOKEN), its media doesn't go to the farm in the tar:
//   inputs   each LFS file whose copy here is its committed one (or still a pointer) goes by its object id, with a
//            download URL raea's LFS signs for it; the farm fetches it from R2 itself (farm_media.py). A media file
//            changed here and not pushed goes in the tar as before.
//   outputs  the job's media stays on the farm; raea's LFS signs an upload URL for each, the farm PUTs it to R2, the
//            upload is verified (so it counts in the account's storage), and here it becomes a pointer file, so its
//            bytes never pass through this agent VM. `git lfs pull PATH` brings one here when something wants it.

import { createHash } from "node:crypto"
import { spawnSync } from "node:child_process"
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { Readable } from "node:stream"
import type { Media } from "../src/index.ts"

const LFS = "application/vnd.git-lfs+json"
const POINTER = "version https://git-lfs.github.com/spec/v1"

interface Action {
  href: string
  header?: Record<string, string>
}
interface BatchObject {
  oid: string
  size: number
  actions?: { download?: Action; upload?: Action; verify?: Action }
  error?: { code: number; message: string }
}

export interface Lfs {
  url: string
  token: string
}

/** The project's raea LFS and this agent VM's sign-in, or why its media goes in the tar. */
export function lfsOf(root: string): Lfs | string {
  if (process.env.RAEA_CLOUD_GPU_MEDIA === "0") return "RAEA_CLOUD_GPU_MEDIA=0"
  const token = process.env.RAEA_AGENT_KEY ?? process.env.RAEA_TOKEN
  if (!token) return "no raea sign-in here (RAEA_AGENT_KEY)"
  const cfg = path.join(root, ".lfsconfig")
  if (!existsSync(cfg)) return "the project has no .lfsconfig"
  const url = spawnSync("git", ["config", "-f", cfg, "--get", "lfs.url"], { encoding: "utf8" }).stdout.trim()
  if (!url) return "the project's .lfsconfig names no LFS"
  if (spawnSync("git", ["lfs", "version"]).status !== 0) return "git-lfs isn't here"
  return { url, token }
}

async function batch(lfs: Lfs, operation: "download" | "upload", objects: { oid: string; size: number }[]): Promise<BatchObject[]> {
  if (!objects.length) return []
  const r = await fetch(`${lfs.url}/objects/batch`, {
    method: "POST",
    headers: { authorization: `Bearer ${lfs.token}`, accept: LFS, "content-type": LFS },
    body: JSON.stringify({ operation, transfers: ["basic"], objects }),
  })
  if (!r.ok) throw new Error(`raea's LFS answered ${r.status} for a ${operation}: ${(await r.text()).slice(0, 200)}`)
  return ((await r.json()) as { objects: BatchObject[] }).objects
}

function sha256(file: string): Promise<string> {
  return new Promise((ok, fail) => {
    const h = createHash("sha256")
    createReadStream(file).on("data", (b) => h.update(b)).on("end", () => ok(h.digest("hex"))).on("error", fail)
  })
}

const isPointer = (file: string) => {
  try {
    return readFileSync(file).subarray(0, POINTER.length).toString() === POINTER
  } catch {
    return false
  }
}

/** what a render never sends to the farm (RAEA_CLOUD_GPU_EXCLUDE sends another list): kits/ (raea-game-kit) is a link
 *  into the agent VM's shared cache, hundreds of MB, that the farm can't follow (11-21: the dangling link hung farm jobs); the
 *  stills a look draws (the render tool's look before the farm in .raea-precheck/, the agent's in review/stills/) are
 *  for the agent alone. 12-08, round 90: client D's .raea-precheck held 237 MB of PNGs, more than its footage, and every
 *  render sent them; six cuts' uploads at once timed out at the farm (408) and the whole render failed */
export const FARM_EXCLUDES = "./.git ./out/* ./.raea-cloud-out ./.raea-cloud-out-* ./kits ./.raea-cloud/proxies ./.raea-precheck ./review/stills"

/** tar --exclude patterns (./out/*, ./.git) as a test of a path in the project, the way tar applies them: its
 *  wildcards cross /, and a folder left out takes its files with it */
export function excluded(patterns: string[]): (p: string) => boolean {
  const res = patterns.map((e) => new RegExp("^" + e.replace(/^\.\//, "").replace(/[.+^${}()|\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".") + "$"))
  return (p) => {
    const parts = p.split("/")
    for (let i = 1; i <= parts.length; i++) if (res.some((r) => r.test(parts.slice(0, i).join("/")))) return true
    return false
  }
}

/** The project's media that can go by hash, each with its signed download URL: all but what `skip` leaves out (the
 *  tar's excludes, so an old render in out/ isn't fetched for a new one). */
export async function inputs(root: string, lfs: Lfs, skip: (p: string) => boolean = () => false): Promise<Media[]> {
  const ls = spawnSync("git", ["-C", root, "lfs", "ls-files", "--json"], { encoding: "utf8", maxBuffer: 64 << 20 })
  if (ls.status !== 0) return []
  const files = ((JSON.parse(ls.stdout || "{}") as { files?: { name: string; oid: string; size: number }[] }).files ?? [])
  const same: { path: string; oid: string; size: number }[] = []
  for (const f of files) {
    if (skip(f.name)) continue
    const p = path.join(root, f.name)
    if (!existsSync(p)) continue
    if (isPointer(p) || (await sha256(p)) === f.oid) same.push({ path: f.name, oid: f.oid, size: f.size })
  }
  const got = new Map((await batch(lfs, "download", same.map(({ oid, size }) => ({ oid, size })))).map((o) => [o.oid, o]))
  return same.flatMap((f) => {
    const d = got.get(f.oid)?.actions?.download
    return d ? [{ ...f, href: d.href, header: d.header ?? {} }] : []
  })
}

/** The job's media outputs with where in R2 each goes; `done` then verifies them and writes their pointers here. */
export async function outputs(root: string, lfs: Lfs, made: Media[]): Promise<{ send: Media[]; done: () => Promise<number> }> {
  const asked = new Map((await batch(lfs, "upload", made.map(({ oid, size }) => ({ oid, size })))).map((o) => [o.oid, o]))
  const send = made.map((m) => {
    const up = asked.get(m.oid)?.actions?.upload
    return up ? { ...m, href: up.href, header: up.header ?? {} } : m
  })
  const done = async () => {
    let bytes = 0
    for (const m of made) {
      const v = asked.get(m.oid)?.actions?.verify
      if (v) {
        const r = await fetch(v.href, { method: "POST", headers: { ...v.header, accept: LFS, "content-type": LFS }, body: JSON.stringify({ oid: m.oid, size: m.size }) })
        if (!r.ok) throw new Error(`raea's LFS didn't verify ${m.path}: ${r.status}`)
      }
      const p = path.join(root, m.path)
      mkdirSync(path.dirname(p), { recursive: true })
      writeFileSync(p, `${POINTER}\noid sha256:${m.oid}\nsize ${m.size}\n`)
      const attr = spawnSync("git", ["-C", root, "check-attr", "filter", "--", m.path], { encoding: "utf8" }).stdout
      if (!/: lfs$/m.test(attr)) spawnSync("git", ["-C", root, "lfs", "track", "--filename", m.path])
      bytes += m.size
    }
    // its objects are in R2, not in this clone's LFS store: a push sends the pointers and git-lfs leaves the rest
    if (made.length) spawnSync("git", ["-C", root, "config", "lfs.allowincompletepush", "true"])
    return bytes
  }
  return { send, done }
}

// what goes by hash when the project isn't in raea's LFS (farmInputs): media by type, and anything large, as the farm's
// farm_media.py MEDIA and LARGE sort it; a file under SMALL stays in the tar, where it costs less than a lookup
const MEDIA = new Set(
  "mp4 mov m4v webm mkv avi mxf mp3 wav aiff aif flac m4a ogg opus caf png jpg jpeg heic heif webp gif tif tiff exr hdr psd blend glb gltf fbx obj usd usdz abc ply splat spz ktx2 ttf otf woff woff2 zip tar gz zst safetensors onnx bin npz npy pdf".split(" "),
)
const LARGE = 4 << 20
const SMALL = 256 << 10

/** the farm's cache of media (farm.py POST /v1/blobs/have, PUT /v1/blobs/OID), over its own token */
export interface FarmBlobs {
  /** which of these it holds, and whether it fetches an original of unknown size by its link; null when this farm has
   *  no cache (an older one): the media goes in the tar */
  have(objects: { oid: string; size: number }[]): Promise<{ held: Set<string>; links: boolean } | null>
  put(file: string, oid: string, size: number): Promise<void>
}

/** a workspace's own server is reached through a proxy that takes 100 MB a request: a larger file goes in parts */
const PART = 64 << 20

export function farmBlobs(url: string, token: string, part = PART): FarmBlobs {
  const auth = { authorization: `Bearer ${token}` }
  let parts = false
  return {
    async have(objects) {
      const r = await fetch(`${url}/v1/blobs/have`, { method: "POST", headers: { ...auth, "content-type": "application/json" }, body: JSON.stringify({ objects }) })
      if (r.status === 404) return null
      if (!r.ok) throw new Error(`the farm's media cache answered ${r.status}: ${(await r.text()).slice(0, 200)}`)
      const j = (await r.json()) as { have: string[]; links?: number; parts?: number }
      parts = j.parts === 1
      return { held: new Set(j.have), links: j.links === 1 }
    },
    async put(file, oid, size) {
      // streamed from the disk: a file is never held in memory (a project's interviews are gigabytes)
      const most = parts ? part : Math.max(size, 1)
      for (let at = 0; at === 0 || at < size; at += most) {
        const end = Math.min(size, at + most)
        const body = Readable.toWeb(createReadStream(file, { start: at, end: Math.max(at, end - 1) })) as unknown as ReadableStream
        const r = await fetch(`${url}/v1/blobs/${oid}?size=${size}${size > most ? `&at=${at}` : ""}`, { method: "PUT", headers: { ...auth, "content-type": "application/octet-stream", "content-length": String(end - at) }, body, duplex: "half" } as RequestInit)
        if (!r.ok) throw new Error(`the farm didn't keep ${path.basename(file)}: ${r.status} ${(await r.text()).slice(0, 200)}`)
      }
    },
  }
}

/** each file's hash, kept by the file itself (its device and inode) with its size and time, so a project's footage is
 *  hashed once, not on every render, nor again in a new thread's folder that links the same files (11-25: The agency's
 *  restart hard-linked its 1.9 GB of interviews into a new folder, and they were hashed again) */
function hashes(file: string) {
  let known: Record<string, { size: number; mtime: number; oid: string }> = {}
  try {
    known = JSON.parse(readFileSync(file, "utf8"))
  } catch {}
  let changed = false
  return {
    async of(p: string, id: string, size: number, mtime: number): Promise<string> {
      const k = known[id]
      if (k && k.size === size && k.mtime === mtime) return k.oid
      const oid = await sha256(p)
      known[id] = { size, mtime, oid }
      changed = true
      return oid
    },
    save() {
      if (!changed) return
      mkdirSync(path.dirname(file), { recursive: true })
      const tmp = `${file}.${process.pid}`
      writeFileSync(tmp, JSON.stringify(known))
      renameSync(tmp, file)
    },
  }
}

/** A project's media when it isn't in raea's LFS (11-25): each media or large file by its hash, sent once into the
 *  farm's cache and named in the job's manifest with no href, so a render's tar holds the code and not the footage
 *  (the agency's 1.9 GB of interviews went in every render's tar, even one frame's). null when the farm has no cache.
 *  `skip`: the tar's excludes. Links are left to the tar, as before. */
export async function farmInputs(root: string, farm: FarmBlobs, skip: (p: string) => boolean = () => false, said: (s: string) => void = () => {}, store = path.join(os.homedir(), ".cache", "raea-offload", "hashes.json"), instead: Map<string, string> = new Map()): Promise<{ media: Media[]; sent: number; links: boolean } | null> {
  const found: { path: string; abs: string; id: string; size: number; mtime: number }[] = []
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, e.name)
      const rel = path.relative(root, abs).split(path.sep).join("/")
      if (skip(rel)) continue
      if (e.isDirectory()) walk(abs)
      else if (e.isFile()) {
        // `instead`: a light copy whose original is here goes as that file, under the light copy's path (originals.ts)
        const file = instead.get(rel) ?? abs
        const st = statSync(file)
        const ext = e.name.includes(".") ? e.name.split(".").pop()!.toLowerCase() : ""
        if (st.size >= LARGE || (st.size >= SMALL && MEDIA.has(ext))) found.push({ path: rel, abs: file, id: `${st.dev}:${st.ino}`, size: st.size, mtime: st.mtimeMs })
      }
    }
  }
  walk(root)
  if (!found.length) {
    const can = await farm.have([])
    return can ? { media: [], sent: 0, links: can.links } : null
  }
  const h = hashes(store)
  const media: (Media & { abs: string })[] = []
  for (const f of found) media.push({ path: f.path, oid: await h.of(f.abs, f.id, f.size, f.mtime), size: f.size, abs: f.abs })
  h.save()
  const asked = Date.now()
  const can = await farm.have(media.map(({ oid, size }) => ({ oid, size })))
  if (!can) return null
  const have = can.held
  let sent = 0
  const todo = media.filter((m, i) => !have.has(m.oid) && media.findIndex((x) => x.oid === m.oid) === i)
  if (todo.length) said(`sending ${todo.length} media files (${(todo.reduce((n, m) => n + m.size, 0) / 1e6).toFixed(1)} MB) to the farm's cache, once`)
  // four at a time: one by one, 50 takes took minutes on an agent VM whose uplink sits mostly idle; each by one render of
  // this machine's at a time (sendOnce)
  const claims = path.join(path.dirname(store), "sending")
  let next = 0
  const one = async () => {
    for (let i = next++; i < todo.length; i = next++) {
      const m = todo[i]
      if (await sendOnce(claims, m.oid, asked, () => farm.put(m.abs, m.oid, m.size))) sent += m.size
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, todo.length) }, one))
  return { media: media.map(({ abs: _, ...m }) => m), sent, links: can.links }
}

/** A hash sent to the farm by one render of this machine's at a time, true when this one sent it. A batch's renders
 *  are processes of their own, and each asked the farm what it holds before any had sent anything: 12-08, round 77,
 *  client D's five cuts each sent the same 62 files (138 MB), 690 MB at once up one agent VM's link, 43 s before each job left,
 *  and their files came back 40 s late. The first to claim a hash (a folder made in `dir`: atomic) sends it and marks it
 *  sent; the others wait for the claim to go, and skip it when it was sent after they asked the farm (`asked`). A claim
 *  whose sender has died is taken over, and past `waitMs` a render sends it itself. */
async function sendOnce(dir: string, oid: string, asked: number, put: () => Promise<void>, waitMs = 15 * 60_000): Promise<boolean> {
  const claim = path.join(dir, `${oid}.sending`)
  const done = path.join(dir, `${oid}.sent`)
  const t0 = Date.now()
  mkdirSync(dir, { recursive: true })
  const sentSince = () => {
    try {
      return statSync(done).mtimeMs >= asked
    } catch {
      return false
    }
  }
  for (;;) {
    if (sentSince()) return false
    try {
      mkdirSync(claim)
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e
      if (Date.now() - t0 < waitMs && !claimDead(claim)) {
        await new Promise((r) => setTimeout(r, 250))
        continue
      }
      rmSync(claim, { recursive: true, force: true })
      continue
    }
    try {
      writeFileSync(path.join(claim, "pid"), String(process.pid))
      await put()
      writeFileSync(done, "")
      return true
    } finally {
      rmSync(claim, { recursive: true, force: true })
    }
  }
}

/** a claim whose sender is gone: its process isn't running, or it never wrote its pid (it died making the claim) */
function claimDead(claim: string): boolean {
  let pid = 0
  try {
    pid = Number(readFileSync(path.join(claim, "pid"), "utf8"))
  } catch {}
  if (!pid) {
    try {
      return Date.now() - statSync(claim).mtimeMs > 30_000
    } catch {
      return false
    }
  }
  try {
    process.kill(pid, 0)
    return false
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "ESRCH"
  }
}

/** the project's video and audio that no source file names, which a render doesn't need: neither sent to the farm nor
 *  packed. 12-03: footage/originals/ (the full-size takes, several GB) went to the farm on the first render of every
 *  The agency run, a still included, and the render ran past its 5 minutes. A file is named by its path, its file name,
 *  or its stem with its folder's name ("originals/" + `${id}.mov`). When no source names any, all of it is used, as
 *  before; RAEA_CLOUD_GPU_ALL_MEDIA=1 sends it all regardless */
export function unusedMedia(root: string, skip: (p: string) => boolean = () => false): string[] {
  if (process.env.RAEA_CLOUD_GPU_ALL_MEDIA === "1") return []
  const AV = new Set(["mp4", "mov", "m4v", "webm", "mkv", "mxf", "avi", "wav", "mp3", "m4a", "aac", "flac", "ogg"])
  const SRC = new Set(["tsx", "ts", "jsx", "js", "mjs", "json", "css"])
  // folders of what's made for the agent or by a render, not what a composition reads from (footage/index.json lists
  // every take)
  const NOT_SOURCE = new Set(["footage", "brief_docs", "review", "out", "node_modules", "previews"])
  const av: string[] = []
  let text = "", takes = ""
  const walk = (dir: string, source: boolean) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, e.name)
      const rel = path.relative(root, abs).split(path.sep).join("/")
      if (skip(rel) || e.name === ".git" || e.name.startsWith(".raea-cloud")) continue
      const ext = e.name.includes(".") ? e.name.split(".").pop()!.toLowerCase() : ""
      if (e.isDirectory()) walk(abs, source && !(dir === root && NOT_SOURCE.has(e.name)))
      else if (e.isFile() && AV.has(ext)) av.push(rel)
      else if (e.isFile() && rel === "footage/takes.ts") takes = abs
      else if (e.isFile() && source && SRC.has(ext) && statSync(abs).size < 2 << 20) text += readFileSync(abs, "utf8") + "\n"
    }
  }
  walk(root, true)
  // take(id, ...) can choose at run time. Its imported module names the possible sources, even if
  // the only literal media in the edit is a soundtrack. Leave indexes and unrelated footage out.
  if (takes && /["'](?:\.\.?\/)*footage\/takes(?:\.ts)?["']/.test(text)) text += readFileSync(takes, "utf8") + "\n"
  // the source's string pieces: a name built from them (12-06, client B: `A2 + "Broll3"` with A2 "ClientB_Angle2_")
  // names no file whole, so its b-roll stayed here and the farm's render of it failed, twice
  // Every string matched, whatever its length: one shorter than two (`{"t": "a"}`, a word in a cut's data) once went
  // unmatched, so its closing quote opened the next string and every piece after it on the line was the text between
  // strings (12-08, round 92: client B's cutdata.ts named its takes after a word list, the farm was sent one of
  // eleven, and its render failed on footage/ClientB_Angle1_Interview4_Hostline3.mp4)
  const pieces = new Set<string>()
  // one-character strings end a name only, never start one (a proof run: `H("5")` made "..._Hostline" + "5", the
  // piece "5" was dropped as too short, and the farm refused the take twice as not in the project)
  const ends = new Set<string>()
  for (const m of text.matchAll(/(["'`])((?:(?!\1)[^\\\n]|\\.)*)\1/g)) for (const p of m[2].split(/\$\{[^}]*\}/)) if (p.length >= 2) pieces.add(p); else if (/^[A-Za-z0-9]$/.test(p)) ends.add(p)
  const built = (stem: string, depth = 0): boolean =>
    pieces.has(stem) || (depth > 0 && ends.has(stem)) || (depth < 2 && [...pieces].some((p) => p.length < stem.length && stem.startsWith(p) && built(stem.slice(p.length), depth + 1)))
  const named = (rel: string) => {
    const name = rel.split("/").pop()!
    const stem = name.replace(/\.[^.]+$/, "")
    const folder = rel.includes("/") ? rel.split("/").slice(-2, -1)[0] + "/" : ""
    // or the path built whole (12-07, client B: `footage/ClientB_${n}.mp4` with n "Angle1_Broll2": its pieces
    // make the path, never the stem, so both b-roll files stayed here and the agent cut them from the edit)
    const bare = rel.replace(/\.[^.]+$/, "")
    return text.includes(rel) || text.includes(name) || ((!folder || text.includes(folder)) && stem.length >= 3 && (text.includes(stem) || built(stem) || built(bare) || built(rel)))
  }
  const used = av.filter(named)
  // footage/originals/ (the full-size takes, gigabytes) goes only when a source names it, even when none names anything
  // (12-05 review): an original by its file goes in its light copy's place (originals.ts), not as itself
  return used.length ? av.filter((f) => !used.includes(f)) : av.filter((f) => f.startsWith("footage/originals/"))
}

/** tar's exclude-from lines for paths that go by hash: each matched as written (glob characters escaped) */
export const excludes = (media: Media[]) => media.map((m) => "./" + m.path.replace(/[\\*?[\]]/g, (c) => "\\" + c)).join("\n") + "\n"

/** A farm render's manifest with its sound clips named as this machine has them (12-03). Media that went by hash is a
 *  link on the farm to its cache, so the farm's manifest names each take by the cache's file (.../blobs/OID): raea goal
 *  check's sound pack found none of them here and checked no edit point of any farm render, so words cut off at a
 *  clip's end passed every check (the agency's client E: "really goo-", "ever sin-"). Each such source becomes the path
 *  the take has in the project; anything else is left as it is. The count of clips renamed. */
export function localSources(manifest: { sounds?: { clips?: { src: string }[] } }, media: Pick<Media, "path" | "oid">[], root: string): number {
  const byOid = new Map(media.map((m) => [m.oid, m.path]))
  let n = 0
  for (const c of manifest.sounds?.clips ?? []) {
    // the farm's blob (blobs/OID) or the same under its own name (blobs/named/OID/NAME)
    const oid = /(?:^|\/)(?:blobs\/)?(?:named\/)?([0-9a-f]{64})(?:\/[^/]+)?$/.exec(c.src)?.[1]
    const p = oid ? byOid.get(oid) : undefined
    if (p) {
      c.src = path.join(root, p)
      n++
    }
  }
  return n
}
