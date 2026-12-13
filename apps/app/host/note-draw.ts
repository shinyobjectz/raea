// A note's marks drawn onto the frame it was written on, for the agent the note goes to (Shane 11-16: "links or
// references to the timecodes with the note or annotation drawn on screen is available to the agent ... this is
// contextually helpful for the agent"). The marks are drawn as the person saw them over the picture
// (src/detail/blocks/NoteMarks.tsx): a box and a lasso outlined and tinted inside, an arrow with its head, a strike
// dashed, a click as a ring, a pen's line as drawn, and the pin as a dot, each in the colour it was drawn in (the
// picture toolbar's, src/detail/blocks/NoteMarks.tsx MARK_COLORS) or the app's accent, with a dark edge so they read on
// any frame.
// Points are 0-1 of the frame. Pixels in, PNG bytes out: nothing here runs a program.
import { deflateSync } from "node:zlib"

export type Point = [number, number]
export interface Mark {
  kind: "mark" | "box" | "lasso" | "arrow" | "strike" | "pen"
  points: Point[]
  /** #rrggbb; the accent without one */
  color?: string
  /** a box drawn on the sound's spectrogram: not on the picture */
  on?: "sound"
}
export interface Picture {
  w: number
  h: number
  /** bytes a pixel: 1 gray, 2 gray and alpha, 3 RGB, 4 RGBA */
  ch: number
  data: Buffer
}

/** the accent (src/index.css --accent, oklch(0.72 0.14 275)) in sRGB */
export const INK: [number, number, number] = [140, 156, 251]

/** a mark's colour as RGB: its own #rrggbb, else the accent */
export function colorOf(c: string | undefined): [number, number, number] {
  const m = c && /^#([0-9a-f]{6})$/i.exec(c)
  if (!m) return INK
  const n = parseInt(m[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/** The frame as RGB with the marks and the pin drawn on it. */
export function drawMarks(pic: Picture, marks: Mark[], pin?: Point): Picture {
  const { w, h } = pic
  const r = Math.max(2, Math.round(Math.min(w, h) / 180))
  const ink = new Float32Array(w * h), edge = new Float32Array(w * h), tint = new Float32Array(w * h)
  // which colour each pixel's stroke and tint are in: an index into `palette` (0, the accent, for the pin and the rest)
  const palette: [number, number, number][] = [INK]
  const inkCol = new Uint8Array(w * h), tintCol = new Uint8Array(w * h)
  // the mark being drawn's colour: a pixel its stroke or tint covers more than before takes it
  let ci = 0
  const px = ([x, y]: Point): Point => [x * w, y * h]
  const stroke = (a: Point, b: Point) => {
    segment(ink, w, h, a, b, r, inkCol, ci)
    segment(edge, w, h, a, b, r + 1.5)
  }
  const line = (pts: Point[], closed = false) => {
    for (let i = 1; i < pts.length; i++) stroke(pts[i - 1], pts[i])
    if (closed && pts.length > 2) stroke(pts[pts.length - 1], pts[0])
  }
  for (const m of marks) {
    if (m.on === "sound" || !m.points.length) continue
    const pts = m.points.map(px)
    if (m.color) {
      palette.push(colorOf(m.color))
      ci = palette.length - 1
    } else ci = 0
    if (m.kind === "box") {
      const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1])
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
      const box: Point[] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]
      polygon(tint, w, h, box, 0.18, tintCol, ci)
      line(box, true)
    } else if (m.kind === "lasso") {
      polygon(tint, w, h, pts, 0.18, tintCol, ci)
      line(pts, true)
    } else if (m.kind === "arrow" && pts.length >= 2) {
      const [a, b] = [pts[0], pts[pts.length - 1]]
      stroke(a, b)
      const ang = Math.atan2(b[1] - a[1], b[0] - a[0])
      const len = Math.min(Math.max(w, h) * 0.035, Math.hypot(b[0] - a[0], b[1] - a[1]) / 3)
      for (const s of [1, -1]) stroke(b, [b[0] - len * Math.cos(ang + s * 0.5), b[1] - len * Math.sin(ang + s * 0.5)])
    } else if (m.kind === "pen") {
      line(pts)
    } else if (m.kind === "strike") {
      // the gaps are wider than the stroke's round ends and edge, so the dashes stay apart on the frame
      dashed(pts, r * 4, r * 4 + 4, stroke)
    } else if (m.kind === "mark") {
      const R = Math.max(8, Math.min(w, h) * 0.03)
      disc(tint, w, h, pts[0], R, 0.22, tintCol, ci)
      ring(ink, w, h, pts[0], R, r, inkCol, ci)
      ring(edge, w, h, pts[0], R, r + 1.5)
    }
  }
  ci = 0
  if (pin) {
    const p = px(pin)
    disc(edge, w, h, p, r * 2.6 + 1.5, 1)
    disc(ink, w, h, p, r * 2.6, 1, inkCol, 0)
  }
  const out = Buffer.alloc(w * h * 3)
  for (let i = 0; i < w * h; i++) {
    const s = i * pic.ch
    const rgb = pic.ch < 3 ? [pic.data[s], pic.data[s], pic.data[s]] : [pic.data[s], pic.data[s + 1], pic.data[s + 2]]
    for (let k = 0; k < 3; k++) {
      let c = rgb[k]
      c += (palette[tintCol[i]][k] - c) * tint[i]
      c -= c * edge[i] * 0.6
      c += (palette[inkCol[i]][k] - c) * ink[i]
      out[i * 3 + k] = Math.round(c)
    }
  }
  return { w, h, ch: 3, data: out }
}

