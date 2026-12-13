// The scene inspector's geometry (raea docs/scene-feed.feature). The stage answers one thing about its camera: where
// points of the scene's space are on the picture (stage.locate). Everything here is built on that alone, so it holds
// from the scene's own camera as from a free one, whatever lens the scene wrote:
//
//   a plane of the scene (a floor under a click, the plane a gizmo's axis lies in) is mapped to the picture by a
//   homography, exact under perspective, found from four of its points placed once per camera move; inverted, it
//   says where on that plane the pointer is. A move along an axis, a turn about one and a footprint drawn on a floor
//   are all a pointer read on a plane.
//
// The free camera is an orbit about a target (engine systems/frame view.rs: yaw about +Y from +Z, pitch up from the
// ground): turning, sliding, moving in and walking are that orbit changed.

export type Vec3 = [number, number, number]
export type Px = [number, number]

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const mul = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s]
export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const len = (a: Vec3) => Math.hypot(a[0], a[1], a[2])
export const unit = (a: Vec3): Vec3 => {
  const l = len(a)
  return l > 1e-9 ? mul(a, 1 / l) : [0, 0, 0]
}
export const dist = (a: Vec3, b: Vec3) => len(sub(a, b))
export const AXES: Vec3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]

// ---- the free camera

export interface Orbit {
  yaw: number
  pitch: number
  distance: number
  target: Vec3
}

/** From the target to the camera. */
export const outward = (o: Orbit): Vec3 => [Math.sin(o.yaw) * Math.cos(o.pitch), Math.sin(o.pitch), Math.cos(o.yaw) * Math.cos(o.pitch)]
export const eye = (o: Orbit): Vec3 => add(o.target, mul(outward(o), o.distance))

/** The camera's right, up and forward (into the picture). */
export function basis(o: Orbit): { right: Vec3; up: Vec3; forward: Vec3 } {
  const forward = mul(outward(o), -1)
  // the view never looks straight down its up (pitch is held short of the poles)
  const right = unit(cross(forward, [0, 1, 0]))
  return { right, up: cross(right, forward), forward }
}

const PITCH = 1.5

/** A drag's turn about the target: the picture's width is half a turn, its height a quarter. */
export function turned(o: Orbit, dx: number, dy: number, w: number, h: number): Orbit {
  return { ...o, yaw: o.yaw - (dx * Math.PI) / Math.max(1, w), pitch: Math.max(-PITCH, Math.min(PITCH, o.pitch + (dy * Math.PI) / 2 / Math.max(1, h))) }
}

/** A drag's slide: the camera and its target moved together across the view, so what is under the pointer stays
 *  under it at the target's depth. `metresPerPx`: how much of the scene a pixel covers there. */
export function slid(o: Orbit, dx: number, dy: number, metresPerPx: number): Orbit {
  const { right, up } = basis(o)
  return { ...o, target: add(o.target, add(mul(right, -dx * metresPerPx), mul(up, dy * metresPerPx))) }
}

/** A wheel's move in or out: a notch is about a tenth of the way, never through the target, never past `far`. */
export function dollied(o: Orbit, deltaY: number, far = 1000): Orbit {
  return { ...o, distance: Math.min(far, Math.max(0.05, o.distance * Math.exp(Math.max(-1, Math.min(1, deltaY / 500))))) }
}

/** A step through the scene: `ahead` and `aside` along the ground the way the camera faces, `rise` straight up, in
 *  metres. The camera and what it looks at move together. */
export function walked(o: Orbit, ahead: number, aside: number, rise: number): Orbit {
  const flat: Vec3 = unit([-Math.sin(o.yaw), 0, -Math.cos(o.yaw)])
  const side = unit(cross(flat, [0, 1, 0]))
  return { ...o, target: add(o.target, add(add(mul(flat, ahead), mul(side, aside)), [0, rise, 0])) }
}

/** The view turned onto a point, close enough that a thing of `radius` fills most of the picture. */
export function framed(o: Orbit, point: Vec3, radius: number): Orbit {
  return { ...o, target: point, distance: Math.max(0.05, (radius / Math.sin(0.3)) * 1.1) }
}

/** How much of the scene a pixel covers at the orbit's target, for a picture `h` px high with a lens of `fov`
 *  radians (the stage's default lens when the scene's isn't known: it only scales a slide). */
export const metresPerPx = (o: Orbit, h: number, fov = 0.7854) => (2 * o.distance * Math.tan(fov / 2)) / Math.max(1, h)

