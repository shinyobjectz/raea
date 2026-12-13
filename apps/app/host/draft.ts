// The composition editor's drafts (docs/organize.md, 11-07): while a hand edit is unsaved, the editor asks for it
// rendered so the person plays the change, not a picture with boxes moved over it. A draft is the edited source in a
// throwaway dotfile beside the composition (its imports resolve as the real file's do; host/compositions.ts never
// lists dotfiles), rendered at draft quality into renders/drafts/<key>.mp4. The key is the edited source, so the
// same edit plays again from the cache, and undoing back to an earlier edit is instant. One draft renders at a time
// for a file: a newer ask waits for the one running and the page drops answers it no longer wants. Only the newest
// drafts are kept.
import { execFile } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs"
import path from "node:path"
import { compose, editedSource, segmentsOf, withDraftScale, withSegments, type HandEdit } from "./edit.ts"
import { RENDERS, resolve } from "./make.ts"
import { MEDIA } from "./paths.ts"
import { enforce, keptDir, keptSource } from "./preview/proxies.ts"
import { bringBackFor } from "./storage/back.ts"

const RAEA = () => process.env.RAEA_BIN ?? "raea"
const KEEP = 200
/** Drafts are kept in the proxy store, under its one limit with the copies, the least recently played going first
 *  (raea docs/timeline.feature TL10e); RAEA_DRAFTS_LIMIT (bytes) caps them alone as well, for a test. */
const LIMIT = () => Number(process.env.RAEA_DRAFTS_LIMIT) || Infinity
/** where drafts were kept before 11-13, and still are when the store is outside the feed's media (nothing serves it) */
const OLD = path.join(RENDERS, "drafts")
export const DRAFTS = () => {
  const d = keptDir("drafts")
  const rel = path.relative(MEDIA, d)
  return rel.startsWith("..") || path.isAbsolute(rel) ? OLD : d
}

// A draft is a preview to play, not a check: raea's clipping check (3D parts passing through each other) runs on its
// render's main thread after the last frame, ~185 ms of a 150-frame 3D draft, and nothing reads what it finds here
const run = (args: string[], cwd: string) =>
  new Promise<string>((ok, fail) =>
    execFile(RAEA(), args, { cwd, maxBuffer: 16 << 20, env: { ...process.env, RAEA_CLIP_CHECK: "0" } }, (err, out, e) =>
      err ? fail(new Error((out.match(/^REFUSED.*$/m)?.[0] ?? e.split("\n").filter((l) => l.trim() && !/\b(INFO|WARN|DEBUG)\b/.test(l)).slice(-3).join(" ")).slice(0, 500) || `raea render: exit ${err.code}`)) : ok(out),
    ),
  )

const running = new Map<string, Promise<unknown>>()

/** The key a draft is cached under: the file it edits and the source the edit makes of it. */
export function draftKey(tsx: string, src: string): string {
  return createHash("sha1").update(`${tsx}\0${src}`).digest("hex").slice(0, 16)
}

/** A draft's name: the file it edits first, so a file's drafts are found together, then what it is drawn from. */
const draftName = (tsx: string, key: string) => `${createHash("sha1").update(tsx).digest("hex").slice(0, 12)}-${key}`

/** Every draft of the file `at` (its unsaved edits) cleared at once: its sitting was discarded, so none is wanted. */
export function draftsForget(at: string, dir = DRAFTS()): { forgot: number } {
  if (!existsSync(dir)) return { forgot: 0 }
  const head = draftName(resolve(at), "")
  const mine = readdirSync(dir).filter((f) => f.startsWith(head) && f.endsWith(".mp4"))
  for (const f of mine) rmSync(path.join(dir, f), { force: true })
  return { forgot: mine.length }
}

/** Keeps the drafts played most recently, up to `keep` of them and `limit` bytes: a draft played again from the
 *  cache is touched, so what goes first is what was last played longest ago. The newest always stays. */
