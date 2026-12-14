// raea's one finding, as the feed's host reads it (registry.ts, critique.ts, scene/routes.ts): what `raea project scan
// --json`, `raea check -o`, FILE.check.json and `raea check --json`'s report hold. raea writes one shape, v2 (raea
// engine/core/facts finding.rs): {id, source, severity, where: {file, goal, frames, seconds, about}, what, fix,
// evidence: {measure, by}}; a raea from before it writes the flat v1: {check, level, file, goal, seconds, about,
// frames, says, fix, by}. A copy of raea/check's readFinding (sdk/check/src/check.ts): v2 when `what` is a string, else
// v1, its check as the source (raea's ids are `${source}#hash`, the source being the check's name: "place", "orphan",
// "clips"...). One difference: a v1 `file` is where the finding is (FILE.check.json wrote the export there), not what
// it's about.

export type Severity = "error" | "warn" | "note"
export interface About {
  name: string
  key?: string
}
export interface Where {
  file: string | null
  goal: string | null
  /** its first frame and the frame after its last; null when it's about the whole piece */
  frames: [number, number] | null
  /** its first second and the second it ends, in the file's own time */
  seconds: [number, number] | null
  about: About[]
}
export interface Finding {
  id: string
  source: string
  severity: Severity
  where: Where
  what: string
  fix: string | null
  evidence: { measure: unknown; by: string }
}

/** raea's three levels; v1's "warning" is a warn, and any other word a note */
const severityOf = (w: unknown): Severity => (w === "error" ? "error" : w === "warn" || w === "warning" ? "warn" : "note")
const pair = (v: unknown) => (Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === "number") ? (v as [number, number]) : null)
const str = (v: unknown) => (typeof v === "string" ? v : null)

/** A finding's id, as raea-core-facts' id_of makes it: its source and the low 24 bits of a 64-bit FNV-1a over its file
 * and what it's about (each entity's key, else its name), or its words when it names nothing. */
export function findingId(source: string, file: string | null, about: About[], what: string): string {
  const named = about.map((a) => a.key ?? a.name)
  let h = 0xcbf29ce484222325n
  for (const b of new TextEncoder().encode(`${file ?? ""}\0${named.length ? named.join("\0") : what}`)) h = ((h ^ BigInt(b)) * 0x100000001b3n) & 0xffffffffffffffffn
  return `${source}#${(h & 0xffffffn).toString(16).padStart(6, "0")}`
}

/** One finding as raea wrote it, v2 or v1, as v2; null for what isn't one and for an older command's "ok" (a pass). */
function readFinding(v: unknown, by: string): Finding | null {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, any>
  if (typeof o.what === "string") {
    if (typeof o.source !== "string") return null
    const w = o.where && typeof o.where === "object" ? o.where : {}
    const where: Where = { file: str(w.file), goal: str(w.goal), frames: pair(w.frames), seconds: pair(w.seconds), about: Array.isArray(w.about) ? w.about : [] }
    return { id: str(o.id) || findingId(o.source, where.file, where.about, o.what), source: o.source, severity: severityOf(o.severity), where, what: o.what, fix: str(o.fix), evidence: { measure: o.evidence?.measure ?? null, by: str(o.evidence?.by) || by } }
  }
  if (typeof o.level !== "string" || typeof o.says !== "string" || o.level === "ok") return null
  const source = str(o.check) ?? by
  const where: Where = { file: str(o.file), goal: str(o.goal), frames: pair(o.frames), seconds: pair(o.seconds), about: Array.isArray(o.about) ? o.about : [] }
  const fix = typeof o.fix === "string" ? o.fix : o.fix && typeof o.fix === "object" ? (typeof o.fix.run === "string" ? o.fix.run : JSON.stringify(o.fix)) : null
  return { id: findingId(source, where.file, where.about, o.says), source, severity: severityOf(o.level), where, what: o.says, fix, evidence: { measure: o.measure ?? null, by: str(o.by) ?? by } }
}

/** A list of findings as raea wrote them, each read as v2, an older command's passes left out. Anything else throws: a
 * finding this can't read is raea's shape changing again, said at once, never dropped. */
export function findingsOf(xs: unknown, by = ""): Finding[] {
  if (xs == null) return []
  if (!Array.isArray(xs)) throw new Error(`raea's findings aren't a list: ${JSON.stringify(xs).slice(0, 200)}`)
  return xs.flatMap((x) => {
    const f = readFinding(x, by)
    if (f) return [f]
    if (x?.level === "ok") return []
    throw new Error(`not a raea finding (v1 or v2): ${JSON.stringify(x).slice(0, 200)}`)
  })
}

/** The findings of `raea check ... --json`'s report (raea sdk/check run.ts Report: {object: "goal.check", passed,
 * findings, fixed, waits, broke, ...}), each read as v2. A check that broke is a fault in the check, never a clean
 * scene, so it throws what the check said; so does anything that isn't the report. */
export function reportFindings(report: unknown, by = "raea check"): Finding[] {
  const r = (report && typeof report === "object" ? report : {}) as { object?: unknown; findings?: unknown; broke?: unknown }
  if (r.object !== "goal.check") throw new Error(`not raea check's report: ${JSON.stringify(report)?.slice(0, 200)}`)
  const broke = Array.isArray(r.broke) ? (r.broke as { check?: unknown; says?: unknown }[]) : []
  if (broke.length) throw new Error(broke.map((b) => `${b.check}: ${b.says}`).join("\n"))
  return findingsOf(r.findings, by)
}
