// `raea check` (docs/check.feature): the one check. Every rule each goal of brief.ts holds at one of four moments, on
// raea's own engine (raea's Rust runs this file with Node's core) or under node in an agent VM. A brief's `goal` is one goal
// or several in order (a workflow): each is checked alone, and the report says each one's verdict and the whole's.
//
//   raea check [FILE...] [--at edit|render|publish|done] [--goal NAME] [--only ID,...] [--manifest M] [--since ENTRY]
//              [--open] [--about NAME] [--json]
//       the project is the folder with brief.ts (from FILE's folder or this one, upwards); its goals are brief.ts's
//       `goal`, and with none, the floor. The files are the ones named, else (publish, done) every deliverable and
//       every video or still made under out/. Each check whose moments include --at (done by default) runs: a file
//       check on each file, a job check once. A file's check after its render is kept beside it (FILE.check.json) and
//       publish and done read it while it's fresh, never running it again. One line a rule a file. Writes
//       review/goal.json, keeps it in the project's record (`raea check-source record`, source.ts) and prints each
//       finding, new or carried since which entry, and what the check before it found that is fixed (marked()). Exit 1 on an error, 2 when it can't run (brief.ts doesn't load). A check that needs what this machine
//       hasn't (a transcriber) waits, and says what for; it holds nothing.
//   raea check EDIT.tsx|NAME.story.ts [--composition ID] [--render OUT|--no-render] [--only ID,...] [--json]
//       the world source first (world.ts): the composition's own rules over its frames, or a story's, and the notes
//       source on a composition (the person's notes' asks; `--only notes` with no file, on the project), and the scene
//       source on a 3D composition (its frames stepped: contact, stage, lod, light; --frames, --clearance M, and
//       scene.faults and scene.motion when --only names them, with --real KEY / --fine KEY a verdict on one of their
//       findings); then its newest video render is a file checked as above.
//   raea check MODEL.glb [--h M] [--dims W,D,H] [--turn DEG] [--faces N | --seen M] [--parts a,b] [--rig] [--solid]
//              [--fit FIXED.glb] [--json]
//       a model measured before a scene uses it by the mesh source (mesh.ts); --fit writes the fitted copy
//   raea check EDIT.tsx --world [--frames N|A-B|A,B] [--find JSON] [--part NAME] [--no-layout] [--json]
//       not a check: the composition's frames as the facts its checks run over, and a 3D one's scene (world.ts
//       worldFacts)
//   raea goal tasks [DIR] [--json] | --apply EDITS.json|-   the brief's plan as tasks, and edits written back (tasks.ts)
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import path from "node:path"
import { linesOf } from "./packs/words.ts"
import { TAKE_CHECK_VERSION } from "./sound.ts"
import { pathToFileURL } from "node:url"
import { type Check, type Finding, findingId, type Moment, MOMENTS, readFinding, runOnce, type Threw } from "raea/check"
import { type Contract, type Goals, goalsOf, momentsOf, nameOf, packsOf, unknownPacks } from "raea/brief"
import { fileFacts, type FileFacts, type Job, kindOf, runIn } from "./facts.ts"
import * as media from "./media.ts"
import { loadProject, type Project } from "./project.ts"
import { PACK_CHECKS } from "./packs/index.ts"
import { floorAhead, floorAlone } from "./packs/floor.ts"
import { checkSource } from "./source.ts"
import { renderAlone } from "./packs/render.ts"
import { deliverablesOf } from "./packs/job.ts"
import { bookkeeping } from "./packs/naming.ts"
import { placeReport } from "./packs/place.ts"
import { flag, gapsMain, pointsMain, positional, SPAN } from "./points.ts"
import { tasksMain } from "./tasks.ts"
import { wellFormed } from "./text.ts"
import { heldOver, notesOf, SCENE_FLAGS, sceneFlags, sceneOf, WORLD, worldFacts, worldOf } from "./world.ts"
import { MESH, MESH_FLAGS, meshOf } from "./mesh.ts"
import { say } from "../../../zoo/prompts.ts"

