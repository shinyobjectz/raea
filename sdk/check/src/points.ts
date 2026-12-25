// `raea check TAKE IN-OUT ...` and `raea check TAKE ... -o NAME.points.json` (run.ts hands them here): where a clip of a
// take may start and end, checked by the render check's own rule for a cut's edit points (sound.ts editPoints),
// before anything is rendered.
import { airGaps, audibleGap } from "../../video/src/airgaps.ts"
import type { Places as Gaps } from "../../video/src/take.tsx"
import { pct, settled } from "../../video/src/heard.ts"
import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import * as media from "./media.ts"
import { slice } from "./packs/clean.ts"
import { editPoints, WORD_MAX } from "./sound.ts"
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
 *  ends between words, checked as the render check's sound pack checks a cut's clips, before anything is rendered. 12-07:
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
    words = await media.takeWords(abs)
  } catch (e) {
    console.error(`raea check ${path.basename(take)}: ${(e as Error).message}`)
    return 2
  }
  let bad = 0
  let gaps: Gaps | undefined
  for (const [tin, tout] of spans) {
    const { found, cuts, unverified } = clipCheck(abs, tin, tout, words, media.levels(abs, tin - 0.5, tout + 0.5))
    bad += found.filter((x) => x.level === "error").length
    console.log(`${unverified ? "UNVERIFIED" : cuts ? "CUTS A WORD" : "CLEAN"}  ${path.basename(take)} ${tin.toFixed(2)}-${tout.toFixed(2)} s`)
    for (const x of found) console.log(`  ${x.level === "error" ? "ERROR" : "WARN "} ${x.says.replace(/^the (start|end) of the clip at [0-9.]+ s \(/, "the $1 (").replace(/^the (start|end) \(([^)]*)\)/, "the $1 at $2")}`)
    const u = cuts ? snapped(tin, tout, cuts, (gaps ??= await keptGaps(abs, takeGaps)), words) : null
    if (u && !clipCheck(abs, u[0], u[1], words, media.levels(abs, u[0] - 0.5, u[1] + 0.5)).found.some(x => x.level === "error"))
      console.log(`  USE   ${path.basename(take)} ${u[0].toFixed(3)}-${u[1].toFixed(3)} s: both edges where no word is cut; put it in place of ${tin.toFixed(2)}-${tout.toFixed(2)}`)
  }
  return bad ? 1 : 0
}

const FPS = 1000

/** a clip of a take from `tin` to `tout` (its seconds) as `raea check TAKE IN-OUT` checks it: what the render check's
 *  rule finds, and which of its edges cut a word (null: none) */
export function clipCheck(src: string, tin: number, tout: number, words: media.Word[], l: media.Levels) {
  const found = editPoints({ src, from: 0, to: Math.round((tout - tin) * FPS), at: tin }, FPS, words, l)
  const errors = found.filter(x => x.level === "error" && x.at !== null)
  const unverified = found.some(x => x.level === "error" && x.kind === "manifest")
  return { found, unverified, cuts: errors.length ? { start: errors.some((x) => x.at === 0), end: errors.some((x) => x.at !== 0) } : null }
}

/** Clips of a take ([from, to], its seconds) each held to `clipCheck`: "clean" as given; "moved" to the span `raea check
 *  TAKE IN-OUT` would say to use; "cut" when that has none, or its span fails too. `raea cut` writes what this gives,
 *  so `raea check` passes its clips (12-13: it called 4 of 5 cut words on each of two street takes in raea cloud). */
export function checked(clips: { from: number; to: number }[], src: string, words: media.Word[], l: media.Levels): [number, number, "clean" | "moved" | "cut" | "unverified"][] {
  let gaps: Gaps | undefined
  const check = (a: number, b: number) => clipCheck(src, a, b, words, slice(l, a - 0.5, b + 0.5))
  return clips.map((p) => {
    const { cuts:bad, unverified } = check(p.from, p.to)
    if (unverified) return [p.from, p.to, "unverified"]
    const use = bad && snapped(p.from, p.to, bad, (gaps ??= gapsOf(src, words, l)), words)
    if (!use) return [p.from, p.to, bad ? "cut" : "clean"]
    const revised = check(use[0], use[1])
    if (revised.unverified || revised.cuts) return [p.from, p.to, "cut"]
    return [use[0], use[1], "moved"]
  })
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

/** one take's places to start and end a clip (gapsMain): each point no word holds, checked as the render check
 *  checks a clip's in (the 3 s after it) and its out (the 3 s before it), with the level read around it as it reads it */
export const takeGaps = async (abs: string): Promise<Gaps> => gapsOf(abs, await media.words(abs, true), media.levels(abs))
/** takeGaps on the take's words and its level, read already */
export function gapsOf(abs: string, given: media.Word[], L: media.Levels, step = 0.02): Gaps {
  const timed = settled(given, () => L)
  const adjusted = timed.flatMap((w, i) => {
    const raw = given[i]
    return raw.start === w.start && raw.end === w.end ? [] : [[i, raw.start, raw.end, w.start, w.end]]
  })
  const words = timed.sort((p, q) => p.start - q.start)
  const dur = L.start + L.db.length / 100
  const W = 3
  const near = (x: number, y: number) => words.filter((w) => w.end >= x && w.start <= y)
  // A safe pair of endpoints may still straddle speech that wasn't transcribed.
  const speech = pct(words.flatMap(w => L.db.slice(Math.max(0,Math.floor((w.start-L.start)*100)),Math.ceil((w.end-L.start)*100))),0.8)
  const keep = airGaps(words).flatMap(g => {
    const band = audibleGap(L.db,speech,g.from,g.to,L.start)
    return band ? [band] : []
  })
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
    if (words.some((w) => w.start + 0.02 < t && w.end - 0.02 > t && w.end - w.start <= WORD_MAX)) continue
    if (keep.some(([a,b])=>t>a && t<b)) continue
    const wi = Math.min(W, dur - t)
    if (wi >= 0.5) {
      const f = editPoints({ src: abs, from: 0, to: Math.round(wi * FPS), at: t }, FPS, near(t - 1, t + wi + 1), slice(L, t - 0.5, t + wi + 0.5))
      if (!f.some((x) => x.level === "error" && x.at === 0)) ins.push([t, was])
    }
    const wo = Math.min(W, t)
    if (wo >= 0.5) {
      const f = editPoints({ src: abs, from: 0, to: Math.round(wo * FPS), at: t - wo }, FPS, near(t - wo - 1, t + 1), slice(L, t - wo - 0.5, t + 0.5))
      if (!f.some((x) => x.level === "error" && x.at !== 0)) outs.push([t, was])
    }
  }
  return { in: runs(ins), out: runs(outs), ...(keep.length ? { protected: keep } : {}), ...(adjusted.length ? { adjusted } : {}) }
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
