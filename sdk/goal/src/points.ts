// `raea check TAKE IN-OUT ...` and `raea check TAKE ... -o NAME.points.json` (run.ts hands them here): where a clip of a
// take may start and end, judged by the render check's own rule for a cut's edit points (packs/sound.ts editPoints),
// before anything is rendered.
import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import * as media from "./media.ts"
import { editPoints } from "./packs/sound.ts"
import { keptGaps, snapped } from "./snap.ts"

/** a command's flag's value, and its words that are neither a flag nor a flag's value (`valued`: the flags with one) */
export function flag(a: string[], name: string): string | undefined {
  const i = a.indexOf(name)
  return i >= 0 ? a[i + 1] : undefined
}
export const positional = (a: string[], valued: string[]) => a.filter((x, i) => !x.startsWith("-") && !valued.includes(a[i - 1] ?? ""))

/** a clip's span in its take's own seconds, like 85.01-91.40 */
export const SPAN = /^\d+(\.\d+)?-\d+(\.\d+)?$/

/** `raea check TAKE IN-OUT [IN-OUT...]
raea check TAKE [TAKE...] -o NAME.points.json`: whether a clip of TAKE from IN to OUT (seconds in TAKE) starts and
 *  ends between words, judged as the render check's sound pack judges a cut's clips, before anything is rendered. 12-07:
 *  round 46's client D agent moved four cut words to new cut words over three render passes of about 4 minutes each,
 *  learning whether each new point was clean only from the next render. Exit 1 when a point cuts a word. */
export async function pointsMain(a: string[]): Promise<number> {
  const take = a.find((x) => !x.startsWith("-") && !SPAN.test(x))
  const spans = a.filter((x) => SPAN.test(x)).map((x) => x.split("-").map(Number)).filter(([i, o]) => o > i)
  if (!take || !existsSync(take) || !spans.length) {
    console.error("raea check TAKE IN-OUT [IN-OUT...]: seconds in TAKE, like raea check footage/Interview2.mp4 85.01-91.40")
    return 2
  }
  const abs = path.resolve(take)
  let words: media.Word[]
  try {
    words = await media.words(abs, true)
  } catch (e) {
    console.error(`raea check ${path.basename(take)}: ${(e as Error).message}`)
    return 2
  }
  const FPS = 1000
  let bad = 0
  let gaps: Awaited<ReturnType<typeof takeGaps>> | undefined
  for (const [tin, tout] of spans) {
    const found = editPoints({ src: abs, from: 0, to: Math.round((tout - tin) * FPS), at: tin }, FPS, words, media.levels(abs, tin - 0.5, tout + 0.5))
    const errors = found.filter((x) => x.level === "error")
    bad += errors.length
    console.log(`${errors.length ? "CUTS A WORD" : "CLEAN"}  ${path.basename(take)} ${tin.toFixed(2)}-${tout.toFixed(2)} s`)
    for (const x of found) console.log(`  ${x.level === "error" ? "ERROR" : "WARN "} ${x.says.replace(/^the (start|end) of the clip at [0-9.]+ s \(/, "the $1 (").replace(/^the (start|end) \(([^)]*)\)/, "the $1 at $2")}`)
    const u = errors.length ? snapped(tin, tout, { start: errors.some((x) => x.at === 0), end: errors.some((x) => x.at !== 0) }, (gaps ??= await keptGaps(abs, takeGaps))) : null
    if (u) console.log(`  USE   ${path.basename(take)} ${u[0].toFixed(2)}-${u[1].toFixed(2)} s: both edges where no word is cut; put it in place of ${tin.toFixed(2)}-${tout.toFixed(2)}`)
  }
  return bad ? 1 : 0
}

/** `raea check TAKE [TAKE...] -o NAME.points.json`: where in each take a clip may start and where it may end, as
 *  {"TAKE": {"in": [[a, b], ...], "out": [[a, b], ...]}} in the take's seconds (TAKE its name without the extension):
 *  every point the render check's own rule (editPoints, on the take's words and its level) passes, in 20 ms steps near a
 *  word and 100 ms in a long quiet, kept where two or more run together (12-07, round 54: typed points cut six words
 *  that only a render of about 4 minutes found). raea check TAKE IN-OUT's USE span is made from them (snap.ts) */
