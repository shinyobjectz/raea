// raea check on a composition or a story (docs/direction.feature DR4, DR6): the world source (`raea check-source world`,
// apps/direction check.rs) runs the taste lines over each composition's frames, or a story's checks with no frames, and
// names each composition's newest video render, whose file checks run.ts runs next; the notes source (`raea
// check-source notes`, apps/direction notes/source.rs) runs the person's notes' asks; the scene source (`raea check-source
// scene`, apps/scene) steps a 3D composition's frames and holds them to its rules.
import path from "node:path"
import type { Finding } from "raea/check"
import { flag, positional } from "./points.ts"
import { type Ahead, checkSource, onlyFor, sourceAhead, sourced } from "./source.ts"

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
  /** the targets whose every frame the world source read and found no 3D in: the scene source isn't run to say so again */
  flat: string[]
}

type Said = { findings?: unknown[]; waits?: { check: string; file: string; says: string }[]; files?: string[]; renders?: string[]; asks?: string[]; held?: { rule: string; file: string }[]; "3d"?: boolean | null; notes?: boolean; says?: string }

/** what the notes source found: its findings (`notes.ID`), what waits, the compositions it ran on and each ask's line */
export type Notes = Pick<World, "findings" | "waits" | "files"> & { asks: string[] }

/** the world source run on each target (`flags`: --composition, --render, --no-render), its --only from raea check's
 *  (onlyFor: `world.ID`, or an id no goal check and no other source has); an --only of none of its ids runs none of it */
export function worldOf(targets: string[], root: string, flags: string[], only: string[] | undefined, goalIds: Set<string>, run = checkSource): World {
  const w: World = { findings: [], waits: [], files: [], renders: [], held: [], flat: [] }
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
    if (r["3d"] === false) w.flat.push(t)
  }
  return w
}

/** the notes source on each composition named, or with none, on the project when --only asks for notes: started now
 *  (`start`, sourceAhead) and read when the check reaches it, so it runs beside the world source. Stopped, each one
 *  started ends at once (a check that stops early leaves none running), and a read that breaks stops the rest. Where
 *  there are no notes it says so (its report's notes false, as raea_app_direction::notes alone knows a note and the project it is
 *  in): passed over, unless --only named notes, when it breaks the check, never passing silently */
