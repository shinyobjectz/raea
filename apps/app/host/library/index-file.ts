import { execFile } from "node:child_process"
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { pcm, probe, raea, RAEA } from "../media.ts"
import type { Sentence } from "../take.ts"
import { type Client, sha256 } from "./api.ts"
import { asDocument, asQuery, audio, cosine, f16, images, MODEL, texts, thumbnail, video, waveform } from "./embed.ts"
import { MAX, NEAR_BEST, PICTURE, SOUND, THRESHOLD } from "./labels.ts"
import { sentencesOf } from "./words.ts"

// Indexing one file on this device (apps/app/docs/libraries.feature, "The steps, per new hash"): probe, cut into segments
// (shots from `raea media cuts`, long shots in 16 s windows; an image is one segment; sound in 10 s windows), a 320 px
// WebP poster per segment, EmbeddingGemma 2 vectors per segment for the picture (the segment as video, 1 frame a
// second, at most 8), the sound (when it isn't silent) and the words (the file's name, the transcript, the labels),
// zero-shot labels, then the fragment: uploaded to storage like any blob and handed to raea-api, which indexes it in
// turbopuffer. Media never leave the machine; thumbnails, vectors and words do.

export type Kind = "video" | "image" | "audio"
/** labels: every label the segment got (its words row carries them); sound: only those matched to its sound (its sound
 *  row carries them, for search's sound mode) */
export interface Segment { i: number; t0: number; t1: number; thumb?: string; text?: string; labels?: string[]; sound?: string[]; v?: string; a?: string; t?: string }
export interface Fragment { v: 1; model: string; sha256: string; kind: Kind; duration?: number; width?: number; height?: number; thumb?: string; labels: string[]; segments: Segment[] }

const SHOT_MAX = 16, SHOT_MIN = 1, AUDIO_WINDOW = 10, FRAMES_MAX = 8, THUMB_W = 320
const SILENT_RMS = 0.003

let vocab: Promise<{ picture: number[][]; sound: number[][] }> | undefined
const vocabulary = () => (vocab ??= Promise.all([texts(PICTURE.map(asQuery)), texts(SOUND.map(asQuery))]).then(([picture, sound]) => ({ picture, sound })))

function pick(v: number[] | undefined, phrases: string[], vecs: number[][], cut: number): string[] {
  if (!v) return []
  const scored = vecs.map((p, i) => [cosine(v, p), i] as const).sort((a, b) => b[0] - a[0])
  const best = scored[0]?.[0] ?? 0
  return scored.filter(([s]) => s >= cut && s >= best - NEAR_BEST).slice(0, MAX).map(([, i]) => phrases[i])
}

async function cuts(file: string): Promise<number[]> {
  const raw = await new Promise<string>((ok, fail) => execFile(RAEA(), ["media", "cuts", file], { maxBuffer: 8 << 20 }, (e, o) => (e ? fail(e) : ok(o))))
  return (JSON.parse(raw.slice(raw.indexOf("{"))) as { cuts: { at: number }[] }).cuts.map((c) => c.at)
}

/** Shots as [t0, t1]: cuts, with shots under a second joined to the one before, and long ones in windows. */
export function segmentsOf(duration: number, cutsAt: number[], max = SHOT_MAX): [number, number][] {
  const edges = [0, ...cutsAt.filter((c) => c > 0 && c < duration).sort((a, b) => a - b), duration]
  const shots: [number, number][] = []
  let from = 0
  for (let i = 0; i + 1 < edges.length; i++) {
    const b = edges[i + 1]
    if (b - from < SHOT_MIN && shots.length) shots[shots.length - 1][1] = b
    // a short first shot (a cut a few frames in) joins the one after it
    else if (b - from < SHOT_MIN && i + 2 < edges.length) continue
    else shots.push([from, b])
    from = b
  }
  return shots.flatMap(([a, b]) => {
    const n = Math.max(1, Math.ceil((b - a) / max - 1e-9))
    return Array.from({ length: n }, (_, k) => [a + ((b - a) * k) / n, a + ((b - a) * (k + 1)) / n] as [number, number])
  })
}

const rms = (x: Float32Array) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / Math.max(1, x.length))

function wordsIn(sentences: Sentence[], t0: number, t1: number): string {
  return sentences.filter((s) => s.end > t0 && s.start < t1).map((s) => s.text).join(" ")
}

