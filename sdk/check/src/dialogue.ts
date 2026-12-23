// What the edit intends to play, on the composition clock. Captions and the final
// speech check must use the same projection of the voices in the render manifest.
import type { Clip, FileFacts, Manifest } from "./facts.ts"
import { Unmet, type Word } from "./media.ts"
import { busOf, joined } from "./sound.ts"

/** a word as it's compared: lower case, letters and digits only ("$1,000." and "1000" are the same word) */
export const norm = (w: string) => w.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, "")

/** one heard word is the other cut short: "test" for "tests", "abl" for "able" (two letters at least) */
export const cutShort = (want: string, got: string) => got.length >= 2 && got.length < want.length && (want.startsWith(got) || want.endsWith(got))

function voices(m: Manifest | null) {
  const fps = m?.sounds?.fps ?? m?.fps ?? 30
  const clips = joined((m?.sounds?.clips ?? []).filter(c => busOf(c) === "voice" && c.to > c.from), fps)
  return { fps, clips }
}

export async function placedWords(f: FileFacts, required = false): Promise<Word[]> {
  const { fps, clips } = voices(f.manifest)
  const out: { order:number; word:Word }[] = []
  for (const c of clips) {
    const file = f.take(c.src)
    if (!file) {
      if (required) throw new Unmet("The source recording is unavailable.")
      continue
    }
    const words = await f.takeWords(file).catch(e => {
      if (required) throw e
      return []
    })
    const a = c.at
    const b = c.at + (c.to - c.from) / fps
    const shift = c.from / fps - c.at
    // Merge tracks in timeline order. Within one transcript a second
    // speaker can start earlier than the preceding word's time stamp.
    let order = c.from/fps
    for (const w of words) if (w.end > a && w.start < b) {
      const word = { ...w, start: Math.max(a, w.start) + shift, end: Math.min(b, w.end) + shift }
      order = Math.max(order, word.start)
      out.push({ order, word })
    }
  }
  return out.sort((x, y) => x.order - y.order).map(x => x.word)
}

/** Only continuous, normal-speed runs of one visible source have an unambiguous clock. */
export function cameraRuns(m: Manifest | null): Clip[] {
  const fps = m?.fps ?? m?.sounds?.fps ?? 30
  const shots: Clip[] = []
  for (const { frame, videos } of m?.frames ?? []) {
    if (videos?.length !== 1) continue
    const v = videos[0] as { src?: string; at?: number; opacity?: number } | null
    if (!v?.src || typeof v.at !== "number" || (v.opacity ?? 1) < 0.5) continue
    const prev = shots.at(-1)
    if (prev && prev.to === frame && prev.src === v.src && Math.abs(v.at - prev.at - (frame-prev.from)/fps) <= .5/fps)
      prev.to++
    else shots.push({src:v.src, at:v.at, from:frame, to:frame+1})
  }
  return shots
}

// A picture jump can corroborate a transcription discrepancy. It does not by itself prove a speech cut.
export function editTimes(m: Manifest | null): number[] {
  const { fps, clips } = voices(m)
  const edges = new Set(clips.flatMap(c => [c.from / fps, c.to / fps]))
  const rate = m?.fps ?? fps
  let prev: Clip | undefined
  for (const shot of cameraRuns(m)) {
    if (prev?.to === shot.from) edges.add(shot.from / rate)
    prev = shot
  }
  return [...edges].sort((a,b) => a-b)
}
