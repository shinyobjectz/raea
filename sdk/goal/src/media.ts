// What a check reads that costs (raea/check's Need: words, levels, scene, sheet), got once a file and kept beside it
// (docs/goal.feature MK30). On a raea cloud box the farm hears and sees (RAEA_CLOUD_GPU_URL: POST /v1/words, Whisper
// large-v3; POST /v1/scene, people, faces, things and words in the shot); elsewhere raea's own `raea words` hears, and a
// need nothing here can meet throws `Unmet`, which makes its check wait and say why, as a render need does.
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import type { Scene } from "./packs/place.ts"

export type Word = { text: string; start: number; end: number }
/** a file's level every 10 ms (dB) from `start` s on */
export type Levels = { start: number; db: number[] }
/** a split screen's seam as the farm finds it: its axis (h, a row), where, and its share of the frame */
export type Seam = [string, number, number]
/** what the farm saw in one frame: its size, its faces as [x, y, w, h, score] and its seams */
export type Faces = { w: number; h: number; faces: number[][]; seams?: Seam[] } | null

/** a need this machine can't meet: the check that has it waits, and this says what for */
export class Unmet extends Error {
  override name = "Unmet"
}

/** the raea binary this runs beside: RAEA_REAL (the box's wrapper sets it), else `raea` on the PATH */
export const RAEA = process.env.RAEA_REAL ?? "raea"
const farm = () => (process.env.RAEA_CLOUD_GPU_URL ? { url: process.env.RAEA_CLOUD_GPU_URL.replace(/\/$/, ""), token: process.env.RAEA_CLOUD_GPU_TOKEN ?? "" } : null)

export const stem = (f: string) => f.slice(0, f.length - path.extname(f).length)
const changed = (f: string) => (existsSync(f) ? statSync(f).mtimeMs : 0)
/** a file beside `f` that is no older than `f` (a report from before its last change says nothing about it now) */
export const freshBeside = (f: string, ext: string) => [`${stem(f)}.${ext}`, `${f}.${ext}`].find((p) => existsSync(p) && changed(p) >= changed(f))

/** ffmpeg, raea's own (`raea media ffmpeg`), else the system's */
export function ffmpeg(args: string[]): void {
  const r = spawnSync(RAEA, ["media", "ffmpeg", ...args], { encoding: "utf8" })
  if (r.status === 0) return
  const r2 = spawnSync("ffmpeg", args, { encoding: "utf8" })
  if (r2.status !== 0) throw new Error(`ffmpeg ${args.slice(0, 6).join(" ")}...: ${(r2.stderr || r.stderr || "").slice(-300)}`)
}

