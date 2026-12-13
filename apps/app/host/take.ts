// A talking take on the feed's host (raea docs/craft-system.md, phase 9c): its words heard once (parakeet-mlx, kept
// beside the take's hash), where the face is (raea-perceive see-layout on three stills), and the lines the Director
// picks turned into a tight cut: each kept sentence from its first word to its last, pauses inside it over 0.4 s cut
// out, and the words moved into the cut's frames for `raea render --words`.
import { execFile } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import path from "node:path"

import { lumaOfPng, stillsEverySecond } from "./media.ts"
import { tool } from "./tools.ts"
import { modelHere, VOICE_MODEL } from "./voice-setup.ts"
import { wordsOf, type Heard } from "../../../sdk/video/src/heard.ts"

export { wordsOf, type Heard }
export interface Sentence { i: number; start: number; end: number; text: string; words: Heard[] }
export interface Cut { segments: [number, number][]; words: { text: string; from: number; to: number }[]; frames: number; starts: { i: number; from: number }[] }

// what a take was heard as, kept between runs (not a project's: the same take can serve several)
const CACHE = () => path.join(homedir(), ".raea", "cache", "takes")
const PERCEIVE = () => process.env.RAEA_PERCEIVE_BIN ?? path.resolve(import.meta.dirname, "../../../target/release/raea-perceive")
const sh = (cmd: string, args: string[], env: Record<string, string> = {}) =>
  new Promise<string>((ok, fail) => execFile(cmd, args, { maxBuffer: 64 << 20, env: { ...process.env, ...env } }, (err, out, e) => (err ? fail(new Error(`${path.basename(cmd)}: ${(e || out).trim().split("\n").slice(-3).join(" ")}`)) : ok(out))))

/** the take's cache key: its path, size and time, so a re-export of the same file is heard again */
function keyOf(file: string) {
  const s = statSync(file)
  return createHash("sha256").update(`${path.resolve(file)}|${s.size}|${s.mtimeMs}`).digest("hex").slice(0, 16)
}

/** The take's sentences with their words, in its own seconds; heard once and kept. */
export async function transcribe(file: string): Promise<Sentence[]> {
  const dir = path.join(CACHE(), keyOf(file))
  const kept = path.join(dir, "sentences.json")
  if (existsSync(kept)) return JSON.parse(readFileSync(kept, "utf8"))
  const wav = await wavOf(file)
  // heard with the model voice setup fetches, named (not whatever this parakeet-mlx or a PARAKEET_MODEL defaults to), and
  // with no network once it's whole here: hf_hub_download otherwise asks Hugging Face about each file first
  await sh(await tool("parakeet-mlx"), ["--model", VOICE_MODEL, wav, "--output-format", "json", "--output-dir", dir], modelHere() ? { HF_HUB_OFFLINE: "1" } : {})
  const raw = JSON.parse(readFileSync(path.join(dir, "take.json"), "utf8")) as { sentences: { start: number; end: number; text: string; tokens: { text: string; start: number; end: number }[] }[] }
  const sentences = raw.sentences.map((s, i) => ({ i, start: s.start, end: s.end, text: s.text.trim(), words: wordsOf(s.tokens) })).filter((s) => s.words.length)
  writeFileSync(kept, JSON.stringify(sentences))
  return sentences
}

/** The take as 16 kHz mono WAV (what it's heard from), made once and kept beside what it was heard as. */
export async function wavOf(file: string): Promise<string> {
  const dir = path.join(CACHE(), keyOf(file))
  const wav = path.join(dir, "take.wav")
  if (existsSync(wav)) return wav
  mkdirSync(dir, { recursive: true })
  await sh(RAEA(), ["ffmpeg", "-v", "error", "-y", "-i", file, "-ac", "1", "-ar", "16000", wav])
  return wav
}

