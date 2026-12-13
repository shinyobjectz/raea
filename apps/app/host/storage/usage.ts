// Everything raea keeps on this computer, by place (raea docs/lightspeed.feature PF3: "the app saying what renders take";
// Shane 11-14: "make sure we are just optimizing space as best we can"). Settings › Storage drew only the media of
// projects saved with an LFS remote, so Free and unsaved projects read 0, and the feed's renders, the scene films, the
// engine's ProRes copies and Git LFS's second copy of every committed file were nowhere. Each place is measured here
// from its folder, read only:
//
//   projects   media in the projects' folders under raea.root (a file let go is its pointer: a few bytes)
//   lfs        Git LFS's own copy of each committed media file (.git/lfs/objects), on top of the one in the folder
//   renders    the feed's renders: every post and every version the app rendered (RAEA_FEED_MEDIA/renders)
//   drafts     drafts of unsaved edits and a scene's ranges: drawn again whenever they're wanted
//   proxies    the light copies (stills, 540-line videos, peaks, levels of detail, scene films), by kind
//   mezz       the engine's ProRes copies of long-GOP footage, for playing and scrubbing (RAEA_MEZZ_DIR)
//   trash      files raea moved out of the way and are still held (trash.ts's holding folder)
//   local      this computer's own raea cloud (local-cloud/home.ts workHome): since v3 every local workspace's
//              projects, their files and their database live here, and until 11-29 nothing here was counted (55 GB
//              on one Mac read as nothing)
//   cloud      raea cloud's videos downloaded to play in the window (cloud-media.ts)
//
// Sizes are each file's own: two APFS clones of one render count twice here though they share their blocks.
import type { Dirent } from "node:fs"
import { lstat, readdir, readFile, realpath, stat } from "node:fs/promises"
import { homedir } from "node:os"
import path from "node:path"
import { disk } from "../billing.ts"
import { workHome } from "../local-cloud/home.ts"
import { RENDERS } from "../paths.ts"
import { list as proxyList, STORE } from "../preview/proxies.ts"
import { MEDIA as MEDIA_EXT, LARGE } from "../repo.ts"
import { root } from "../workspace.ts"

export type PlaceId = "projects" | "lfs" | "renders" | "drafts" | "proxies" | "mezz" | "trash" | "local" | "cloud"

export interface Place {
  id: PlaceId
  label: string
  /** one line: what it is, and whether raea makes it again by itself */
  about: string
  bytes: number
  files: number
  /** where it is, for Show in Finder and an agent's own look */
  dirs: string[]
  /** the light copies by kind */
  kinds?: Record<string, { bytes: number; files: number }>
}

export interface Usage {
  at: number
  places: Place[]
  total: number
  disk: { free: number; total: number } | null
}

/** The engine's mezzanine cache (raea io/codec/src/mezz.rs dir()): RAEA_MEZZ_DIR, else ~/Library/Caches/raea/mezz. */
export const MEZZ_DIR = () => process.env.RAEA_MEZZ_DIR ?? path.join(homedir(), "Library", "Caches", "raea", "mezz")

/** raea's holding folder for files moved out of the way where there is no system Trash (trash.ts): RAEA_TRASH_DIR in tests */
export const holdingDir = () => process.env.RAEA_TRASH_DIR ?? path.join(homedir(), ".raea", "trash")

/** raea cloud's videos downloaded to play (cloud-media.ts): RAEA_CLOUD_MEDIA, else ~/.raea/cache/cloud-media. */
export const CLOUD_MEDIA_DIR = () => process.env.RAEA_CLOUD_MEDIA ?? path.join(homedir(), ".raea", "cache", "cloud-media")

/** Folders a walk never enters: Git's own (measured as lfs) and installed packages. */
const NEVER = new Set([".git", "node_modules"])

export interface Tally {
  bytes: number
  files: number
}

/** Every file under `dir` (links not followed), as a tally; `take` picks which files count, `enter` which folders
 *  are walked. Read a folder at a time, so a big tree never holds the host's other requests up. */