export function notesOf(targets: string[], root: string, flags: string[], only: string[] | undefined, start = sourceAhead): Ahead<Notes> {
  const n: Notes = { findings: [], waits: [], files: [], asks: [] }
  const ids = onlyFor("notes", only, new Set())
  const asked = only?.some((o) => o.split(".")[0] === "notes") ?? false
  const on = targets.filter((t) => !/\.story\.ts$/.test(t))
  if (ids === null || (!asked && !on.length)) return { read: () => n, stop: () => {} }
  const rel = (f: string) => path.relative(root, path.resolve(root, f))
  const started = (on.length ? on : ["."]).map((t) => [t, start("notes", [path.join(root, t), ...flags, ...(ids ? ["--only", ids.join(",")] : [])], root)] as const)
  const stop = () => started.forEach(([, a]) => a.stop())
  const read = () => {
    try {
      for (const [t, ahead] of started) {
        const a = ahead.read()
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
    } finally {
      stop()
    }
  }
  return { read, stop }
}

/** what the scene source found: its findings (`scene.RULE`), and the compositions it ran on, each with 3D */
export type Scene = Pick<World, "findings" | "files">

/** the flags raea check hands the scene source, each with a value: the compositions, frames and clearance, and a
 *  verdict on a scene.faults or scene.motion finding (--real KEY and --fine KEY, each may repeat; --by NAME; a motion
 *  verdict's sizes), as apps/scene given.rs reads them */
export const SCENE_FLAGS = ["--composition", "--frames", "--clearance", "--real", "--fine", "--by", "--real-from", "--real-upto", "--fine-from", "--fine-upto"]

/** each of SCENE_FLAGS in `a` with its value, every time it is given, in order */
export function sceneFlags(a: string[]): string[] {
  return a.flatMap((x, i) => (SCENE_FLAGS.includes(x) && i + 1 < a.length ? [x, a[i + 1]] : []))
}

/** the scene source on each composition named (`flags`: sceneFlags), its --only from raea check's (`scene` for its
 *  default rules, `scene.RULE` for one). A composition with no 3D has nothing for it and is passed over (`flat`: those
 *  the world source read every frame of and found none in, not stepped again), unless --only named the scene's rules
 *  or a verdict was given: then it breaks the check, never passing silently */
export function sceneOf(targets: string[], root: string, flags: string[], only: string[] | undefined, flat: string[] = [], run = checkSource): Scene {
  const s: Scene = { findings: [], files: [] }
  const ids = onlyFor("scene", only, new Set())
  const verdict = flags.includes("--real") || flags.includes("--fine")
  const asked = (only?.some((o) => o.split(".")[0] === "scene") ?? false) || verdict
  const why = only?.length ? `--only ${only.join(",")}` : "a verdict (--real, --fine)"
  if (ids === null) {
    if (verdict) throw new Error(`a verdict (--real, --fine) is on a scene.faults or scene.motion finding, and --only ${only?.join(",")} runs no scene rule`)
    return s
  }
  for (const t of targets.filter((t) => /\.tsx$/.test(t))) {
    const none = () => {
      if (asked) throw new Error(`${t} has no 3D, so ${why} has nothing to check`)
    }
    if (flat.includes(t)) {
      none()
      continue
    }
    const a = run("scene", [path.join(root, t), ...flags, ...(ids ? ["--only", ids.join(",")] : [])], root)
    if ("refused" in a) throw new Error(a.refused)
    if (a.report["3d"] === false) {
      none()
      continue
    }
    s.findings.push(...sourced("scene", a.report.findings as unknown[], root, t))
    s.files.push(t)
  }
  if (asked && !s.files.length) throw new Error(`${why} asks for the scene source, which runs on a composition (EDIT.tsx): name one`)
  return s
}

/** a taste line holding a render's loudness or stillness at its own value: the floor's default of that rule, on that
 *  file, gives way to it, whether the taste line found a fault there or passed it */
export function heldOver(xs: Finding[], held: World["held"]): Finding[] {
  const on = new Set(held.map((h) => `${h.file}\u0000floor.${h.rule}`))
  return xs.filter((x) => !on.has(`${x.where.file}\u0000${x.source}`))
}

/** the flags `raea check EDIT.tsx --world` hands the world source, and which take a value */
const FACTS: [string, boolean][] = [["--composition", true], ["--frames", true], ["--find", true], ["--part", true], ["--render", true], ["--no-layout", false], ["--no-render", false]]
/** the ones the scene source's --facts takes too */
const SCENE_FACTS = ["--composition", "--frames", "--part"]

/** `raea check EDIT.tsx --world ...` (docs/direction.feature DR1): the composition's frames as the facts its checks run
 *  over, from the world source's --world, printed (--json: as JSON), and a 3D composition's scene facts, the scene
 *  source's (`start`, sourceAhead) running while the world's does. Not a check: nothing is kept, and it exits 0, or 2
 *  when it can't read them */
export function worldFacts(a: string[], run = checkSource, start = sourceAhead): number {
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
  const tsx = path.resolve(targets[0])
  // a 3D composition's scene as facts too: what each part rests on, the light on its subject, each part's detail; a
  // --find asks the world's entities alone
  const ahead = flag(a, "--find") === undefined ? start("scene", [tsx, "--facts", ...SCENE_FACTS.flatMap((f) => (flag(a, f) === undefined ? [] : [f, flag(a, f) as string]))], process.cwd()) : null
  // stopped however the world's ends: a refusal or a throw leaves no scene source running
  try {
    const r = run("world", [tsx, "--world", ...flags.filter((f, i) => f !== "--part" && flags[i - 1] !== "--part")], process.cwd())
    if ("refused" in r) {
      console.error(`raea check: ${r.refused}`)
      return 2
    }
    const s = ahead?.read() ?? null
    if (s && "refused" in s) {
      console.error(`raea check: ${s.refused}`)
      return 2
    }
    const scene = s && s.report["3d"] !== false ? s : null
    if (a.includes("--json")) console.log(JSON.stringify({ world: r.report.facts, scene: scene?.report.facts ?? null }, null, 1))
    else console.log([...(r.lines ?? []), ...(scene?.lines ?? [])].join("\n"))
    return 0
  } finally {
    ahead?.stop()
  }
}