/** Where the face is, as shares of the picture ({x, y}: its centre across, its eyes down), the median of three stills. */
export async function faceOf(file: string): Promise<{ x: number; y: number }> {
  const dir = path.join(CACHE(), keyOf(file))
  const kept = path.join(dir, "face.json")
  if (existsSync(kept)) return JSON.parse(readFileSync(kept, "utf8"))
  mkdirSync(dir, { recursive: true })
  const probe = JSON.parse(await sh(RAEA(), ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "json", file])) as { format: { duration: string } }
  const len = Number(probe.format.duration)
  const stills = [0.25, 0.5, 0.75].map((k, n) => ({ at: len * k, png: path.join(tmpdir(), `take-${keyOf(file)}-${n}.png`) }))
  for (const s of stills) await sh(RAEA(), ["ffmpeg", "-v", "error", "-y", "-ss", s.at.toFixed(2), "-i", file, "-frames:v", "1", s.png])
  const seen = (await sh(PERCEIVE(), ["see-layout", ...stills.map((s) => s.png)])).trim().split("\n").map((l) => JSON.parse(l))
  const faces = seen.flatMap((j) => (j.layout?.zones ?? []).map((z: { face?: { x: number; y: number; w: number; h: number } }) => z.face).filter(Boolean)) as { x: number; y: number; w: number; h: number }[]
  const mid = (v: number[]) => v.sort((a, b) => a - b)[Math.floor(v.length / 2)]
  const face = faces.length ? { x: +mid(faces.map((f) => f.x + f.w / 2)).toFixed(3), y: +mid(faces.map((f) => f.y + f.h * 0.4)).toFixed(3) } : { x: 0.5, y: 0.35 }
  writeFileSync(kept, JSON.stringify(face))
  return face
}

/** The transcript as the Director reads it: one numbered line per sentence with its seconds. */
export const numbered = (sentences: Sentence[]) => sentences.map((s) => `${s.i}. [${s.start.toFixed(1)}-${s.end.toFixed(1)} s] ${s.text}`).join("\n")

/** The seconds a deliverable may run, from its name ("Reel · 9:16 · 20-25 s"); one length ("30 s") allows a tenth
 *  either way, and a name with no length leaves the cut free. */
export function wanted(deliverable: string): [number, number] | undefined {
  const m = deliverable.match(/(\d+(?:\.\d+)?)\s*(?:[-–]\s*(\d+(?:\.\d+)?))?\s*s\b/)
  if (!m) return undefined
  const lo = Number(m[1])
  return m[2] ? [lo, Number(m[2])] : [lo * 0.9, lo * 1.1]
}

/** The picked sentences (by number, in the order given) as a tight cut: each from its first word to its last with
 *  `pad` seconds either side, a pause inside it over `gap` seconds cut out; the words in the cut's frames. */
export function cut(sentences: Sentence[], picked: number[], fps = 30, pad = 0.06, gap = 0.4): Cut {
  const all = sentences.flatMap((s) => s.words)
  // a stretch's edges stay clear of the words either side of it, so none of an unpicked word is heard
  const before = (w: Heard) => all[all.indexOf(w) - 1]?.end ?? 0
  const after = (w: Heard) => all[all.indexOf(w) + 1]?.start ?? Infinity
  const segments: [number, number][] = []
  const kept = new Set<Heard>()
  for (const n of picked) {
    const s = sentences.find((x) => x.i === n)
    if (!s) throw new Error(`no sentence ${n} in the transcript (0 to ${sentences.length - 1})`)
    s.words.forEach((w) => kept.add(w))
    const push = (from: Heard, to: Heard) => segments.push([Math.max(0, Math.min(from.start, Math.max(from.start - pad, before(from) + 0.01))), Math.max(to.end, Math.min(to.end + pad, after(to) - 0.01))])
    let first = s.words[0]
    for (let k = 1; k < s.words.length; k++) {
      if (s.words[k].start - s.words[k - 1].end > gap) {
        push(first, s.words[k - 1])
        first = s.words[k]
      }
    }
    push(first, s.words[s.words.length - 1])
  }
  // stretches that touch in the take (the next sentence, kept) are one, so no word plays twice
  for (let k = segments.length - 1; k > 0; k--) {
    const [p, q] = [segments[k - 1], segments[k]]
    if (q[0] >= p[0] && q[0] <= p[1] + 0.15) segments.splice(k - 1, 2, [p[0], Math.max(p[1], q[1])])
  }
  const words: Cut["words"] = []
  const starts: Cut["starts"] = []
  const firsts = new Map(sentences.map((s) => [s.words[0], s.i]))
  let at = 0
  for (const [a, b] of segments) {
    for (const w of all) {
      if (!kept.has(w) || w.start < a || w.start >= b) continue
      const from = at + Math.round((w.start - a) * fps)
      words.push({ text: w.text, from, to: at + Math.round((Math.min(w.end, b) - a) * fps) })
      if (firsts.has(w)) starts.push({ i: firsts.get(w)!, from })
    }
    at += Math.max(1, Math.round((b - a) * fps))
  }
  return { segments: segments.map(([a, b]) => [+a.toFixed(3), +b.toFixed(3)]), words, frames: at, starts }
}

