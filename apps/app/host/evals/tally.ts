// What run-brief.ts's runs came to: each run's last version (v2 when it was polished), its P0s and P1s, the ones
// outside Shane's two open calls (safe-area, and a cue whose text is on before the voice: docs/craft-system.md, runs
// 13-16), and the rubric questions clef didn't pass. With --after, two sets side by side: a change measured on runs
// made before it and after it, the same brief and setup. A run whose step failed (failed.json: most often a compose
// that didn't render in its tries) ships nothing: the failure rate leads, and the P1 median over the runs that
// rendered and clef's misses are their own numbers, so a failure can never score better than a rendered run.
//   node host/evals/tally.ts RUN... [--after RUN...]
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { resolve } from "../make.ts"

type Finding = { id: string; name: string; pass: boolean; rank?: string }
export interface Tally {
  run: string
  failed?: string
  version: "v1" | "v2"
  p1: number
  ours: string[]
  clef: Record<string, string>
}

/** Shane's two calls (10-26): safe-area against the bar, and headline lines that lead the voice */
export const shanes = (f: Finding) => f.id.startsWith("m-safe-area") || (f.id.startsWith("m-cue") && f.name.includes(" before the voice"))

export function tally(run: string, findings: Finding[], version: "v1" | "v2"): Tally {
  const p1 = findings.filter((f) => !f.pass && (f.rank === "P0" || f.rank === "P1"))
  const clef = Object.fromEntries(findings.filter((f) => f.id.startsWith("j-") && !f.pass).map((f) => [f.id.slice(2), f.rank ?? "fail"]))
  return { run, version, p1: p1.length, ours: p1.filter((f) => !shanes(f)).map((f) => f.id), clef }
}

/** A run that never got to a critique */
export const failedRun = (run: string, step: string): Tally => ({ run, failed: step, version: "v1", p1: 0, ours: [], clef: {} })

/** The headline numbers for a set of runs: failures first, then the rendered runs' P1s outside Shane's calls and
 *  clef's misses (NaN medians when nothing rendered) */
export function headline(all: Tally[]) {
  const done = all.filter((t) => !t.failed)
  const o = done.map((t) => t.ours.length)
  return { failed: all.length - done.length, runs: all.length, ours: median(o), worst: o.length ? Math.max(...o) : NaN, clef: median(done.map((t) => Object.keys(t.clef).length)) }
}

export const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : NaN
}

function read(dir: string): Tally {
  const failed = path.join(dir, "failed.json")
  if (existsSync(failed)) return failedRun(path.basename(dir), (JSON.parse(readFileSync(failed, "utf8")) as { step: string }).step)
  const v = existsSync(path.join(dir, "critique-v2.json")) ? "v2" : "v1"
  const at = path.join(dir, `critique-${v}.json`)
  if (!existsSync(at)) throw new Error(`${dir}: no critique (critique-v1.json): did run-brief.ts finish?`)
  return tally(path.basename(dir), (JSON.parse(readFileSync(at, "utf8")) as { findings: Finding[] }).findings, v)
}

function summary(label: string, all: Tally[]) {
  for (const t of all.filter((t) => t.failed)) console.log(`${label} ${t.run}: FAILED at ${t.failed}`)
  for (const t of all.filter((t) => !t.failed)) console.log(`${label} ${t.run} ${t.version}: P1 ${t.p1}, outside Shane's calls ${t.ours.length} ${JSON.stringify(t.ours)}, clef misses ${JSON.stringify(t.clef)}`)
  const h = headline(all)
  console.log(`${label}: failed ${h.failed}/${h.runs}; of the ${h.runs - h.failed} that rendered, P1 outside Shane's calls median ${h.ours} worst ${h.worst}; clef misses median ${h.clef}`)
}

// only when run itself: a module host.mjs bundles sees the host's own import.meta.main (host/main-guards.test.ts)
if (import.meta.main && /tally\.(ts|mjs)$/.test(process.argv[1] ?? "")) {
  const args = process.argv.slice(2)
  const cut = args.indexOf("--after")
  const before = (cut >= 0 ? args.slice(0, cut) : args).map((d) => read(resolve(d)))
  if (!before.length) {
    console.error("usage: node host/evals/tally.ts RUN... [--after RUN...]")
    process.exit(2)
  }
  summary(cut >= 0 ? "before" : "runs", before)
  if (cut >= 0) summary("after", args.slice(cut + 1).map((d) => read(resolve(d))))
}