/** packs a brief may still name that raea took out, with why: skipped, and said so (a brief never crashes the check) */
const GONE_PACKS: Record<string, string> = {
  montage: "gone (12-06): a cut's beats are the agent's own plan, and a plan graded against itself catches no fault; the montage guide is how to cut one",
}

/** the moments a deliverable's own check, run once after its render, stands for: publish and done read it, never run it again */
const REUSED: Moment[] = ["publish", "done"]
// Only these checks need a fresh pass on files last reviewed before protected takes.
const EDIT_CHECKS = ["shape", "airgaps", "sound", "words"]
/** a deliverable's check kept beside it (FILE.check.json), while it's no older than the file or its manifest: the
 *  checks it ran and what they found. One kept before findings had their one shape (no `v: 2`) is stale */
export function keptCheck(abs: string): { checks: string[]; findings: Finding[]; dialogue?: FileFacts["dialogue"] } | null {
  const k = `${media.stem(abs)}.check.json`
  const when = (f: string) => (existsSync(f) ? statSync(f).mtimeMs : 0)
  if (!existsSync(k) || when(k) < when(abs) || when(k) < when(`${media.stem(abs)}.render.json`)) return null
  try {
    const j = JSON.parse(readFileSync(k, "utf8")) as { v?: number; protectedTakes?: number | boolean; checks?: string[]; findings?: Finding[]; dialogue?: FileFacts["dialogue"] }
    if (j.v !== 2 || !Array.isArray(j.checks)) return null
    const lines = linesOf(abs)
    const heard = media.freshBeside(abs, "words.json")
    const changed = (lines && when(lines) > when(k)) || (heard && when(heard) > when(k))
      || (j.dialogue && (!heard || (!lines && j.dialogue.source === "lines")))
    const checks = j.checks.filter(id => !(id === "words" && changed) && (j.protectedTakes === TAKE_CHECK_VERSION || !EDIT_CHECKS.includes(id)))
    return { checks, findings: j.findings ?? [], dialogue: j.dialogue }
  } catch {
    return null
  }
}

/** one line a rule a file (12-04, round 26: 34 of one cut's errors were each caption phrase in the same UI zone; 12-05,
 *  run 5: an ERROR and a WARN of the same check each had a line, and a cut listed 12): of a check's findings at moments
 *  in the file, the most severe first one, and how many more there were; findings with no moment are distinct faults,
 *  said once each */
const RANK: Record<Finding["severity"], number> = { error: 0, warn: 1, note: 2 }
export function collapse(xs: Finding[]): Finding[] {
  const firsts = new Map<string, { x: Finding; same: number; lesser: number; to: number | null }>()
  for (const x of xs) {
    // a fault found at many moments is one line; a fault with no moment, or a clip edge cutting a word (a sound ERROR,
    // its own point to move to: a round that fixed one a pass took three passes), keeps its own
    const own = !x.where.seconds || ((x.source === "sound" || x.source === "words") && x.severity === "error")
    const key = `${x.where.goal ?? ""}\u0000${x.where.file ?? ""}\u0000${x.source}\u0000${own ? `${x.severity}\u0000${x.what}` : ""}`
    const had = firsts.get(key)
    if (!had) firsts.set(key, { x, same: 0, lesser: 0, to: x.where.seconds?.[1] ?? null })
    else {
      if (RANK[x.severity] < RANK[had.x.severity]) {
        // a worse one leads the line; what led it is counted under it
        had.lesser += had.same + 1
        had.same = 0
        had.x = x
      } else if (x.severity === had.x.severity) had.same++
      else had.lesser++
      if (x.where.seconds && (had.to === null || x.where.seconds[1] > had.to)) had.to = x.where.seconds[1]
    }
  }
  // a rule's lesser findings at moments are counted under its first line of its own (the first cut word's)
  for (const [k, g] of firsts) {
    if (g.x.severity === "error" || !g.x.where.seconds) continue
    const head = [...firsts.entries()].find(([k2, h]) => k2 !== k && h.x.severity === "error" && h.x.where.seconds && h.x.source === g.x.source && h.x.where.file === g.x.where.file && h.x.where.goal === g.x.where.goal)?.[1]
    if (!head) continue
    head.lesser += g.same + g.lesser + 1
    firsts.delete(k)
  }
  return [...firsts.values()].map(({ x, same, lesser }) => {
    const more = [same ? `${same} more like it${x.where.seconds ? ", to the same fix" : ""}` : "", lesser ? `${lesser} lesser` : ""].filter(Boolean).join("; ")
    return more ? { ...x, what: `${x.what} (and ${more})` } : x
  })
}

