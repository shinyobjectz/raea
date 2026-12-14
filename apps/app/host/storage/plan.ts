// Old and unused files: the dry run of raea's SOP for old video (Shane 11-14: "what the sop is for removing old dead
// video files"; docs/storage.md). It reads, and moves nothing: each candidate with its path, bytes, class and why it
// counts as dead, how much it read looking for anything naming it, and an id for the list, which is what the person
// (or an agent, with the person's yes) passes to trash.ts to move some of it to the Trash. trash.ts runs the same
// survey again before anything moves, so a list can only ever narrow.
//
// Never a candidate: a file anything mentions (names.ts reads every text file of every workspace under raea.root, the
// ones linked into it, RAEA_STORAGE_REFS, and the workspace that posted a render, for its name written out, URL-encoded
// or matching a template like `out/shot-${i}.mp4`), final work (a name or folder with final, master, deliver, export or
// approved anywhere in it), one changed or opened in the last week, anything without an explicit version number in
// out/ (shot-1, spot-30 and ep-02 are different files, not versions) and the newest of each name's versions, and
// anything in a project's sources (media/, assets/, brand/, refs/, attachments/, footage/). The classes:
//
//   render     a feed render no item names any more (renders/), posted from a workspace that was read, with its
//              manifest, words and layers beside it
//   unowned    a feed render posted before raea recorded who posted it: no workspace read names it, but one outside
//              raea.root could; listed apart, with that said
//   out        an earlier version in a project's out/ (NAME-v1 with a newer NAME-v2 or NAME beside it)
//   frames     a folder of numbered frames a render left (NAME.frames anywhere in a project; numbered frames in out/
//              and renders/), nothing naming it
//   part       a half-written file (.part) a render or copy left a day ago or more
//
// and, listed but never moved from here: renders posted from workspaces no longer on this computer (their items may still
// name them), Git LFS's second copies of committed files (deduped later by a clone, not removed), media only the
// cloud's history holds (trashed on raea.io by the person), and the caches raea makes again (Clear in Settings).
import { createHash, createHmac, randomBytes } from "node:crypto"
import type { Dirent } from "node:fs"
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs"
import { lstat, readdir } from "node:fs/promises"
import { homedir } from "node:os"
import path from "node:path"
import { RENDERS, renderFolders } from "../paths.ts"
import { git } from "../repo.ts"
import { usedTimes } from "./back.ts"
import { hasRemote, lfsFiles } from "./lfs.ts"
import { named, needleOf, readNames, type Names, type Needle } from "./names.ts"
import { ownerRoot, readOwners } from "./owners.ts"
import { tally, usage, workspaces } from "./usage.ts"
import { osWords } from "../../src/lib/machine.ts"

export type CandidateClass = "render" | "unowned" | "out" | "frames" | "part"
export const CLASSES: CandidateClass[] = ["render", "unowned", "out", "frames", "part"]

export interface Candidate {
  /** absolute */
  path: string
  class: CandidateClass
  /** with what goes along with it (a render's manifest and words, a folder's frames) */
  bytes: number
  /** the file's (or folder's) size and time as listed: a move re-checks both */
  size: number
  mtime: number
  /** why it counts as dead, in a line */
  why: string
  /** the files beside it that go with it (a render's .render.json, .words.json, .layers) */
  with?: string[]
  project?: string
}

export interface Listed {
  class: "elsewhere" | "duplicates" | "history" | "caches"
  label: string
  about: string
  bytes: number
  files: number
}

export interface Plan {
  id: string
  at: number
  candidates: Candidate[]
  /** listed but not moved from here */
  listed: Listed[]
  totals: Record<CandidateClass, { files: number; bytes: number }>
  /** up to this many bytes (an APFS clone of a file elsewhere frees none of its shared blocks) */
  bytes: number
  /** where it looked for anything naming a file, and the workspaces that posted renders but aren't here */
  looked: { roots: string[]; folders: number; files: number; mb: number; unread?: string[] }
  /** the read stopped short (too much to read): nothing is listed then */
  partial?: string
  /** the host's own mark on the list: a list it didn't make is never acted on */
  sig?: string
}

