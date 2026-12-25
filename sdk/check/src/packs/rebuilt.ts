// The rebuilt pack: a piece made from a game's kit (raea-game-kit, integrations/decompose DC4) is the game rebuilt from
// its scenes, not its store screenshots or a screen capture with stock overlays on top (Shane, on a decomposed-ads
// round that was screenshots under overlays: "what makes decompose effective is actually deconstructing the app
// assets and rebuilding them"; docs/system/broken.tsv B109). Measured on each cut's render manifest,
// frame by frame: the share of the frame its videos and pictures (an <img>, a CSS background image) cover, unless the
// file is one of the kit's scenes or something raea rendered (a render manifest beside it). A cut most of whose frames
// are mostly such pictures is an error; words set in no face of their own or a stock one are a warning. And the game
// staged, not stood still (B140, a decomposed round whose cuts moved only the camera over the kit's characters and
// put "BOSS CRUSHED" over a boss that never moved): from the render's models (raea-sys-faults stage::Mounts), a cut
// whose kit scenes never move or play a clip, or whose words claim something happened (a boss crushed, a level won)
// with nothing of the kit showing it then (one of its effects coming in with the words, or the clip of it: something
// merely moving isn't it, B144), is an error in a cut (out/cuts/), a warning elsewhere. A merge, a tier or an upgrade
// claimed (B158, a merge game's round put "TIER 2 VEGGIE" over one unit standing alone) is shown only by the kit's own
// merge: a clip or an effect of it, never another. And each ad its own end card: a cut ending on the same card as
// another ad of the set (the same words and the same pictures and scenes in its last second) is a warning.
import { existsSync, readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { check, found } from "raea/check"
import { type FileFacts, type Manifest, manifestOf } from "../facts.ts"
import { adOf, bookkeeping } from "./naming.ts"

/** a frame this much covered by pictures and videos from outside is drawn from them */
export const COVERED = 0.5
/** a cut with more than this share of its frames drawn from them is an error */
export const CAPTURED = 0.5
/** the faces a piece reaches for when it styles nothing: the renderer's default and the system ones */
const STOCK = /^(arial|helvetica( neue)?|inter|roboto|system-ui|-apple-system|sans-serif|serif|segoe ui|sf pro( display| text)?|open sans|times( new roman)?)$/i

type Box = { box?: number[]; opacity?: number; src?: string; kind?: string }
/** a model the render showed (raea-sys-faults stage::Mounts): its frames, whether it moved in the world, its clips,
 *  and the runs of frames where it did either */
export type Shown = { src: string; first: number; last: number; moved: boolean; clips: string[]; active: [number, number][] }
/** a kit's scene: its role (level, character, prop, effect, screen, scene) and its clips */
type Scene = { name: string; role: string; model: string; animations?: string[] }
/** words that say something happened in the game: a boss crushed, a level won, a combo */
export const CLAIM = /\b(crush(ed|es)?|smash(ed)?|defeat(ed)?|destroy(ed)?|beat(en)?|kill(ed)?|k\.?o\.?|knock(ed)? out|win(s|ner)?|won|victory|clear(ed|s)?|wiped? out|combo|level(ed)? up|unlock(ed)?|explod(e|ed)|boom|perfect|streak|merge[ds]?|merging|upgrade[ds]?|tier(s|ed)?|evolv(e[ds]?|ing))\b/i
/** a clip that is what such words claim: a defeat, a win, a merge (not an idle, a walk or an attack) */
export const OUTCOME = /die|death|dead|defeat|destroy|explo|victor|celebrat|merge|upgrade|evolv|level.?up|^win/i
/** words that claim a merge: two made one, a tier reached, an upgrade */
export const MERGE = /\b(merge[ds]?|merging|upgrade[ds]?|upgrading|tier(s|ed)?|evolv(e[ds]?|ing)|level(ed)? up)\b/i
/** a kit's clip or effect that is its merge (its name says so): the only thing that shows such words */
export const MERGED = /merg|upgrad|evolv|tier|level.?up|combin|fus(e|ion)/i
type Frame = { frame: number; videos?: Box[]; pictures?: Box[]; text?: { text?: string; family?: string; caption?: boolean; opacity?: number }[] }

/** the kits in a project (kits/NAME/kit.json, a link into the computer's cache as raea-game-kit leaves it, or a kit
 *  fetched from the library elsewhere in the folder), each with how many scenes it carries */
export function kitsIn(root: string, depth = 3): { dir: string; scenes: Scene[]; schema: number }[] {
  const out: { dir: string; scenes: Scene[]; schema: number }[] = []
  const walk = (dir: string, d: number) => {
    let names: string[]
    try {
      names = readdirSync(dir)
    } catch {
      return
    }
    if (names.includes("kit.json")) {
      try {
        const k = JSON.parse(readFileSync(path.join(dir, "kit.json"), "utf8")) as { schema?: number; scenes?: Scene[]; entities?: unknown[]; game?: unknown }
        if (k.game !== undefined || k.entities !== undefined) out.push({ dir: path.relative(root, dir) || ".", scenes: k.scenes ?? [], schema: k.schema ?? 0 })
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

/** every kit's scenes in a project, by their model's file name (a scene is staged from a copy in media/) */
export const kitScenes = (root: string) => new Map(kitsIn(root).flatMap((k) => k.scenes.filter((s) => s.model).map((s): [string, Scene] => [path.basename(s.model), s])))

/** how a cut stages the game: the kit's scenes it shows, whether any of them ever moves or plays a clip, its words that
 *  claim something happened with nothing of the kit showing it while they show, and of those that claim a merge, the
 *  ones its merge (a clip or an effect named for it) doesn't show then, with whether the kit has a merge at all */
export function staging(m: Manifest & { models?: Shown[] }, scenes: Map<string, Scene>): { shown: string[]; still: boolean; claims: string[]; merges: string[]; merger: boolean } {
  const kit = (m.models ?? []).flatMap((x) => {
    const s = scenes.get(path.basename(x.src))
    return s ? [{ ...x, role: s.role, name: s.name }] : []
  })
  const still = kit.length > 0 && kit.every((x) => !x.moved && !x.clips.length)
  // each claim's frames, and whether the kit shows it then: an effect coming in, the clip of it (no effects: any move)
  const said = new Map<string, [number, number]>()
  for (const f of (m.frames ?? []) as Frame[])
    for (const t of f.text ?? []) {
      const words = (t.text ?? "").trim()
      if ((t.opacity ?? 1) < 0.5 || !CLAIM.test(words) || words.split(/\s+/).length > 6) continue
      const r = said.get(words)
      said.set(words, r ? [Math.min(r[0], f.frame), Math.max(r[1], f.frame)] : [f.frame, f.frame])
    }
  const over = (a: number, b: number, c: number, d: number) => a <= d && c <= b
  const [lead, bursts] = [m.fps ?? 30, [...scenes.values()].some((s) => s.role === "effect")]
  const backed = ([a, b]: [number, number]) => kit.some((x) => (x.role === "effect" && over(a - lead, b, x.first, x.first)) || x.active.some(([c, d]) => over(a, b, c, d) && (!bursts || x.clips.some((y) => OUTCOME.test(y)))))
  // a merge is shown by the kit's merge alone: its effect coming in, or its clip playing, with the words
  const merged = ([a, b]: [number, number]) => kit.some((x) => (x.role === "effect" && MERGED.test(x.name) && over(a - lead, b, x.first, x.first)) || x.active.some(([c, d]) => over(a, b, c, d) && x.clips.some((y) => MERGED.test(y))))
  const merger = [...scenes.values()].some((s) => (s.role === "effect" && MERGED.test(s.name)) || (s.animations ?? []).some((y) => MERGED.test(y)))
  const [claimed, merges] = [[...said].filter(([w]) => !MERGE.test(w)), [...said].filter(([w]) => MERGE.test(w))]
  return {
    shown: [...new Set(kit.map((x) => x.name))],
    still,
    claims: kit.length ? claimed.filter(([, r]) => !backed(r)).map(([w]) => w) : [],
    merges: kit.length ? merges.filter(([, r]) => !merged(r)).map(([w]) => w) : [],
    merger,
  }
}

/** a cut's end card: what its last second shows, read together (its words other than captions, and the pictures,
 *  clips and scenes under them), or null when it shows nothing to read */
export function endCard(m: Manifest & { models?: Shown[] }): string | null {
  const frames = (m.frames ?? []) as Frame[]
  if (!frames.length) return null
  const lastFrame = Math.max(...frames.map((f) => f.frame))
  const from = lastFrame - (m.fps ?? 30) + 1
  const seen = new Set<string>()
  for (const f of frames.filter((x) => x.frame >= from)) {
    for (const t of f.text ?? []) if (!t.caption && (t.opacity ?? 1) >= 0.5 && (t.text ?? "").trim()) seen.add(`w:${(t.text ?? "").trim().replace(/\s+/g, " ").toLowerCase()}`)
    for (const b of [...(f.videos ?? []), ...(f.pictures ?? [])]) if (b.src && (b.opacity ?? 1) >= 0.5) seen.add(`p:${path.basename(b.src)}`)
  }
  for (const x of m.models ?? []) if (x.last >= from && x.first <= lastFrame) seen.add(`m:${path.basename(x.src)}`)
  return [...seen].some((k) => k.startsWith("w:")) ? [...seen].sort().join("\n") : null
}

/** each manifest's end card, by its file, for this process */
const cards = new Map<string, string | null>()
/** the other ads' cuts beside a cut (out/cuts/) that end on the same card it does */
export function sameCard(abs: string, card: string): string[] {
  const dir = path.dirname(abs)
  let names: string[]
  try {
    names = readdirSync(dir)
  } catch {
    return []
  }
  return names
    .filter((n) => /\.(mp4|mov|webm)$/i.test(n) && adOf(n) !== adOf(abs) && !bookkeeping(n))
    .filter((n) => {
      const p = path.join(dir, n)
      if (!cards.has(p)) {
        const m = manifestOf(p)
        cards.set(p, m ? endCard(m) : null)
      }
      return cards.get(p) === card
    })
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
    const bare = kits.filter((k) => !k.scenes.length)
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
    const st = staging(f.manifest, kitScenes(f.root))
    const level = /(^|\/)out\/cuts\//.test(f.path) ? "error" : "warn"
    if (st.still)
      found({
        level,
        says: `the kit's scenes in this cut (${st.shown.slice(0, 4).join(", ")}) never move or play a clip: the camera moves over the game standing still, a diorama of it, not the game played`,
        fix: "stage it: its characters play their clips (`animation`, the clips in the kit's scenes/ID.json) and move (`position`, or `nodes` by name), its effects fire where something lands (skills/raea/3d/assets.md)",
      })
    if (st.claims.length)
      found({
        level,
        says: `${st.claims.map((c) => `“${c}”`).join(", ")} ${st.claims.length === 1 ? "says" : "say"} something happened in the game, and the kit doesn't show it then: none of its effects comes in with the words, and nothing plays the clip of it (a defeat, a win, a merge); something merely moving isn't it`,
        fix: "show what the words claim, as the game shows it: the character's clip for it (a hit, a defeat, a win) and the kit's effect scenes over it, timed to the words; or take the words out",
      })
    if (st.merges.length)
      found({
        level,
        says: `${st.merges.map((c) => `“${c}”`).join(", ")} ${st.merges.length === 1 ? "claims" : "claim"} a merge (two made one, a tier, an upgrade), and the kit's merge doesn't show it then: ${st.merger ? "neither its merge clip plays nor its merge effect comes in with the words" : "the kit has no clip or effect of a merge"}; a unit standing, another clip or another effect isn't it`,
        fix: st.merger
          ? "play the kit's merge with the words: the units' merge or upgrade clip (scenes/ID.json) and its merge effect over them, then the unit it made; or take the words out"
          : "take the words out, or say only what the kit shows: a merge the kit didn't take from the game can't be claimed (raea-game-kit takes a game's merge clips and effects when it has them)",
      })
    const card = /(^|\/)out\/cuts\//.test(f.path) ? endCard(f.manifest) : null
    const same = card ? sameCard(f.abs, card) : []
    if (same.length)
      found({
        level: "warn",
        says: `this ad ends on the same end card as ${same.slice(0, 3).join(", ")}${same.length > 3 ? "..." : ""} (the same words, pictures and scenes in its last second): a set's ads each end on their own`,
        fix: "make each ad's end card from this game's own scenes, art and brand (its logo, its type, its colours), carrying that ad's own idea and what it showed into the call to action",
      })
    if (m.stock / Math.max(1, m.frames) > 0.1)
      found({
        level: "warn",
        says: `words over ${pc(m.stock, m.frames)} of the cut's frames are set in ${m.faces.slice(0, 3).join(", ")}: stock, unstyled overlays on a game the kit gives its own look`,
        fix: "design the type for this game (a face, weight, colour and treatment taken from its art and UI), or let the staged game carry the beat",
      })
  },
)
