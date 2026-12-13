// Where an item's labels stand beside its picture, and the armature each draws to its place on hover (raea
// docs/callouts.feature CO3, CO4). Stage pixels throughout: the stage's top left is 0, 0. Pure, so it's tested alone
// (callouts.test.ts); blocks/Callouts.tsx measures the picture and draws.

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}
export type Px = [number, number]
export type Side = "left" | "right" | "below"

/** A tag placed: its side, the point of its edge the armature leaves from (the edge facing the picture, its middle),
 *  and for a side tag the top of its line; a tag below the picture is laid out in a row there, in its place's order. */
export interface Placed {
  side: Side
  /** the tag's top (left and right) */
  top: number
  /** the edge of the tag nearest the picture: left tags' right edge, right tags' left edge, a row's top */
  edge: number
}

/** A tag's line height and the space between two (the tag is one line, cut short: model/labels TAG_MAX) */
export const TAG_H = 24
export const TAG_GAP = 6
/** between the picture and the tags, and between the tags and the stage's edge */
export const MARGIN = 14
/** a side narrower than this has no room for tags: they go below */
export const MIN_ROOM = 96

/** The picture's gutter on each side when it has labels (CO3a): what the stage keeps beside it for the tags. */
export const gutter = (stageW: number) => Math.round(Math.min(260, Math.max(MIN_ROOM + 2 * MARGIN, stageW * 0.2)))

/** What the stage keeps for itself at its sides: the tools' dock on the left (Frame.tsx Stage) */
export interface Inset {
  left: number
  right: number
}
export const NO_INSET: Inset = { left: 0, right: 0 }

/** The room for tags on each side of `pic` in a stage `w` wide */
export const roomOf = (pic: Rect, w: number, inset: Inset = NO_INSET) => ({ left: pic.x - inset.left - 2 * MARGIN, right: w - inset.right - (pic.x + pic.w) - 2 * MARGIN })

/** Each label's tag placed beside `pic` in a stage `w` x `h`, from the box (stage px) its place is drawn at, or null
 *  for one with no place there (a part not on screen): on the nearer side with room, in its place's order from the top,
 *  none overlapping; a side with no room sends its tags below. */
export function placeTags(places: ([number, number, number, number] | null)[], pic: Rect, w: number, h: number, inset: Inset = NO_INSET): (Placed | null)[] {
  const { left: roomL, right: roomR } = roomOf(pic, w, inset)
  const mid = pic.x + pic.w / 2
  const sides: (Side | null)[] = places.map((b) => {
    if (!b) return null
    const near: Side = (b[0] + b[2]) / 2 < mid ? "left" : "right"
    const far: Side = near === "left" ? "right" : "left"
    const room = (s: Side) => (s === "left" ? roomL : roomR)
    return room(near) >= MIN_ROOM ? near : room(far) >= MIN_ROOM ? far : "below"
  })
  const out: (Placed | null)[] = places.map(() => null)
  for (const side of ["left", "right"] as const) {
    const on = places.map((b, i) => ({ b, i })).filter(({ i }) => sides[i] === side) as { b: [number, number, number, number]; i: number }[]
    // in their places' order from the top (the middle of each), then each as near its place as the ones above leave room
    on.sort((a, c) => (a.b[1] + a.b[3]) / 2 - (c.b[1] + c.b[3]) / 2 || a.i - c.i)
    const tops = stack(on.map(({ b }) => (b[1] + b[3]) / 2 - TAG_H / 2), h)
    // the edge: beside the picture, kept on the stage when the picture is panned or zoomed past it
    const edge = side === "left" ? Math.max(inset.left + MARGIN + MIN_ROOM, pic.x - MARGIN) : Math.min(w - inset.right - MARGIN - MIN_ROOM, pic.x + pic.w + MARGIN)
    on.forEach(({ i }, k) => (out[i] = { side, top: tops[k], edge }))
  }
  // below: one row under the picture (or the stage's foot), in the places' order from the left
  const row = Math.min(pic.y + pic.h + MARGIN, h - MARGIN - TAG_H)
  places.forEach((_, i) => sides[i] === "below" && (out[i] = { side: "below", top: row, edge: row }))
  return out
}

/** Tops for tags of TAG_H wanted at `want` (in order), none overlapping, all within 0..h when they fit: each pushed
 *  down past the one above, then the column moved up as far as it ran off the foot. */
