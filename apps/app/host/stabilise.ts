// A clip's picture held steady (raea docs/timeline.feature TL7k, CapCut's Stabilize): its frames read small from its
// own file (`raea media still`, a few at once, each only until the next is read against it), its shake found and
// smoothed away by its level (shake.ts), and the move for each frame kept as a file of the project's
// (media/stabilise/, named by the source as it is, the frames read and the level), which the player wears under the
// clip's own placement. Asked again, it is the kept file. A composition's footage (its <Video>'s file, read whole) is
// held steady in a copy instead, which raea renders from the file with each frame's move (steady/ in its media
// folder): the <Video> plays the copy, so a draft and an export show it as any file (host/sequences.ts steady).
import { createHash } from "node:crypto"
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileOfUrl } from "./colour.ts"
import { type Probe, pngPixels, probe, raea, rateOf } from "./media.ts"
import { compositionMedia, inMediaFolder } from "./media-in.ts"
import { existingProjectDir } from "./projects.ts"
import { frameMove, type Gray, LEVELS, type Level, type Steady, type Step, steady } from "./shake.ts"
import { osWords } from "../src/lib/machine.ts"

/** How wide the frames are read: a turn of a tenth of a degree moves the grid's outer blocks a fifth of a pixel. */
export const WIDTH = 320
/** The most frames read for a clip; a longer one is read every few frames and the moves between drawn in. */
export const MOST_READ = 1800
/** Frames read at once (each a `raea media still`). */
const AT_ONCE = 8

export interface StabiliseAsk {
  workspace?: unknown
  project?: unknown
  /** the clip's picture as the player shows it: the film's (/media/...) or a project's file (/host/asset?...) */
  url?: unknown
  /** the part of it the clip shows, in seconds of its file */
  from?: unknown
  to?: unknown
  /** one of LEVELS */
  level?: unknown
  /** or a composition's footage (its .tsx in the project): its file by its path in the composition's media folder,
   *  read whole, and held steady in a copy kept beside it there */
  tsx?: unknown
  file?: unknown
}

export interface Stabilised {
  /** the kept moves, a file of the project's */
  path: string
  zoom: number
  /** frames of the source it holds steady, and how many of them were read */
  frames: number
  read: number
  /** a composition's footage: its steadied copy, a path in the composition's media folder */
  copy?: string
}

type Deps = {
  dirOf?: (workspace: string, project: string) => Promise<string | null>
  probe?: (file: string) => Promise<Probe>
  /** a frame at `at` seconds, `width` px wide, as grey */
  frame?: (file: string, at: number, width: number) => Promise<Gray>
  /** the steadied copy of `file` (its path in `media`) written to `out` (raea renders it: steadyCopy) */
  copy?: (media: string, file: string, held: Steady, p: Probe, out: string) => Promise<void>
}