// ---- a take with no voice (a screen recording, b-roll): what's on screen, and a cut on the music -------------------

export interface Screen { i: number; from: number; to: number; lines: string[]; open?: [number, number]; luma?: number; headline?: string }
/** a second of a take as read: its text lines, and each one's top and height as shares of the picture */
export interface Read { lines: string[]; rows: [number, number][] }
export interface Beats { tempo: number; perBar: number; beats: number[] }
export interface Shot { screen: number; at: number; beats: number; y?: number; zoom?: number }
export interface BeatCut { segments: [number, number][]; shots: { x: number; y: number; zoom: number }[]; beats: number[]; frames: number; starts: { screen: number; beat: number; from: number }[] }

const RAEA = () => process.env.RAEA_BIN ?? "raea"

/** Whether a take has a voice to cut by: more than one word heard every five seconds. */
export const spoken = (sentences: Sentence[], seconds: number) => sentences.reduce((n, s) => n + s.words.length, 0) > seconds / 5

/** The take's length in seconds. */
export async function lengthOf(file: string) {
  const probe = JSON.parse(await sh(RAEA(), ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "json", file])) as { format: { duration: string } }
  return Number(probe.format.duration)
}

/** What a take shows, as screens: a still a second, its text read (raea-perceive read-lines), and the seconds whose
 *  text is mostly the same joined into one screen. Read once and kept. */
export async function screens(file: string): Promise<Screen[]> {
  const dir = path.join(CACHE(), keyOf(file))
  const kept = path.join(dir, "screens.json")
  const stills = path.join(dir, "stills")
  if (existsSync(kept)) {
    const ss = JSON.parse(readFileSync(kept, "utf8")) as Screen[]
    // screens kept before they knew their brightness or headline are read again
    if (ss.every((s) => s.luma && s.headline !== undefined)) return ss
  }
  mkdirSync(stills, { recursive: true })
  await stillsEverySecond(file, stills)
  const pngs = readdirSync(stills).filter((f) => f.endsWith(".png")).sort().map((f) => path.join(stills, f))
  const read = (await sh(PERCEIVE(), ["read-lines", ...pngs])).trim().split("\n").map((l) => JSON.parse(l) as { lines?: { text: string; box: number[] }[] })
  const kept2 = read.map((r) => (r.lines ?? []).filter((l) => l.text.trim().length > 2))
  const out = joinScreens(kept2.map((ls) => ({ lines: ls.map((l) => l.text.trim()), rows: ls.map((l) => [l.box[1], l.box[3]] as [number, number]) })))
  // how bright each screen is (its first still's mean luma, 0-255), for the parts' tone
  for (const s of out) s.luma = await lumaOf(pngs[s.from])
  writeFileSync(kept, JSON.stringify(out))
  return out
}

/** The tallest stretch of the picture with no text in it, top to bottom, as shares: where the picture's subject is. */
export function openOf(rows: [number, number][]): [number, number] {
  const edges = [...rows.map(([y, h]) => [y, y + h]), [1, 1]].sort((a, b) => a[0] - b[0])
  let best: [number, number] = [0, 0]
  let at = 0
  for (const [top, bottom] of edges) {
    if (top - at > best[1] - best[0]) best = [at, top]
    at = Math.max(at, bottom)
  }
  return [+best[0].toFixed(2), +best[1].toFixed(2)]
}

/** A picture's mean luma, 0 to 255 (as ffmpeg's signalstats reads it: media.ts) */
async function lumaOf(png: string) {
  return Math.round(lumaOfPng(png))
}

/** The parts' tone for shots of these screens: "light" when most of them are bright screens (dark type reads there). */
export function toneOf(ss: Screen[], shots: { screen: number }[]): "light" | "dark" {
  const l = shots.map((sh) => ss.find((s) => s.i === sh.screen)?.luma ?? 0).sort((a, b) => a - b)
  return (l[Math.floor(l.length / 2)] ?? 0) > 150 ? "light" : "dark"
}

