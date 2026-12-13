// A clip's shake found and smoothed away (raea docs/timeline.feature TL7k, CapCut's Stabilize), on small grey frames:
// each frame's move from the one before is read from a grid of blocks by phase correlation and fitted as one shift
// and turn (blocks that disagree, a thing moving across the picture, are dropped); the moves add up to the camera's
// path, which is smoothed by the level; the difference is what the picture is moved by each frame, held within the
// level's reach, and the one zoom that keeps the frame's edges out of sight over the whole clip.
import { fft } from "./dsp.ts"

/** A frame's brightness, 0 to 255, row by row. */
export interface Gray {
  w: number
  h: number
  data: Float32Array | Uint8Array
}

/** The side of a block, in pixels of the small frame: a move of up to half of it each frame is read. */
export const BLOCK = 32
/** A block with less contrast than this (its brightness's variance) has nothing to follow. */
const FLAT = 4
/** A block's correlation peak lower than this (a share of a perfect match) isn't trusted. */
const SURE = 0.08

const HANN = (() => {
  const n = BLOCK, w = new Float64Array(n * n)
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) w[j * n + i] = (0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / n)) * (0.5 - 0.5 * Math.cos((2 * Math.PI * (j + 0.5)) / n))
  return w
})()

/** The 2-D FFT of an n by n grid, in place, row by row then column by column (unscaled both ways, as fft is). */
function fft2(re: Float64Array, im: Float64Array, n: number, inverse = false) {
  const r = new Float64Array(n), m = new Float64Array(n)
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) (r[i] = re[j * n + i]), (m[i] = im[j * n + i])
    fft(r, m, inverse)
    for (let i = 0; i < n; i++) (re[j * n + i] = r[i]), (im[j * n + i] = m[i])
  }
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) (r[j] = re[j * n + i]), (m[j] = im[j * n + i])
    fft(r, m, inverse)
    for (let j = 0; j < n; j++) (re[j * n + i] = r[j]), (im[j * n + i] = m[j])
  }
}

/** A block's spectrum, its mean taken off and a window over it; null where it is flat. */
function spectrum(g: Gray, x0: number, y0: number): { re: Float64Array; im: Float64Array } | null {
  const n = BLOCK, re = new Float64Array(n * n), im = new Float64Array(n * n)
  let mean = 0
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) mean += g.data[(y0 + j) * g.w + x0 + i]
  mean /= n * n
  let energy = 0
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const v = g.data[(y0 + j) * g.w + x0 + i] - mean
      energy += v * v
      re[j * n + i] = v * HANN[j * n + i]
    }
  if (energy / (n * n) < FLAT) return null
  fft2(re, im, n)
  return { re, im }
}

/** How far what is in the block at (x0, y0) of `a` moved in `b`, to a fraction of a pixel (phase correlation, a
 *  parabola through the peak), and how sure (the peak, a share of a perfect match); null for a flat block. The window
 *  over a block stays where it is while what is in it moves, which reads a big move short, so a move of more than a
 *  pixel is read again with `b`'s block taken where the first reading put it. */
export function blockShift(a: Gray, b: Gray, x0: number, y0: number): { dx: number; dy: number; sure: number } | null {
  const first = correlate(a, b, x0, y0, 0, 0)
  if (!first || Math.hypot(first.dx, first.dy) < 1) return first
  const ox = Math.round(first.dx), oy = Math.round(first.dy)
  if (x0 + ox < 0 || y0 + oy < 0 || x0 + ox + BLOCK > b.w || y0 + oy + BLOCK > b.h) return first
  const again = correlate(a, b, x0, y0, ox, oy)
  return again && again.sure > SURE ? { dx: ox + again.dx, dy: oy + again.dy, sure: again.sure } : first
}

/** The shift between `a`'s block at (x0, y0) and `b`'s at (x0 + ox, y0 + oy). */
function correlate(a: Gray, b: Gray, x0: number, y0: number, ox: number, oy: number): { dx: number; dy: number; sure: number } | null {
  const A = spectrum(a, x0, y0), B = spectrum(b, x0 + ox, y0 + oy)
  if (!A || !B) return null
  const n = BLOCK, re = new Float64Array(n * n), im = new Float64Array(n * n)
  for (let k = 0; k < n * n; k++) {
    // B times A's conjugate, its size taken away: only the phase, which is the shift
    const r = B.re[k] * A.re[k] + B.im[k] * A.im[k], i = B.im[k] * A.re[k] - B.re[k] * A.im[k]
    const m = Math.hypot(r, i) || 1
    re[k] = r / m
    im[k] = i / m
  }
  fft2(re, im, n, true)
  let best = -Infinity, at = 0
  for (let k = 0; k < n * n; k++) if (re[k] > best) (best = re[k]), (at = k)
  const px = at % n, py = Math.floor(at / n)
  const v = (x: number, y: number) => re[((y + n) % n) * n + ((x + n) % n)]
  const frac = (l: number, c: number, r: number) => {
    const d = l - 2 * c + r
    return d < 0 ? Math.max(-0.5, Math.min(0.5, (l - r) / (2 * d))) : 0
  }
  let dx = px + frac(v(px - 1, py), v(px, py), v(px + 1, py)), dy = py + frac(v(px, py - 1), v(px, py), v(px, py + 1))
  if (dx >= n / 2) dx -= n
  if (dy >= n / 2) dy -= n
  return { dx, dy, sure: best / (n * n) }
}

