// The timeline's edit model (docs/craft-system.md, L): segments are frame ranges of the composition as first
// rendered, [from, to), played one after another. Every hand gesture on the strip is a change to this list, and the
// list is what's written back (<Composition edit={{ segments }}>). Output frames count along the cut; source frames
// are the composition's own.
export type Seg = [number, number]

export const whole = (frames: number): Seg[] => [[0, frames]]
export const outLength = (segs: Seg[]) => segs.reduce((n, [a, b]) => n + b - a, 0)

/** where each segment starts in the cut */
export function starts(segs: Seg[]): number[] {
  const out: number[] = []
  segs.reduce((n, [a, b]) => (out.push(n), n + b - a), 0)
  return out
}

/** The composition's frame shown at a frame of the cut (the last frame past the end). */
export function toSource(segs: Seg[], out: number): number {
  let n = 0
  for (const [a, b] of segs) {
    if (out < n + b - a) return a + Math.max(0, out - n)
    n += b - a
  }
  const last = segs.at(-1)
  return last ? last[1] - 1 : 0
}

/** Where a frame of the composition lands in the cut, or undefined when it's been cut out. */
export function toOutput(segs: Seg[], src: number): number | undefined {
  let n = 0
  for (const [a, b] of segs) {
    if (src >= a && src < b) return n + src - a
    n += b - a
  }
  return undefined
}

/** The segment holding a frame of the cut, and how far into it. */
export function at(segs: Seg[], out: number): { i: number; into: number } | undefined {
  let n = 0
  for (let i = 0; i < segs.length; i++) {
    const len = segs[i][1] - segs[i][0]
    if (out < n + len) return { i, into: out - n }
    n += len
  }
  return undefined
}

/** Splits the segment under a frame of the cut in two there (nothing at a boundary). */
export function split(segs: Seg[], out: number): Seg[] {
  const h = at(segs, out)
  if (!h || h.into === 0) return segs
  const [a, b] = segs[h.i]
  return [...segs.slice(0, h.i), [a, a + h.into], [a + h.into, b], ...segs.slice(h.i + 1)]
}

/** Moves one edge of a segment by some frames, kept at least a frame long and inside the composition. */
export function trim(segs: Seg[], i: number, edge: "start" | "end", by: number, frames: number): Seg[] {
  return segs.map((s, j) => {
    if (j !== i) return s
    const [a, b] = s
    return edge === "start" ? [Math.min(b - 1, Math.max(0, a + by)), b] : [a, Math.max(a + 1, Math.min(frames, b + by))]
  })
}

export const remove = (segs: Seg[], i: number): Seg[] => (segs.length > 1 ? segs.filter((_, j) => j !== i) : segs)

/** Moves a segment to another place in the cut. */
export function move(segs: Seg[], from: number, to: number): Seg[] {
  const out = [...segs]
  const [s] = out.splice(from, 1)
  out.splice(Math.max(0, Math.min(out.length, to)), 0, s)
  return out
}

/** Cuts a range of the composition (a word: its start to its end) out of every segment it touches. */
export function cutRange(segs: Seg[], [x, y]: Seg): Seg[] {
  const out = segs.flatMap(([a, b]): Seg[] => {
    if (y <= a || x >= b) return [[a, b]]
    return [...(x > a ? [[a, x] as Seg] : []), ...(y < b ? [[y, b] as Seg] : [])]
  })
  return out.length ? out : segs
}

/** The span the strip shows: everything, or, scoped, a few seconds either side of a moment. */
export function view(scope: { at: number; seconds?: number } | undefined, fps: number, length: number): Seg {
  if (!scope) return [0, length]
  const half = Math.round((scope.seconds ?? 3) * fps)
  const a = Math.max(0, Math.min(length - 2 * half, scope.at - half))
  return [Math.max(0, a), Math.min(length, a + 2 * half)]
}

export const same = (a: Seg[], b: Seg[]) => a.length === b.length && a.every((s, i) => s[0] === b[i][0] && s[1] === b[i][1])

/** Neighbouring segments that still run on (one ends where the next begins) joined: what's written back. */
export function normalize(segs: Seg[]): Seg[] {
  const out: Seg[] = []
  for (const [a, b] of segs) {
    const last = out.at(-1)
    if (last && last[1] === a) last[1] = b
    else out.push([a, b])
  }
  return out
}

/** The whole piece cut into its scenes at these frames: one segment a scene. */
export function scenesOf(frames: number, cuts: number[]): Seg[] {
  const at = [...new Set(cuts.filter((c) => c > 0 && c < frames))].sort((a, b) => a - b)
  return [0, ...at].map((a, i) => [a, at[i] ?? frames])
}
