// What a listen item's render played, as tracks (docs/handoff/feed.md, Next: tools on listen items): the render's
// manifest (NAME.render.json, `raea render --manifest`) lists what was heard, and the host groups it for the listen
// view: a track per Music part with its notes, a track per bus for the clips played into it, and the lines said.
import { existsSync, readFileSync } from "node:fs"
import { busGains } from "./buses.ts"

/** a clip as the manifest lists it: an element's sound, from its first frame to the frame after its last */
export interface HeardClip {
  key: string
  from: number
  to: number
  src: string
  /** seconds into the source at its first frame */
  at: number
  gainDb: number
  bus?: string
  /** made by a model (sao): which, and from what */
  model?: string
  prompt?: string
}
/** a note the Tone graph played: a Music part's are keyed music:PART:pass:event:note */
export interface HeardNote {
  key: string
  node?: number
  /** seconds */
  time: number
  seconds: number
  midi: number
  velocity: number
}
export interface HeardLine {
  from: number
  to: number
  line: { text: string; voice?: string } | null
}
export interface Heard {
  fps: number
  clips: HeardClip[]
  notes: HeardNote[]
  lines: HeardLine[]
}

/** a note on a clip, its start in seconds from the clip's */
export interface TrackNote {
  id: string
  pitch: number
  start: number
  length: number
  velocity: number
}
export interface TrackClip {
  id: string
  /** seconds */
  from: number
  to: number
  label: string
  notes?: TrackNote[]
  src?: string
  prompt?: string
  gainDb?: number
  /** seconds into its source at its start */
  offset?: number
}
export interface Track {
  id: string
  name: string
  kind: "notes" | "clips" | "lines"
  /** the bus it plays into */
  bus: string
  clips: TrackClip[]
}

/** the buses in the order the tracks are shown: music first, the voice last before what's on no bus */
const BUSES = ["music", "sfx", "ambience", "ui", "voice"]
const rank = (bus: string) => (BUSES.includes(bus) ? BUSES.indexOf(bus) : BUSES.length)
const round = (s: number) => Math.round(s * 1000) / 1000
const base = (src: string) => src.split("/").pop()!.replace(/\.[^.]+$/, "")

/** The manifest's sounds as tracks, in seconds. */
export function tracksOf(h: Heard): Track[] {
  const tracks: Track[] = []
  // a Music part's notes: one clip from its first note to its last
  const parts = new Map<string, HeardNote[]>()
  // a note is played once by its key, however many frames listed it
  const seen = new Set<string>()
  for (const n of h.notes) {
    if (seen.has(n.key)) continue
    seen.add(n.key)
    const name = n.key.startsWith("music:") ? n.key.split(":")[1] : "tone"
    parts.set(name, [...(parts.get(name) ?? []), n])
  }
  for (const [name, notes] of parts) {
    const from = Math.min(...notes.map((n) => n.time))
    const to = Math.max(...notes.map((n) => n.time + n.seconds))
    const tn = notes
      .sort((a, b) => a.time - b.time || a.midi - b.midi)
      .map((n) => ({ id: n.key, pitch: n.midi, start: round(n.time - from), length: round(n.seconds), velocity: n.velocity }))
    tracks.push({ id: `part:${name}`, name, kind: "notes", bus: "music", clips: [{ id: `part:${name}`, from: round(from), to: round(to), label: name, notes: tn }] })
  }
  // clips, a track a bus (a sound a model made and given no bus is foley)
  const buses = new Map<string, HeardClip[]>()
  for (const c of h.clips) {
    const bus = c.bus ?? (c.model ? "sfx" : "media")
    buses.set(bus, [...(buses.get(bus) ?? []), c])
  }
  for (const [bus, clips] of [...buses].sort(([a], [b]) => rank(a) - rank(b))) {
    tracks.push({
      id: `bus:${bus}`,
      name: bus,
      kind: "clips",
      bus,
      clips: clips
        .sort((a, b) => a.from - b.from)
        .map((c) => ({ id: c.key, from: round(c.from / h.fps), to: round(c.to / h.fps), label: c.prompt ?? base(c.src), src: c.src, gainDb: c.gainDb, offset: c.at, ...(c.prompt ? { prompt: c.prompt } : {}) })),
    })
  }
  if (h.lines.length)
    tracks.push({
      id: "lines",
      name: "lines",
      kind: "lines",
      bus: "voice",
      clips: [...h.lines].sort((a, b) => a.from - b.from).map((l, i) => ({ id: `line:${i}`, from: round(l.from / h.fps), to: round(l.to / h.fps), label: l.line?.text ?? "" })),
    })
  return tracks.sort((a, b) => rank(a.bus) - rank(b.bus))
}

/** The tracks of the render beside a listen item's media: NAME.render.json's sounds (none when the render kept no
 *  manifest, or was made before the manifest listed sounds), and the bus levels its composition (`source`) sets. */
export function soundsFor(media: string, source?: string): { tracks: Track[]; buses?: Record<string, number>; error?: string } {
  const manifest = media.replace(/\.[^./]+$/, "") + ".render.json"
  if (!existsSync(manifest)) return { tracks: [] }
  try {
    const sounds = (JSON.parse(readFileSync(manifest, "utf8")) as { sounds?: Heard }).sounds
    // the buses' levels the composition sets, for their faders
    const buses = source && existsSync(source) ? busGains(readFileSync(source, "utf8")) : undefined
    return { tracks: sounds ? tracksOf(sounds) : [], ...(buses ? { buses } : {}) }
  } catch (e) {
    return { tracks: [], error: `${manifest}: ${(e as Error).message}` }
  }
}