export async function gapsMain(a: string[]): Promise<number> {
  const o = flag(a, "-o")!
  const takes = positional(a, ["-o"]).filter((x) => VIDEO.test(x))
  if (!takes.length) {
    console.error("raea check TAKE [TAKE...] -o NAME.points.json: where each take's clips may start and end")
    return 2
  }
  const out: Record<string, { in: number[][]; out: number[][] }> = {}
  let bad = 0
  for (const take of takes) {
    const abs = path.resolve(take)
    const name = path.basename(take).replace(/\.[^.]+$/, "")
    try {
      out[name] = await takeGaps(abs)
      console.log(`${path.basename(take)}: ${out[name].in.length} places to start, ${out[name].out.length} to end`)
    } catch (e) {
      bad++
      console.error(`raea check ${path.basename(take)}: ${(e as Error).message}`)
    }
  }
  mkdirSync(path.dirname(path.resolve(o)), { recursive: true })
  writeFileSync(o, JSON.stringify(out))
  return bad ? 1 : 0
}

const VIDEO = /\.(mp4|mov|m4v|webm|mkv|wav|mp3|m4a)$/i

/** one take's places to start and end a clip (gapsMain): each point no word holds, judged as the render check
 *  judges a clip's in (the 3 s after it) and its out (the 3 s before it), with the level read around it as it reads it */
export async function takeGaps(abs: string, step = 0.02): Promise<{ in: number[][]; out: number[][] }> {
  const words = [...(await media.words(abs, true))].sort((p, q) => p.start - q.start)
  const L = media.levels(abs)
  const dur = L.start + L.db.length / 100
  const W = 3
  const FPS = 1000
  const slice = (x: number, y: number): media.Levels => {
    const i = Math.max(0, Math.round((x - L.start) * 100))
    const j = Math.min(L.db.length, Math.round((y - L.start) * 100))
    return { start: L.start + i / 100, db: L.db.slice(i, j) }
  }
  const near = (x: number, y: number) => words.filter((w) => w.end >= x && w.start <= y)
  const ins: number[][] = []
  const outs: number[][] = []
  // close to a word every `step`; in a long quiet, where nothing changes, every 100 ms
  const edges = words.flatMap((w) => [w.start, w.end])
  let e = 0
  for (let t = 0, dt = step; t <= dur + 1e-9; t = Math.round((t + dt) * 100) / 100) {
    while (e + 1 < edges.length && edges[e + 1] <= t) e++
    const d = Math.min(...[edges[e], edges[e + 1]].filter((x) => x !== undefined).map((x) => Math.abs(x - t)), 9)
    const was = dt
    dt = d > 0.6 ? 0.1 : step
    // inside a word (one a transcriber timed past WORD_MAX is read by its sound, as the check does) no point is clean
    if (words.some((w) => w.start + 0.02 < t && w.end - 0.02 > t && w.end - w.start <= 2.5)) continue
    const wi = Math.min(W, dur - t)
    if (wi >= 0.5) {
      const f = editPoints({ src: abs, from: 0, to: Math.round(wi * FPS), at: t }, FPS, near(t - 1, t + wi + 1), slice(t - 0.5, t + wi + 0.5))
      if (!f.some((x) => x.level === "error" && x.at === 0)) ins.push([t, was])
    }
    const wo = Math.min(W, t)
    if (wo >= 0.5) {
      const f = editPoints({ src: abs, from: 0, to: Math.round(wo * FPS), at: t - wo }, FPS, near(t - wo - 1, t + 1), slice(t - wo - 0.5, t + 0.5))
      if (!f.some((x) => x.level === "error" && x.at !== 0)) outs.push([t, was])
    }
  }
  return { in: runs(ins), out: runs(outs) }
}

/** the points that passed, each with the step that reached it, as the runs they make (one step apart), [first, last];
 *  a run of one point is left out */
function runs(ts: number[][]): number[][] {
  const out: number[][] = []
  for (const [t, dt] of ts) {
    const r = out[out.length - 1]
    if (r && t - r[1] <= dt * 1.5) r[1] = t
    else out.push([t, t])
  }
  return out.filter(([x, y]) => y - x >= 0.015)
}