/** A frame read small through `raea media still`, as grey. */
async function stillGray(file: string, at: number, width: number): Promise<Gray> {
  const dir = mkdtempSync(path.join(os.tmpdir(), "raea-steady-"))
  try {
    const png = path.join(dir, "f.png")
    await raea(["media", "still", file, "--at", at.toFixed(4), "--width", String(width), "-o", png])
    const p = pngPixels(png)
    const data = new Uint8Array(p.w * p.h)
    for (let i = 0; i < p.w * p.h; i++) {
      const o = i * p.ch
      data[i] = p.ch < 3 ? p.data[o] : Math.round(0.299 * p.data[o] + 0.587 * p.data[o + 1] + 0.114 * p.data[o + 2])
    }
    return { w: p.w, h: p.h, data }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** POST /host/stabilise: the clip's shake found and the moves that hold it steady kept, at its level. */
export async function stabilise(b: StabiliseAsk, media: string, deps: Deps = {}): Promise<Stabilised> {
  const level = String(b.level ?? "") as Level
  if (!(level in LEVELS)) throw new Error(`a level is ${Object.keys(LEVELS).join(", ")}: ${JSON.stringify(b.level)} isn't one`)
  const dirOf = deps.dirOf ?? existingProjectDir
  const dir = await dirOf(String(b.workspace ?? ""), String(b.project ?? "")).catch(() => null)
  if (!dir) throw new Error(osWords("this Mac hasn't the project's folder"))
  const into = b.tsx === undefined ? null : compositionMedia(dir, String(b.tsx))
  const source = into ? inMediaFolder(into, String(b.file ?? "")) : await fileOfUrl(String(b.url ?? ""), media, dirOf)
  if (!source) throw new Error(osWords(`${String(into ? b.file : b.url)} isn't a picture on this Mac`))
  const p = await (deps.probe ?? probe)(source)
  if (!p.video) throw new Error(`${path.basename(source)} has no moving picture to hold steady`)
  const fps = rateOf(p.video)
  const num = (v: unknown, or: number) => (typeof v === "number" && Number.isFinite(v) ? v : or)
  // (a composition's whole file: its <Video> may be trimmed out again later, and plays the copy wherever it starts)
  const from = into ? 0 : Math.min(p.duration, Math.max(0, num(b.from, 0))), to = into ? p.duration : Math.min(p.duration, Math.max(from, num(b.to, p.duration)))
  const first = Math.floor(from * fps + 1e-6), frames = Math.max(2, Math.ceil(to * fps - 1e-6) - first)
  const every = Math.max(1, Math.ceil(frames / MOST_READ))
  // named by the source as it is now, the frames it holds and the level
  const s = statSync(source)
  const key = createHash("sha1").update(JSON.stringify([source, s.size, s.mtimeMs, first, frames, fps, level, WIDTH])).digest("hex").slice(0, 10)
  const base = path.basename(source).replace(/\.[^.]+$/, "").replace(/[^A-Za-z0-9_-]+/g, "-").slice(0, 40) || "clip"
  const rel = into ? `steady/${base}-${level}-${key}.json` : `media/stabilise/${base}-${level}-${key}.json`
  const file = path.join(into ?? dir, rel)
  const copy = into ? rel.replace(/\.json$/, ".mp4") : undefined
  // the copy rendered once the moves are kept (and again, were it lost)
  const copied = async (held: Steady) => {
    if (!into || !copy || existsSync(path.join(into, copy))) return
    await (deps.copy ?? steadyCopy)(into, path.relative(into, source).split(path.sep).join("/"), held, p, path.join(into, copy))
  }
  const read = Math.floor((frames - 1) / every) + 1
  if (existsSync(file)) {
    const kept = JSON.parse(readFileSync(file, "utf8")) as Steady
    await copied(kept)
    return { path: rel, zoom: kept.zoom, frames, read, ...(copy && { copy }) }
  }
  // the frames read, a few at once, each kept only until the next has been read against it
  const at = (f: number) => Math.min(p.duration - 0.5 / fps, (f + 0.5) / fps)
  const grab = deps.frame ?? stillGray
  const moves: Step[] = []
  let last: Gray | undefined
  for (let i = 0; i < read; i += AT_ONCE) {
    const batch = await Promise.all(Array.from({ length: Math.min(AT_ONCE, read - i) }, (_, k) => grab(source, at(first + (i + k) * every), WIDTH)))
    for (const g of batch) {
      if (last && (g.w !== last.w || g.h !== last.h)) throw new Error(`${path.basename(source)}'s frames change size; it can't be held steady`)
      if (last) moves.push(frameMove(last, g))
      last = g
    }
  }
  const held = steady(moves, { w: last!.w, h: last!.h, fps, from: first, frames, every, level })
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(held))
  await copied(held)
  return { path: rel, zoom: held.zoom, frames, read, ...(copy && { copy }) }
}

/** The steadied copy of a composition's footage: raea renders a composition that plays the file (its path in the media
 *  folder `media`) with each frame's move, as the player wears it (src/timeline/steady.ts steadyStyle), at the file's
 *  size, rate and length, its sound kept. Written beside `out` and put in place once whole. */
export async function steadyCopy(media: string, file: string, held: Steady, p: Probe, out: string): Promise<void> {
  const v = p.video!
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2)
  const tmp = mkdtempSync(path.join(os.tmpdir(), "raea-steady-copy-"))
  try {
    // the composition beside a link to the media folder, so its staticFile finds the file
    symlinkSync(media, path.join(tmp, "media"))
    writeFileSync(path.join(tmp, "steady.tsx"), steadyTsx(file, held, { w: even(v.width), h: even(v.height), fps: rateOf(v), frames: Math.max(1, Math.round(p.duration * rateOf(v))) }))
    // rendered beside it (with its render.json, which goes with the folder), then put in place whole
    const made = path.join(tmp, "copy.mp4")
    await raea(["render", path.join(tmp, "steady.tsx"), "-o", made, "--quality", "high"])
    mkdirSync(path.dirname(out), { recursive: true })
    try {
      renameSync(made, out)
    } catch {
      copyFileSync(made, out)
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

/** The composition that draws a steadied copy: frame f of it is frame f of the file, moved by its move. */
export function steadyTsx(file: string, held: Steady, o: { w: number; h: number; fps: number; frames: number }): string {
  const r = (v: number) => Math.round(v * 1e4) / 1e4
  return `import { AbsoluteFill, Composition, Video, registerRoot, staticFile, useCurrentFrame } from "raea";

// each frame of ${file}'s move against its camera's shake: [x, y] shares of the frame, a turn in degrees (from frame ${held.from})
const AT: [number, number, number][] = ${JSON.stringify(held.at.map(([x, y, d]) => [r(x), r(y), r(d)]))};

function Steady() {
  const f = useCurrentFrame();
  const [x, y, deg] = AT[Math.max(0, Math.min(AT.length - 1, f - ${held.from}))];
  return (
    <AbsoluteFill style={{ background: "#000", overflow: "hidden" }}>
      <AbsoluteFill style={{ transform: \`scale(${held.zoom}) translate(\${x * 100}%, \${y * 100}%) rotate(\${deg}deg)\` }}>
        <Video src={staticFile(${JSON.stringify(file)})} style={{ width: "100%", height: "100%" }} />
      </AbsoluteFill>
    </AbsoluteFill>
  );
}

registerRoot(() => <Composition id="steady" component={Steady} durationInFrames={${o.frames}} fps={${o.fps}} width={${o.w}} height={${o.h}} />);
`
}