export async function tally(dir: string, o: { take?: (name: string, size: number, rel: string) => boolean; enter?: (name: string, rel: string) => boolean; depth?: number } = {}): Promise<Tally> {
  const t: Tally = { bytes: 0, files: 0 }
  const walk = async (d: string, rel: string, depth: number) => {
    if (depth > (o.depth ?? 16)) return
    let names: Dirent[]
    try {
      names = await readdir(d, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of names) {
      const r = rel ? `${rel}/${e.name}` : e.name
      if (e.isDirectory()) {
        if (!NEVER.has(e.name) && (o.enter?.(e.name, r) ?? true)) await walk(path.join(d, e.name), r, depth + 1)
      } else if (e.isFile()) {
        const s = await lstat(path.join(d, e.name)).catch(() => null)
        if (s && (o.take?.(e.name, s.size, r) ?? true)) {
          t.bytes += s.size
          t.files++
        }
      }
    }
  }
  await walk(dir, "", 0)
  return t
}

/** A project's media by type or size, as repo.ts sends it to LFS. */
export const isMediaName = (name: string, size: number) => MEDIA_EXT.has(path.extname(name).slice(1).toLowerCase()) || size >= LARGE

/** The workspaces under raea.root: each folder with a .raea/workspace, a linked one (a symlink to a workspace kept
 *  elsewhere) as the folder it links to, each once. */
export async function workspaces(): Promise<string[]> {
  const base = await root()
  const names = await readdir(base, { withFileTypes: true }).catch(() => [])
  const out: string[] = []
  const seen = new Set<string>()
  for (const e of names) {
    if (!e.isDirectory() && !e.isSymbolicLink()) continue
    const p = path.join(base, e.name)
    if (!(await stat(path.join(p, ".raea", "workspace")).catch(() => null))?.isFile()) continue
    const real = await realpath(p).catch(() => p)
    if (seen.has(real)) continue
    seen.add(real)
    out.push(e.isSymbolicLink() ? real : p)
  }
  return out
}

/** A repo's Git folders: the workspace's, and each project's own when it's a submodule (.git/modules/*). */
async function gitDirs(ws: string): Promise<string[]> {
  const g = path.join(ws, ".git")
  const s = await lstat(g).catch(() => null)
  if (!s) return []
  // a worktree or submodule's .git is a file naming its folder
  if (s.isFile()) {
    const named = /^gitdir: (.*)$/m.exec(await readFile(g, "utf8").catch(() => ""))?.[1]
    return named ? [path.resolve(ws, named.trim())] : []
  }
  const mods = await readdir(path.join(g, "modules"), { withFileTypes: true }).catch(() => [])
  return [g, ...mods.filter((m) => m.isDirectory()).map((m) => path.join(g, "modules", m.name))]
}

const plain = (d: string) => d.replace(homedir(), "~")

const tallied = async (dirs: string[], o?: Parameters<typeof tally>[1]): Promise<Tally> => {
  const t: Tally = { bytes: 0, files: 0 }
  for (const d of dirs) {
    const x = await tally(d, o)
    t.bytes += x.bytes
    t.files += x.files
  }
  return t
}

/** The places measured now. */
export async function measure(): Promise<Usage> {
  const wss = await workspaces().catch(() => [] as string[])
  // a project's media: not its Git folder (lfs, below), not raea's own notes and posts
  const projects = await tallied(wss, { take: isMediaName, enter: (n) => n !== ".raea" })
  const lfsDirs = (await Promise.all(wss.map(gitDirs))).flat().map((g) => path.join(g, "lfs", "objects"))
  const lfs = await tallied(lfsDirs)
  // raea's own record of who posted each (storage/owners.ts) is not a render
  const renders = await tally(RENDERS, { enter: (_n, rel) => rel !== "drafts", take: (n) => n !== ".owners.jsonl" })
  const draftDirs = [path.join(RENDERS, "drafts"), path.join(STORE(), "drafts"), path.join(STORE(), "scene-frames")]
  const drafted = await tallied(draftDirs, { take: (n) => n.endsWith(".mp4") })
  // the pictures sent with notes (note-frames.ts), until each note is settled
  const notePics = await tally(path.join(STORE(), "note-frames"), { take: (n) => n.endsWith(".png") })
  const drafts = { bytes: drafted.bytes + notePics.bytes, files: drafted.files + notePics.files }
  draftDirs.push(path.join(STORE(), "note-frames"))
  const store = proxyList()
  const kinds: Record<string, Tally> = {}
  for (const e of store.entries) {
    const k = (kinds[e.variant] ??= { bytes: 0, files: 0 })
    k.bytes += e.bytes
    k.files++
  }
  // a scene's films from before they were the store's own (preview/proxies.ts film): counted until they're swept
  const oldFilms = await tally(path.join(STORE(), "scene"), { take: (n) => n.endsWith(".mp4") })
  if (oldFilms.files) kinds.film = { bytes: (kinds.film?.bytes ?? 0) + oldFilms.bytes, files: (kinds.film?.files ?? 0) + oldFilms.files }
  const proxyBytes = Object.values(kinds).reduce((n, k) => n + k.bytes, 0)
  const mezz = await tally(MEZZ_DIR())
  const trash = await tally(holdingDir())
  // this computer's own raea cloud: its files (a file moved in from v2 is an APFS clone of the original, so it and
  // Projects' files can count the same bytes), its database, and the folders its agents work in
  const local = await tally(workHome())
  const cloud = await tally(CLOUD_MEDIA_DIR())
  const places: Place[] = [
    { id: "projects", label: "Projects' files", about: "Footage, renders and other media in your projects' folders. A file only in raea's cloud is a few bytes here.", ...projects, dirs: wss.map(plain) },
    { id: "lfs", label: "Git LFS copies", about: "Git LFS keeps its own copy of every media file a project committed, beside the one in its folder.", ...lfs, dirs: lfsDirs.map(plain) },
    { id: "renders", label: "Feed renders", about: "Every render posted to the feed and every version the app rendered. A post is an APFS clone of the file it came from, sharing its space until either changes, so this and Projects' files can count the same bytes. Old and unused ones can go to the Trash below.", ...renders, dirs: [plain(RENDERS)] },
    { id: "drafts", label: "Drafts", about: "Drafts of unsaved edits, a scene's ranges and the pictures sent with notes. Made again when they're wanted.", ...drafts, dirs: draftDirs.map(plain) },
    { id: "proxies", label: "Light copies", about: "Small stills, 540-line videos, sounds' peaks and scene films, made once so heavy files open at once. Kept under their limit (Settings → General).", bytes: proxyBytes, files: Object.values(kinds).reduce((n, k) => n + k.files, 0), dirs: [plain(store.dir)], kinds },
    { id: "mezz", label: "Playback copies", about: "raea's ProRes copies of long-GOP footage for smooth playing and scrubbing. Made again when they're wanted.", ...mezz, dirs: [plain(MEZZ_DIR())] },
    { id: "local", label: "This computer's workspaces", about: "The projects, files and renders of the workspaces kept on this computer. They are here only: nothing copies them to raea's cloud.", ...local, dirs: [plain(workHome())] },
    { id: "cloud", label: "Cloud videos", about: "raea cloud's videos downloaded to play here. Fetched again when they're wanted.", ...cloud, dirs: [plain(CLOUD_MEDIA_DIR())] },
    { id: "trash", label: "Moved out of the way", about: "Files raea moved to its own holding folder. They come back with Put back.", ...trash, dirs: [plain(holdingDir())] },
  ]
  return { at: Date.now(), places, total: places.reduce((n, p) => n + p.bytes, 0), disk: (await disk()) ?? null }
}

let last: { at: number; got: Promise<Usage> } | null = null
/** The places, measured at most once a minute (a walk of a big root takes seconds); `fresh` measures again. */
export function usage(fresh = false): Promise<Usage> {
  if (!fresh && last && Date.now() - last.at < 60_000) return last.got
  const got = measure()
  last = { at: Date.now(), got }
  got.catch(() => (last = null))
  return got
}
