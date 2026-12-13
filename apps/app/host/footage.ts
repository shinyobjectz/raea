// Footage into a project (Shane 11-14: "how to manually pull apfs source clips for a project into one, do i drag it
// into source or how does it work"; docs/storage.md). raea's window takes no drops from Finder, and its file picker
// passes every byte through the page, so footage comes in by path: the host's own chooser (or an agent's paths), a
// dry run that says what it will cost, then each clip cloned into the project's assets/footage/. On the same APFS
// volume a clone shares the clip's blocks and takes no space until one of them changes; from another disk it's a
// copy, and a copy that would leave this computer under its reserve is refused. Footage that should stay where it is (a
// drive, an archive) is linked as a library instead, and never copied.
//   POST /host/assets {op: "footage", workspace, project, files?}   the dry run (no files: the chooser asks first)
//   POST /host/assets {op: "footage-add", workspace, project, files}  the clips cloned in: {added}
import { execFile } from "node:child_process"
import { existsSync, mkdirSync, statfsSync, statSync } from "node:fs"
import { readdir, rename, rm } from "node:fs/promises"
import path from "node:path"
import { cloneFileAsync } from "./clonefile.ts"
import { existingProjectDir } from "./projects.ts"
import { osWords } from "../src/lib/machine.ts"

/** Where footage, sound and stills land in a project; any other file a project uses (a model, a font, a document)
 *  lands in assets/ itself (Source's Add and a drop: src/compositions/AddFiles.tsx). */
export const FOOTAGE = "assets/footage"
const OTHERS = "assets"
const VIDEO = /\.(mp4|mov|m4v|mxf|mkv|webm|avi|braw|r3d|mts|m2ts|wav|aiff?|m4a|mp3|flac|png|jpe?g|tiff?|exr|dng|heic)$/i
const OTHER = /\.(glb|gltf|fbx|obj|usdz?|ply|splat|spz|vrm|blend|ttf|otf|woff2?|svg|gif|webp|avif|hdr|pdf|md|txt|fountain|srt|vtt|csv|json|lut|cube)$/i
const USED = (p: string) => VIDEO.test(p) || OTHER.test(p)
/** the folder in the project a file lands in */
export const landsIn = (p: string) => (VIDEO.test(p) ? FOOTAGE : OTHERS)
const NOT_USED = "isn't a file a project uses: footage, a sound, a still, a model, a font or a document"

/** Free space left after a copy never goes under this: a tenth of the disk, at least 20 GB (the engine's own reserve). */
export const reserveFor = (total: number) => Math.max(20 * 1024 ** 3, total / 10)

export interface Clip {
  from: string
  /** its path in the project, from the project's folder */
  to: string
  bytes: number
  /** cloned on the same volume (no space), or copied from another */
  clone: boolean
}

export interface FootagePlan {
  dir: string
  clips: Clip[]
  /** bytes all the clips are */
  bytes: number
  /** bytes the disk loses: the copies' (clones take none) */
  costs: number
  free: number
  reserve: number
  /** why it can't go ahead, when it can't */
  refused?: string
  /** what was left out, and why */
  skipped: { from: string; why: string }[]
}

/** The files the person picks, by the system's chooser (osascript): footage files, or a folder of them. Tests and
 *  agents give paths instead (RAEA_FOOTAGE_PICK: one path a line, for a test's own folder). */
export function chooseFootage(): Promise<string[]> {
  if (process.env.RAEA_FOOTAGE_PICK) return Promise.resolve(process.env.RAEA_FOOTAGE_PICK.split("\n").filter(Boolean))
  if (process.platform !== "darwin") return Promise.reject(new Error("the chooser is macOS only for now; give the clips' paths"))
  const script = `set picked to choose file with prompt "Files to add to the project" with multiple selections allowed
set out to ""
repeat with f in picked
set out to out & POSIX path of f & linefeed
end repeat
out`
  return new Promise((ok) => execFile("osascript", ["-e", script], (e, out) => ok(e ? [] : out.split("\n").map((l) => l.trim()).filter(Boolean))))
}

/** Each file a path names: the file, or a folder's footage files (one level of subfolders). */
async function expand(p: string): Promise<{ files: string[]; skipped: { from: string; why: string }[] }> {
  const s = statSync(p, { throwIfNoEntry: false })
  if (!s) return { files: [], skipped: [{ from: p, why: "isn't there" }] }
  if (s.isFile()) return USED(p) ? { files: [p], skipped: [] } : { files: [], skipped: [{ from: p, why: NOT_USED }] }
  const files: string[] = []
  for (const e of await readdir(p, { withFileTypes: true })) {
    if (e.name.startsWith(".")) continue
    if (e.isFile() && USED(e.name)) files.push(path.join(p, e.name))
    else if (e.isDirectory()) for (const f of await readdir(path.join(p, e.name)).catch(() => [])) if (!f.startsWith(".") && USED(f)) files.push(path.join(p, e.name, f))
  }
  return { files, skipped: [] }
}

