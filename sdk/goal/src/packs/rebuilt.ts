// The rebuilt pack: a piece made from a game's kit (raea-game-kit, integrations/decompose DC4) is the game rebuilt from
// its scenes, not its store screenshots or a screen capture with stock overlays on top (Shane, on a decomposed-ads
// round that was screenshots under overlays: "what makes decompose effective is actually deconstructing the app
// assets and rebuilding them"; docs/system/broken.tsv B109). Measured on each cut's render manifest,
// frame by frame: the share of the frame its videos and pictures (an <img>, a CSS background image) cover, unless the
// file is one of the kit's scenes or something raea rendered (a render manifest beside it). A cut most of whose frames
// are mostly such pictures is an error; words set in no face of their own or a stock one are a warning.
import { existsSync, readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { check, found } from "raea/check"
import type { FileFacts, Manifest } from "../facts.ts"
import { bookkeeping } from "./naming.ts"

/** a frame this much covered by pictures and videos from outside is drawn from them */
export const COVERED = 0.5
/** a cut with more than this share of its frames drawn from them is an error */
export const CAPTURED = 0.5
/** the faces a piece reaches for when it styles nothing: the renderer's default and the system ones */
const STOCK = /^(arial|helvetica( neue)?|inter|roboto|system-ui|-apple-system|sans-serif|serif|segoe ui|sf pro( display| text)?|open sans|times( new roman)?)$/i

type Box = { box?: number[]; opacity?: number; src?: string; kind?: string }
type Frame = { frame: number; videos?: Box[]; pictures?: Box[]; text?: { text?: string; family?: string; caption?: boolean; opacity?: number }[] }

/** the kits in a project (kits/NAME/kit.json, a link into the box's cache as raea-game-kit leaves it, or a kit
 *  fetched from the library elsewhere in the folder), each with how many scenes it carries */
export function kitsIn(root: string, depth = 3): { dir: string; scenes: number; schema: number }[] {
  const out: { dir: string; scenes: number; schema: number }[] = []
  const walk = (dir: string, d: number) => {
    let names: string[]
    try {
      names = readdirSync(dir)
    } catch {
      return
    }
    if (names.includes("kit.json")) {
      try {
        const k = JSON.parse(readFileSync(path.join(dir, "kit.json"), "utf8")) as { schema?: number; scenes?: unknown[]; entities?: unknown[]; game?: unknown }
        if (k.game !== undefined || k.entities !== undefined) out.push({ dir: path.relative(root, dir) || ".", scenes: k.scenes?.length ?? 0, schema: k.schema ?? 0 })
      } catch {
        // a kit.json half written, or not a kit's: no kit here
      }
      return
    }
    if (d === 0) return
    for (const n of names) if (!n.startsWith(".") && !["node_modules", "out", "review"].includes(n)) walk(path.join(dir, n), d - 1)
  }
  walk(root, depth)
  return out
}

/** a picture or clip raea drew from the game: one of a kit's scenes, or a file raea rendered (its manifest beside it) */
export function rebuiltSource(src: string | undefined, root: string): boolean {
  if (!src) return false
  const p = src.replace(/^file:\/\//, "").replace(/[?#].*$/, "")
  if (/(^|\/)kits\/[^/]+\/scenes\//.test(p)) return true
  const abs = path.isAbsolute(p) ? p : [path.join(root, p), path.join(root, "media", p), path.join(root, "public", p)].find(existsSync)
  if (!abs) return false
  const stem = abs.replace(/\.[^./]+$/, "")
  return existsSync(`${stem}.render.json`) || existsSync(`${stem}.manifest.json`)
}

/** how much of a w x h frame these boxes cover, on a 24 x 24 grid (a box over another counts once) */
export function coverage(boxes: number[][], w: number, h: number, n = 24): number {
  let on = 0
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const [x, y] = [((i + 0.5) / n) * w, ((j + 0.5) / n) * h]
      if (boxes.some(([bx, by, bw, bh]) => x >= bx && x < bx + bw && y >= by && y < by + bh)) on++
    }
  return on / (n * n)
}

/** a cut's frames drawn from pictures and clips from outside, and its words in a stock face */
export function measure(m: Manifest, root: string): { frames: number; captured: number; sources: string[]; stock: number; faces: string[] } {
  const w = m.width ?? 1080
  const h = m.height ?? 1920
  const frames = (m.frames ?? []) as Frame[]
  let captured = 0
  let stock = 0
  const sources = new Set<string>()
  const faces = new Set<string>()
  for (const f of frames) {
    const outside = [...(f.videos ?? []), ...(f.pictures ?? []).filter((p) => p.kind === "img" || p.kind === "background")]
      .filter((b) => (b.opacity ?? 1) >= 0.5 && b.box?.length === 4 && !rebuiltSource(b.src, root))
    if (coverage(outside.map((b) => b.box as number[]), w, h) >= COVERED) {
      captured++
      for (const b of outside) sources.add(b.src ? path.basename(b.src) : b.kind === "background" ? "a background image" : "an <img>")
    }
    const plain = (f.text ?? []).filter((t) => !t.caption && (t.opacity ?? 1) >= 0.5 && (t.text ?? "").trim() && (!t.family || STOCK.test(t.family.trim())))
    if (plain.length) {
      stock++
      for (const t of plain) faces.add(t.family ?? "the renderer's default face")
    }
  }
  return { frames: frames.length, captured, sources: [...sources], stock, faces: [...faces] }
}

const pc = (a: number, b: number) => `${Math.round((100 * a) / Math.max(1, b))}%`

export const rebuiltPack = check<FileFacts>(
  { id: "rebuilt", text: "a piece made from a game's kit is the game rebuilt from its scenes, not screenshots or screen captures with stock overlays", over: "file", at: ["render", "publish", "done"] },
  async (f) => {
    if (!f.made || f.kind !== "video" || bookkeeping(f.path) || !f.manifest) return
    const kits = kitsIn(f.root)
    if (!kits.length) return
    const bare = kits.filter((k) => k.scenes === 0)
    if (bare.length === kits.length)
      found({
        level: "error",
        says: `the game's kit (${bare.map((k) => k.dir).join(", ")}) carries no scenes: it was made before raea-decompose rebuilt a game's levels, characters and screens, so the piece can only be pictures of the game`,
        fix: "remake it with raea-game-kit (a kit made before scenes is remade), then stage its scenes/ (skills/raea/3d/assets.md)",
      })
    const fps = f.manifest.fps ?? f.fps ?? 30
    const m = measure(f.manifest, f.root)
    if (m.frames && m.captured / m.frames > CAPTURED)
      found({
        level: "error",
        says: `${pc(m.captured, m.frames)} of this cut's frames (${(m.captured / fps).toFixed(1)} s) are mostly pictures and clips from outside the kit's scenes (${m.sources.slice(0, 4).join(", ")}${m.sources.length > 4 ? "..." : ""}): a decomposed piece rebuilds the game from its own scenes, it does not show its store screenshots or a capture of it`,
        fix: "stage the kit's scenes with <Model> under the game's camera (its levels, characters and clips, moved and directed), keeping a screenshot or capture for a beat at most",
      })
    if (m.stock / Math.max(1, m.frames) > 0.1)
      found({
        level: "warn",
        says: `words over ${pc(m.stock, m.frames)} of the cut's frames are set in ${m.faces.slice(0, 3).join(", ")}: stock, unstyled overlays on a game the kit gives its own look`,
        fix: "design the type for this game (a face, weight, colour and treatment taken from its art and UI), or let the staged game carry the beat",
      })
  },
)