export function stack(want: number[], h: number): number[] {
  const tops: number[] = []
  for (const y of want) tops.push(Math.max(y, MARGIN, tops.length ? tops[tops.length - 1] + TAG_H + TAG_GAP : -Infinity))
  const over = tops.length ? tops[tops.length - 1] + TAG_H - (h - MARGIN) : 0
  if (over > 0) {
    // up by what ran over, but no tag above the stage's top margin: the column's top wins (it's what's read first)
    // (more tags than the side holds run on past the foot: the stage's own scroll isn't theirs, LABELS_MAX keeps it rare)
    const by = Math.min(over, Math.max(0, tops[0] - MARGIN))
    for (let i = 0; i < tops.length; i++) tops[i] -= by
  }
  return tops
}

/** The point of a box nearest `p` (a point's box is the point) */
export function nearest(b: [number, number, number, number], p: Px): Px {
  return [Math.min(b[2], Math.max(b[0], p[0])), Math.min(b[3], Math.max(b[1], p[1]))]
}

/** The armature (CO4a), from the tag's anchor to its place: along the margin to a bend just outside the picture, then
 *  in to the place's nearest point. Three points; `anchor` is the middle of the tag's edge facing the picture. */
export function armature(anchor: Px, side: Side, pic: Rect, place: [number, number, number, number]): [Px, Px, Px] {
  const bend: Px =
    side === "left"
      ? [Math.max(anchor[0], Math.min(pic.x - 6, place[0])), anchor[1]]
      : side === "right"
        ? [Math.min(anchor[0], Math.max(pic.x + pic.w + 6, place[2])), anchor[1]]
        : [anchor[0], Math.max(Math.min(anchor[1], pic.y + pic.h + 6), place[3])]
  return [anchor, bend, nearest(place, bend)]
}

/** The first `t` (0-1) of a polyline by its length: the armature drawn out that far. Drawn this way, not by an SVG
 *  dash animation, since raea's window doesn't take the pathLength attribute a dash animation leans on (11-18: the
 *  armature came out dotted there). */
export function partial(pts: Px[], t: number): Px[] {
  if (t >= 1 || pts.length < 2) return pts
  const lens = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]))
  let left = Math.max(0, t) * lens.reduce((a, b) => a + b, 0)
  const out: Px[] = [pts[0]]
  for (let i = 0; i < lens.length; i++) {
    if (left >= lens[i]) {
      out.push(pts[i + 1])
      left -= lens[i]
      continue
    }
    const k = lens[i] ? left / lens[i] : 0
    out.push([pts[i][0] + (pts[i + 1][0] - pts[i][0]) * k, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * k])
    break
  }
  return out
}

/** The armature as an SVG path */
export const pathOf = (pts: Px[]) => pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" ")

/** A box on the picture (0-1 of it) in stage pixels */
export function onStage(b: [number, number, number, number], pic: Rect): [number, number, number, number] {
  return [pic.x + b[0] * pic.w, pic.y + b[1] * pic.h, pic.x + b[2] * pic.w, pic.y + b[3] * pic.h]
}

/** The rect an `object-contain` picture of `aspect` (w / h) fills inside `box` */
export function contained(box: Rect, aspect: number): Rect {
  if (!(aspect > 0) || !(box.w > 0) || !(box.h > 0)) return box
  if (box.w / box.h > aspect) {
    const w = box.h * aspect
    return { x: box.x + (box.w - w) / 2, y: box.y, w, h: box.h }
  }
  const h = box.w / aspect
  return { x: box.x, y: box.y + (box.h - h) / 2, w: box.w, h }
}

/** The label under a point of the picture (a box's, the smallest; a point's within 10 px), for hovering the place */
export function under(p: Px, places: ([number, number, number, number] | null)[]): number {
  let best = -1
  let area = Infinity
  places.forEach((b, i) => {
    if (!b) return
    const pt = b[0] === b[2] && b[1] === b[3]
    const inside = pt ? Math.hypot(p[0] - b[0], p[1] - b[1]) <= 10 : p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3]
    const a = pt ? 0 : (b[2] - b[0]) * (b[3] - b[1])
    if (inside && a < area) [best, area] = [i, a]
  })
  return best
}