/** A stroke from a to b, `r` pixels either side, its edge a pixel soft */
function segment(mask: Float32Array, w: number, h: number, a: Point, b: Point, r: number, col?: Uint8Array, ci = 0) {
  const [x0, x1] = [Math.max(0, Math.floor(Math.min(a[0], b[0]) - r - 1)), Math.min(w - 1, Math.ceil(Math.max(a[0], b[0]) + r + 1))]
  const [y0, y1] = [Math.max(0, Math.floor(Math.min(a[1], b[1]) - r - 1)), Math.min(h - 1, Math.ceil(Math.max(a[1], b[1]) + r + 1))]
  const dx = b[0] - a[0], dy = b[1] - a[1], ll = dx * dx + dy * dy
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const cx = x + 0.5, cy = y + 0.5
      const t = ll ? Math.max(0, Math.min(1, ((cx - a[0]) * dx + (cy - a[1]) * dy) / ll)) : 0
      const d = Math.hypot(cx - (a[0] + t * dx), cy - (a[1] + t * dy))
      const cov = Math.max(0, Math.min(1, r + 0.5 - d))
      if (cov > mask[y * w + x]) {
        mask[y * w + x] = cov
        if (col) col[y * w + x] = ci
      }
    }
}

function ring(mask: Float32Array, w: number, h: number, c: Point, R: number, r: number, col?: Uint8Array, ci = 0) {
  for (let y = Math.max(0, Math.floor(c[1] - R - r - 1)); y <= Math.min(h - 1, Math.ceil(c[1] + R + r + 1)); y++)
    for (let x = Math.max(0, Math.floor(c[0] - R - r - 1)); x <= Math.min(w - 1, Math.ceil(c[0] + R + r + 1)); x++) {
      const cov = Math.max(0, Math.min(1, r + 0.5 - Math.abs(Math.hypot(x + 0.5 - c[0], y + 0.5 - c[1]) - R)))
      if (cov > mask[y * w + x]) {
        mask[y * w + x] = cov
        if (col) col[y * w + x] = ci
      }
    }
}

function disc(mask: Float32Array, w: number, h: number, c: Point, R: number, alpha: number, col?: Uint8Array, ci = 0) {
  for (let y = Math.max(0, Math.floor(c[1] - R - 1)); y <= Math.min(h - 1, Math.ceil(c[1] + R + 1)); y++)
    for (let x = Math.max(0, Math.floor(c[0] - R - 1)); x <= Math.min(w - 1, Math.ceil(c[0] + R + 1)); x++) {
      const cov = alpha * Math.max(0, Math.min(1, R + 0.5 - Math.hypot(x + 0.5 - c[0], y + 0.5 - c[1])))
      if (cov > mask[y * w + x]) {
        mask[y * w + x] = cov
        if (col) col[y * w + x] = ci
      }
    }
}

/** inside the outline (even-odd), at `alpha` */
function polygon(mask: Float32Array, w: number, h: number, pts: Point[], alpha: number, col?: Uint8Array, ci = 0) {
  if (pts.length < 3) return
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1])
  for (let y = Math.max(0, Math.floor(Math.min(...ys))); y <= Math.min(h - 1, Math.ceil(Math.max(...ys))); y++)
    for (let x = Math.max(0, Math.floor(Math.min(...xs))); x <= Math.min(w - 1, Math.ceil(Math.max(...xs))); x++) {
      const cx = x + 0.5, cy = y + 0.5
      let inside = false
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [xi, yi] = pts[i], [xj, yj] = pts[j]
        if (yi > cy !== yj > cy && cx < ((xj - xi) * (cy - yi)) / (yj - yi) + xi) inside = !inside
      }
      if (inside && alpha > mask[y * w + x]) {
        mask[y * w + x] = alpha
        if (col) col[y * w + x] = ci
      }
    }
}

/** the polyline as dashes of `on` pixels with `off` between, along its length: walked a pixel at a time by count, so
 *  no sum of lengths can stall on a step below its rounding */
function dashed(pts: Point[], on: number, off: number, stroke: (a: Point, b: Point) => void) {
  const lens = pts.slice(1).map((b, i) => Math.hypot(b[0] - pts[i][0], b[1] - pts[i][1]))
  const total = lens.reduce((n, l) => n + l, 0)
  const at = (d: number): Point => {
    for (let i = 0; i < lens.length; i++) {
      if (d <= lens[i] || i === lens.length - 1) {
        const t = lens[i] ? Math.min(1, d / lens[i]) : 0
        return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t]
      }
      d -= lens[i]
    }
    return pts[0]
  }
  const n = Math.ceil(total)
  for (let k = 0; k < n; k++) if (k % (on + off) < on) stroke(at(k), at(Math.min(total, k + 1)))
}

const CRC = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()
function crc32(b: Buffer): number {
  let c = 0xffffffff
  for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** An 8-bit RGB (or gray, RGBA) PNG of the pixels, each row Sub-filtered */
export function encodePng(pic: Picture): Buffer {
  const { w, h, ch, data } = pic
  const type = ({ 1: 0, 2: 4, 3: 2, 4: 6 } as Record<number, number>)[ch]
  const stride = w * ch
  const raw = Buffer.alloc((stride + 1) * h)
  for (let y = 0; y < h; y++) {
    raw[y * (stride + 1)] = 1
    for (let x = 0; x < stride; x++) raw[y * (stride + 1) + 1 + x] = (data[y * stride + x] - (x >= ch ? data[y * stride + x - ch] : 0)) & 255
  }
  const chunk = (kind: string, body: Buffer) => {
    const head = Buffer.alloc(8)
    head.writeUInt32BE(body.length, 0)
    head.write(kind, 4, "latin1")
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])), 0)
    return Buffer.concat([head, body, crc])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8
  ihdr[9] = type
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 6 })), chunk("IEND", Buffer.alloc(0))])
}
