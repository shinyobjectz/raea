// Where each of a project's media files stands against raea's cloud (Shane 11-14: "solve how cloud sync works, how a
// user or agent determines it"; docs/storage.md). Read from git and git-lfs on this computer and from raea's LFS server's
// own answer for what it holds (lfs.ts remoteHas), never assumed from a push:
//
//   synced       here, committed, and raea's storage holds it
//   upload       committed here, raea's storage hasn't it yet: the next Sync sends it
//   uncommitted  new or changed since the last commit: the next Sync commits and sends it
//   cloud        in raea's cloud alone: a pointer here, back when it's opened (or Bring back)
//   local        on this computer only: the project isn't saved to raea's cloud (Free, or not saved yet)
//   unchecked    committed, but raea's storage couldn't be asked (offline, signed out)
import { lstat, readdir, realpath } from "node:fs/promises"
import path from "node:path"
import { git, isMedia, NEVER_COMMITTED } from "../repo.ts"
import { hasRemote, lfsFiles, remoteHas, topOf } from "./lfs.ts"
import { isMediaName } from "./usage.ts"
import { osWords } from "../../src/lib/machine.ts"

export type FileState = "synced" | "upload" | "uncommitted" | "cloud" | "local" | "unchecked"
export const STATES: FileState[] = ["synced", "upload", "uncommitted", "cloud", "local", "unchecked"]

export interface ProjectFiles {
  dir: string
  /** saved to raea's cloud: its media go to an LFS server */
  saved: boolean
  /** whether raea's storage answered which files it holds */
  server: "ok" | "unreachable" | "none"
  totals: Record<FileState, { files: number; bytes: number }>
  /** the files, biggest first, `max` of them */
  files: { path: string; state: FileState; bytes: number }[]
  /** files left off the list */
  more: number
}

const empty = () => Object.fromEntries(STATES.map((s) => [s, { files: 0, bytes: 0 }])) as ProjectFiles["totals"]

/** Media files in a folder that isn't saved (no repo, or no LFS server): each on this computer only. */
async function mediaIn(dir: string): Promise<{ path: string; bytes: number }[]> {
  const out: { path: string; bytes: number }[] = []
  const walk = async (d: string, rel: string, depth: number) => {
    if (depth > 10) return
    for (const e of await readdir(d, { withFileTypes: true }).catch(() => [])) {
      if (e.name === ".git" || e.name === "node_modules" || e.name === ".raea") continue
      const r = rel ? `${rel}/${e.name}` : e.name
      if (e.isDirectory()) await walk(path.join(d, e.name), r, depth + 1)
      else if (e.isFile()) {
        const s = await lstat(path.join(d, e.name)).catch(() => null)
        if (s && isMediaName(e.name, s.size)) out.push({ path: r, bytes: s.size })
      }
    }
  }
  await walk(dir, "", 0)
  return out
}

/** Paths changed or new under `rel` (from the repo's top), from `git status`. */
async function changedUnder(top: string, rel: string): Promise<Set<string>> {
  // what a commit never takes (frame dumps, half-written files) isn't waiting for one
  const out = await git(top, ["--no-optional-locks", "status", "--porcelain", "-z", "--untracked-files=all", "--", rel || ".", ...NEVER_COMMITTED])
  const parts = out.split("\0")
  const got = new Set<string>()
  for (let i = 0; i < parts.length; i++) {
    const l = parts[i]
    if (l.length < 4) continue
    got.add(l.slice(3))
    // a rename or a copy names its source next
    if (l[0] === "R" || l[0] === "C") i++
  }
  return got
}

function finish(dir: string, saved: boolean, server: ProjectFiles["server"], all: { path: string; state: FileState; bytes: number }[], max: number): ProjectFiles {
  const totals = empty()
  for (const f of all) {
    totals[f.state].files++
    totals[f.state].bytes += f.bytes
  }
  const files = [...all].sort((a, b) => b.bytes - a.bytes).slice(0, max)
  return { dir, saved, server, totals, files, more: Math.max(0, all.length - files.length) }
}

/** Each media file of the project in `dir` with its state. `ask: false` doesn't ask the server (committed files are
 *  then unchecked). */