/** Changed or opened this recently, a file is never a candidate. */
export const RECENT_DAYS = 7
const DAY = 24 * 3600_000
/** a .part file or a frames folder this old is left over */
const LEFT_OVER = DAY

/** Final work, by its name or folder, wherever the word is in it (promo_final2, promoFINAL, masters/): never a candidate. */
export const FINAL = /final|master|deliver|export|approved/i
/** A project's own sources: never looked in. */
export const SOURCES = new Set(["media", "assets", "brand", "refs", "attachments", "footage"])
const VIDEO_ETC = /\.(mp4|mov|m4v|webm|mkv|mxf|wav|m4a|aac|mp3|flac|aiff?|png|jpe?g|webp|gif|exr|tiff?|glb|usdz?|ply|splat|spz)$/i
/** what a render leaves beside its picture (make.ts, hub.ts copyIn) */
const SIDES = [".render.json", ".words.json", ".make.json", ".layers", ".x264.mp4"]
const FRAME = /^(frame|f)[-_]?\d{3,}\.(png|jpe?g|exr|tiff?)$/i
const PART = /(^\.|\.)part(\.|$)|\.part\.[a-z0-9]+$|\.(download|tmp)$/i

/** Extra roots to read for names (RAEA_STORAGE_REFS, ":"-separated): an archive of workspaces outside raea.root. */
const extraRoots = () => (process.env.RAEA_STORAGE_REFS ?? "").split(":").filter((r) => r && existsSync(r))

/** A file's version in out/: only an explicit one (NAME-v3, NAME_v3, "NAME v3"). Any other trailing number is part
 *  of the name: shot-1 and shot-2 are two shots, spot-15 and spot-30 two cutdowns. */
export function versionOf(name: string): { family: string; version: number | null } {
  const stem = name.replace(/\.[^.]+$/, "").normalize("NFC").toLowerCase()
  const m = /^(.+?)[-_ .]v(\d+)$/.exec(stem)
  return m ? { family: m[1], version: Number(m[2]) } : { family: stem, version: null }
}

const recentlyUsed = (file: string, now: number) => {
  const used = usedTimes()[file]
  return used !== undefined && now - used < RECENT_DAYS * DAY
}

async function entries(dir: string): Promise<Dirent[]> {
  return readdir(dir, { withFileTypes: true }).catch(() => [])
}

const real = (p: string) => {
  try {
    return realpathSync(p)
  } catch {
    return p
  }
}
const within = (p: string, dir: string) => p === dir || p.startsWith(dir + path.sep)
const plain = (p: string) => p.replace(homedir(), "~")

/** Feed renders by structure only (old, not final): who names them is checked after the read. Every folder a render can
 *  be in: renders/ and each project's own in it (paths.ts renderFolders; make.ts renders by project since 11-14). */
async function rawRenders(now: number): Promise<Candidate[]> {
  const out: Candidate[] = []
  for (const at of renderFolders()) {
    const list = await entries(at)
    const all = new Set(list.map((e) => e.name))
    for (const e of list) {
      if (!e.isFile() || e.name.startsWith(".") || !VIDEO_ETC.test(e.name) || SIDES.some((s) => e.name.endsWith(s))) continue
      const file = path.join(at, e.name)
      const s = await lstat(file).catch(() => null)
      if (!s || now - s.mtimeMs < RECENT_DAYS * DAY || recentlyUsed(file, now) || FINAL.test(e.name)) continue
      const stem = e.name.replace(/\.[^.]+$/, "")
      const sides = SIDES.map((x) => `${stem}${x}`).filter((x) => all.has(x))
      let bytes = s.size
      for (const x of sides) {
        const xs = await lstat(path.join(at, x)).catch(() => null)
        bytes += xs?.isDirectory() ? (await tally(path.join(at, x))).bytes : (xs?.size ?? 0)
      }
      out.push({ path: file, class: "render", bytes, size: s.size, mtime: s.mtimeMs, why: "", ...(sides.length ? { with: sides.map((x) => path.join(at, x)) } : {}) })
    }
  }
  return out
}