/** a finding against the record: new, or carried since the entry that first had it (and what it was about, renamed) */
export type Marked = Finding & { status?: "new" | "carried"; since?: string | null; was?: string[] }

/** one goal's verdict at a moment */
export type GoalVerdict = { name: string; kind: Contract["kind"] | "floor"; step: string | null; after: string[]; passed: boolean; errors: number; warnings: number; checks: string[]; files: string[] }
export type Report = {
  object: "goal.check"
  at: Moment
  /** each goal's verdict, in the order written; the floor alone when the brief has none */
  goals: GoalVerdict[]
  root: string
  /** when it ran (s) */
  when: number
  /** every goal passed and no check broken: the work may move past this moment */
  passed: boolean
  errors: number
  warnings: number
  files: string[]
  checks: string[]
  findings: Marked[]
  dialogue?: Record<string, NonNullable<FileFacts["dialogue"]>>
  /** what the thing's entry before this check had that it hasn't, from the project's record */
  fixed: Finding[]
  /** checks that couldn't run here, and what they wait for */
  waits: { check: string; file: string | null; says: string }[]
  /** checks that broke: a fault in the check, which fails the run */
  broke: { check: string; file: string | null; says: string }[]
  /** the goals' own problems (doctor), said before anything runs */
  plan: string[]
  /** where each of the notes' asks stands, from the notes source */
  asks: string[]
}

/** the folder with brief.ts, from `from` upwards */
export function rootOf(from: string): string | null {
  let d = path.resolve(from)
  for (;;) {
    if (existsSync(path.join(d, "brief.ts"))) return d
    const up = path.dirname(d)
    if (up === d) return null
    d = up
  }
}

/** the brief run once (project.ts), and its goals, their checks as the functions they are */
async function goalsIn(root: string): Promise<{ goals: Contract[]; brief: string | null; project: Project }> {
  const project = await loadProject(root)
  return { goals: goalsOf(project.value?.goal as Goals | undefined), brief: project.brief, project }
}

const PICTURE = /\.(mp4|mov|m4v|webm|png|jpe?g|webp)$/i
/** every video and still made under out/ (a bounded walk) */
function madeUnder(root: string): string[] {
  const out: string[] = []
  const stack = [path.join(root, "out")]
  while (stack.length && out.length < 2000) {
    const d = stack.pop()!
    if (!existsSync(d)) continue
    for (const n of readdirSync(d)) {
      const p = path.join(d, n)
      const st = statSync(p)
      if (st.isDirectory()) stack.push(p)
      else if (PICTURE.test(n)) out.push(path.relative(root, p))
    }
  }
  return out.filter((r) => !bookkeeping(r)).sort()
}

/** the checks that hold a goal at a moment: its packs', then its own */
export function checksOf(contract: Contract | null, at: Moment, only?: string[]): Check[] {
  const packs = packsOf(contract)
  // check-text's rules are held once where the render and floor packs both run (render.ts TEXT_OWNER); alone, each keeps all
  const alone = { render: !packs.includes("floor") && renderAlone, floor: !packs.includes("render") && floorAlone } as Record<string, Check | false>
  const of = (p: (typeof packs)[number]) => (alone[p] ? [alone[p] as Check] : PACK_CHECKS[p])
  const all = [...packs.flatMap(of), ...((contract?.checks ?? []) as Check[])]
  const seen = new Set<string>()
  return all.filter((c) => {
    if (!c?.id || seen.has(c.id) || !c.once) return false
    seen.add(c.id)
    return momentsOf(c).includes(at) && (!only?.length || only.includes(c.id))
  })
}

