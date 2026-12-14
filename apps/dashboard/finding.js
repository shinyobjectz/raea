// raea's one finding, read the same way by the dashboard and the Worker (goal-checks.ts, brief-card.ts, computer.ts,
// chats.js, sessionfiles.js): what `raea check` leaves in review/goal.json, `raea check -o` and FILE.check.json
// hold, and `raea project scan --json` prints. raea writes one shape, v2 (engine/core/facts finding.rs):
//   {id, source, severity, where: {file, goal, frames, seconds, about}, what, fix, evidence: {measure, by}}
// and a box on an older raea still writes the flat v1 one: {check, level, file, goal, seconds, about, frames, says, fix,
// by}. This is a copy of raea/check's readFinding (sdk/check/src/check.ts): v2 when `what` is a string, else v1, its
// check as the source (raea's ids are `${source}#hash`, the source being the check's name: "count", "quotes",
// "sound"...). One difference: a v1 `file` is where the finding is (raea check's report wrote the deliverable
// there), not what it's about.

/** @typedef {"error" | "warn" | "note"} Severity */
/** @typedef {{ name: string, key?: string }} About */
/** @typedef {{ file: string | null, goal: string | null, frames: [number, number] | null, seconds: [number, number] | null, about: About[] }} Where */
/** @typedef {{ id: string, source: string, severity: Severity, where: Where, what: string, fix: string | null, evidence: { measure: unknown, by: string } }} Finding */

/** @param {unknown} w @returns {Severity} raea's three levels; v1's "warning" is a warn, and any other word a note */
const severityOf = (w) => (w === "error" ? "error" : w === "warn" || w === "warning" ? "warn" : "note")
/** @param {unknown} v @returns {[number, number] | null} */
const pair = (v) => (Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === "number") ? /** @type {[number, number]} */ (v) : null)
/** @param {unknown} v @returns {string | null} */
const str = (v) => (typeof v === "string" ? v : null)

/** A finding's id, as raea-core-facts' id_of makes it: its source and the low 24 bits of a 64-bit FNV-1a over its file
 *  and what it's about (each entity's key, else its name), or its words when it names nothing
 *  @param {string} source @param {string | null} file @param {About[]} about @param {string} what */
export function findingId(source, file, about, what) {
  const named = about.map((a) => a.key ?? a.name)
  let h = 0xcbf29ce484222325n
  for (const b of new TextEncoder().encode(`${file ?? ""}\0${named.length ? named.join("\0") : what}`)) h = ((h ^ BigInt(b)) * 0x100000001b3n) & 0xffffffffffffffffn
  return `${source}#${(h & 0xffffffn).toString(16).padStart(6, "0")}`
}

/** One finding as raea wrote it, v2 or v1, as v2; null for what isn't one and for an older command's "ok" (a pass)
 *  @param {unknown} v @param {string} [by] what found it, when the finding doesn't say @returns {Finding | null} */
function readFinding(v, by = "") {
  const o = /** @type {Record<string, any>} */ (v && typeof v === "object" ? v : {})
  if (typeof o.what === "string") {
    if (typeof o.source !== "string") return null
    const w = o.where && typeof o.where === "object" ? o.where : {}
    /** @type {Where} */
    const where = { file: str(w.file), goal: str(w.goal), frames: pair(w.frames), seconds: pair(w.seconds), about: Array.isArray(w.about) ? w.about : [] }
    const id = str(o.id) || findingId(o.source, where.file, where.about, o.what)
    return { id, source: o.source, severity: severityOf(o.severity), where, what: o.what, fix: str(o.fix), evidence: { measure: o.evidence?.measure ?? null, by: str(o.evidence?.by) || by } }
  }
  if (typeof o.level !== "string" || typeof o.says !== "string" || o.level === "ok") return null
  const source = str(o.check) ?? by
  /** @type {Where} */
  const where = { file: str(o.file), goal: str(o.goal), frames: pair(o.frames), seconds: pair(o.seconds), about: Array.isArray(o.about) ? o.about : [] }
  const fix = typeof o.fix === "string" ? o.fix : o.fix && typeof o.fix === "object" ? (typeof o.fix.run === "string" ? o.fix.run : JSON.stringify(o.fix)) : null
  return { id: findingId(source, where.file, where.about, o.says), source, severity: severityOf(o.level), where, what: o.says, fix, evidence: { measure: o.measure ?? null, by: str(o.by) ?? by } }
}

/** A list of findings as raea wrote them (a report's, a scan's), each read as v2, an older command's passes left out.
 *  Anything else throws: a finding this can't read is raea's shape changing again, said at once, never dropped
 *  @param {unknown} xs @param {string} [by] @returns {Finding[]} */
export function findingsOf(xs, by = "") {
  if (xs == null) return []
  if (!Array.isArray(xs)) throw new Error(`raea's findings aren't a list: ${JSON.stringify(xs).slice(0, 200)}`)
  return xs.flatMap((x) => {
    const f = readFinding(x, by)
    if (f) return [f]
    if (x?.level === "ok") return []
    throw new Error(`not a raea finding (v1 or v2): ${JSON.stringify(x).slice(0, 200)}`)
  })
}