/** Leftovers where a render writes: NAME.frames folders and .part files anywhere in `dir`, and (with `numbered`: out/
 *  and renders/, where only renders write) folders that are mostly numbered frames. In a project's sources only .part
 *  files (a clip Add footage was copying when it stopped): an image sequence there is footage. */
async function leftovers(dir: string, now: number, o: { project?: string; numbered: boolean; parts?: boolean }, depth = 0): Promise<Candidate[]> {
  const out: Candidate[] = []
  if (depth > 3) return out
  for (const e of await entries(dir)) {
    const p = path.join(dir, e.name)
    const s = await lstat(p).catch(() => null)
    if (!s) continue
    if (e.isDirectory()) {
      if (e.name === "drafts" || e.name === "node_modules" || e.name === ".git" || e.name === ".raea") continue
      if (o.parts || SOURCES.has(e.name)) {
        out.push(...(await leftovers(p, now, { ...o, parts: true }, depth + 1)))
        continue
      }
      const inside = await entries(p)
      const frames = inside.filter((x) => x.isFile() && FRAME.test(x.name)).length
      const isFrames = e.name.endsWith(".frames") || (o.numbered && frames >= 10 && frames >= inside.length * 0.9)
      if (isFrames && now - s.mtimeMs > LEFT_OVER && !FINAL.test(e.name)) {
        const bytes = (await tally(p)).bytes
        out.push({ path: p, class: "frames", bytes, size: bytes, mtime: s.mtimeMs, why: `A folder of ${frames} numbered frames a render left.`, ...(o.project ? { project: o.project } : {}) })
      } else if (!isFrames) out.push(...(await leftovers(p, now, { ...o, numbered: o.numbered || e.name === "out" }, depth + 1)))
    } else if (e.isFile() && PART.test(e.name) && now - s.mtimeMs > LEFT_OVER) {
      out.push({ path: p, class: "part", bytes: s.size, size: s.size, mtime: s.mtimeMs, why: "A half-written file from a render or copy that stopped.", ...(o.project ? { project: o.project } : {}) })
    }
  }
  return out
}

/** A project's out/: earlier versions (an explicit -vN with a newer version, or the plain name, beside it). */
async function outs(project: string, now: number): Promise<Candidate[]> {
  const dir = path.join(project, "out")
  const files: { p: string; name: string; s: { size: number; mtimeMs: number }; family: string; version: number | null }[] = []
  const walk = async (d: string, depth: number) => {
    if (depth > 3) return
    for (const e of await entries(d)) {
      const p = path.join(d, e.name)
      if (e.isDirectory() && !e.name.startsWith(".") && !e.name.endsWith(".frames") && !FINAL.test(e.name)) await walk(p, depth + 1)
      else if (e.isFile() && VIDEO_ETC.test(e.name) && !e.name.startsWith(".") && !FRAME.test(e.name)) {
        const s = await lstat(p).catch(() => null)
        if (s) files.push({ p, name: e.name, s, ...versionOf(e.name) })
      }
    }
  }
  await walk(dir, 0)
  const groups = new Map<string, typeof files>()
  for (const f of files) {
    const k = `${path.dirname(f.p)}\0${f.family}\0${path.extname(f.name).toLowerCase()}`
    groups.set(k, [...(groups.get(k) ?? []), f])
  }
  return files
    .filter((f) => f.version !== null)
    .filter((f) => groups.get(`${path.dirname(f.p)}\0${f.family}\0${path.extname(f.name).toLowerCase()}`)!.some((m) => m !== f && m.s.mtimeMs > f.s.mtimeMs && (m.version === null || m.version > f.version!)))
    .filter((f) => now - f.s.mtimeMs > RECENT_DAYS * DAY && !recentlyUsed(f.p, now) && !FINAL.test(path.relative(dir, f.p)))
    .map((f) => ({ path: f.p, class: "out" as const, bytes: f.s.size, size: f.s.size, mtime: f.s.mtimeMs, why: "", project }))
}