/** what doctor says of the goals before anything runs */
function planOf(goals: Contract[]): string[] {
  // engine/core/facts/src/brief's doctor, from raea's Rust (it keeps the types): RAEA_GOAL_DOCTOR
  let doctor: string[] = []
  try {
    doctor = JSON.parse(process.env.RAEA_GOAL_DOCTOR ?? "[]")
  } catch {}
  const out = [...doctor]
  for (const c of goals) {
    const at = goals.length > 1 ? `${nameOf(c)}: ` : ""
    out.push(...unknownPacks(c).map((k) => GONE_PACKS[k] ? `${at}packs.${k}: ${GONE_PACKS[k]}` : `${at}packs.${k}: raea has no pack of that name (raea check --json lists them)`))
    for (const k of (c.checks ?? []) as unknown[]) if (!k || typeof (k as Check).id !== "string") out.push(`${at}checks: each is a check() imported from the project's checks/ folder`)
    // nothing checks a `says` rule any more: said, so it isn't taken for checked
    for (const r of c.rules ?? []) if (r.says && !r.run && !r.file) out.push(`${at}rules.${r.id}: a \`says\` rule isn't checked by anything: make it a command (\`run\`) or a file (\`file\`), or leave it to the person's review`)
  }
  return out
}

export async function goalCheck(o: { files?: string[]; at?: Moment; goal?: string; only?: string[]; cwd?: string; manifest?: string; world?: string[]; scene?: string[]; mesh?: string[] }): Promise<Report> {
  const at = o.at ?? "done"
  const cwd = o.cwd ?? process.cwd()
  const root = rootOf(o.files?.length ? path.dirname(path.resolve(cwd, o.files[0])) : cwd) ?? cwd
  const { goals: all, brief, project } = await goalsIn(root)
  if (o.goal && !all.some((g) => nameOf(g) === o.goal)) throw new Error(say("err.check.run.no_goal_named", { goal: String(o.goal), goals: all.map(nameOf).join(", ") || say("err.check.run.brief_has_none") }))
  const goals: (Contract | null)[] = all.length ? all.filter((g) => !o.goal || nameOf(g) === o.goal) : [null]
  const named = (o.files ?? []).map((f) => path.relative(root, path.resolve(cwd, f)))
  const findings: Finding[] = []
  const waits: Report["waits"] = []
  const broke: Report["broke"] = []
  const keep = (goal: string | null, file: FileFacts | null, r: { findings: Finding[]; threw: Threw[] }) => {
    const fps = file?.fps ?? 30
    for (const x of r.findings) {
      const where = { ...x.where, goal, file: file?.path ?? x.where.about[0]?.name ?? null, seconds: x.where.frames && ([x.where.frames[0] / fps, x.where.frames[1] / fps] as [number, number]) }
      findings.push({ ...x, id: findingId(x.source, where.file, where.about, x.what), where })
    }
    for (const t of r.threw) (t.waits ? waits : broke).push({ check: t.check, file: file?.path ?? null, says: t.says })
  }
  const job = (contract: Contract | null, deliverables: string[], files: FileFacts[]): Job => ({ root, brief, briefText: null, contract, project, moment: at, deliverables, files, run: runIn(root) })
  const dialogue: NonNullable<Report["dialogue"]> = {}
  const verdicts: GoalVerdict[] = []
  const allFiles = new Set<string>()
  // a composition or a story named: the world source's, and the composition's newest render a file checked like any
  const targets = named.filter((f) => WORLD.test(f))
  // the person's notes' asks on the compositions named, or the project's with --only notes: started first, so they run
  // while the world source does, and read after it; stopped however the world source ends, so a refusal leaves none
  // running
  const notesAhead = notesOf(targets, root, o.world ?? [], o.only)
  const [world, notes] = (() => {
    try {
      return [worldOf(targets, root, o.world ?? [], o.only, new Set(goals.flatMap((g) => checksOf(g, at).map((c) => c.id)))), notesAhead.read()] as const
    } finally {
      notesAhead.stop()
    }
  })()
  findings.push(...world.findings)
  waits.push(...world.waits)
  for (const f of world.files) allFiles.add(f)
  findings.push(...notes.findings)
  waits.push(...notes.waits)
  for (const f of notes.files) allFiles.add(f)
  // a 3D composition's frames stepped and held to the scene's rules, unless the world source read them all and saw none
  const scene = sceneOf(targets, root, o.scene ?? [], o.only, world.flat)
  findings.push(...scene.findings)
  for (const f of scene.files) allFiles.add(f)
  // a model named: measured by the mesh source, never a file the packs read
  const meshes = meshOf(named, root, o.mesh ?? [], o.only)
  findings.push(...meshes.findings)
  for (const f of meshes.files) allFiles.add(f)
  const picked = [...named.filter((f) => !WORLD.test(f) && !MESH.test(f)), ...world.renders]
  for (const contract of goals) {
    const name = contract ? nameOf(contract) : "floor"
    const deliverables = deliverablesOf(contract)
    const wanted = named.length
      ? picked
      : at === "publish" || at === "done"
        ? [...new Set([...deliverables.flatMap((d) => d.split("|")).filter((d) => !d.endsWith("/") && existsSync(path.join(root, d))), ...madeUnder(root)])]
        : []
    const files: FileFacts[] = wanted.filter((f) => existsSync(path.join(root, f)) && statSync(path.join(root, f)).isFile()).map((f) => fileFacts(f, root, at, contract))
    // a render's manifest kept away from its export (`raea render --manifest M`): the one file named reads it
    if (o.manifest && files.length === 1) files[0].manifest = JSON.parse(readFileSync(path.resolve(o.manifest), "utf8")) as FileFacts["manifest"]
    const checks = checksOf(contract, at, o.only)
    const before = findings.length
    const brokeBefore = broke.length
    const j = job(contract, deliverables, files)
    const kept = new Map(files.map((f) => [f.path, REUSED.includes(at) ? keptCheck(f.abs) : null]))
    // a cut's words and its scene asked of the farm together, before its checks run one by one (a cut's check once
    // waited 66 s for its words, then asked for its scene; both are kept on the file's facts, so each check reads them)
    // its floor first, in the background: the longest of its checks (44 s of a 78 s check), measured while the rest run
    if (checks.some((c) => c.id === "floor")) for (const f of files) if (!kept.get(f.path)?.checks.includes("floor")) floorAhead(f)
    const asked: Promise<unknown>[] = []
    if (contract?.kind === "cut") for (const f of files) if (f.kind === "video" && !kept.get(f.path)) for (const p of [f.words(), f.scene()]) asked.push(p.catch(() => {}))
    // and waited for before any check runs: raea's runtime moves no fetch on while a check holds the thread in a spawnSync
    // (the words and scene once waited out the floor's 44 s, then took their own 23 s), while the floor started above runs
    await Promise.all(asked)
    for (const c of checks) {
      if (c.over === "job") keep(contract ? name : null, null, await runOnce([{ check: c, on: j }]))
      else
        for (const f of files) {
          const k = kept.get(f.path)
          // run once, after its render: what it found then stands (its own findings, at this goal)
          if (k?.checks.includes(c.id)) findings.push(...k.findings.filter((x) => x.source === c.id || x.source.startsWith(`${c.id}.`)).map((x) => ({ ...x, where: { ...x.where, goal: contract ? name : null } })))
          else keep(contract ? name : null, f, await runOnce([{ check: c, on: f, fps: f.fps }]))
        }
    }
    if (checks.some(c => c.id === "words")) for (const f of files) {
      const k = kept.get(f.path)
      const speech = k?.checks.includes("words") ? k.dialogue : f.dialogue
      if (speech) dialogue[f.path] = speech
    }
    const mine = findings.slice(before)
    const errors = mine.filter((x) => x.severity === "error").length
    for (const f of files) allFiles.add(f.path)
    verdicts.push({ name, kind: contract?.kind ?? "floor", step: contract?.step ?? null, after: contract?.after ?? [], passed: errors === 0 && broke.length === brokeBefore, errors, warnings: mine.filter((x) => x.severity === "warn").length, checks: checks.map((c) => c.id), files: files.map((f) => f.path) })
  }
  findings.sort((a, b) => (a.where.file ?? "").localeCompare(b.where.file ?? "") || (a.where.seconds?.[0] ?? -1) - (b.where.seconds?.[0] ?? -1))
  // printed and saved whole: no finding holds half a character (one once broke the check as it printed)
  findings.splice(0, findings.length, ...collapse(heldOver(findings, world.held)).map((x) => ({ ...x, what: wellFormed(x.what), fix: x.fix && wellFormed(x.fix) })))
  const errors = findings.filter((x) => x.severity === "error").length
  return {
    object: "goal.check",
    at,
    goals: verdicts,
    ...(Object.keys(dialogue).length ? {dialogue} : {}),
    root,
    when: Math.floor(Date.now() / 1000),
    passed: errors === 0 && broke.length === 0,
    errors,
    warnings: findings.filter((x) => x.severity === "warn").length,
    files: [...allFiles].sort(),
    checks: [...new Set([...(targets.length ? ["world"] : []), ...(notes.asks.length ? ["notes"] : []), ...(scene.files.length ? ["scene"] : []), ...(meshes.files.length ? ["mesh"] : []), ...verdicts.flatMap((v) => v.checks)])],
    findings,
    waits,
    broke,
    plan: planOf(all),
    asks: notes.asks,
    fixed: [],
  }
}

