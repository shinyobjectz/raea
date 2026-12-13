// The strip's arithmetic, pure: which frame of the filmstrip's sheet each box shows, how the sheet is placed in a box,
// how many loudness values fold into each bar, which scene a moment is in, and how overlapping runs (captions, words)
// settle into one row of blocks.
import { hostSrc } from "@/host"
import type { Thumbs } from "../timeline/Strip"

/** a sheet tile as a background that fills its box, whatever the box's size: every value a percentage of the sheet */
export function tileFill(t: Thumbs, n: number) {
  const cols = Math.max(1, t.cols ?? t.count)
  const rows = Math.max(1, Math.ceil(t.count / cols))
  const [c, r] = [n % cols, Math.floor(n / cols)]
  return {
    // the sheet by the host's address: a bare /host/ path is a file in raea's dev window (src/host.ts)
    backgroundImage: `url(${hostSrc(t.url)})`,
    backgroundSize: `${cols * 100}% ${rows * 100}%`,
    backgroundPosition: `${cols > 1 ? (c / (cols - 1)) * 100 : 0}% ${rows > 1 ? (r / (rows - 1)) * 100 : 0}%`,
  }
}

/** Which of the sheet's frames each of `tiles` boxes across the strip shows: the one nearest the box's middle. */
export function tilesAcross(count: number, tiles: number): number[] {
  return Array.from({ length: Math.max(1, tiles) }, (_, i) => Math.min(count - 1, Math.max(0, Math.floor(((i + 0.5) / Math.max(1, tiles)) * count))))
}

/** `bars` values from many: each the loudest of its share, so a short hit still shows. */
export function barsOf(peaks: number[], bars: number): number[] {
  if (!peaks.length) return []
  return Array.from({ length: bars }, (_, i) => {
    const from = Math.floor((i / bars) * peaks.length)
    const to = Math.max(from + 1, Math.floor(((i + 1) / bars) * peaks.length))
    let m = 0
    for (let k = from; k < to && k < peaks.length; k++) m = Math.max(m, peaks[k])
    return m
  })
}

/** The scene the moment `t` falls in, from the cuts (seconds): its number from 1, and its span. */
export function sceneAt(cuts: number[], t: number, duration: number): { n: number; from: number; to: number } {
  const sorted = cuts.filter((c) => c > 0 && c < duration).sort((a, b) => a - b)
  let n = 0
  while (n < sorted.length && sorted[n] <= t) n++
  return { n: n + 1, from: n ? sorted[n - 1] : 0, to: n < sorted.length ? sorted[n] : duration }
}

/** Every scene as a span: from the cuts, in order. */
export function scenesOf(cuts: number[], duration: number): { n: number; from: number; to: number }[] {
  const sorted = [0, ...cuts.filter((c) => c > 0 && c < duration).sort((a, b) => a - b), duration]
  const out: { n: number; from: number; to: number }[] = []
  for (let i = 0; i + 1 < sorted.length; i++) if (sorted[i + 1] > sorted[i]) out.push({ n: out.length + 1, from: sorted[i], to: sorted[i + 1] })
  return out
}

export interface Run {
  text: string
  start: number
  end: number
}

/** Runs that overlap in time joined into one block (two captions up at once read as one line, " · " between), so a
 *  lane is a single row with nothing drawn over anything else. */
export function joinOverlaps(runs: Run[]): Run[] {
  const out: Run[] = []
  for (const r of [...runs].sort((a, b) => a.start - b.start)) {
    const last = out.at(-1)
    if (last && r.start < last.end - 1e-6) {
      last.end = Math.max(last.end, r.end)
      if (!last.text.split(" · ").includes(r.text)) last.text = `${last.text} · ${r.text}`
    } else out.push({ ...r })
  }
  return out
}