/** A frame's move from the one before: what is in it shifted by (tx, ty) pixels and turned by `turn` radians about the
 *  frame's centre (positive is clockwise on screen, as CSS's rotate), from `used` blocks. */
export interface Step {
  tx: number
  ty: number
  turn: number
  used: number
}

interface Seen {
  /** the block's centre, from the frame's centre */
  px: number
  py: number
  dx: number
  dy: number
  w: number
}

/** One shift and turn for the blocks' moves (weighted least squares on dx = tx + a px - b py, dy = ty + b px + a py),
 *  fitted again without the blocks it doesn't explain. */
export function fitMove(seen: Seen[]): Step {
  if (!seen.length) return { tx: 0, ty: 0, turn: 0, used: 0 }
  const fit = (pts: Seen[]) => {
    if (pts.length < 3) {
      // too few to read a turn: their mean shift
      const w = pts.reduce((s, p) => s + p.w, 0) || 1
      return { tx: pts.reduce((s, p) => s + p.dx * p.w, 0) / w, ty: pts.reduce((s, p) => s + p.dy * p.w, 0) / w, a: 0, b: 0 }
    }
    const M = Array.from({ length: 4 }, () => new Float64Array(5))
    const add = (row: number[], y: number, w: number) => {
      for (let i = 0; i < 4; i++) {
        for (let j = 0; j < 4; j++) M[i][j] += w * row[i] * row[j]
        M[i][4] += w * row[i] * y
      }
    }
    for (const p of pts) {
      add([1, 0, p.px, -p.py], p.dx, p.w)
      add([0, 1, p.py, p.px], p.dy, p.w)
    }
    const x = solve(M)
    return x ? { tx: x[0], ty: x[1], a: x[2], b: x[3] } : { tx: 0, ty: 0, a: 0, b: 0 }
  }
  const off = (m: ReturnType<typeof fit>, p: Seen) => Math.hypot(m.tx + m.a * p.px - m.b * p.py - p.dx, m.ty + m.b * p.px + m.a * p.py - p.dy)
  let pts = seen
  let m = fit(pts)
  for (let round = 0; round < 2; round++) {
    const r = pts.map((p) => off(m, p))
    const mid = [...r].sort((a, b) => a - b)[Math.floor(r.length / 2)]
    const kept = pts.filter((_, i) => r[i] <= Math.max(0.75, 2.5 * mid))
    if (kept.length === pts.length || kept.length < 2) break
    pts = kept
    m = fit(pts)
  }
  return { tx: m.tx, ty: m.ty, turn: Math.atan2(m.b, 1 + m.a), used: pts.length }
}

/** Gaussian elimination on an augmented 4 by 5 system; null where it has no one answer. */
function solve(M: Float64Array[]): number[] | null {
  const n = M.length
  for (let c = 0; c < n; c++) {
    let p = c
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r
    if (Math.abs(M[p][c]) < 1e-9) return null
    ;[M[c], M[p]] = [M[p], M[c]]
    for (let r = 0; r < n; r++) {
      if (r === c) continue
      const f = M[r][c] / M[c][c]
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]
    }
  }
  return M.map((row, i) => row[n] / row[i])
}

/** The move from frame `a` to frame `b`, from a grid of blocks over the frame. */
export function frameMove(a: Gray, b: Gray): Step {
  const n = BLOCK
  const nx = Math.max(1, Math.floor((a.w - 8) / n)), ny = Math.max(1, Math.floor((a.h - 8) / n))
  const ox = Math.floor((a.w - nx * n) / 2), oy = Math.floor((a.h - ny * n) / 2)
  const seen: Seen[] = []
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const x0 = ox + i * n, y0 = oy + j * n
      const s = blockShift(a, b, x0, y0)
      if (s && s.sure > SURE) seen.push({ px: x0 + n / 2 - a.w / 2, py: y0 + n / 2 - a.h / 2, dx: s.dx, dy: s.dy, w: s.sure })
    }
  return fitMove(seen)
}

/** How steady a level makes the picture: how long a move it smooths out (the camera's path is smoothed over a
 *  Gaussian this many seconds wide), and how far it may move the picture (a share of the frame) and turn it (degrees).
 *  Further reach is a bigger zoom: CapCut's minimal cut keeps the most of the frame. */
export const LEVELS = {
  minimal: { title: "Minimal cut", seconds: 0.25, reach: 0.04, turn: 1.5 },
  recommended: { title: "Recommended", seconds: 0.7, reach: 0.07, turn: 3 },
  most: { title: "Most stable", seconds: 2.5, reach: 0.12, turn: 5 },
} as const
export type Level = keyof typeof LEVELS