/** the report written where the review, the hook and raea cloud read it: review/goal.json, and FILE.check.json beside
 *  each file named */
function writeReport(r: Report, named: string[]) {
  const dir = path.join(r.root, "review")
  mkdirSync(dir, { recursive: true })
  writeFileSync(path.join(dir, "goal.json"), `${JSON.stringify(r, null, 1)}\n`)
  for (const f of named) {
    const mine = r.findings.filter((x) => x.where.file === f)
    const incomplete = [...r.broke,...r.waits].filter(t => t.file === f)
    const checks = r.checks.filter(id => !incomplete.some(t => t.check === id))
    writeFileSync(`${media.stem(path.join(r.root, f))}.check.json`, `${JSON.stringify({ object: "goal.check.file", v: 2, protectedTakes: TAKE_CHECK_VERSION, at: r.at, file: f, passed: !r.broke.some(t => t.file === f) && !mine.some((x) => x.severity === "error"), checks, dialogue: r.dialogue?.[f], findings: mine }, null, 1)}\n`)
  }
}

const secs = (s: [number, number] | null) => (!s ? "" : s[1] - s[0] <= 0.1 ? `${s[0].toFixed(1)} s  ` : `${s[0].toFixed(1)}-${s[1].toFixed(1)} s  `)
/** the report as a person or an agent reads it */
export function text(r: Report): string {
  const t: string[] = []
  for (const p of r.plan) t.push(`PLAN  ${p}`)
  for (const { severity, source, where, what, fix, status, since } of r.findings) {
    if (severity === "note" && r.at === "edit") continue
    const carried = status === "carried" ? ` (carried since ${since})` : ""
    t.push(`${severity === "error" ? "ERROR" : severity === "warn" ? "WARN " : "NOTE "} ${r.goals.length > 1 && where.goal ? `${where.goal}/` : ""}${source}${where.file ? ` ${where.file}` : ""}  ${secs(where.seconds)}${what}${carried}${fix ? `\n      fix: ${fix}` : ""}`)
  }
  for (const { source, where, what } of r.fixed) t.push(`FIXED ${source}${where.file ? ` ${where.file}` : ""}  ${what}`)
  for (const w of r.waits) t.push(`WAITS ${w.check}${w.file ? ` ${w.file}` : ""}  ${w.says}`)
  for (const b of r.broke) t.push(`BROKE ${b.check}${b.file ? ` ${b.file}` : ""}  ${b.says}`)
  for (const a of r.asks ?? []) t.push(`ASK   ${a}`)
  if (r.goals.length > 1) for (const g of r.goals) t.push(`${g.passed ? "ok  " : "open"} goal ${g.name} (${g.kind}${g.step ? `, step ${g.step}` : ""}${g.after.length ? `, after ${g.after.join(", ")}` : ""}): ${g.errors} errors, ${g.warnings} warnings`)
  const kinds = r.goals.map((g) => (r.goals.length > 1 ? g.name : g.kind)).join(", ")
  t.push(`${r.passed ? "PASSED" : "FAILED"}  raea check --at ${r.at} (${kinds}): ${r.files.length} file${r.files.length === 1 ? "" : "s"}, ${r.checks.length} checks, ${r.errors} errors, ${r.warnings} warnings${r.waits.length ? `, ${r.waits.length} waiting` : ""}; review/goal.json`)
  return t.join("\n")
}


