// Pictures of a cut, for the working view (workos.js): its frames as small images, pulled from the last round's video
// in the browser (a canvas, so the file has to allow it: the API's /f/ links do), and the few helpers the desk's
// modules share (a timecode, a wait).
//   pullFrames(src, n, w, onChange)  -> { times, pics, dur, aspect, state }  n frames evenly across it, kept by address
//   frameAt(src, t, w)               -> Promise<dataURL | "">  one frame at a time (a test frame, a still it pulled)
//   nearestPic(strip, t)             -> the strip's picture nearest t, or ""

/** a time in a cut, as an editor shows it: 0:32.5 */
export const tc = (t) => { const s = Math.max(0, Number(t) || 0); return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}` }
export const since = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return s < 60 ? `${s} s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` }
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
export const once = (node, ev, ms = 6000) => new Promise((ok, no) => { const t = setTimeout(() => no(new Error("timeout")), ms); node.addEventListener(ev, () => { clearTimeout(t); ok() }, { once: true }); node.addEventListener("error", () => { clearTimeout(t); no(new Error("error")) }, { once: true }) })
const keyOf = (src) => String(src).split("?")[0]
/** how many frames a cut's strip holds: enough that each clip on the timeline shows its own */
export const STRIP_N = 20

const player = (src) => { const v = document.createElement("video"); v.crossOrigin = "anonymous"; v.muted = true; v.preload = "auto"; v.playsInline = true; v.src = src; return v }
const release = (v) => { v.removeAttribute("src"); v.load() }
/** after a seek, the frame is there to draw: WebKit says "seeked" before a player's first frame is decoded, and a
 *  draw then is black (the first frames of every strip were) */
const shown = (v) => (v.readyState >= 2 ? Promise.resolve() : new Promise((ok) => { const t = setTimeout(ok, 1500); v.addEventListener("loadeddata", () => { clearTimeout(t); ok() }, { once: true }) })).then(() => new Promise((ok) => { const t = setTimeout(ok, 160); v.requestVideoFrameCallback ? v.requestVideoFrameCallback(() => { clearTimeout(t); ok() }) : 0 }))

// pulled as soon as a cut is shown, by three players at once (one at a time took 20-30 s for ten: 11-30, the reviewer)
const FRAMES = new Map() // src -> { times, pics, dur, aspect, state: "pulling" | "done" | "failed", subs: Set }
export const stripFor = (src) => (src ? FRAMES.get(keyOf(src)) ?? null : null)
export function pullFrames(src, n, w, onChange) {
  const key = keyOf(src)
  let f = FRAMES.get(key)
  if (f) { f.subs.add(onChange); return f }
  f = { times: [], pics: Array(n).fill(""), dur: 0, aspect: 0, state: "pulling", subs: new Set([onChange]) }
  FRAMES.set(key, f)
  const tell = () => { for (const s of f.subs) s() }
  ;(async () => {
    const first = player(src)
    try {
      await once(first, "loadedmetadata", 15000)
      f.dur = first.duration || 0
      f.aspect = first.videoWidth && first.videoHeight ? first.videoWidth / first.videoHeight : 9 / 16
      f.times = Array.from({ length: n }, (_, i) => ((i + 0.5) / n) * f.dur)
      tell()
      const h = Math.round(w / f.aspect)
      const lane = async (v, idx) => {
        const c = document.createElement("canvas")
        c.width = w; c.height = h
        const g = c.getContext("2d")
        if (v.readyState < 1) await once(v, "loadedmetadata", 15000)
        for (const i of idx) {
          v.currentTime = Math.min(Math.max(0, f.times[i]), Math.max(0, f.dur - 0.05))
          await once(v, "seeked", 12000)
          await shown(v)
          g.drawImage(v, 0, 0, w, h)
          f.pics[i] = c.toDataURL("image/jpeg", 0.72)
          tell()
        }
      }
      const others = [player(src), player(src)]
      const lanes = [0, 1, 2].map((k) => Array.from({ length: n }, (_, i) => i).filter((i) => i % 3 === k))
      await Promise.allSettled([lane(first, lanes[0]), lane(others[0], lanes[1]), lane(others[1], lanes[2])])
      others.forEach(release)
      f.state = f.pics.some(Boolean) ? "done" : "failed"
    } catch { f.state = "failed" } finally { release(first); tell() }
  })()
  return f
}

/** the strip's picture nearest a moment */
export function nearestPic(strip, t) {
  if (!strip?.times?.length) return ""
  let best = -1, d = Infinity
  strip.times.forEach((x, i) => { if (strip.pics[i] && Math.abs(x - t) < d) { d = Math.abs(x - t); best = i } })
  return best < 0 ? "" : strip.pics[best]
}

// one frame at a moment, a player per cut, one seek at a time, kept by address and time
const AT = new Map() // `${src}@${t}` -> Promise<string>
const PLAYERS = new Map() // src -> { v, queue: Promise }
export function frameAt(src, t, w = 160) {
  const k = `${keyOf(src)}@${Number(t).toFixed(2)}`
  if (AT.has(k)) return AT.get(k)
  let p = PLAYERS.get(keyOf(src))
  if (!p) { p = { v: player(src), queue: Promise.resolve() }; PLAYERS.set(keyOf(src), p) }
  const job = p.queue.then(async () => {
    const v = p.v
    try {
      if (v.readyState < 1) await once(v, "loadedmetadata", 15000)
      v.currentTime = Math.min(Math.max(0, t), Math.max(0, (v.duration || t + 1) - 0.05))
      await once(v, "seeked", 12000)
      await shown(v)
      const c = document.createElement("canvas")
      c.width = w; c.height = Math.round(w / ((v.videoWidth / v.videoHeight) || 9 / 16))
      c.getContext("2d").drawImage(v, 0, 0, c.width, c.height)
      return c.toDataURL("image/jpeg", 0.75)
    } catch { return "" }
  })
  p.queue = job.catch(() => "")
  AT.set(k, job)
  return job
}
