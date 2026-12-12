// raea check on a composition or a story (docs/direction.feature DR4): the world source (`raea check-source world`,
// apps/direction check.rs) runs the taste lines and the notes' asks over each composition's frames, or a story's checks
// with no frames, and names each composition's newest video render, whose file checks run.ts runs next.
import path from "node:path"
import { type Finding, findingId, readFinding } from "raea/check"
import { checkSource } from "./source.ts"

/** a target the world source checks: a composition (EDIT.tsx) or a story (NAME.story.ts) */
export const WORLD = /\.tsx$|\.story\.ts$/

/** what the world source found on the targets, each file from the project's root */
export type World = {
  findings: Finding[]
  waits: { check: string; file: string | null; says: string }[]
  files: string[]
  renders: string[]
  /** where each of the notes' asks stands, a line each */
  asks: string[]
  /** the floor's rules a taste line held on a render at its own value: the floor's default of each gives way there */
  held: { rule: string; file: string }[]
}

type Said = { findings?: unknown[]; waits?: { check: string; file: string; says: string }[]; files?: string[]; renders?: string[]; asks?: string[]; held?: { rule: string; file: string }[] }

/** the world source run on each target (`flags`: --composition, --render, --no-render). --only's ids are its when they
 *  are `world.ID`, or an id no goal check has (`goalIds`); an --only of goal checks alone runs none of it */
export function worldOf(targets: string[], root: string, flags: string[], only: string[] | undefined, goalIds: Set<string>, run = checkSource): World {
  const w: World = { findings: [], waits: [], files: [], renders: [], asks: [], held: [] }
  const ids = only?.filter((id) => !goalIds.has(id)).map((id) => id.replace(/^world\./, ""))
  if (ids && !ids.length) return w
  const rel = (f: string) => path.relative(root, path.resolve(root, f))
  for (const t of targets) {
    const a = run("world", [path.join(root, t), ...flags, ...(ids ? ["--only", ids.join(",")] : [])], root)
    if ("refused" in a) throw new Error(a.refused)
    const r = a.report as Said
    for (const v of r.findings ?? []) {
      const x = readFinding(v, "raea check")
      if (!x) continue
      const source = `world.${x.source}`
      const where = { ...x.where, file: x.where.file ? rel(x.where.file) : t }
      w.findings.push({ ...x, source, id: findingId(source, where.file, where.about, x.what), where })
    }
    for (const x of r.waits ?? []) w.waits.push({ check: `world.${x.check}`, file: rel(x.file), says: x.says })
    w.files.push(...(r.files ?? []).map(rel))
    w.renders.push(...(r.renders ?? []).map(rel).filter((f) => !w.renders.includes(f)))
    w.asks.push(...(r.asks ?? []))
    w.held.push(...(r.held ?? []).map((h) => ({ rule: h.rule, file: rel(h.file) })))
  }
  return w
}

/** a taste line holding a render's loudness or stillness at its own value: the floor's default of that rule, on that
 *  file, gives way to it, whether the taste line found a fault there or passed it */
export function heldOver(xs: Finding[], held: World["held"]): Finding[] {
  const on = new Set(held.map((h) => `${h.file}\u0000floor.${h.rule}`))
  return xs.filter((x) => !on.has(`${x.where.file}\u0000${x.source}`))
}
