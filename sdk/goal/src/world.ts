// raea check on a composition or a story (docs/direction.feature DR4, DR6): the world source (`raea check-source world`,
// apps/direction check.rs) runs the taste lines over each composition's frames, or a story's checks with no frames, and
// names each composition's newest video render, whose file checks run.ts runs next; the notes source (`raea
// check-source notes`, apps/direction notes.rs) runs the person's notes' asks.
import path from "node:path"
import type { Finding } from "raea/check"
import { flag, positional } from "./points.ts"
import { checkSource, onlyFor, sourceAhead, sourced } from "./source.ts"

/** a target the world source checks: a composition (EDIT.tsx) or a story (NAME.story.ts) */
export const WORLD = /\.tsx$|\.story\.ts$/

/** what the world source found on the targets, each file from the project's root */
export type World = {
  findings: Finding[]
  waits: { check: string; file: string | null; says: string }[]
  files: string[]
  renders: string[]
  /** the floor's rules a taste line held on a render at its own value: the floor's default of each gives way there */
  held: { rule: string; file: string }[]
}

type Said = { findings?: unknown[]; waits?: { check: string; file: string; says: string }[]; files?: string[]; renders?: string[]; asks?: string[]; held?: { rule: string; file: string }[]; notes?: boolean; says?: string }

/** what the notes source found: its findings (`notes.ID`), what waits, the compositions it ran on and each ask's line */
export type Notes = Pick<World, "findings" | "waits" | "files"> & { asks: string[] }

/** the world source run on each target (`flags`: --composition, --render, --no-render), its --only from raea check's
 *  (onlyFor: `world.ID`, or an id no goal check and no other source has); an --only of none of its ids runs none of it */
export function worldOf(targets: string[], root: string, flags: string[], only: string[] | undefined, goalIds: Set<string>, run = checkSource): World {
  const w: World = { findings: [], waits: [], files: [], renders: [], held: [] }
  const ids = onlyFor("world", only, goalIds)
  if (ids === null) return w
  const rel = (f: string) => path.relative(root, path.resolve(root, f))
  for (const t of targets) {
    const a = run("world", [path.join(root, t), ...flags, ...(ids ? ["--only", ids.join(",")] : [])], root)
    if ("refused" in a) throw new Error(a.refused)
    const r = a.report as Said
    w.findings.push(...sourced("world", r.findings, root, t))
    for (const x of r.waits ?? []) w.waits.push({ check: `world.${x.check}`, file: rel(x.file), says: x.says })
    w.files.push(...(r.files ?? []).map(rel))
    w.renders.push(...(r.renders ?? []).map(rel).filter((f) => !w.renders.includes(f)))
    w.held.push(...(r.held ?? []).map((h) => ({ rule: h.rule, file: rel(h.file) })))
  }
  return w
}

/** the notes source on each composition named, or with none, on the project when --only asks for notes: started now
 *  (`start`, sourceAhead) and read when the returned function is called, so it runs beside the world source. Where
 *  there are no notes it says so (its report's notes false, as raea_app_notes alone knows a note and the project it is
 *  in): passed over, unless --only named notes, when it breaks the check, never passing silently */
export function notesOf(targets: string[], root: string, flags: string[], only: string[] | undefined, start = sourceAhead): () => Notes {
  const n: Notes = { findings: [], waits: [], files: [], asks: [] }
  const ids = onlyFor("notes", only, new Set())
  const asked = only?.some((o) => o.split(".")[0] === "notes") ?? false
  const on = targets.filter((t) => !/\.story\.ts$/.test(t))
  if (ids === null || (!asked && !on.length)) return () => n
  const rel = (f: string) => path.relative(root, path.resolve(root, f))
  const started = (on.length ? on : ["."]).map((t) => [t, start("notes", [path.join(root, t), ...flags, ...(ids ? ["--only", ids.join(",")] : [])], root)] as const)
  return () => {
    for (const [t, read] of started) {
      const a = read()
      if ("refused" in a) throw new Error(a.refused)
      const r = a.report as Said
      if (r.notes === false) {
        if (asked) throw new Error(`--only ${only?.join(",")}: ${r.says ?? "no notes"}`)
        continue
      }
      n.findings.push(...sourced("notes", r.findings, root, t === "." ? null : t))
      for (const x of r.waits ?? []) n.waits.push({ check: `notes.${x.check}`, file: rel(x.file), says: x.says })
      n.files.push(...(r.files ?? []).map(rel).filter((f) => !n.files.includes(f)))
      n.asks.push(...(r.asks ?? []))
    }
    return n
  }
}

/** a taste line holding a render's loudness or stillness at its own value: the floor's default of that rule, on that
 *  file, gives way to it, whether the taste line found a fault there or passed it */
export function heldOver(xs: Finding[], held: World["held"]): Finding[] {
  const on = new Set(held.map((h) => `${h.file}\u0000floor.${h.rule}`))
  return xs.filter((x) => !on.has(`${x.where.file}\u0000${x.source}`))
}

/** the flags `raea check EDIT.tsx --world` hands the world source, and which take a value */
const FACTS: [string, boolean][] = [["--composition", true], ["--frames", true], ["--find", true], ["--render", true], ["--no-layout", false], ["--no-render", false]]

/** `raea check EDIT.tsx --world ...` (docs/direction.feature DR1): the composition's frames as the facts its checks run
 *  over, from the world source's --world, printed (--json: as JSON). Not a check: nothing is kept, and it exits 0, or
 *  2 when it can't read them */
export function worldFacts(a: string[], run = checkSource): number {
  const targets = positional(a, FACTS.filter(([, v]) => v).map(([f]) => f))
  if (targets.length !== 1 || !/\.tsx$/.test(targets[0])) {
    console.error(`raea check --world: one composition (EDIT.tsx), not ${targets.length ? targets.join(" ") : "none"}`)
    return 2
  }
  // a flag of the check's (--at, --only...) means nothing to the facts: refused, never dropped
  const other = a.filter((x) => x.startsWith("--") && x !== "--world" && x !== "--json" && !FACTS.some(([f]) => f === x))
  if (other.length) {
    console.error(`raea check --world doesn't take ${other.join(" ")} (it takes ${FACTS.map(([f]) => f).join(", ")} and --json)`)
    return 2
  }
  const flags: string[] = []
  for (const [f, valued] of FACTS) {
    const v = flag(a, f)
    if (!valued && a.includes(f)) flags.push(f)
    else if (valued && v !== undefined) flags.push(f, f === "--render" ? path.resolve(v) : v)
  }
  const r = run("world", [path.resolve(targets[0]), "--world", ...flags], process.cwd())
  if ("refused" in r) {
    console.error(`raea check: ${r.refused}`)
    return 2
  }
  console.log(a.includes("--json") ? JSON.stringify(r.report.facts, null, 1) : (r.lines ?? []).join("\n"))
  return 0
}