/** What a clip's picture is moved by to hold it steady: for each frame from `from` of its source, [x, y, turn]: the
 *  shift as shares of the frame's width and height and the turn in degrees (CSS: translate(x, y) rotate(turn)), and
 *  over the whole clip one `zoom` that keeps the frame's edges out of sight. */
export interface Steady {
  level: Level
  fps: number
  from: number
  at: [number, number, number][]
  zoom: number
}

/** A path smoothed over a Gaussian `sigma` frames wide: at each frame, the line that best fits the path around it
 *  (weighted by the Gaussian), so a steady pan stays a pan up to the clip's ends, where a plain average would bend it. */
function smooth(x: number[], sigma: number): number[] {
  if (sigma <= 0) return [...x]
  const reach = Math.ceil(3 * sigma)
  const w = Array.from({ length: 2 * reach + 1 }, (_, i) => Math.exp(-((i - reach) ** 2) / (2 * sigma * sigma)))
  return x.map((_, i) => {
    let s0 = 0, s1 = 0, s2 = 0, y0 = 0, y1 = 0
    for (let k = -reach; k <= reach; k++) {
      const j = i + k
      if (j < 0 || j >= x.length) continue
      const g = w[k + reach]
      s0 += g
      s1 += g * k
      s2 += g * k * k
      y0 += g * x[j]
      y1 += g * k * x[j]
    }
    // the fitted line's value here: (s2 y0 - s1 y1) / (s0 s2 - s1^2), or the mean where one point can't make a line
    const det = s0 * s2 - s1 * s1
    return det > 1e-9 ? (s2 * y0 - s1 * y1) / det : y0 / s0
  })
}

/** The picture held steady at `level`: the moves between frames `every` apart (pixels of a frame `w` by `h`) added up
 *  to the camera's path, smoothed, and the difference to move each frame by, for `frames` frames of the source from
 *  `from` at `fps`. */
export function steady(moves: Step[], o: { w: number; h: number; fps: number; from: number; frames: number; every?: number; level: Level }): Steady {
  const L = LEVELS[o.level]
  const every = o.every ?? 1
  // the camera's path at each frame read: where what was in the first frame is now (a turn and a shift)
  const turn = [0], tx = [0], ty = [0]
  for (const m of moves) {
    const k = turn.length - 1
    const c = Math.cos(m.turn), s = Math.sin(m.turn)
    turn.push(turn[k] + m.turn)
    tx.push(c * tx[k] - s * ty[k] + m.tx)
    ty.push(s * tx[k] + c * ty[k] + m.ty)
  }
  const sigma = (L.seconds * o.fps) / every
  const [st, sx, sy] = [smooth(turn, sigma), smooth(tx, sigma), smooth(ty, sigma)]
  // the move that takes each frame read from where the camera was to where the smoothed path has it:
  // turned by d about the centre, then shifted by c = smoothed - R(d) * path
  const read = turn.map((t, i) => {
    const d = Math.max(-(L.turn * Math.PI) / 180, Math.min((L.turn * Math.PI) / 180, st[i] - t))
    const c = Math.cos(d), s = Math.sin(d)
    const cx = sx[i] - (c * tx[i] - s * ty[i]), cy = sy[i] - (s * tx[i] + c * ty[i])
    return [Math.max(-L.reach, Math.min(L.reach, cx / o.w)), Math.max(-L.reach, Math.min(L.reach, cy / o.h)), (d * 180) / Math.PI] as [number, number, number]
  })
  // every frame of the clip, between the frames read
  const at = Array.from({ length: o.frames }, (_, f) => {
    const i = f / every, a = Math.min(read.length - 1, Math.floor(i)), b = Math.min(read.length - 1, a + 1), t = i - a
    return read[a].map((v, k) => Math.round((v + (read[b][k] - v) * t) * 1e5) / 1e5) as [number, number, number]
  })
  // (rounded up, so it never falls short of an edge)
  return { level: o.level, fps: o.fps, from: o.from, at, zoom: Math.ceil(Math.max(1, ...at.map((m) => zoomFor(m, o.w / o.h))) * 1e4) / 1e4 }
}

/** The least zoom (about the centre, after the move) that keeps the frame's corners on the picture moved by `m`, for a
 *  frame `aspect` wide to 1 high. */
export function zoomFor([x, y, deg]: [number, number, number], aspect: number): number {
  const w = aspect, h = 1, d = (deg * Math.PI) / 180, c = Math.cos(d), s = Math.sin(d)
  // a corner q of the screen shows the picture's point R(-d)(q / zoom - shift)
  const covered = (z: number) =>
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([i, j]) => {
      const qx = (i * w) / 2 / z - x * w, qy = (j * h) / 2 / z - y * h
      const ux = c * qx + s * qy, uy = -s * qx + c * qy
      return Math.abs(ux) <= w / 2 + 1e-9 && Math.abs(uy) <= h / 2 + 1e-9
    })
  let lo = 1, hi = 2
  if (covered(lo)) return 1
  while (!covered(hi) && hi < 8) hi *= 2
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2
    if (covered(mid)) hi = mid
    else lo = mid
  }
  return hi
}