/** The folders that are projects (a .raea of their own, or a brief), down to `depth` under a workspace. */
async function projectsIn(ws: string, depth = 3): Promise<string[]> {
  const out: string[] = []
  const walk = async (d: string, k: number) => {
    const list = await entries(d)
    if (k > 0 && list.some((e) => e.name === ".raea" || e.name === "brief.ts")) out.push(d)
    if (k >= depth) return
    for (const e of list) if (e.isDirectory() && !e.name.startsWith(".") && e.name !== "node_modules" && !SOURCES.has(e.name) && e.name !== "out") await walk(path.join(d, e.name), k + 1)
  }
  await walk(ws, 0)
  return out
}

/** Git LFS's second copies, and media only the cloud's history holds, for one repo. */
async function lfsListed(top: string): Promise<{ dupBytes: number; dupFiles: number; histBytes: number; histFiles: number }> {
  const r = { dupBytes: 0, dupFiles: 0, histBytes: 0, histFiles: 0 }
  if (!(await hasRemote(top).catch(() => false))) return r
  const head = await lfsFiles(top)
  const common = path.resolve(top, (await git(top, ["rev-parse", "--git-common-dir"])).trim())
  for (const f of head) {
    if (!f.here) continue
    if (existsSync(path.join(common, "lfs", "objects", f.oid.slice(0, 2), f.oid.slice(2, 4), f.oid))) {
      r.dupBytes += f.size
      r.dupFiles++
    }
  }
  // every object any commit names, less HEAD's: what only history holds
  const all = await git(top, ["lfs", "ls-files", "--all", "--json"]).catch(() => "")
  if (all.trim()) {
    const inHead = new Set(head.map((f) => f.oid))
    const seen = new Set<string>()
    for (const f of (JSON.parse(all) as { files: { oid: string; size: number }[] | null }).files ?? []) {
      if (inHead.has(f.oid) || seen.has(f.oid)) continue
      seen.add(f.oid)
      r.histBytes += f.size
      r.histFiles++
    }
  }
  return r
}

/** The roots read for names: every workspace under raea.root (linked ones too) and RAEA_STORAGE_REFS. */
export async function nameRoots(): Promise<string[]> {
  return [...(await workspaces().catch(() => [] as string[])), ...extraRoots()]
}

export interface Survey {
  candidates: Candidate[]
  /** renders whose posting workspace isn't on this computer: never candidates */
  elsewhere: { files: number; bytes: number; roots: string[] }
  names: Names
}

const read = (n: Names) => `${n.looked.files.toLocaleString("en")} files in ${n.looked.folders} workspace${n.looked.folders === 1 ? "" : "s"}`

/** What could go now: the candidates by structure, then the read for names, then what nothing mentions. Moves
 *  nothing. The dry run (makePlan) and every move (trash.ts) both run it. */
