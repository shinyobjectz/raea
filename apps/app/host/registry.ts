// A project's compositions and components as raea reads them (raea docs/projects.feature PJ8): `raea
// project scan DIR --json`, one static reading of its files that the CLI, `raea doctor` and `raea context` share, with
// the lint for what isn't connected. The Compositions page sorts its files by it. A raea from before the scan answers
// with an error, and the page falls back to its own reading (compositions.ts).
import { execFileSync } from "node:child_process"
import { type Finding, findingsOf } from "./finding.ts"
import { RAEA } from "./media.ts"

export interface Lint {
  /** relative to the scanned folder; "" for the folder itself */
  file: string
  line: number
  rule: string
  level: "warn" | "info"
  says: string
  fix: string
  fixable: boolean
}

/** A finding of `raea project scan --json` (finding.ts) as the page's lint: its file and line from what it's about,
 * keyed file:line; a fix `raea doctor --fix` applies starts by saying so. */
export function lintOf(f: Finding): Lint {
  const a = f.where.about[0]
  const line = Number(a?.key?.slice(a.key.lastIndexOf(":") + 1)) || 0
  const fix = f.fix ?? ""
  return { file: !a || a.name === "." ? "" : a.name, line, rule: f.source, level: f.severity === "note" ? "info" : "warn", says: f.what, fix, fixable: fix.startsWith("raea doctor --fix") }
}

/** A prop as written: a number or text, or the expression only the render knows. */
export type Prop = number | string | { computed: string } | null

export interface Scan {
  dir: string
  project: boolean
  compositions: { id: string; file: string; line: number; how: "registered" | "default"; component: string | null; width: Prop; height: Prop; fps: Prop; frames: Prop }[]
  components: { file: string; usedBy: string[] }[]
  lint: Lint[]
}

const cache = new Map<string, { at: number; scan: Scan | null }>()
/** A scan is read again after this long; a raea that can't scan is asked again after a minute. */
const FRESH_MS = 3000
const NO_SCAN_MS = 60_000

/** The folder's scan, or null when this raea can't give one. */
export function scanProject(dir: string): Scan | null {
  const hit = cache.get(dir)
  const now = Date.now()
  if (hit && now - hit.at < (hit.scan ? FRESH_MS : NO_SCAN_MS)) return hit.scan
  let j: (Scan & { findings?: unknown }) | null = null
  try {
    j = JSON.parse(execFileSync(RAEA(), ["project", "scan", dir, "--json"], { encoding: "utf8", timeout: 10_000, maxBuffer: 32 << 20, stdio: ["ignore", "pipe", "ignore"] }))
  } catch {
    // an older raea, or none on this computer: the caller reads the folder itself
  }
  // a raea from DR3 on says what it found as findings, v1 or v2 (raea docs/direction.feature DR3); one before, as
  // lint. A finding that can't be read throws here, not into the fallback above
  if (j && j.findings !== undefined) j.lint = findingsOf(j.findings, "raea project scan").map(lintOf)
  const scan = j && Array.isArray(j.compositions) && Array.isArray(j.lint) ? j : null
  cache.set(dir, { at: now, scan })
  return scan
}

/** A prop's number, when it was written as one (or as a constant raea read). */
export const num = (p: Prop | undefined): number | undefined => (typeof p === "number" ? p : undefined)