const USAGE = `raea check [FILE...] [--at edit|render|publish|done] [--goal NAME] [--only ID,...] [--json]
raea check EDIT.tsx|NAME.story.ts [--composition ID] [--render OUT | --no-render] [--only ID,...] [--frames N|A-B] [--clearance M] [--real KEY]... [--fine KEY]... [--json]
raea check EDIT.tsx --world [--composition ID] [--frames N|A-B|A,B] [--find JSON] [--no-layout] [--render OUT | --no-render] [--json]
  either check takes --since ENTRY, --open and --about NAME
raea goal tasks [DIR] [--json] | raea goal tasks [DIR] --apply EDITS.json|-
raea make place FILE [--at S[,S...]] [--box WxH]
raea check TAKE IN-OUT [IN-OUT...]
raea check TAKE [TAKE...] -o NAME.points.json`

export async function main(argv: string[]): Promise<number> {
  const [verb, ...a] = argv
  if (verb === "check" && a.some((x) => SPAN.test(x))) return pointsMain(a)
  if (verb === "check" && /\.points\.json$/.test(flag(a, "-o") ?? "")) return gapsMain(a)
  if (verb === "check" && a.includes("--world")) return worldFacts(a)
  if (verb === "check") {
    const at = (flag(a, "--at") ?? "done") as Moment
    if (!MOMENTS.includes(at)) {
      console.error(`raea check: --at is one of ${MOMENTS.join(", ")}`)
      return 2
    }
    const files = positional(a, ["--at", "--only", "--manifest", "--goal", "--render", "--since", "--about", ...SCENE_FLAGS, ...MESH_FLAGS.filter(([, v]) => v).map(([f]) => f)])
    const comp = flag(a, "--composition")
    const out = flag(a, "--render")
    const world = [...(comp ? ["--composition", comp] : []), ...(out ? ["--render", path.resolve(out)] : []), ...(a.includes("--no-render") ? ["--no-render"] : [])]
    let r: Report
    try {
      const scene = sceneFlags(a)
      const mesh = MESH_FLAGS.flatMap(([f, valued]) => (!valued ? (a.includes(f) ? [f] : []) : flag(a, f) === undefined ? [] : [f, f === "--fit" ? path.resolve(flag(a, f) as string) : (flag(a, f) as string)]))
      r = await goalCheck({ files, at, goal: flag(a, "--goal"), only: flag(a, "--only")?.split(",").filter(Boolean), manifest: flag(a, "--manifest"), world, scene, mesh })
    } catch (e) {
      console.error(`raea check: ${(e as Error).message}`)
      return 2
    }
    writeReport(r, r.files.filter((f) => !WORLD.test(f) && !MESH.test(f) && files.some((n) => path.resolve(n) === path.join(r.root, f))))
    // kept in the project's record, the one writer beside the renders' (DR3), and set against the entry before
    const since = flag(a, "--since")
    const kept = checkSource("record", [path.join(r.root, "review", "goal.json"), ...(since ? ["--since", since] : [])], r.root)
    if ("refused" in kept) {
      console.error(`raea check: ${kept.refused}`)
      return 2
    }
    const entries = kept.report.entries as Kept[]
    // where the record is, said in the report and in words: null where none is kept, so nothing here is new or carried
    const record = (kept.report.record as string | null) ?? null
    const shown = marked(r, entries, { open: a.includes("--open"), about: flag(a, "--about") })
    writeFileSync(path.join(r.root, "review", "goal.json"), `${JSON.stringify({ ...marked(r, entries), record }, null, 1)}\n`)
    const where = record ? `kept in ${record} as ${entries.map((e) => e.id).join(", ")}` : `no record kept: ${r.root} has no brief.ts and is in no raea project (.raea/project), so nothing is set against the check before`
    console.log(a.includes("--json") ? JSON.stringify({ ...shown, record }, null, 1) : `${text(shown)}\n${where}`)
    return r.passed ? 0 : 1
  }
  if (verb === "tasks") return tasksMain(a)
  if (verb === "place") {
    const file = positional(a, ["--at", "--box", "-o"])[0]
    if (!file || !existsSync(file)) return usage()
    const box = (flag(a, "--box") ?? "840x110").split("x").map(Number) as [number, number]
    if (box.length !== 2 || !box.every((v) => v > 0)) {
      console.error("raea make place: --box is WxH in a 1080-wide frame's pixels, like 840x110")
      return 2
    }
    let at = flag(a, "--at")?.split(",").map(Number).filter(Number.isFinite)
    if (!at?.length && kindOf(file) === "video") {
      const len = media.seconds(file) ?? 1
      const n = Math.min(12, Math.max(1, Math.floor(len)))
      at = Array.from({ length: n }, (_, i) => Math.round(((i + 0.5) * len * 100) / n) / 100)
    }
    const { scenes } = await media.scene(path.resolve(file), at)
    const rep = placeReport(file, scenes, box)
    console.log(`${path.basename(file)}${at?.length ? ` at ${at.join(", ")} s` : ""}: the clearest places for a ${box[0]}x${box[1]} box in a ${rep.frame?.join("x")} frame, best first`)
    for (const p of rep.places) console.log(`  left ${p.left} px, top ${p.top} px (${p.at})  cost ${p.cost}${p.covers.length ? `  covers ${p.covers.join(", ")}` : "  clear"}`)
    const o = flag(a, "-o")
    if (o) writeFileSync(o, JSON.stringify(rep, null, 1))
    return 0
  }
  return usage()
}

