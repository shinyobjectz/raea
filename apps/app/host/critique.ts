// Critiques on the feed's host: the check raea kept for an export when it rendered, its findings ranked P1-P3.
// Measured only: no model judges the piece and nothing writes it up (raea docs/check.feature, 12-04).
import { execFile } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { type Finding as Found, findingsOf } from "./finding.ts"

const RAEA = () => process.env.RAEA_BIN ?? "raea"

/** raea's measures of an export (`raea check -o`'s file, or the check its render kept): its findings, read as raea's
 *  one finding whichever raea wrote them (finding.ts), the frame rate they're timed at, and what passed */
export interface Measured {
  findings: Found[]
  fps?: number
  passed: string[]
}
/** a finding's severity as the critique's rank (raea check's P0 and P1 are both errors now) */
const RANK = { error: "P1", warn: "P2", note: "P3" } as const
/** when a finding starts, in seconds (its own, or its first frame's), or undefined for one about the whole piece */
const atOf = (m: Measured, f: Found) => {
  const s = f.where.seconds?.[0] ?? (f.where.frames ? f.where.frames[0] / (m.fps ?? 30) : undefined)
  return s === undefined ? undefined : Math.round(s * 100) / 100
}

const sh = (cmd: string, args: string[]) =>
  new Promise<void>((ok, fail) => execFile(cmd, args, (err, _o, e) => (err ? fail(new Error(e || String(err))) : ok())))

/** the check raea kept beside an export when it rendered (FILE.check.json, written once as the render ended), as the
 *  critique's measures; null when there's none or it's older than the export */
export function keptCheck(video: string, fps = 30): Measured | null {
  const kept = video.replace(/\.[a-z0-9]+$/i, ".check.json")
  let j: { checks?: string[]; findings?: unknown }
  try {
    if (statSync(kept).mtimeMs < statSync(video).mtimeMs) return null
    j = JSON.parse(readFileSync(kept, "utf8"))
  } catch {
    return null
  }
  // read outside the catch: a finding that can't be read is said, not taken for no check
  const findings = findingsOf(j.findings, "raea check")
  const held = new Set(findings.filter((f) => f.severity !== "note").map((f) => f.source))
  return { findings, fps, passed: (j.checks ?? []).filter((c) => !held.has(c)) }
}

/** raea's measures of the export: the check its render kept, never run again (12-05, the one-check goal: raea checks
 *  each deliverable once, as its render ends, and everything else reads that). An export with none, made before raea
 *  kept checks, is checked once by `raea check`, which keeps its result the same way; it exits 1 when an error stands,
 *  which is a result, not a failure. `--taste` is gone from raea (#354), so the person's taste isn't passed to it. */
export async function measure(video: string, manifest?: string, words?: string): Promise<Measured> {
  const kept = keptCheck(video)
  if (kept) return kept
  const dir = mkdtempSync(path.join(tmpdir(), "raea-critique-"))
  const out = path.join(dir, "check.json")
  const rest = [video, "-o", out, ...(manifest ? ["--manifest", manifest] : []), ...(words ? ["--words", words] : [])]
  await sh(RAEA(), ["check", ...rest]).catch((e: Error) => {
    if (!readable(out)) throw e
  })
  const j = JSON.parse(readFileSync(out, "utf8")) as { findings?: unknown; fps?: number; passed?: string[] }
  rmSync(dir, { recursive: true, force: true })
  return { findings: findingsOf(j.findings, "raea check"), fps: j.fps, passed: j.passed ?? [] }
}
const readable = (f: string) => {
  try {
    readFileSync(f)
    return true
  } catch {
    return false
  }
}

export interface CritiqueIn {
  project: string
  brief: string
  title: string
  video: string
  manifest?: string
  words?: string
  board?: string
}

export interface Finding {
  id: string
  name: string
  pass: boolean
  rank?: "P0" | "P1" | "P2" | "P3"
  at?: number
  fix?: string
  verb?: string
  /** what's wrong in words only, for a model to fix: no threshold or score it could aim at */
  cause?: string
  source: "measured" | "judged"
}

/** Measure: the critique's findings (failures first, by rank). */
export async function critique(c: CritiqueIn) {
  console.log(`[critique] ${c.title}: ${path.basename(c.video)}`)
  // measured only (raea docs/check.feature, 12-04): no model judges the piece and nothing writes it up; how it should
  // look is the rubric's and the person's taste, read while it's made
  const measured = await measure(c.video, c.manifest, c.words)
  const findings: Finding[] = [
    ...measured.findings.map((f, n) => {
      const [what, fix] = f.what.split(/; (?=[^;]+$)/)
      return { id: `m-${f.source}-${n}`, name: what, pass: false, rank: RANK[f.severity], at: atOf(measured, f), fix: f.fix ?? fix, source: "measured" as const }
    }),
    ...measured.passed.map((p, n) => ({ id: `m-ok-${n}`, name: p, pass: true, source: "measured" as const })),
  ]
  const order = { P0: 0, P1: 1, P2: 2, P3: 3 }
  findings.sort((a, b) => Number(a.pass) - Number(b.pass) || (order[a.rank ?? "P3"] - order[b.rank ?? "P3"]) || (a.at ?? 0) - (b.at ?? 0))
  return { findings, levels: {} as Record<string, string>, strongest: undefined as string | undefined, note: undefined as string | undefined }
}
