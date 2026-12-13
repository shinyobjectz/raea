// What a render has to show on its timeline, read once from the files beside it on the feed's host: the filmstrip
// (host/edit.ts thumbs, a frame a second), the sound's loudness (peaks), the scene cuts, the captions in its manifest
// (NAME.render.json), the words said (NAME.words.json) and its beat (NAME.beats.json). Each arrives as it's ready:
// the loudness is quick, the filmstrip slower, the cuts slower still. The motion lane is read from the filmstrip here,
// not fetched. What isn't there yet but can be worked out (the words, the beat: host/analyse.ts) is made on request.
import { useCallback, useEffect, useState } from "react"
import { mediaUrl } from "@/model/data"
import type { Caption, Thumbs, Word } from "../timeline/Strip"
import { captionsOf, type Manifest } from "../timeline/useRender"
import type { Kind } from "./lanes"
import { useMotion } from "./motion"

export interface Beats {
  tempo: number
  perBar: number
  /** each beat, seconds into the render */
  beats: number[]
}

export interface Film {
  /** undefined until known, null when the host has none */
  thumbs?: Thumbs | null
  peaks?: number[]
  cuts?: number[]
  captions?: Caption[]
  words?: Word[]
  beats?: Beats | null
  motion?: number[]
  /** the sound's mel spectrogram (host/spectrum.ts, FP11c); null when the host has none */
  spectrum?: Spectrum | null
}

/** cols × bands bytes, column after column, band 0 the lowest (host/spectrum.ts) */
export interface Spectrum {
  bands: number
  cols: number
  perSecond: number
  top: number
  bytes: Uint8Array
}

/** what /host/spectrogram answers: the bytes in base64 */
export function spectrumOf(v: unknown): Spectrum | null {
  const s = v as Omit<Spectrum, "bytes"> & { data?: string }
  if (!s || typeof s.data !== "string" || !s.cols || !s.bands) return null
  const bin = atob(s.data)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return bytes.length === s.cols * s.bands ? { bands: s.bands, cols: s.cols, perSecond: s.perSecond, top: s.top, bytes } : null
}

/** A critique's finding at a moment, drawn on the checks lane (agent/critique.ts latestCritique). */
export interface Mark {
  at: number
  rank?: string
  label: string
}

/** the kinds the host can work out for a render on request (host/server.ts /host/words, /host/beats) */
export type Made = "words" | "beats"

const post = <T,>(url: string, body: unknown) =>
  fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
    .then((r) => (r.ok ? (r.json() as Promise<T>) : undefined))
    .catch(() => undefined)
const json = <T,>(url: string) =>
  fetch(url)
    .then((r) => (r.ok && r.headers.get("content-type")?.includes("json") ? (r.json() as Promise<T>) : undefined))
    .catch(() => undefined)
const isBeats = (b: unknown): b is Beats => !!b && Array.isArray((b as Beats).beats)

export interface FilmState {
  film: Film
  /** what's being worked out right now */
  making: Made[]
  /** what couldn't be, and why, until it's asked for again */
  failed: Partial<Record<Made, string>>
  make: (k: Made) => void
}

/** `sound`: a sound, not a film: its frames, scenes and captions aren't asked for (a sound has none to make). */
export function useFilm(media: string | undefined, o: { sound?: boolean } = {}): FilmState {
  const sound = !!o.sound
  const [film, setFilm] = useState<Film>({})
  const [making, setMaking] = useState<Made[]>([])
  const [failed, setFailed] = useState<FilmState["failed"]>({})
  useEffect(() => {
    setFilm({})
    setMaking([])
    setFailed({})
    if (!media) return
    let live = true
    const put = (part: Film) => live && setFilm((f) => ({ ...f, ...part }))
    const stem = media.replace(/\.mp4$/, "")
    void post<number[]>("/host/peaks", { media, fps: 10 }).then((peaks) => put({ peaks: Array.isArray(peaks) ? peaks : [] }))
    if (sound) put({ thumbs: null, cuts: [], captions: [] })
    else {
      void post<Thumbs>("/host/thumbs", { media }).then((thumbs) => put({ thumbs: thumbs?.url ? thumbs : null }))
      void post<number[]>("/host/scenes", { media }).then((cuts) => put({ cuts: Array.isArray(cuts) ? cuts : [] }))
      void json<Manifest>(mediaUrl(`${stem}.render.json`)).then((m) => put({ captions: m ? captionsOf(m) : [] }))
    }
    void post<unknown>("/host/spectrogram", { media }).then((s) => put({ spectrum: spectrumOf(s) }))
    void json<Word[]>(mediaUrl(`${stem}.words.json`)).then((w) => put({ words: Array.isArray(w) ? w : [] }))
    void json<Beats>(mediaUrl(`${stem}.beats.json`)).then((b) => put({ beats: isBeats(b) ? b : null }))
    return () => {
      live = false
    }
  }, [media, sound])
  const make = useCallback(
    (k: Made) => {
      if (!media) return
      setMaking((m) => (m.includes(k) ? m : [...m, k]))
      setFailed((f) => {
        const rest = { ...f }
        delete rest[k]
        return rest
      })
      const done = (said?: string) => {
        setMaking((m) => m.filter((x) => x !== k))
        if (said) setFailed((f) => ({ ...f, [k]: said }))
      }
      fetch(`/host/${k}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ media }) })
        .then(async (r) => {
          if (!r.ok) throw new Error((await r.text()) || `the host answered ${r.status}`)
          const v: unknown = await r.json()
          if (k === "words" && Array.isArray(v)) setFilm((f) => ({ ...f, words: v as Word[] }))
          else if (k === "beats" && isBeats(v)) setFilm((f) => ({ ...f, beats: v }))
          done(k === "words" && Array.isArray(v) && !v.length ? "Nothing is said in it" : undefined)
        })
        .catch((e: Error) => done(e.message.split("\n")[0].slice(0, 120)))
    },
    [media],
  )
  const motion = useMotion(film.thumbs ?? undefined)
  return { film: motion ? { ...film, motion } : film, making, failed, make }
}

const hasSound = (film: Film) => !!film.peaks?.some((v) => v > 0.01)

/** The kinds this render can show: a lane is offered only for what's there. Frames and the waveform stay offered
 *  while they're still loading, so the strip opens on them without a flash. */
export function kindsOf(film: Film, marks: Mark[]): Kind[] {
  const have: Kind[] = []
  if (film.thumbs !== null) have.push("frames")
  if (film.motion?.length) have.push("motion")
  if (film.cuts?.length) have.push("scenes")
  if (film.captions?.length) have.push("captions")
  if (marks.length) have.push("checks")
  if (!film.peaks || film.peaks.length) have.push("sound")
  if (film.beats?.beats.length) have.push("beats")
  if (film.words?.length) have.push("words")
  if (film.spectrum && hasSound(film)) have.push("spectrum")
  return have
}

/** The kinds this render doesn't have but is eligible for, so a lane can offer to work them out: the words and the
 *  beat of anything with sound in it (once it's known whether there's none), a critique of an agent's render that
 *  hasn't had one of this version. */
export function makeableOf(film: Film, o: { critique: boolean }): Kind[] {
  const out: Kind[] = []
  if (o.critique) out.push("checks")
  if (hasSound(film)) {
    if (film.beats === null) out.push("beats")
    if (film.words && !film.words.length) out.push("words")
  }
  return out
}
