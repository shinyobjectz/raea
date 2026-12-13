// Where a video's detail is: a few frames sampled into a small canvas, each cell's edge energy (text, faces and
// product shots are dense with edges; skies and walls aren't), the busiest moment of each cell kept. guidelines.ts asks it
// whether that detail sits under a network's buttons (the safe zone) or outside the part a crop keeps. It's a reading
// of pixels, not of meaning: the page says "may be covered" and shows the zone so a person can look.

export interface Busy {
  cols: number
  rows: number
  /** per cell, 0..1: how busy it is at its busiest, against the frame's own spread */
  cells: Float32Array
}

const COLS = 18
const ROWS = 32
const FRAMES = 8

function seek(v: HTMLVideoElement, t: number) {
  return new Promise<void>((ok, no) => {
    const done = () => (v.removeEventListener("seeked", done), ok())
    v.addEventListener("seeked", done)
    v.addEventListener("error", () => no(new Error("video")), { once: true })
    v.currentTime = t
  })
}

/** Each cell's edge energy in one frame: the sum of luma differences to the right and below. */
function energy(px: Uint8ClampedArray, w: number, h: number) {
  const out = new Float32Array(COLS * ROWS)
  const luma = (i: number) => px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114
  for (let y = 0; y < h - 1; y++)
    for (let x = 0; x < w - 1; x++) {
      const i = (y * w + x) * 4
      const l = luma(i)
      const e = Math.abs(l - luma(i + 4)) + Math.abs(l - luma(i + w * 4))
      out[Math.min(ROWS - 1, Math.floor((y / h) * ROWS)) * COLS + Math.min(COLS - 1, Math.floor((x / w) * COLS))] += e
    }
  return out
}

/** Read the video; null when its pixels can't be read here (another origin, no canvas, no decoder). */
export async function readBusy(url: string): Promise<Busy | null> {
  if (typeof document === "undefined") return null
  const v = document.createElement("video")
  v.muted = true
  v.preload = "auto"
  v.crossOrigin = "anonymous"
  v.src = url
  try {
    await new Promise<void>((ok, no) => {
      v.addEventListener("loadeddata", () => ok(), { once: true })
      v.addEventListener("error", () => no(new Error("video")), { once: true })
      setTimeout(() => no(new Error("timeout")), 15_000)
    })
    const w = 90
    const h = Math.max(1, Math.round((w * v.videoHeight) / Math.max(1, v.videoWidth)))
    const canvas = document.createElement("canvas")
    canvas.width = w
    canvas.height = h
    const g = canvas.getContext("2d", { willReadFrequently: true })
    if (!g || !g.getImageData) return null
    const peak = new Float32Array(COLS * ROWS)
    const dur = Number.isFinite(v.duration) ? v.duration : 0
    for (let k = 0; k < FRAMES; k++) {
      await seek(v, dur ? (dur * (k + 0.5)) / FRAMES : 0)
      g.drawImage(v, 0, 0, w, h)
      const e = energy(g.getImageData(0, 0, w, h).data, w, h)
      // against this frame's own spread: a cell twice the median is busy whatever the footage's grain
      const sorted = [...e].sort((a, b) => a - b)
      const median = sorted[sorted.length >> 1] || 1
      const top = sorted[Math.floor(sorted.length * 0.98)] || 1
      for (let i = 0; i < e.length; i++) peak[i] = Math.max(peak[i], Math.min(1, Math.max(0, (e[i] - median) / Math.max(1, top - median))))
      if (!dur) break
    }
    return { cols: COLS, rows: ROWS, cells: peak }
  } catch {
    return null
  } finally {
    v.removeAttribute("src")
    v.load()
  }
}

/** The share of a region's cells that are busy (over `level`), region as fractions of the frame. */
export function busyIn(b: Busy, r: { x0: number; y0: number; x1: number; y1: number }, level = 0.45) {
  let n = 0
  let hot = 0
  for (let y = 0; y < b.rows; y++)
    for (let x = 0; x < b.cols; x++) {
      const cx = (x + 0.5) / b.cols
      const cy = (y + 0.5) / b.rows
      if (cx < r.x0 || cx > r.x1 || cy < r.y0 || cy > r.y1) continue
      n++
      if (b.cells[y * b.cols + x] > level) hot++
    }
  return n ? hot / n : 0
}