/** A second's headline: its tallest line below the very top (an app's bar); keyOfHead makes it letters only, for
 *  telling screens apart. */
const headline = ({ lines, rows }: Read) => {
  let best = -1
  rows.forEach(([y, h], k) => { if (y > 0.05 && (best < 0 || h > rows[best][1])) best = k })
  if (best < 0) return { main: "", shown: "" }
  // a headline set on two lines: the lines of its size right above and below it are its own
  const [y, h] = rows[best]
  const own = rows.map(([yy], k) => ({ k, yy })).filter(({ k, yy }) => Math.abs(rows[k][1] - h) < 0.35 * h && Math.abs(yy - y) < 1.35 * h)
  return { main: lines[best], shown: own.sort((a, b) => a.yy - b.yy).map(({ k }) => lines[k]).join(" ") }
}
const keyOfHead = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "")

/** Seconds of read text joined into screens: a second joins the screen before it when its headline is the same (the
 *  smaller lines change as things are picked, and the reading of them jitters). */
export function joinScreens(seconds: Read[]): Screen[] {
  const out: (Screen & { head: string })[] = []
  seconds.forEach((r, s) => {
    const last = out[out.length - 1]
    // screens are told apart by the main line alone; what shows is the whole headline
    const { main, shown } = headline(r)
    const head = keyOfHead(main)
    const lines = r.lines.filter((_, k) => r.rows[k][0] > 0.05)
    if (last && head === last.head) {
      last.to = s + 1
      for (const l of lines) if (!last.lines.includes(l)) last.lines.push(l)
    } else out.push({ i: out.length, from: s, to: s + 1, lines, open: openOf(r.rows), head, headline: shown })
  })
  return out.map(({ head: _, ...x }) => x)
}

/** The bed's beats in seconds (raea song), kept beside it. */
export async function beatsOf(bed: string): Promise<Beats> {
  const dir = path.join(CACHE(), keyOf(bed))
  const kept = path.join(dir, "bed.song.json")
  mkdirSync(dir, { recursive: true })
  if (!existsSync(kept)) await sh(RAEA(), ["song", bed, "-o", kept, "--srt", "none"])
  const s = JSON.parse(readFileSync(kept, "utf8")) as { tempo: number; beatsPerBar?: number; beats: number[] }
  return { tempo: s.tempo, perBar: s.beatsPerBar ?? 4, beats: s.beats }
}

/** The screens as the Director reads them: one numbered line per screen with its seconds and its text. */
export const listed = (ss: Screen[]) => ss.map((s) => `${s.i}. [${s.from}-${s.to} s] ${s.headline ? `"${s.headline}": ` : ""}${s.lines.slice(0, 8).join(" | ")}${s.open ? ` (no text from y ${s.open[0]} to ${s.open[1]})` : ""}`).join("\n")

/** The picked shots cut on the bed's beats: shot k runs from its beat to the beat its length reaches, so every cut
 *  lands on a beat (the first from frame 0); each shot's footage starts at its `at` seconds, inside its screen. */
export function beatCut(ss: Screen[], beats: Beats, shots: Shot[], fps = 30): BeatCut {
  const frame = (b: number) => (b === 0 ? 0 : Math.round(beats.beats[b] * fps))
  const segments: [number, number][] = []
  const starts: BeatCut["starts"] = []
  let b = 0
  for (const sh of shots) {
    const s = ss.find((x) => x.i === sh.screen)
    if (!s) throw new Error(`no screen ${sh.screen} (0 to ${ss.length - 1})`)
    const n = Math.max(1, Math.round(sh.beats))
    if (b + n >= beats.beats.length) throw new Error(`the shots run past the bed's last beat (${beats.beats.length - 1})`)
    const len = (frame(b + n) - frame(b)) / fps
    const at = Math.min(Math.max(sh.at ?? s.from, s.from), Math.max(s.from, s.to - len))
    starts.push({ screen: s.i, beat: b, from: frame(b) })
    segments.push([+at.toFixed(3), +(at + len).toFixed(3)])
    b += n
  }
  return {
    segments,
    shots: shots.map((sh) => ({ x: 0.5, y: sh.y ?? 0.5, zoom: sh.zoom ?? 1 })),
    beats: beats.beats.slice(0, b + 1).map((_, k) => frame(k)),
    frames: frame(b),
    starts,
  }
}