/** The dry run: each clip, where it lands, and whether it's a clone or a copy. */
export async function planFootage(dir: string, given: string[], o: { disk?: (d: string) => { bavail: number | bigint; bsize: number | bigint; blocks: number | bigint }; devOf?: (p: string) => number } = {}): Promise<FootagePlan> {
  const disk = o.disk ?? ((d: string) => statfsSync(d))
  const devOf = o.devOf ?? ((p: string) => statSync(p).dev)
  const skipped: FootagePlan["skipped"] = []
  const files: string[] = []
  for (const p of given.map((g) => path.resolve(g))) {
    const x = await expand(p)
    files.push(...x.files)
    skipped.push(...x.skipped)
  }
  const inProject = (f: string) => !path.relative(dir, f).startsWith("..")
  const dev = devOf(existsSync(path.join(dir, FOOTAGE)) ? path.join(dir, FOOTAGE) : dir)
  const taken = new Set<string>()
  const clips: Clip[] = []
  for (const f of new Set(files)) {
    if (inProject(f)) {
      skipped.push({ from: f, why: "is in the project already" })
      continue
    }
    const s = statSync(f)
    // the name kept; a second clip by the same name gets -2, as the Finder does. Names are compared case-folded, as
    // a Mac's disk compares them: A001.MOV and a001.mov can't both be in one folder
    const ext = path.extname(f)
    const stem = path.basename(f, ext)
    const folder = landsIn(f)
    const into = path.join(dir, folder)
    let name = `${stem}${ext}`
    const fold = (n: string) => `${folder}/${n.normalize("NFC").toLowerCase()}`
    for (let n = 2; taken.has(fold(name)) || existsSync(path.join(into, name)); n++) name = `${stem}-${n}${ext}`
    taken.add(fold(name))
    clips.push({ from: f, to: `${folder}/${name}`, bytes: s.size, clone: devOf(f) === dev })
  }
  const st = disk(dir)
  const free = Number(st.bavail) * Number(st.bsize)
  const total = Number(st.blocks) * Number(st.bsize)
  const reserve = reserveFor(total)
  const costs = clips.filter((c) => !c.clone).reduce((n, c) => n + c.bytes, 0)
  const refused = !clips.length ? "Nothing to add." : costs && free - costs < reserve ? osWords(`Copying these from another disk takes ${gb(costs)}, which would leave this Mac under ${gb(reserve)} free. Link the folder as a library instead: the clips stay where they are.`) : undefined
  return { dir, clips, bytes: clips.reduce((n, c) => n + c.bytes, 0), costs, free, reserve, skipped, ...(refused ? { refused } : {}) }
}

const gb = (n: number) => `${(n / 1024 ** 3).toFixed(n < 10 * 1024 ** 3 ? 1 : 0)} GB`

/** The clips in: each cloned (or copied, from another disk) into assets/footage/ (any other file into assets/), after the dry run again. Each is
 *  written under a hidden .part name and renamed when it's whole, so a copy that stops (the drive pulled, the Mac
 *  asleep) never leaves a clip that looks complete, for Sync to send. */
export async function addFootage(dir: string, files: string[], o: Parameters<typeof planFootage>[2] & { clone?: (from: string, to: string) => Promise<void> } = {}): Promise<{ added: Clip[]; plan: FootagePlan }> {
  const plan = await planFootage(dir, files, o)
  if (plan.refused) throw new Error(plan.refused)
  const added: Clip[] = []
  for (const c of plan.clips) {
    const to = path.join(dir, c.to)
    mkdirSync(path.dirname(to), { recursive: true })
    // never over a file: one there since the dry run keeps its place
    if (existsSync(to)) continue
    const part = path.join(path.dirname(to), `.${path.basename(to)}.part`)
    try {
      await (o.clone ?? cloneFileAsync)(c.from, part)
      await rename(part, to)
    } catch (e) {
      await rm(part, { force: true })
      throw e
    }
    added.push(c)
  }
  return { added, plan }
}

/** POST /host/assets {op: "footage" | "footage-add", workspace, project, files?}. */
export async function footage(b: { op?: unknown; workspace?: unknown; project?: unknown; files?: unknown }, dirOf = existingProjectDir): Promise<unknown> {
  const dir = await dirOf(String(b.workspace ?? ""), String(b.project ?? "")).catch(() => null)
  if (!dir) throw new Error(osWords("This project's folder isn't on this Mac."))
  let files = (Array.isArray(b.files) ? b.files : []).filter((f): f is string => typeof f === "string" && path.isAbsolute(f))
  if (b.op === "footage-add") return addFootage(dir, files)
  if (!files.length) files = await chooseFootage()
  if (!files.length) return { dir, clips: [], bytes: 0, costs: 0, free: 0, reserve: 0, skipped: [], chose: false }
  return planFootage(dir, files)
}