/** A view part of the way from one to another, the short way round in yaw. */
export function between(a: Orbit, b: Orbit, t: number): Orbit {
  if (t >= 1) return b
  const k = t * t * (3 - 2 * t)
  let dy = (b.yaw - a.yaw) % (2 * Math.PI)
  if (dy > Math.PI) dy -= 2 * Math.PI
  if (dy < -Math.PI) dy += 2 * Math.PI
  const mix = (x: number, y: number) => x + (y - x) * k
  return { yaw: a.yaw + dy * k, pitch: mix(a.pitch, b.pitch), distance: mix(a.distance, b.distance), target: [mix(a.target[0], b.target[0]), mix(a.target[1], b.target[1]), mix(a.target[2], b.target[2])] }
}

// ---- a plane of the scene on the picture

/** A plane of the scene: a point on it and two directions across it (not along each other), `u` and `v` each one
 *  unit of its own coordinates long. */
export interface Plane {
  origin: Vec3
  u: Vec3
  v: Vec3
}

export const onPlane = (p: Plane, a: number, b: number): Vec3 => add(p.origin, add(mul(p.u, a), mul(p.v, b)))
/** The four points that place a plane on the picture: its origin, one unit along each direction, and both. */
export const corners = (p: Plane): Vec3[] => [p.origin, onPlane(p, 1, 0), onPlane(p, 0, 1), onPlane(p, 1, 1)]

/** Gaussian elimination with partial pivoting; null when the system has no single answer. */
function solve(m: number[][], y: number[]): number[] | null {
  const n = y.length
  const a = m.map((row, i) => [...row, y[i]])
  for (let c = 0; c < n; c++) {
    let p = c
    for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r
    if (Math.abs(a[p][c]) < 1e-12) return null
    ;[a[c], a[p]] = [a[p], a[c]]
    for (let r = 0; r < n; r++) {
      if (r === c) continue
      const f = a[r][c] / a[c][c]
      if (f) for (let k = c; k <= n; k++) a[r][k] -= f * a[c][k]
    }
  }
  return a.map((row, i) => row[n] / row[i])
}

/** The map between a plane's own coordinates and the picture, from where its four corners (`corners`) are drawn. */
export interface PlaneMap {
  plane: Plane
  /** plane coordinates to px */
  toPx: (a: number, b: number) => Px
  /** px to plane coordinates */
  toPlane: (x: number, y: number) => [number, number]
  /** px to the point of the scene on the plane there */
  toWorld: (x: number, y: number) => Vec3
}

/** The homography h with h(0,0), h(1,0), h(0,1), h(1,1) = `at`; null when a corner isn't on the picture (behind the
 *  camera) or the plane is seen edge-on. */
export function planeMap(plane: Plane, at: (Px | null)[]): PlaneMap | null {
  if (at.length < 4 || at.some((p) => !p)) return null
  const pts = at as Px[]
  const src: [number, number][] = [[0, 0], [1, 0], [0, 1], [1, 1]]
  const m: number[][] = []
  const y: number[] = []
  src.forEach(([a, b], i) => {
    const [x, yy] = pts[i]
    m.push([a, b, 1, 0, 0, 0, -a * x, -b * x])
    y.push(x)
    m.push([0, 0, 0, a, b, 1, -a * yy, -b * yy])
    y.push(yy)
  })
  const h = solve(m, y)
  if (!h) return null
  const H = [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1]
  // its inverse, by the adjugate
  const [a, b, c, d, e, f, g, i2, j] = H
  const inv = [e * j - f * i2, c * i2 - b * j, b * f - c * e, f * g - d * j, a * j - c * g, c * d - a * f, d * i2 - e * g, b * g - a * i2, a * e - b * d]
  const det = a * inv[0] + b * inv[3] + c * inv[6]
  // seen edge-on, a pixel says nothing of where on the plane it is
  const area = Math.abs((pts[1][0] - pts[0][0]) * (pts[2][1] - pts[0][1]) - (pts[1][1] - pts[0][1]) * (pts[2][0] - pts[0][0]))
  if (Math.abs(det) < 1e-12 || area < 4) return null
  const through = (M: number[], x: number, yy: number): [number, number] => {
    const w = M[6] * x + M[7] * yy + M[8]
    return [(M[0] * x + M[1] * yy + M[2]) / w, (M[3] * x + M[4] * yy + M[5]) / w]
  }
  const toPlane = (x: number, yy: number) => through(inv, x, yy)
  return { plane, toPx: (pa, pb) => through(H, pa, pb), toPlane, toWorld: (x, yy) => onPlane(plane, ...toPlane(x, yy)) }
}

