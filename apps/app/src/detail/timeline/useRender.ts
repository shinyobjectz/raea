import { useEffect, useMemo, useState } from "react"
import { mediaUrl } from "@/model/data"
import type { Part } from "@/model/types"
import type { Caption, Thumbs, Word } from "./Strip"

export interface Manifest {
  width: number
  height: number
  fps: number
  frames: { frame: number; text?: ManifestText[] }[]
}

/** A run of text in the render's manifest; with source stamps (engine/bundle stamp.rs, docs/editing.feature E2) also the
 *  JSX that drew it ("promo.tsx:12:7") and the uses of the composition's components it was drawn in, nearest first. */
interface ManifestText {
  text: string
  box: [number, number, number, number]
  opacity?: number
  loc?: string
  use?: string[]
}

const SEP = "\u241f"
/** A text's key on the picture: its words, and with stamps its place in the code, so the same words twice are two. */
export const textKey = (t: { text: string; loc?: string; use?: string[] }) => (t.loc ? `${t.text.trim()}${SEP}${[t.loc, ...(t.use ?? [])].join("|")}` : t.text.trim())
/** A key's words and, when it has one, its place in the code ([loc, ...uses]). */
export function splitKey(key: string): { text: string; src?: string[] } {
  const i = key.indexOf(SEP)
  return i < 0 ? { text: key } : { text: key.slice(0, i), src: key.slice(i + 1).split("|") }
}

export interface RenderData {
  fps: number
  /** the render's length in frames */
  frames: number
  width: number
  height: number
  words: Word[]
  peaks?: number[]
  /** each caption's run on screen, from the manifest */
  captions: Caption[]
  thumbs?: Thumbs
  /** the frames where the render's scenes change */
  cuts: number[]
  /** whether the render's manifest came with it: without one nothing on the picture can be moved by hand */
  hasManifest: boolean
  /** the words on screen at a frame of the render, as parts the frame can pick and move */
  textAt: (frame: number) => Part[]
  /** where a text (by its key, textKey) first sits on the frame, as fractions [x, y, w, h] */
  boxOf: (key: string) => [number, number, number, number] | undefined
}

/** The captions in a render's manifest: each text's run of frames on screen, as seconds, in order. */
export function captionsOf(m: Manifest): Caption[] {
  const fps = m.fps || 30
  const captions: Caption[] = []
  const open = new Map<string, Caption>()
  for (const f of m.frames ?? []) {
    const shown = new Set((f.text ?? []).filter((t) => (t.opacity ?? 1) > 0.05 && t.text.trim()).map((t) => t.text.trim()))
    for (const [k, c] of open) {
      if (shown.has(k)) continue
      captions.push(c)
      open.delete(k)
    }
    for (const k of shown) {
      const c = open.get(k)
      if (c) c.end = (f.frame + 1) / fps
      else open.set(k, { text: k, start: f.frame / fps, end: (f.frame + 1) / fps })
    }
  }
  captions.push(...open.values())
  captions.sort((a, b) => a.start - b.start)
  return captions
}

/** What the timeline needs to know about one render, from the files beside it on the feed's host: NAME.render.json (fps,
 *  size and each frame's text boxes), NAME.words.json (the transcript in the render's time) and the sound's peaks. */
export function useRender(media: string, duration: number, on: boolean): RenderData | undefined {
  const [data, setData] = useState<{ manifest?: Manifest; words: Word[]; peaks?: number[]; thumbs?: Thumbs; cuts?: number[] }>()
  useEffect(() => {
    if (!on) return
    let live = true
    const stem = media.replace(/\.mp4$/, "")
    const json = <T,>(url: string) => fetch(url).then((r) => (r.ok && r.headers.get("content-type")?.includes("json") ? (r.json() as Promise<T>) : undefined)).catch(() => undefined)
    const post = <T,>(url: string, body: unknown) =>
      fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
        .then((r) => (r.ok ? (r.json() as Promise<T>) : undefined))
        .catch(() => undefined)
    const peaks = (fps: number) =>
      fetch("/host/peaks", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ media, fps }) })
        .then((r) => (r.ok ? (r.json() as Promise<number[]>) : undefined))
        .catch(() => undefined)
    void Promise.all([json<Manifest>(mediaUrl(`${stem}.render.json`)), json<Word[]>(mediaUrl(`${stem}.words.json`))])
      .then(async ([manifest, words]) => {
        const [p, thumbs, cuts] = await Promise.all([peaks(manifest?.fps ?? 30), post<Thumbs>("/host/thumbs", { media }), post<number[]>("/host/scenes", { media })])
        return { manifest, words: Array.isArray(words) ? words : [], peaks: p, thumbs, cuts }
      })
      .then((d) => live && setData(d))
    return () => {
      live = false
    }
  }, [media, on])

  return useMemo(() => {
    if (!data) return undefined
    const m = data.manifest
    const fps = m?.fps ?? 30
    const width = m?.width ?? 1920
    const height = m?.height ?? 1080
    const byFrame = new Map((m?.frames ?? []).map((f) => [f.frame, f]))
    const boxOf = (key: string): [number, number, number, number] | undefined => {
      for (const f of m?.frames ?? []) {
        const t = f.text?.find((x) => textKey(x) === key && (x.opacity ?? 1) > 0.05)
        if (t) return [t.box[0] / width, t.box[1] / height, t.box[2] / width, t.box[3] / height]
      }
      return undefined
    }
    const textAt = (frame: number): Part[] =>
      (byFrame.get(frame)?.text ?? [])
        .filter((t) => (t.opacity ?? 1) > 0.05 && t.text.trim())
        .map((t) => ({ id: `text:${textKey(t)}`, name: t.text.trim(), kind: "element", source: "blitz", box: [t.box[0] / width, t.box[1] / height, t.box[2] / width, t.box[3] / height] }))
    const captions = m ? captionsOf(m) : []
    return { fps, frames: m?.frames.length ?? Math.round(duration * fps), width, height, words: data.words, peaks: data.peaks, thumbs: data.thumbs, captions, cuts: (data.cuts ?? []).map((c) => Math.round(c * fps)), hasManifest: !!m, textAt, boxOf }
  }, [data, duration])
}