/** an entry the record source kept: each finding's status by id, against the entry before, and what that one had fixed */
export type Kept = { id: string; of: string; against: string | null; status: Record<string, { status: "new" | "carried"; since: string | null; was?: string[] }>; fixed: unknown[] }

/** the report as the record sees it: each finding new or carried since when, and what was fixed (none with `open`, only
 *  what stands); `about` keeps the findings about one part or text, by name or key */
export function marked(r: Report, kept: Kept[], o: { open?: boolean; about?: string } = {}): Report {
  const status = new Map(kept.flatMap((e) => Object.entries(e.status)))
  const of = (x: Finding) => !o.about || x.where.about.some((t) => t.name === o.about || t.key === o.about)
  const fixed = o.open ? [] : kept.flatMap((e) => e.fixed.map((v) => readFinding(v))).filter((x): x is Finding => !!x && of(x))
  return { ...r, findings: r.findings.filter(of).map((x) => ({ ...x, ...status.get(x.id) })), fixed }
}

function usage(): number {
  console.error(USAGE)
  return 2
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then(
    (c) => process.exit(c),
    (e) => {
      console.error(`raea goal: ${e instanceof media.Unmet ? "" : "broke: "}${(e as Error).message}`)
      process.exit(e instanceof media.Unmet ? 1 : 2)
    },
  )
}