export async function survey(now = Date.now()): Promise<Survey> {
  const roots = await nameRoots()
  const reals = roots.map(real)
  const owners = readOwners()
  const renders = await rawRenders(now)
  // each render's poster: its workspace is read too, wherever it is; a poster no longer on this computer keeps its renders
  const extra = new Set<string>()
  const ownerOf = new Map<string, "read" | "gone" | "unknown">()
  const goneRoots = new Set<string>()
  for (const r of renders) {
    const o = owners.get(path.basename(r.path))
    if (!o) {
      ownerOf.set(r.path, "unknown")
      continue
    }
    const ws = ownerRoot(o)
    if (!ws) {
      ownerOf.set(r.path, "gone")
      goneRoots.add(plain(o.dir ?? path.dirname(o.from ?? "?")))
      continue
    }
    ownerOf.set(r.path, "read")
    if (!reals.some((x) => within(real(ws), x))) extra.add(ws)
  }
  const raw: Candidate[] = [...renders.filter((r) => ownerOf.get(r.path) !== "gone"), ...(await leftovers(RENDERS, now, { numbered: true }))]
  for (const ws of await workspaces().catch(() => [] as string[])) {
    for (const p of await projectsIn(ws)) raw.push(...(await outs(p, now)), ...(await leftovers(p, now, { project: p, numbered: false })))
  }
  const loose: Needle[] = []
  const folders: string[] = []
  for (const c of raw) {
    if (c.class === "frames") folders.push(path.basename(c.path))
    else {
      const nd = needleOf(path.basename(c.path))
      if (nd) loose.push(nd)
    }
    for (const w of c.with ?? []) {
      const nd = needleOf(path.basename(w))
      if (nd) loose.push(nd)
    }
  }
  const names = await readNames([...roots, ...extra], { loose, folders })
  const gone = renders.filter((r) => ownerOf.get(r.path) === "gone")
  const elsewhere = { files: gone.length, bytes: gone.reduce((n, r) => n + r.bytes, 0), roots: [...goneRoots] }
  if (names.partial) return { candidates: [], elsewhere, names }
  const candidates: Candidate[] = []
  for (const c of raw) {
    const fit = named(names, c.path, { folder: c.class === "frames", renders: RENDERS })
    if (fit) continue
    if (c.class === "render") {
      const unknown = ownerOf.get(c.path) === "unknown"
      const sides = (c.with ?? []).filter((w) => !named(names, w, { renders: RENDERS }))
      candidates.push({
        ...c,
        class: unknown ? "unowned" : "render",
        ...(sides.length ? { with: sides } : { with: undefined }),
        why: unknown
          ? `No feed item, note or source in the ${read(names)} raea read mentions it. raea didn't record which project posted it (before 0.1.4), so an item in a workspace outside raea.root could still name it.`
          : `No feed item, note or source mentions it: read ${read(names)}, the one that posted it among them.`,
      })
      continue
    }
    if (c.class === "out") candidates.push({ ...c, why: `An earlier version: a newer one of its name is beside it, and no mention of it (written out, or by a template) in ${read(names)}.` })
    else if (c.class === "frames") candidates.push({ ...c, why: `${c.why} No mention of it in ${read(names)}.` })
    else candidates.push(c)
  }
  // one folder's files only once (a frames folder in out/ is not also its frames)
  const seen = new Set<string>()
  for (let i = candidates.length - 1; i >= 0; i--) {
    if (seen.has(candidates[i].path) || candidates.some((c) => c.class === "frames" && candidates[i].path.startsWith(c.path + path.sep))) candidates.splice(i, 1)
    else seen.add(candidates[i].path)
  }
  for (const c of candidates) if (!c.with) delete c.with
  return { candidates, elsewhere, names }
}

/** beside Settings › Storage's own state (service.ts STATE_FILE) */
const PLANS = () => path.join(path.dirname(process.env.RAEA_STORAGE_FILE ?? path.join(homedir(), ".raea", "storage.json")), "storage-plans")

/** The host's key for its lists, this run's only: a list written by anything else (or by an earlier run) has no
 *  valid mark, and is "gone". */
const KEY = randomBytes(32)
const mark = (p: Omit<Plan, "sig">) => createHmac("sha256", KEY).update(JSON.stringify(p)).digest("hex")