export function prune(dir = DRAFTS(), keep = KEEP, limit = LIMIT()) {
  if (!existsSync(dir)) return
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".mp4"))
    .map((f) => {
      const s = statSync(path.join(dir, f))
      return { f, t: s.mtimeMs, bytes: s.size }
    })
    .sort((a, b) => b.t - a.t)
  let total = 0
  files.forEach(({ f, bytes }, n) => {
    total += bytes
    if (n > 0 && (n >= keep || total > limit)) rmSync(path.join(dir, f), { force: true })
  })
}

/** What the kept drafts take on disk, and how many there are (raea docs/timeline.feature TL10e). */
export function draftsKept(dir = DRAFTS()): { bytes: number; count: number } {
  if (!existsSync(dir)) return { bytes: 0, count: 0 }
  const files = readdirSync(dir).filter((f) => f.endsWith(".mp4"))
  return { bytes: files.reduce((n, f) => n + statSync(path.join(dir, f)).size, 0), count: files.length }
}

/** Every kept draft cleared, by the person's own hand: an edit made after it is drawn again. */
export function draftsClear(dir = DRAFTS()): { cleared: number } {
  if (!existsSync(dir)) return { cleared: 0 }
  const files = readdirSync(dir).filter((f) => f.endsWith(".mp4"))
  for (const f of files) rmSync(path.join(dir, f), { force: true })
  return { cleared: files.length }
}

/** The edit rendered as a draft: its media path under /media, and whether it came from the cache. With `window`
 *  ([from, to], frames of the render as it stands) only those frames are rendered, as the composition's own cut
 *  (`edit={{ segments }}`): the seconds around the playhead first, for a long piece (docs/editing.feature E4b). */
export async function draft(at: string, e: HandEdit, window?: [number, number]): Promise<{ media: string; cached: boolean; window?: [number, number] }> {
  const tsx = resolve(at)
  let src = editedSource(tsx, e)
  if (window) {
    const [a, b] = [Math.max(0, Math.round(window[0])), Math.round(window[1])]
    if (!(b > a)) throw new Error("the draft's window is empty")
    const old = segmentsOf(src)
    src = withSegments(src, old ? compose(old, [[a, b]]) : [[a, b]])
    window = [a, b]
  }
  // drawn smaller than it ships, laid out as it ships (raea docs/lightspeed.feature PF4): a ray-traced 1080p shot's
  // draft 2.75 s at full size, 1.6 s at half
  src = withDraftScale(src)
  const dir = DRAFTS()
  const name = draftName(tsx, draftKey(tsx, src))
  const out = path.join(dir, `${name}.mp4`)
  const media = `${path.relative(MEDIA, dir).split(path.sep).join("/")}/${name}.mp4`
  if (existsSync(out)) {
    // played again: it is the most recently used
    try {
      const now = new Date()
      utimesSync(out, now, now)
    } catch {
      // a read-only store still plays
    }
    return { media, cached: true, ...(window ? { window } : {}) }
  }
  // one at a time for a file: the GPU is shared, and the newest ask is the one the page still wants
  const before = running.get(tsx)
  const job = (async () => {
    await before?.catch(() => undefined)
    if (existsSync(out)) return
    mkdirSync(dir, { recursive: true })
    // which file the name stands for: its drafts go once it is gone (a version discarded)
    if (dir !== OLD) keptSource("drafts", name.split("-")[0], tsx)
    // the drafts kept before they moved into the store are never played again (their names had no file in them)
    if (dir !== OLD && existsSync(OLD)) for (const f of readdirSync(OLD)) if (f.endsWith(".mp4")) rmSync(path.join(OLD, f), { force: true })
    const tmp = path.join(path.dirname(tsx), `.raea-draft-${path.basename(tsx, ".tsx")}-${name}.tsx`)
    writeFileSync(tmp, src)
    try {
      // what the edit names that left this computer comes back first: raea would draw its LFS pointer (storage/back.ts)
      await bringBackFor(tmp)
      await run(["render", tmp, "-o", out, "--quality", "draft"], path.dirname(tsx))
    } finally {
      rmSync(tmp, { force: true })
    }
    prune(dir)
    // the store as a whole under its one limit, this draft kept
    enforce(out)
  })()
  running.set(tsx, job)
  try {
    await job
  } finally {
    if (running.get(tsx) === job) running.delete(tsx)
  }
  return { media, cached: false, ...(window ? { window } : {}) }
}