/** How well a plane is seen: the area its unit square covers on the picture, px². */
export const seen = (m: PlaneMap) => {
  const [o, u, v] = [m.toPx(0, 0), m.toPx(1, 0), m.toPx(0, 1)]
  return Math.abs((u[0] - o[0]) * (v[1] - o[1]) - (u[1] - o[1]) * (v[0] - o[0]))
}

// ---- rotations, as raea's scenes write them (XYZ Euler, radians: X, then Y, then Z)

export type Quat = [number, number, number, number]
const qmul = (a: Quat, b: Quat): Quat => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]]
const about = (i: number, a: number): Quat => {
  const q: Quat = [0, 0, 0, Math.cos(a / 2)]
  q[i] = Math.sin(a / 2)
  return q
}
export const quatOf = ([x, y, z]: Vec3): Quat => qmul(qmul(about(0, x), about(1, y)), about(2, z))
export function eulerOf([x, y, z, w]: Quat): Vec3 {
  const m02 = 2 * (x * z + w * y)
  const ey = Math.asin(Math.max(-1, Math.min(1, m02)))
  if (Math.abs(m02) < 0.999999) return [Math.atan2(-2 * (y * z - w * x), 1 - 2 * (x * x + y * y)), ey, Math.atan2(-2 * (x * y - w * z), 1 - 2 * (y * y + z * z))]
  return [Math.atan2(2 * (x * y + w * z), 1 - 2 * (x * x + z * z)), ey, 0]
}
/** A rotation turned further by `angle` about a world axis (0 x, 1 y, 2 z). */
export const turnedAbout = (euler: Vec3, axis: number, angle: number): Vec3 => eulerOf(qmul(about(axis, angle), quatOf(euler)))

export const qmulOf = qmul
export const conj = ([x, y, z, w]: Quat): Quat => [-x, -y, -z, w]
/** The quaternion of a turn by `angle` about a world axis (0 x, 1 y, 2 z). */
export const aboutAxis = (axis: number, angle: number): Quat => about(axis, angle)
/** A vector turned by a quaternion. */
export function rotated(q: Quat, v: Vec3): Vec3 {
  const r = qmul(qmul(q, [v[0], v[1], v[2], 0]), conj(q))
  return [r[0], r[1], r[2]]
}

/** A parent's matrix in the world (16 numbers, column by column) as its inverse on directions: a step in the world
 *  as the same step in the parent's space, where a part's own position is counted. Null (no parent, or one squashed
 *  flat): the world's own. */
export function toLocal(parent: number[] | null | undefined, v: Vec3): Vec3 {
  if (!parent || parent.length < 12) return v
  const [a, b, c, d, e, f, g, h, i] = [parent[0], parent[4], parent[8], parent[1], parent[5], parent[9], parent[2], parent[6], parent[10]]
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g)
  if (Math.abs(det) < 1e-12) return v
  const inv = [e * i - f * h, c * h - b * i, b * f - c * e, f * g - d * i, a * i - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d].map((x) => x / det)
  return [inv[0] * v[0] + inv[1] * v[1] + inv[2] * v[2], inv[3] * v[0] + inv[4] * v[1] + inv[5] * v[2], inv[6] * v[0] + inv[7] * v[1] + inv[8] * v[2]]
}

/** A part's turn in its parent's space after it is turned by `angle` about a world axis: `world` and `local` are
 *  its rotation in the world and in its parent now (quaternions). */
export function turnedInParent(world: Quat, local: Quat, axis: number, angle: number): Quat {
  // the parent's turn in the world is what takes the local one to the world one
  const parent = qmul(world, conj(local))
  return qmul(conj(parent), qmul(about(axis, angle), world))
}

// ---- a path through points

/** A smooth line through the points (Catmull-Rom), `steps` pieces between each pair. */
export function through<T extends number[]>(points: T[], steps = 12): T[] {
  if (points.length < 3) return points
  const out: T[] = []
  const at = (i: number) => points[Math.max(0, Math.min(points.length - 1, i))]
  for (let i = 0; i < points.length - 1; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)]
    for (let s = 0; s < steps; s++) {
      const t = s / steps
      out.push(p1.map((_, k) => 0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t * t + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t * t * t)) as T)
    }
  }
  out.push(points[points.length - 1])
  return out
}