export async function projectFiles(dir: string, o: { max?: number; ask?: boolean } = {}): Promise<ProjectFiles> {
  const max = o.max ?? 200
  const real = await realpath(dir).catch(() => dir)
  const top = await topOf(real).catch(() => null)
  if (!top || !(await hasRemote(top).catch(() => false))) {
    return finish(dir, false, "none", (await mediaIn(real)).map((f) => ({ ...f, state: "local" as const })), max)
  }
  const rel = path.relative(top, real).split(path.sep).join("/")
  const inside = (name: string) => !rel || name === rel || name.startsWith(rel + "/")
  const lfs = (await lfsFiles(top)).filter((f) => inside(f.name))
  const changed = await changedUnder(top, rel)
  const all: { path: string; state: FileState; bytes: number }[] = []
  const ask: typeof lfs = []
  const known = new Set<string>()
  for (const f of lfs) {
    known.add(f.name)
    const p = rel ? f.name.slice(rel.length + 1) : f.name
    if (changed.has(f.name)) {
      const s = await lstat(path.join(top, f.name)).catch(() => null)
      all.push({ path: p, state: "uncommitted", bytes: s?.size ?? f.size })
    } else if (!f.here) all.push({ path: p, state: "cloud", bytes: f.size })
    else ask.push(f)
  }
  // new or changed media that isn't LFS yet: the next Sync commits it (repo.ts track sends media to LFS)
  for (const name of changed) {
    if (known.has(name) || !inside(name)) continue
    const s = await lstat(path.join(top, name)).catch(() => null)
    if (!s?.isFile() || !(await isMedia(top, name))) continue
    all.push({ path: rel ? name.slice(rel.length + 1) : name, state: "uncommitted", bytes: s.size })
  }
  let server: ProjectFiles["server"] = "ok"
  let held = new Set<string>()
  if (o.ask === false) server = "unreachable"
  else {
    try {
      held = await remoteHas(top, ask.map((f) => ({ oid: f.oid, size: f.size })))
    } catch {
      server = "unreachable"
    }
  }
  for (const f of ask) all.push({ path: rel ? f.name.slice(rel.length + 1) : f.name, state: server !== "ok" ? "unchecked" : held.has(f.oid) ? "synced" : "upload", bytes: f.size })
  return finish(dir, true, server, all, max)
}

export type PushCode = "behind" | "over_allowance" | "too_large" | "signed_out" | "offline" | "other"

/** A push's refusal in the person's words, with a code an agent can act on. git-lfs prints an object raea-api
 *  refused as "[oid] message: [code] message", so the bracketed status and raea-api's own words decide, never a bare
 *  number (an oid's hex or a byte count can hold 413 or 507). Git's own refusal of a branch the cloud has moved on
 *  from (another computer or a collaborator pushed) is "behind": Sync only sends. */
export function pushError(message: string): { code: PushCode; message: string } {
  const m = message.toLowerCase()
  if (/\[rejected\]|non-fast-forward|fetch first|updates were rejected/.test(m)) return { code: "behind", message: osWords("raea's cloud has changes this Mac doesn't (another computer or a collaborator sent them). Sync only sends: bring the project up to date on this Mac first (git pull in its folder, or ask an agent to), then Sync again. Nothing here was replaced.") }
  if (/\[507\]|keeps nothing in raea's cloud|of \d+ allowed|over_allowance|insufficient storage/.test(m)) return { code: "over_allowance", message: "raea's cloud is full on this plan. Make room on raea.io (Account → Storage) or move up a plan." }
  if (/\[413\]|objects up to \d+ bytes|too_large|object too large/.test(m)) return { code: "too_large", message: "A file is bigger than raea's storage takes in one piece (5 GB). Keep it linked from a library instead, or split it." }
  if (/\[401\]|\[403\]|authentication failed|credential|could not read username/.test(m)) return { code: "signed_out", message: "raea's cloud didn't take the sign-in. Sign in again (Settings → Account)." }
  if (/could not resolve|network is unreachable|timed out|connection refused|connection reset/.test(m)) return { code: "offline", message: osWords("Couldn't reach raea's cloud. Check this Mac's connection and try again.") }
  return { code: "other", message: message.slice(0, 400) }
}
