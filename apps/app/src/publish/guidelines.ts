import { busyIn, type Busy } from "./frames"
import { specOf, type Spec, type Zone } from "./specs"
import { aspectName, clock, type Limits } from "./client"

// Is this ready for that network? Each check is one guideline, passed, a warning (it goes, but not as well as it
// could) or a failure (the network refuses it, or raea-api will). Content is ready for a network when nothing fails;
// warnings are said, and a person can publish over them.

export type State = "pass" | "warn" | "fail"
export interface Check {
  id: string
  label: string
  state: State
  detail?: string
}
export interface Media {
  duration: number
  aspect: number
  bytes?: number
  busy?: Busy | null
}

const graphemes = (s: string) => {
  const Seg = (Intl as unknown as { Segmenter?: new (l?: string, o?: { granularity: string }) => { segment(s: string): Iterable<unknown> } }).Segmenter
  return Seg ? [...new Seg(undefined, { granularity: "grapheme" }).segment(s)].length : [...s].length
}
export const hashtags = (s: string) => s.match(/(^|\s)#[\p{L}\p{N}_]+/gu)?.length ?? 0
const mentions = (s: string) => s.match(/(^|\s)@[\w.]+/g)?.length ?? 0
const hasLink = (s: string) => /https?:\/\/|www\.[a-z]/i.test(s)
const mb = (n: number) => `${Math.round(n / 1024 ** 2)} MB`

/** The part of the frame a network keeps when it fills `want` from `have` (centred), as fractions. */
export function cropBox(have: number, want: number) {
  if (Math.abs(have - want) < 0.02) return { x0: 0, y0: 0, x1: 1, y1: 1 }
  return want < have ? { x0: 0.5 - want / have / 2, y0: 0, x1: 0.5 + want / have / 2, y1: 1 } : { x0: 0, y0: 0.5 - have / want / 2, x1: 1, y1: 0.5 + have / want / 2 }
}
const zones = (z: Zone) => [
  { name: "the top", r: { x0: 0, y0: 0, x1: 1, y1: z.top } },
  { name: "the caption area at the bottom", r: { x0: 0, y0: 1 - z.bottom, x1: 1, y1: 1 } },
  { name: "the buttons on the right", r: { x0: 1 - z.right, y0: z.top, x1: 1, y1: 1 - z.bottom } },
]

function shape(s: Spec, m: Media, title: string): Check[] {
  const name = aspectName(m.aspect)
  if (!s.aspects.length) return []
  if (s.aspects.includes(name)) return [{ id: "aspect", label: `Shape ${name}`, state: "pass" }]
  const fits = s.ratio && m.aspect >= s.ratio[0] && m.aspect <= s.ratio[1]
  const out: Check[] = [{ id: "aspect", label: `Shape ${name}`, state: "warn", detail: fits ? `${title} shows it with bars; it's made for ${s.aspects[0]}.` : `${title} crops it to ${s.aspects[0]}.` }]
  // what a centre crop to the network's own shape would cut
  if (!fits && m.busy) {
    const [w, h] = s.aspects[0].split(":").map(Number)
    const keep = cropBox(m.aspect, w / h)
    const cut = [busyIn(m.busy, { x0: 0, y0: 0, x1: keep.x0, y1: 1 }), busyIn(m.busy, { x0: keep.x1, y0: 0, x1: 1, y1: 1 }), busyIn(m.busy, { x0: 0, y0: 0, x1: 1, y1: keep.y0 }), busyIn(m.busy, { x0: 0, y0: keep.y1, x1: 1, y1: 1 })]
    const lost = Math.max(...cut)
    out.push({ id: "crop", label: "Crop safety", state: lost > 0.12 ? "warn" : "pass", detail: lost > 0.12 ? `Detail sits outside the ${s.aspects[0]} crop; make a ${s.aspects[0]} cut or check the framing guide.` : undefined })
  }
  return out
}

function safety(s: Spec, m: Media, title: string): Check[] {
  if (!s.safe || m.aspect > 0.8) return []
  if (!m.busy) return [{ id: "safe", label: "Safe zone", state: "warn", detail: `Couldn't read the frames; check ${title}'s safe zone with the guide.` }]
  const covered = zones(s.safe).filter((z) => busyIn(m.busy!, z.r) > 0.18)
  return [{ id: "safe", label: "Safe zone", state: covered.length ? "warn" : "pass", detail: covered.length ? `Text or detail may sit under ${title}'s ${covered.map((z) => z.name).join(" and ")}.` : undefined }]
}

function length(s: Spec, l: Limits | undefined, m: Media, title: string): Check[] {
  if (!m.duration) return []
  const max = Math.min(s.maxDuration ?? Infinity, l?.maxDuration ?? Infinity)
  if (m.duration > max) return [{ id: "length", label: `Length ${clock(m.duration)}`, state: "fail", detail: `${title} takes up to ${clock(max)}.` }]
  if (s.minDuration && m.duration < s.minDuration) return [{ id: "length", label: `Length ${clock(m.duration)}`, state: "fail", detail: `${title} needs at least ${s.minDuration} seconds.` }]
  if (s.sweetSpot && m.duration > s.sweetSpot) return [{ id: "length", label: `Length ${clock(m.duration)}`, state: "warn", detail: `${title} favours ${clock(s.sweetSpot)} or less.` }]
  return [{ id: "length", label: `Length ${clock(m.duration)}`, state: "pass" }]
}

function words(s: Spec, l: Limits | undefined, text: string, title: string): Check[] {
  const max = Math.min(s.caption, l?.caption ?? Infinity)
  const n = s.graphemes ? graphemes(text) : text.length
  const out: Check[] = [{ id: "caption", label: `Caption ${n} / ${max}`, state: n > max ? "fail" : "pass", detail: n > max ? `${n - max} over ${title}'s limit.` : undefined }]
  const tags = hashtags(text)
  if (s.topicTags !== undefined && tags > s.topicTags) out.push({ id: "tags", label: `${tags} hashtags`, state: "warn", detail: `${title} makes the first one the topic; the rest stay plain text.` })
  else if (s.hashtags?.max !== undefined && tags > s.hashtags.max) out.push({ id: "tags", label: `${tags} hashtags`, state: "fail", detail: `${title} takes ${s.hashtags.max} at most.` })
  else if (s.hashtags?.advice && tags > s.hashtags.advice[1]) out.push({ id: "tags", label: `${tags} hashtags`, state: "warn", detail: `${s.hashtags.advice[0]}–${s.hashtags.advice[1]} reads best on ${title}.` })
  if (s.mentions !== undefined && mentions(text) > s.mentions) out.push({ id: "mentions", label: "Mentions", state: "fail", detail: `${title} takes ${s.mentions} @mentions at most.` })
  if (s.deadLinks && hasLink(text)) out.push({ id: "links", label: "Link in caption", state: "warn", detail: `Links in a ${title} caption aren't clickable.` })
  return out
}

/** Every check for one network: shape, crop, safe zone, length, size, caption. */
export function checksFor(network: string, title: string, limits: Limits | undefined, m: Media, caption: string): Check[] {
  const s = specOf(network)
  const max = Math.min(s.maxBytes ?? Infinity, limits?.maxBytes ?? Infinity)
  const size: Check[] = m.bytes && Number.isFinite(max) ? [{ id: "size", label: `Size ${mb(m.bytes)}`, state: m.bytes > max ? "fail" : "pass", detail: m.bytes > max ? `${title} takes up to ${mb(max)}.` : undefined }] : []
  return [...shape(s, m, title), ...safety(s, m, title), ...length(s, limits, m, title), ...size, ...words(s, limits, caption, title)]
}

export const worst = (cs: Check[]): State => (cs.some((c) => c.state === "fail") ? "fail" : cs.some((c) => c.state === "warn") ? "warn" : "pass")