/** Keys by frame on up to three axes as points in frame order: an axis with no key at a frame takes its value there
 *  between its own keys (held before its first and after its last), an axis with no keys at all takes `rest`. */
export function keyPoints(tracks: Partial<Record<"x" | "y" | "z", [number, number][]>>, rest: Vec3): { frame: number; point: Vec3 }[] {
  const frames = [...new Set(Object.values(tracks).flatMap((k) => (k ?? []).map(([f]) => f)))].sort((a, b) => a - b)
  const at = (keys: [number, number][] | undefined, f: number, d: number) => {
    if (!keys?.length) return d
    if (f <= keys[0][0]) return keys[0][1]
    const last = keys[keys.length - 1]
    if (f >= last[0]) return last[1]
    const i = keys.findIndex(([kf]) => kf > f)
    const [a, b] = [keys[i - 1], keys[i]]
    return a[1] + ((b[1] - a[1]) * (f - a[0])) / (b[0] - a[0])
  }
  return frames.map((frame) => ({ frame, point: [at(tracks.x, frame, rest[0]), at(tracks.y, frame, rest[1]), at(tracks.z, frame, rest[2])] }))
}

const POW: Record<string, number> = { quad: 2, cubic: 3, quart: 4, quint: 5 }

/** A curve's name as a function of 0..1, for the curves a path's shape depends on (raea/animation's names): linear,
 *  and in, out and in-out of quad, cubic, quart, quint, sine, expo and circ. One this doesn't draw (a bezier, a
 *  spring, back, elastic, bounce) is drawn straight between its keys. */
export function curveOf(name: string): (t: number) => number {
  const m = /^(in-out|in|out)-(quad|cubic|quart|quint|sine|expo|circ)$/.exec(name.trim())
  if (!m) return (t) => t
  const base = (t: number): number => {
    switch (m[2]) {
      case "sine":
        return 1 - Math.cos((t * Math.PI) / 2)
      case "expo":
        return t === 0 ? 0 : 2 ** (10 * t - 10)
      case "circ":
        return 1 - Math.sqrt(1 - t * t)
      default:
        return t ** POW[m[2]]
    }
  }
  if (m[1] === "in") return base
  if (m[1] === "out") return (t) => 1 - base(1 - t)
  return (t) => (t < 0.5 ? base(2 * t) / 2 : 1 - base(2 - 2 * t) / 2)
}

/** Where keyed tracks put a part from its first key to its last, a point a step (about `n` in all): each axis between
 *  its own keys on its own curve, held outside them, `rest` where no track moves it. The path as it is travelled. */
export function travelled(tracks: Partial<Record<"x" | "y" | "z", { keys: [number, number][]; ease: string }>>, rest: Vec3, n = 64): Vec3[] {
  const frames = Object.values(tracks).flatMap((t) => (t?.keys ?? []).map(([f]) => f))
  if (!frames.length) return []
  const [from, to] = [Math.min(...frames), Math.max(...frames)]
  if (to === from) return []
  const at = (t: { keys: [number, number][]; ease: string } | undefined, f: number, d: number) => {
    const keys = t?.keys
    if (!keys?.length) return d
    if (f <= keys[0][0]) return keys[0][1]
    const last = keys[keys.length - 1]
    if (f >= last[0]) return last[1]
    const i = keys.findIndex(([kf]) => kf > f)
    const [a, b] = [keys[i - 1], keys[i]]
    return a[1] + (b[1] - a[1]) * curveOf(t!.ease)((f - a[0]) / (b[0] - a[0]))
  }
  return Array.from({ length: n + 1 }, (_, i) => {
    const f = from + ((to - from) * i) / n
    return [at(tracks.x, f, rest[0]), at(tracks.y, f, rest[1]), at(tracks.z, f, rest[2])] as Vec3
  })
}

/** A number as a person reads a length: millimetres under a centimetre, centimetres under a metre, else metres. */
export function length(m: number): string {
  const a = Math.abs(m)
  if (a < 0.0005) return "0"
  if (a < 0.01) return `${(m * 1000).toFixed(1)} mm`
  if (a < 1) return `${(m * 100).toFixed(1)} cm`
  return `${m.toFixed(2)} m`
}