/** The plan by its id, as the host listed it (kept on disk: an agent's list waits for the person's yes). */
export function planById(id: string): Plan | null {
  if (!/^[a-f0-9]{16}$/.test(id)) return null
  try {
    const { sig, ...p } = JSON.parse(readFileSync(path.join(PLANS(), `${id}.json`), "utf8")) as Plan
    return sig && sig === mark(p) && p.id === id ? { ...p, sig } : null
  } catch {
    return null
  }
}

function keep(p: Plan) {
  mkdirSync(PLANS(), { recursive: true })
  writeFileSync(path.join(PLANS(), `${p.id}.json`), JSON.stringify(p))
  // the newest twenty lists are kept
  const old = readdirSync(PLANS())
    .filter((f) => f.endsWith(".json"))
    .map((f) => ({ f, t: statSync(path.join(PLANS(), f)).mtimeMs }))
    .sort((a, b) => b.t - a.t)
    .slice(20)
  // raea's own lists, never a person's file
  for (const { f } of old) rmSync(path.join(PLANS(), f), { force: true })
}

/** The dry run: what could go, and what's only listed. Moves nothing. */
export async function makePlan(now = Date.now()): Promise<Plan> {
  const s = await survey(now)
  const candidates = s.candidates
  const listed: Listed[] = []
  if (!s.names.partial) {
    if (s.elsewhere.files) listed.push({ class: "elsewhere", label: osWords("Renders posted from workspaces not on this Mac"), about: `Their items are in ${s.elsewhere.roots.join(", ")}, which isn't here now (moved or archived), so they may still be named. Bring that workspace back under raea's folder to look at them.`, ...s.elsewhere })
    let dup = { bytes: 0, files: 0 }
    let hist = { bytes: 0, files: 0 }
    for (const ws of await workspaces().catch(() => [] as string[])) {
      const r = await lfsListed(ws).catch(() => null)
      if (!r) continue
      dup = { bytes: dup.bytes + r.dupBytes, files: dup.files + r.dupFiles }
      hist = { bytes: hist.bytes + r.histBytes, files: hist.files + r.histFiles }
    }
    if (dup.files) listed.push({ class: "duplicates", label: "Git LFS second copies", about: "Each committed media file is also in Git LFS's own folder. raea will share their bytes with a clone instead; nothing is removed.", ...dup })
    if (hist.files) listed.push({ class: "history", label: "Only in the cloud's history", about: "Media no file names any more, kept in raea's cloud with the project's history. Trash them on raea.io (Account → Storage); they're counted there until the trash is emptied.", ...hist })
    const u = await usage().catch(() => null)
    const caches = u?.places.filter((p) => p.id === "proxies" || p.id === "drafts" || p.id === "mezz") ?? []
    const c = caches.reduce((m, p) => ({ bytes: m.bytes + p.bytes, files: m.files + p.files }), { bytes: 0, files: 0 })
    if (c.files) listed.push({ class: "caches", label: "Caches raea makes again", about: "Light copies, drafts and playback copies. Each keeps under its limit by itself; Clear them in Settings → General.", ...c })
  }
  candidates.sort((a, b) => b.bytes - a.bytes)
  const totals = Object.fromEntries(CLASSES.map((k) => [k, { files: 0, bytes: 0 }])) as Plan["totals"]
  for (const c of candidates) {
    totals[c.class].files++
    totals[c.class].bytes += c.bytes
  }
  const id = createHash("sha1").update(JSON.stringify(candidates.map((c) => [c.path, c.size, Math.round(c.mtime)]))).update(String(now)).update(KEY).digest("hex").slice(0, 16)
  const looked = { ...s.names.looked, ...(s.elsewhere.roots.length ? { unread: s.elsewhere.roots } : {}) }
  const plan: Omit<Plan, "sig"> = { id, at: now, candidates, listed, totals, bytes: candidates.reduce((n, c) => n + c.bytes, 0), looked, ...(s.names.partial ? { partial: s.names.partial } : {}) }
  const signed: Plan = { ...plan, sig: mark(plan) }
  keep(signed)
  return signed
}
