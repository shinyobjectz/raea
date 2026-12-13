// How big a 3D emoji is drawn (Shane 11-15: "resize them according to their starting frame as the puzzle piece seems
// to be way bigger than the game controller"). Every atlas cell holds its emoji at the same fill by its longest side, so
// a square one (the puzzle piece) looks far bigger than a wide one (the controller) or a tall one (the person). Each is
// scaled so its front frame covers the same area, its longest side kept inside the tile, and moved so that frame is
// centred. The one scale holds at every angle, so it doesn't pulse as it turns.

/** A front frame's box in its cell, [left, top, right, bottom] from 0 to 1. */
export type FrontBox = [number, number, number, number]

/** What every emoji's front frame covers, as the side of a square of the same area (in cells) */
const AREA = 0.72
/** the longest side, at most (in cells): a long thin one isn't blown up past its tile */
const LONGEST = 0.94

/** The scale and the shift (in cells, after scaling) that draw this front frame at the common size, centred. */
export function fitOf(box: FrontBox | undefined): { k: number; dx: number; dy: number } {
  if (!box) return { k: 1, dx: 0, dy: 0 }
  const [l, t, r, b] = box
  const w = r - l
  const h = b - t
  if (!(w > 0.05 && h > 0.05)) return { k: 1, dx: 0, dy: 0 }
  const k = Math.min(AREA / Math.sqrt(w * h), LONGEST / Math.max(w, h))
  return { k, dx: -((l + r) / 2 - 0.5) * k, dy: -((t + b) / 2 - 0.5) * k }
}

/** Reads an index row's front_box, when it has a sound one. */
export function frontBoxOf(v: unknown): FrontBox | undefined {
  const b = (v as { front_box?: unknown } | null)?.front_box
  return Array.isArray(b) && b.length === 4 && b.every((n) => typeof n === "number" && n >= 0 && n <= 1) && b[2] > b[0] && b[3] > b[1] ? (b as FrontBox) : undefined
}

/** The front frames of the first library emoji, measured from media.raea.io/emoji3d/v1 (11-15), until the index says
 *  them itself (its rows' front_box). The four bundled in public/emoji3d are the same pictures. */
export const FRONT: Record<string, FrontBox> = {
  "2764": [0.063, 0.117, 0.938, 0.891],
  "1f0cf": [0.133, 0.055, 0.867, 0.953],
  "1f335": [0.156, 0.031, 0.859, 0.945],
  "1f355": [0.164, 0.063, 0.836, 0.953],
  "1f3ac": [0.055, 0.07, 0.938, 0.922],
  "1f3ae": [0.063, 0.195, 0.938, 0.813],
  "1f3e0": [0.039, 0.109, 0.961, 0.891],
  "1f3e2": [0.047, 0.102, 0.953, 0.969],
  "1f436": [0.055, 0.141, 0.945, 0.859],
  "1f44d": [0.109, 0.047, 0.891, 0.945],
  "1f49e": [0.063, 0.086, 0.977, 0.906],
  "1f4dc": [0.055, 0.07, 0.945, 0.938],
  "1f600": [0.063, 0.07, 0.938, 0.93],
  "1f680": [0.07, 0.039, 0.922, 0.961],
  "1f697": [0.063, 0.227, 0.938, 0.781],
  "1f98e": [0.109, 0.055, 0.891, 0.945],
  "1f99d": [0.047, 0.242, 0.938, 0.773],
  "1f9cd": [0.336, 0.063, 0.664, 0.938],
  "1f9e9": [0.055, 0.063, 0.953, 0.938],
  "1f9ec": [0.055, 0.086, 0.938, 0.945],
  "1f9ed": [0.055, 0.117, 0.945, 0.891],
}