/** a file's length in seconds, or null when it has none (a still, a text) */
export function seconds(file: string): number | null {
  for (const [cmd, pre] of [[RAEA, ["media", "ffprobe"]], ["ffprobe", []]] as const) {
    const r = spawnSync(cmd, [...pre, "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], { encoding: "utf8" })
    const s = Number.parseFloat(r.stdout ?? "")
    if (Number.isFinite(s)) return s
  }
  return null
}

/** a video's width, height and frame rate (ffprobe's first video stream), or null */
export function shape(file: string): { width: number; height: number; fps: number } | null {
  for (const [cmd, pre] of [[RAEA, ["media", "ffprobe"]], ["ffprobe", []]] as const) {
    const r = spawnSync(cmd, [...pre, "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,r_frame_rate", "-of", "json", file], { encoding: "utf8" })
    try {
      const s = JSON.parse(r.stdout ?? "").streams?.[0]
      if (!s?.width) continue
      const [n, d] = String(s.r_frame_rate ?? "30/1").split("/").map(Number)
      return { width: s.width, height: s.height, fps: d ? n / d : n || 30 }
    } catch {}
  }
  return null
}

/** whether a file has a sound track (ffprobe's audio streams); null when no probe could read it */
export function audible(file: string): boolean | null {
  for (const [cmd, pre] of [[RAEA, ["media", "ffprobe"]], ["ffprobe", []]] as const) {
    const r = spawnSync(cmd, [...pre, "-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "json", file], { encoding: "utf8" })
    // a file the probe couldn't read isn't known to be silent
    if (r.status !== 0) continue
    try {
      return (JSON.parse(r.stdout ?? "").streams ?? []).length > 0
    } catch {}
  }
  return null
}

/** the level every 10 ms, in dB, of 16 kHz mono 16-bit samples */
export function levelsOf(pcm: Int16Array): number[] {
  const hop = 160
  const out: number[] = []
  for (let s = 0; s + hop <= pcm.length; s += hop) {
    let e = 0
    for (let k = s; k < s + hop; k++) e += (pcm[k] / 32768) ** 2
    out.push(10 * Math.log10(e / hop + 1e-10))
  }
  return out
}

/** a file's sound level every 10 ms over [a, b] seconds (all of it when unset) */
export function levels(file: string, a = 0, b?: number): Levels {
  const start = Math.max(0, a)
  const dir = mkdtempSync(path.join(os.tmpdir(), "raea-levels-"))
  try {
    const raw = path.join(dir, "a.raw")
    const span = b === undefined ? [] : ["-t", String(Math.max(0.05, b - start))]
    try {
      ffmpeg(["-v", "error", "-y", "-ss", String(start), ...span, "-i", file, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", "-f", "s16le", raw])
    } catch {
      return { start, db: [] }
    }
    if (!existsSync(raw)) return { start, db: [] }
    const buf = readFileSync(raw)
    return { start, db: levelsOf(new Int16Array(buf.buffer, buf.byteOffset, Math.floor(buf.length / 2))) }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** Whisper sometimes hands back two words as one ("for $60"): one word each, sharing its time by their lengths */
export function split(ws: Word[]): Word[] {
  return ws.flatMap((w) => {
    const parts = w.text.split(/\s+/).filter(Boolean)
    if (parts.length < 2) return [w]
    const total = parts.reduce((n, p) => n + p.length, 0)
    let t = w.start
    return parts.map((p) => {
      const d = ((w.end - w.start) * p.length) / total
      const x = { text: p, start: t, end: t + d }
      t += d
      return x
    })
  })
}

/** a words.json as raea writes it ([{text, start_ms, end_ms}], or {words: [...]}, or seconds) */
export function readWords(file: string): Word[] {
  const raw = JSON.parse(readFileSync(file, "utf8")) as unknown
  const list = (Array.isArray(raw) ? raw : ((raw as { words?: unknown[] }).words ?? [])) as Record<string, unknown>[]
  return list
    .map((w) => {
      const text = String(w.text ?? w.word ?? "")
      const start = typeof w.start_ms === "number" ? w.start_ms / 1000 : Number(w.start)
      const end = typeof w.end_ms === "number" ? w.end_ms / 1000 : Number(w.end ?? start)
      return { text, start, end }
    })
    .filter((w) => w.text && Number.isFinite(w.start))
}

const asRaea = (ws: Word[]) => ws.map((w) => ({ text: w.text, start_ms: Math.round(w.start * 1000), end_ms: Math.round(w.end * 1000) }))
/** the farm's answer: its status and body */
export type Answer = { status: number; ok: boolean; text: string }
/** how a POST is sent: fetch where there is one (Node, Bun, a test's stand-in), else curl (raea's own engine has no
 *  network of its own; the token goes in a header file, never on a command line) */
export type Post = (url: string, body: Uint8Array | string, type: string, token: string) => Promise<Answer>

const viaFetch: Post = async (url, body, type, token) => {
  const r = await fetch(url, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": type }, body: body as BodyInit })
  return { status: r.status, ok: r.ok, text: await r.text() }
}
const viaCurl: Post = async (url, body, type, token) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "raea-post-"))
  try {
    const head = path.join(dir, "h")
    const data = path.join(dir, "b")
    writeFileSync(head, `authorization: Bearer ${token}\ncontent-type: ${type}\n`, { mode: 0o600 })
    writeFileSync(data, body)
    const r = spawnSync("curl", ["-sS", "-X", "POST", "-H", `@${head}`, "--data-binary", `@${data}`, "--max-time", "600", "-w", "\n%{http_code}", url], { encoding: "utf8", maxBuffer: 1 << 28 })
    if (r.status !== 0) return { status: 0, ok: false, text: (r.stderr || "curl failed").slice(-300) }
    const out = String(r.stdout)
    const cut = out.lastIndexOf("\n")
    const status = Number(out.slice(cut + 1)) || 0
    return { status, ok: status >= 200 && status < 300, text: out.slice(0, cut) }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
/** the sender in use (tests set their own) */
export let send: Post = typeof globalThis.fetch === "function" ? viaFetch : viaCurl
export const useSender = (p: Post) => {
  send = p
}

/** the farm's POST, tried again on a 5xx or a dropped connection */
async function post(route: string, body: Uint8Array | string, type: string): Promise<Answer> {
  const fm = farm()!
  let why = ""
  for (let k = 0; k < 3; k++) {
    const r = await send(`${fm.url}${route}`, body, type, fm.token)
    if (r.ok || r.status === 404) return r
    why = `${r.status || "no answer"} ${r.text.slice(0, 300)}`
    if (r.status >= 400 && r.status < 500) break
  }
  throw new Error(`the farm's ${route}: ${why}`)
}

/** the first line a program said, its usage or REFUSED head cut to what it's about */
const firstLine = (s: string | null | undefined) => (s ?? "").split("\n").map((l) => l.trim()).find(Boolean)?.slice(0, 160) ?? ""

/** what a file says, word by word: its words.json beside it when no older than it, else heard (the farm's Whisper on a
 *  box, `raea words` elsewhere) and written there */
export async function words(file: string, anyAge = false): Promise<Word[]> {
  const kept = anyAge ? [`${stem(file)}.words.json`, `${file}.words.json`].find(existsSync) : freshBeside(file, "words.json")
  if (kept) return readWords(kept)
  // a file with no sound track says nothing: the brief's lines are then read off the screen alone (12-05: a silent shot's
  // say, never and CTA rules waited on a transcript `raea words` refused to make)
  if (audible(file) === false) return []
  const out = `${stem(file)}.words.json`
  if (!farm()) {
    const r = spawnSync(RAEA, ["words", file, "-o", out], { encoding: "utf8" })
    if (r.status !== 0 || !existsSync(out)) throw new Unmet(`no transcript of ${path.basename(file)}: \`raea words\` couldn't hear it here (${firstLine(r.stderr || r.stdout) || `exit ${r.status}`})`)
    return readWords(out)
  }
  const len = seconds(file) ?? 0
  const dir = mkdtempSync(path.join(os.tmpdir(), "raea-words-"))
  try {
    const heard: Word[] = []
    for (let at = 0; at < len; at += 600) {
      const mp3 = path.join(dir, `p${at}.mp3`)
      ffmpeg(["-v", "error", "-y", "-ss", String(at), "-t", "600", "-i", file, "-vn", "-ac", "1", "-ar", "16000", "-b:a", "32k", mp3])
      if (!existsSync(mp3)) throw new Unmet(`${path.basename(file)} has no sound to hear`)
      const r = await post("/v1/words", readFileSync(mp3), "audio/mpeg")
      if (!r.ok) throw new Unmet(`the farm hears no words (POST /v1/words: ${r.status})`)
      const b = JSON.parse(r.text) as { words: Word[] }
      heard.push(...split(b.words).map((w) => ({ text: w.text, start: at + w.start, end: at + w.end })))
    }
    writeFileSync(out, `${JSON.stringify(asRaea(heard))}\n`)
    return heard
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** frames read a second for the scene, and the width they're read at (places are in shares of the picture) */
export const RATE = 2
const SIDE = 540
/** the scene reader's stills: SIDE on the short side */
const SCALE = `scale='if(gt(iw,ih),-2,${SIDE})':'if(gt(iw,ih),${SIDE},-2)'`
/** a stretch shorter than this (s) of black picture isn't read: a cut's own dip to black */
export const BLACK_MIN = 0.5
/** what one decode of a whole video gave, by file, for this process: the scene reader's stills (RATE a second, SCALE,
 *  in a folder of their own until scene() has read them) and the stretches its picture is black */
const decoded = new Map<string, { at: number; dir: string | null; blacks: [number, number][] }>()
/** a frame is black when nothing in it is lit: under a thousandth of its pixels are over 10% light (ffmpeg's blackdetect,
 *  pic_th the share that must be dark). A frame whose drawing was dropped lights none; a dark design lights its text, and
 *  one small line of it is several thousandths. The share was 98% dark until 12-12, which is how much of a dark card with
 *  a title and two lines is dark: `raea init`'s own starter (#14120f, about 1.5% of it text) failed its first render as
 *  "black from 0.00 s to 2.97 s ... the renderer dropped their drawing" */
export const BLACK = `blackdetect=d=${BLACK_MIN}:pix_th=0.10:pic_th=0.999`
/** one decode of a whole video for both of what a check reads from its every frame: the stretches its picture is black
 *  (ffmpeg's blackdetect at the video's own rate, BLACK: floor.ts) and, with `stills`, the
 *  scene reader's stills (scene()). 12-08, round 64: each decoded a delivered 1080x1920 cut whole, 24 and 25 CPU-s,
 *  where one decode giving both took 25, and a round's six cuts are checked at once on one box */
export function decode(file: string, stills: boolean): { dir: string | null; blacks: [number, number][] } {
  const at = changed(file)
  const had = decoded.get(file)
  if (had && had.at === at && (had.dir || !stills)) return had
  const dir = stills ? mkdtempSync(path.join(os.tmpdir(), "raea-scene-")) : null
  const black = BLACK
  const out = dir ? ["-filter_complex", `[0:v]split[a][b];[a]${black},nullsink;[b]fps=${RATE},${SCALE}[s]`, "-map", "[s]", "-q:v", "4", path.join(dir, "f%05d.jpg")] : ["-vf", black, "-an", "-f", "null", "-"]
  const args = ["-nostdin", "-hide_banner", "-nostats", "-y", "-i", file, ...out]
  // the system's ffmpeg first, as floor.ts read blackdetect's lines from it; raea's own when there's none
  let r = spawnSync("ffmpeg", args, { encoding: "utf8", maxBuffer: 1 << 26 })
  if (r.status !== 0) r = spawnSync(RAEA, ["media", "ffmpeg", ...args], { encoding: "utf8", maxBuffer: 1 << 26 })
  if (r.status !== 0) {
    if (dir) rmSync(dir, { recursive: true, force: true })
    throw new Error(`ffmpeg couldn't decode ${path.basename(file)}: ${String(r.stderr ?? "").slice(-300)}`)
  }
  const blacks = [...String(r.stderr ?? "").matchAll(/black_start:([\d.]+) black_end:([\d.]+)/g)].map((m) => [+m[1], +m[2]] as [number, number])
  const got = { at, dir, blacks }
  decoded.set(file, got)
  return got
}
/** the stills folder of a decode nobody read (a check that ran floor.ts and not the scene reader), gone with the process */
process.on?.("exit", () => {
  for (const d of decoded.values()) if (d.dir) rmSync(d.dir, { recursive: true, force: true })
})
/** a video's scene reading, kept beside it */
export const SCENE_EXT = "scene.json"

/** what's in a file's frames (`at`: those seconds, else RATE a second): each frame's faces and seams, and its scene
 *  (people, faces, things, words in the shot) for placement. The farm reads them; with no farm here, Unmet */
export async function scene(file: string, at?: number[]): Promise<{ rate: number; faces: Faces[]; scenes: Scene[] }> {
  // a video's whole reading is kept beside it, as its words are, and read again only when the file is newer: a cut
  // checked at its render was read again at publish and again at done, 30 s a file each time, so a done check of 11
  // files took 334 s (12-01)
  const whole = !at?.length && !/\.(png|jpe?g|webp)$/i.test(file)
  if (whole) {
    const kept = freshBeside(file, SCENE_EXT)
    try {
      const k = kept ? (JSON.parse(readFileSync(kept, "utf8")) as { rate: number; side: number; faces: Faces[]; scenes: Scene[] }) : null
      if (k && k.rate === RATE && k.side === SIDE && Array.isArray(k.scenes) && k.scenes.length) return { rate: k.rate, faces: k.faces, scenes: k.scenes }
    } catch {}
  }
  if (!farm()) throw new Unmet(`no scene reader on this machine for ${path.basename(file)} (people, faces and things are read by raea cloud's farm: set RAEA_CLOUD_GPU_URL)`)
  // a whole video's stills come from the decode floor.ts's black stretches come from (decode), once for both
  const dir = whole ? decode(file, true).dir! : mkdtempSync(path.join(os.tmpdir(), "raea-scene-"))
  try {
    if (/\.(png|jpe?g|webp)$/i.test(file)) ffmpeg(["-v", "error", "-y", "-i", file, "-vf", SCALE, "-q:v", "4", path.join(dir, "f00001.jpg")])
    else if (at?.length) at.forEach((s, i) => ffmpeg(["-v", "error", "-y", "-ss", String(s), "-i", file, "-frames:v", "1", "-vf", SCALE, "-q:v", "4", path.join(dir, `f${String(i + 1).padStart(5, "0")}.jpg`)]))
    const jpgs = readdirSync(dir).filter((n) => n.endsWith(".jpg")).sort()
    const faces: Faces[] = []
    const scenes: Scene[] = []
    for (let i = 0; i < jpgs.length; i += 300) {
      const body = JSON.stringify({ frames: jpgs.slice(i, i + 300).map((n) => readFileSync(path.join(dir, n)).toString("base64")) })
      const r = await post("/v1/scene", body, "application/json")
      if (!r.ok) throw new Unmet(`the farm reads no scenes yet (POST /v1/scene: ${r.status})`)
      for (const g of (JSON.parse(r.text) as { frames: (Record<string, any> | null)[] }).frames) {
        if (!g) {
          faces.push(null)
          scenes.push(null)
          continue
        }
        const fs = (g.faces as any[][]) ?? []
        faces.push({ w: g.w, h: g.h, faces: fs.map((x) => [x[0], x[1], x[2], x[3], x[5]]), seams: g.seams })
        // texts: each line of text read (the farm's PP-OCRv4 since 11-30); undefined from a farm that doesn't read text
        scenes.push({ w: g.w, h: g.h, grid: g.grid, things: g.things ?? [], faces: fs, ...(Array.isArray(g.texts) ? { texts: g.texts } : {}) } as Scene)
      }
    }
    if (whole && scenes.length) {
      try {
        writeFileSync(`${stem(file)}.${SCENE_EXT}`, `${JSON.stringify({ rate: RATE, side: SIDE, faces, scenes })}\n`)
      } catch {}
    }
    return { rate: at?.length ? 0 : RATE, faces, scenes }
  } finally {
    rmSync(dir, { recursive: true, force: true })
    const d = decoded.get(file)
    if (d) d.dir = null
  }
}

/** a video's contact sheet beside it (FILE.sheet.jpg, `raea media sheet`), made again when older than the video */
export function sheet(file: string): string {
  const out = `${stem(file)}.sheet.jpg`
  if (freshBeside(file, "sheet.jpg")) return out
  const r = spawnSync(RAEA, ["media", "sheet", file, "-o", out], { encoding: "utf8" })
  if (r.status !== 0 || !existsSync(out)) throw new Unmet(`couldn't make ${path.basename(file)}'s contact sheet: ${(r.stderr || r.stdout || "").trim().slice(-200)}`)
  return out
}

/** how many full-size frames a look is made of */
export const LOOKS = 6

/** a video's frames at full size beside it (FILE.looks/1.jpg ...), made again when older than the video. Type, cards
 *  and captions are judged on these: a contact sheet's tiles are too small to judge design on (12-01, Shane on client D:
 *  "why do components not look good. is it even proofing or reviewing the work?") */
export function looks(file: string): string[] {
  const dir = `${stem(file)}.looks`
  const out = Array.from({ length: LOOKS }, (_, i) => path.join(dir, `${i + 1}.jpg`))
  if (out.every((p) => changed(p) >= changed(file))) return out
  const d = seconds(file)
  if (!d) throw new Unmet(`couldn't read ${path.basename(file)}'s length for its full-size frames`)
  mkdirSync(dir, { recursive: true })
  out.forEach((p, i) => ffmpeg(["-v", "error", "-y", "-ss", ((d * (i + 0.5)) / LOOKS).toFixed(2), "-i", file, "-frames:v", "1", "-q:v", "3", p]))
  return out
}
