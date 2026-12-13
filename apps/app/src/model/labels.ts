// An agent's labels on what it made (raea docs/callouts.feature): a tag, a paragraph more when there's more to say,
// and the place it names, drawn beside the picture and pointing in on hover (detail/blocks/Callouts.tsx). Cleaned here
// from what an agent sends (feed_post's labels, raea show's --label), which is the only way they come in.

/** A label on an item's picture, film or scene (CO1). Places are in the picture's own 0-1 coordinates. */
export interface Label {
  /** the tag: a few words */
  text: string
  /** a paragraph more, which the tag opens */
  detail?: string
  /** a box on the picture, x0, y0, x1, y1 */
  box?: [number, number, number, number]
  /** a point on the picture */
  point?: [number, number]
  /** a storyboard's still, from 0, when it isn't the first */
  frame?: number
  /** a film's moment in seconds, or with `to` its span */
  t?: number
  to?: number
  /** a 3D scene's part, by its source key or its name */
  part?: string
  /** a point in a 3D scene's space, metres */
  space?: [number, number, number]
  /** which of a scene board's entries, by its id */
  entry?: string
}

/** The longest tag (CO1a): past it the rest goes first in the paragraph */
export const TAG_MAX = 60
export const DETAIL_MAX = 1200
export const LABELS_MAX = 24

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : undefined)
const unit = (v: number) => Math.min(1, Math.max(0, v))
const nums = (v: unknown, n: number) => {
  if (!Array.isArray(v) || v.length !== n) return undefined
  const out = v.map(num)
  return out.every((x) => x !== undefined) ? (out as number[]) : undefined
}

/** Cut a tag at a word near TAG_MAX: the tag, and what was cut */
function cut(text: string): [string, string] {
  if (text.length <= TAG_MAX) return [text, ""]
  const at = text.lastIndexOf(" ", TAG_MAX - 1)
  const end = at > TAG_MAX / 2 ? at : TAG_MAX - 1
  return [`${text.slice(0, end).trimEnd()}…`, text.slice(end).trim()]
}

/** One label as an agent sent it, cleaned, or why it can't be read */
export function cleanLabel(raw: unknown): Label | string {
  if (!raw || typeof raw !== "object") return "a label is an object: { text, box | point | part | space, ... }"
  const r = raw as Record<string, unknown>
  const said = typeof r.text === "string" ? r.text.replace(/\s+/g, " ").trim() : ""
  if (!said) return "a label needs its text (a few words)"
  const [text, rest] = cut(said)
  const more = [rest, typeof r.detail === "string" ? r.detail.trim() : ""].filter(Boolean).join(" ")
  const l: Label = { text }
  if (more) l.detail = more.length > DETAIL_MAX ? `${more.slice(0, DETAIL_MAX - 1).trimEnd()}…` : more
  if (r.box !== undefined) {
    const b = nums(r.box, 4)
    if (!b) return `"${text}": box is [x0, y0, x1, y1], fractions of the picture from 0 to 1`
    const [x0, y0, x1, y1] = b.map(unit)
    l.box = [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)]
  }
  if (r.point !== undefined) {
    const p = nums(r.point, 2)
    if (!p) return `"${text}": point is [x, y], fractions of the picture from 0 to 1`
    l.point = [unit(p[0]), unit(p[1])]
  }
  if (r.space !== undefined) {
    const s = nums(r.space, 3)
    if (!s) return `"${text}": space is [x, y, z], a point in the scene's space`
    l.space = s as [number, number, number]
  }
  if (typeof r.part === "string" && r.part.trim()) l.part = r.part.trim()
  if (typeof r.entry === "string" && r.entry.trim()) l.entry = r.entry.trim()
  const frame = num(r.frame)
  if (r.frame !== undefined && (frame === undefined || frame < 0)) return `"${text}": frame is a still's index, from 0`
  if (frame !== undefined) l.frame = Math.floor(frame)
  const t = num(r.t)
  const to = num(r.to)
  if ((r.t !== undefined && t === undefined) || (r.to !== undefined && (to === undefined || t === undefined))) return `"${text}": t (and to) are a film's seconds`
  if (t !== undefined) l.t = Math.max(0, t)
  if (to !== undefined && t !== undefined) [l.t, l.to] = [Math.min(t, to), Math.max(t, to)]
  if ([l.box, l.point, l.part, l.space].filter((x) => x !== undefined).length > 1) return `"${text}": one place a label: a box, a point, a part or a space point`
  return l
}

/** An agent's labels, cleaned (CO2a): up to LABELS_MAX, and each it couldn't read, said */
export function cleanLabels(raw: unknown): { labels: Label[]; refused: string[] } {
  if (raw === undefined || raw === null) return { labels: [], refused: [] }
  if (!Array.isArray(raw)) return { labels: [], refused: ["labels is a list: [{ text, box, ... }]"] }
  const labels: Label[] = []
  const refused: string[] = []
  for (const r of raw) {
    const l = cleanLabel(r)
    if (typeof l === "string") refused.push(l)
    else if (labels.length < LABELS_MAX) labels.push(l)
    else refused.push(`"${l.text}": past ${LABELS_MAX} labels; put the rest in a paragraph`)
  }
  return { labels, refused }
}

/** The place a label names on a picture, a box, a point folded to one (null: none, a scene's part or space point) */
export function boxOf(l: Label): [number, number, number, number] | null {
  if (l.box) return l.box
  if (l.point) return [l.point[0], l.point[1], l.point[0], l.point[1]]
  return null
}

/** A film's label is shown now (CO3b): within half a second of its moment, or in its span; one without a time always */
export function inTime(l: Label, time: number): boolean {
  if (l.t === undefined) return true
  if (l.to !== undefined) return time >= l.t - 0.05 && time <= l.to + 0.05
  return Math.abs(time - l.t) <= 0.5
}

/** raea show's --label PLACE (CO2b): x0,y0,x1,y1 or x,y, then #N (the Nth file shown, from 1), @T or @T-TO, or
 *  part=KEY, joined without spaces. The label's place fields, or why it can't be read. */
export function parsePlace(place: string): Omit<Label, "text" | "detail"> | string {
  const m = /^(?:part=([^#@\s]+)|([-\d.]+(?:,[-\d.]+){1,3}))?(?:#(\d+))?(?:@([\d.]+)(?:-([\d.]+))?)?$/.exec(place)
  if (!m || (!m[1] && !m[2] && !m[3] && !m[4])) return `"${place}" isn't a place: x0,y0,x1,y1 or x,y (0-1), then #N, @T or @T-TO; or part=KEY`
  const out: Omit<Label, "text" | "detail"> = {}
  if (m[1]) out.part = m[1]
  if (m[2]) {
    const v = m[2].split(",").map(Number)
    if (v.some((x) => !Number.isFinite(x)) || v.length === 3) return `"${place}": a box is four numbers, a point two`
    if (v.length === 4) out.box = v as [number, number, number, number]
    else out.point = v as [number, number]
  }
  if (m[3]) {
    const n = Number(m[3])
    if (n < 1) return `"${place}": #N counts the files shown from 1`
    out.frame = n - 1
  }
  if (m[4]) out.t = Number(m[4])
  if (m[5]) out.to = Number(m[5])
  return out
}