/** The file's name and folders as words for its title and text. */
const nameWords = (rel: string) => rel.replace(/\.[^.]+$/, "").split(/[/\\_\-.\s]+/).filter((w) => w && !/^\d+$/.test(w)).join(" ")

export async function indexFile(api: Client, file: string, rel: string, sha: string, kind: Kind, onStep?: (s: string) => void): Promise<{ segments: number; fragment: string }> {
  const dir = mkdtempSync(path.join(os.tmpdir(), `raea-index-${sha.slice(0, 8)}-`))
  try {
    const title = path.basename(rel)
    const named = nameWords(rel)
    const { picture: pv, sound: sv } = await vocabulary()
    const segments: Segment[] = []
    const frag: Fragment = { v: 1, model: MODEL, sha256: sha, kind, labels: [], segments }

    if (kind === "image") {
      onStep?.("picture")
      const [v] = await images([file])
      const poster = path.join(dir, "poster.webp")
      const size = await thumbnail(file, poster, THUMB_W)
      const thumb = await api.put(poster)
      const labels = pick(v, PICTURE, pv, THRESHOLD.picture)
      segments.push({ i: 0, t0: 0, t1: 0, thumb, labels, v: f16(v) })
      Object.assign(frag, { thumb, width: size.width, height: size.height })
    } else {
      const p = await probe(file)
      frag.duration = p.duration
      if (p.video) Object.assign(frag, { width: p.video.width, height: p.video.height })
      const spans = kind === "video" && p.video ? segmentsOf(p.duration, await cuts(file).catch(() => [])) : segmentsOf(p.duration, [], AUDIO_WINDOW)
      onStep?.(`${spans.length} segments`)
      const sound = p.audio ? await pcm(file, 16000).catch(() => null) : null
      // what's said (words.ts: parakeet-mlx on a Mac, Whisper elsewhere; RAEA_LIBRARY_WORDS=0 for none)
      const sentences = p.audio ? await sentencesOf(file, sound).catch(() => [] as Sentence[]) : []
      for (const [i, [t0, t1]] of spans.entries()) {
        onStep?.(`segment ${i + 1} of ${spans.length}`)
        const s: Segment = { i, t0: +t0.toFixed(3), t1: +t1.toFixed(3) }
        let v: number[] | undefined, a: number[] | undefined
        if (kind === "video" && p.video) {
          const n = Math.max(1, Math.min(FRAMES_MAX, Math.round(t1 - t0)))
          const at = Array.from({ length: n }, (_, k) => Math.min(p.duration - 0.05, t0 + ((t1 - t0) * (k + 0.5)) / n))
          const frames = at.map((_, k) => path.join(dir, `s${i}-${k}.png`))
          for (let k = 0; k < n; k += 4) await Promise.all(at.slice(k, k + 4).map((t, j) => raea(["media", "still", file, "--at", t.toFixed(3), "-o", frames[k + j]])))
          v = await video(frames, t1 - t0)
          const poster = path.join(dir, `p${i}.webp`)
          await thumbnail(frames[Math.floor(n / 2)], poster, THUMB_W)
          s.thumb = await api.put(poster)
          for (const f of frames) rmSync(f, { force: true })
        }
        if (sound) {
          const clip = sound.subarray(Math.floor(t0 * 16000), Math.floor(t1 * 16000))
          if (clip.length > 1600 && rms(clip) > SILENT_RMS) a = await audio(clip)
        }
        const heard = pick(a, SOUND, sv, THRESHOLD.sound)
        s.labels = [...pick(v, PICTURE, pv, THRESHOLD.picture), ...heard]
        if (heard.length) s.sound = heard
        s.text = wordsIn(sentences, t0, t1)
        if (v) s.v = f16(v)
        if (a) s.a = f16(a)
        segments.push(s)
      }
      // a sound alone gets its waveform as the file's poster
      if (!p.video && sound) {
        const poster = path.join(dir, "wave.webp")
        await waveform(sound, poster, THUMB_W)
        frag.thumb = await api.put(poster)
      } else frag.thumb = segments.find((s) => s.thumb)?.thumb
    }

    // the words row: name and folders, what's said, the labels; one batch for the file
    onStep?.("words")
    const docs = segments.map((s) => asDocument([named, s.text, (s.labels ?? []).join(", ")].filter(Boolean).join(". "), title))
    for (let i = 0; i < docs.length; i += 16) (await texts(docs.slice(i, i + 16))).forEach((t, k) => (segments[i + k].t = f16(t)))
    frag.labels = [...new Set(segments.flatMap((s) => s.labels ?? []))].slice(0, 20)

    const out = path.join(dir, "fragment.json")
    writeFileSync(out, JSON.stringify(frag))
    // measurement (raea apps/site/api test/library-lb1.sh) keeps each fragment to score labels against
    if (process.env.RAEA_LIBRARY_KEEP) copyFileSync(out, path.join(process.env.RAEA_LIBRARY_KEEP, `${sha}.json`))
    const fragment = await api.put(out)
    await api.call("POST", "/v1/libraries/fragments", { fragment })
    return { segments: segments.length, fragment }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

// ---- a fragment kept, not handed to raea-api (workspace-index.ts for Pro and Studio, sdk/cloud/deploy/modal/ingest for
// Enterprise), documents too: a PDF's text (pdftotext) or a text file (a Google Doc as Drive exports it), in windows

export type FragmentKind = Kind | "doc"
export type Made = { fragment: Fragment; posters: Record<string, string> }

const WINDOW = 1200, MAX_WINDOWS = 24

/** a document's text: a PDF's through pdftotext, anything else read as UTF-8 */
async function textOf(file: string): Promise<string> {
  const head = readFileSync(file).subarray(0, 5).toString("latin1")
  if (head === "%PDF-") return await new Promise<string>((ok, fail) => execFile("pdftotext", ["-layout", "-q", file, "-"], { maxBuffer: 64 << 20 }, (e, out) => (e ? fail(e) : ok(out))))
  return readFileSync(file, "utf8")
}

/** the text in windows of about 1,200 characters that end at a paragraph or sentence where one is near */
export function windowsOf(text: string, size = WINDOW, max = MAX_WINDOWS): string[] {
  const t = text.replace(/\r/g, "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim()
  const out: string[] = []
  for (let i = 0; i < t.length && out.length < max; ) {
    let end = Math.min(t.length, i + size)
    if (end < t.length) {
      const para = t.lastIndexOf("\n\n", end)
      const stop = t.lastIndexOf(". ", end)
      end = para > i + size / 2 ? para : stop > i + size / 2 ? stop + 1 : end
    }
    const w = t.slice(i, end).trim()
    if (w) out.push(w)
    i = end
  }
  return out
}

/** a file's fragment and the posters it names (id to base64 WebP): indexFile's for video, pictures and sound, a
 *  document's text in windows */
export async function fragmentOf(file: string, name: string, kind: FragmentKind, onStep?: (s: string) => void): Promise<Made> {
  const sha = await sha256(file)
  if (kind === "doc") {
    const words = windowsOf(await textOf(file).catch(() => ""))
    const title = path.basename(name)
    const docs = (words.length ? words : [title]).map((w) => asDocument(w, title))
    const vecs: number[][] = []
    for (let i = 0; i < docs.length; i += 16) vecs.push(...(await texts(docs.slice(i, i + 16))))
    const segments = vecs.map((v, i) => ({ i, t0: 0, t1: 0, text: words[i] ?? title, t: f16(v) }))
    return { fragment: { v: 1, model: MODEL, sha256: sha, kind: "doc" as Kind, labels: [], segments } as Fragment, posters: {} }
  }
  // indexFile hands what it makes to raea-api through a client: a stand-in keeps it instead
  const blobs = new Map<string, Buffer>()
  let n = 0
  let made: string | undefined
  const keep = {
    put: async (p: string) => {
      const id = `p${++n}`
      blobs.set(id, readFileSync(p))
      return id
    },
    call: async (_method: string, _path: string, body?: { fragment?: string }) => {
      made = body?.fragment
      return {}
    },
  }
  await indexFile(keep as never, file, name, sha, kind, onStep)
  const fragment = JSON.parse(blobs.get(made!)!.toString("utf8")) as Fragment
  const named = new Set([fragment.thumb, ...fragment.segments.map((s) => s.thumb)].filter(Boolean) as string[])
  return { fragment, posters: Object.fromEntries([...named].map((id) => [id, blobs.get(id)!.toString("base64")])) }
}
