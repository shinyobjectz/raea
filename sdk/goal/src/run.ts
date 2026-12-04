// `raea goal` (docs/goal.feature): every rule each goal of brief.ts is held to, run at one of four moments, on raea's
// own engine (raea's Rust runs this file with Node's core) or under node on a box. A brief's `goal` is one goal or
// several in order (a workflow): each is checked alone, and the report says each one's verdict and the whole's.
//
//   raea goal check [FILE...] [--at edit|render|publish|done] [--goal NAME] [--only ID,...] [--manifest M] [--json]
//       (EDIT.tsx --at edit --manifest OUT.plan.json: one cut of the composition checked on its plan, `raea render
//       --plan`, before it's drawn: plan.ts. Only that cut's file checks run, only what the plan knows exactly is an
//       error, and a check that can't run waits, so exit 1 always names something in the cut to fix)
//       the project is the folder with brief.ts (from FILE's folder or this one, upwards); its goals are brief.ts's
//       `goal`, and with none, the floor (every made video looked at, its faces whole and its text big enough). The
//       files are the ones named, else (publish, done) every deliverable and every video or still made under out/.
//       Each check whose moments include --at (done by default) runs: a file check on each file, a job check once.
//       Every project is also held to `registered` (every raea file reached from brief.ts). Writes review/goal.json
//       (and FILE.check.json beside each file named) and prints each finding. Exit 1 on an error, 2 when it can't run
//       (brief.ts doesn't load). A check that needs what this machine hasn't (a scene reader, a transcriber) waits, and
//       says what for; it holds nothing.
//   raea goal tasks [DIR] [--json] | --apply EDITS.json|-   the brief's plan as tasks, and edits written back (tasks.ts)
//   raea goal seen FILE "WHAT" [--surprise "S s: WHAT"]    what was seen of FILE as it is now, and its surprise
//   raea goal judge [--goal NAME]        a goal's `says` rules judged now (review/judge/); raea goal check asks it itself
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { type Check, type Finding, type Moment, MOMENTS, runOnce, type Threw } from "raea/check"
import { type Contract, type Goals, goalsOf, momentsOf, nameOf, packsOf, saysOf, unknownPacks } from "./contract.ts"
import { fileFacts, type FileFacts, type Job, kindOf, planFacts, runIn } from "./facts.ts"
import { COMPOSITION, ON_PLAN_WARNS, PLAN_SOFT } from "./plan.ts"
import * as media from "./media.ts"
import { registeredPack } from "./packs/job.ts"
import { tastePack } from "./packs/taste.ts"
import { loadProject, type Project } from "./project.ts"
import { judge } from "./packs/goal.ts"
import { PACK_CHECKS } from "./packs/index.ts"
import { second } from "./packs/look.ts"
import { deliverablesOf } from "./packs/job.ts"
import { bookkeeping } from "./packs/naming.ts"
import { placeReport } from "./packs/place.ts"
import { tasksMain } from "./tasks.ts"

/** the checks every project is held to once, whatever its goals */
const ALWAYS: Check[] = [registeredPack, tastePack]

/** a finding as `raea goal check` reports it: its goal, its check, the file it's in, and where in it */
export type Said = { goal: string | null; check: string; level: Finding["level"]; file: string | null; seconds: [number, number] | null; says: string; fix: string | null; by: string }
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
  findings: Said[]
  /** checks that couldn't run here, and what they wait for */
  waits: { check: string; file: string | null; says: string }[]
  /** checks that broke: a fault in the check, which fails the run */
  broke: { check: string; file: string | null; says: string }[]
  /** the goals' own problems (doctor), said before anything runs */
  plan: string[]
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
export async function goalsIn(root: string): Promise<{ goals: Contract[]; brief: string | null; project: Project }> {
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
  const all = [...packsOf(contract).flatMap((p) => PACK_CHECKS[p]), ...((contract?.checks ?? []) as Check[])]
  const seen = new Set<string>()
  return all.filter((c) => {
    if (!c?.id || seen.has(c.id) || !c.once) return false
    seen.add(c.id)
    return momentsOf(c).includes(at) && (!only?.length || only.includes(c.id))
  })
}

/** what doctor says of the goals before anything runs */
function planOf(goals: Contract[]): string[] {
  // core/brief's doctor, from raea's Rust (it keeps the types): RAEA_GOAL_DOCTOR
  let doctor: string[] = []
  try {
    doctor = JSON.parse(process.env.RAEA_GOAL_DOCTOR ?? "[]")
  } catch {}
  const out = [...doctor]
  for (const c of goals) {
    const at = goals.length > 1 ? `${nameOf(c)}: ` : ""
    out.push(...unknownPacks(c).map((k) => `${at}packs.${k}: raea has no pack of that name (raea goal check --json lists them)`))
    for (const k of (c.checks ?? []) as unknown[]) if (!k || typeof (k as Check).id !== "string") out.push(`${at}checks: each is a check() imported from the project's checks/ folder`)
  }
  return out
}

export async function goalCheck(o: { files?: string[]; at?: Moment; goal?: string; only?: string[]; cwd?: string; manifest?: string }): Promise<Report> {
  const at = o.at ?? "done"
  const cwd = o.cwd ?? process.cwd()
  const root = rootOf(o.files?.length ? path.dirname(path.resolve(cwd, o.files[0])) : cwd) ?? cwd
  const { goals: all, brief, project } = await goalsIn(root)
  if (o.goal && !all.some((g) => nameOf(g) === o.goal)) throw new Error(`no goal is named ${o.goal}: ${all.map(nameOf).join(", ") || "the brief has none"}`)
  const goals: (Contract | null)[] = all.length ? all.filter((g) => !o.goal || nameOf(g) === o.goal) : [null]
  const named = (o.files ?? []).map((f) => path.relative(root, path.resolve(cwd, f)))
  const findings: Said[] = []
  const waits: Report["waits"] = []
  const broke: Report["broke"] = []
  const keep = (goal: string | null, file: FileFacts | null, r: { findings: Finding[]; threw: Threw[] }) => {
    const fps = file?.fps ?? 30
    for (const x of r.findings) {
      // on a plan, what's read from the source frames or held against the takes' words is told, not held (ON_PLAN_WARNS)
      const soft = file?.plan && x.level === "error" && ON_PLAN_WARNS.has(x.check)
      findings.push({ goal, check: x.check, level: soft ? "warn" : x.level, file: file?.path ?? (x.about[0]?.name ?? null), seconds: x.frames ? [x.frames[0] / fps, x.frames[1] / fps] : null, says: soft ? `${x.says}${PLAN_SOFT}` : x.says, fix: x.fix, by: x.by })
    }
    // on a plan, a check that couldn't run (the farm busy or down, a frame that wouldn't extract) waits: nothing in the
    // cut to fix, and the render's own check runs it again
    for (const t of r.threw) (t.waits || file?.plan ? waits : broke).push({ check: t.check, file: file?.path ?? null, says: t.waits || !file?.plan ? t.says : `couldn't check the plan, so the render's check holds it: ${t.says}` })
  }
  const job = (contract: Contract | null, deliverables: string[], files: FileFacts[]): Job => ({ root, brief, briefText: null, contract, project, moment: at, deliverables, files, run: runIn(root) })
  // a composition named with a manifest: one of its cuts checked on its plan (`raea render --plan`), before it's drawn
  // (plan.ts). It holds that cut alone: the project's own checks and the goals' job checks (the count, the brief's
  // quotes) are the render's and publish's to hold, never a reason not to draw one cut
  const planned = cutPlan(o.manifest, named, cwd)
  // the project's own: once, whatever its goals
  const once = planned ? [] : ALWAYS.filter((c) => momentsOf(c).includes(at) && (!o.only?.length || o.only.includes(c.id)))
  for (const c of once) keep(null, null, await runOnce([{ check: c, on: job(null, [], []) }]))
  const verdicts: GoalVerdict[] = []
  const allFiles = new Set<string>()
  for (const contract of goals) {
    const name = contract ? nameOf(contract) : "floor"
    const deliverables = deliverablesOf(contract)
    const wanted = named.length
      ? named
      : at === "publish" || at === "done"
        ? [...new Set([...deliverables.flatMap((d) => d.split("|")).filter((d) => !d.endsWith("/") && existsSync(path.join(root, d))), ...madeUnder(root)])]
        : []
    // a cut's plan (above), else a render's manifest kept away from its export (`raea render --manifest M`): the one
    // file named reads it
    const files: FileFacts[] = planned
      ? [planFacts(planned.manifest, planned.abs, root, at, contract)]
      : wanted.filter((f) => existsSync(path.join(root, f)) && statSync(path.join(root, f)).isFile()).map((f) => fileFacts(f, root, at, contract))
    if (o.manifest && !planned && files.length === 1) {
      files[0].manifest = JSON.parse(readFileSync(path.resolve(cwd, o.manifest), "utf8")) as FileFacts["manifest"]
      files[0].fps = files[0].manifest?.fps ?? files[0].fps
    }
    const checks = checksOf(contract, at, o.only).filter((c) => !planned || c.over !== "job")
    const before = findings.length
    const brokeBefore = broke.length
    const j = job(contract, deliverables, files)
    for (const c of checks) {
      if (c.over === "job") keep(contract ? name : null, null, await runOnce([{ check: c, on: j }]))
      else for (const f of files) keep(contract ? name : null, f, await runOnce([{ check: c, on: f, fps: f.fps }]))
    }
    const mine = findings.slice(before)
    const errors = mine.filter((x) => x.level === "error").length
    for (const f of files) allFiles.add(f.path)
    verdicts.push({ name, kind: contract?.kind ?? "floor", step: contract?.step ?? null, after: contract?.after ?? [], passed: errors === 0 && broke.length === brokeBefore, errors, warnings: mine.filter((x) => x.level === "warn").length, checks: checks.map((c) => c.id), files: files.map((f) => f.path) })
  }
  findings.sort((a, b) => (a.file ?? "").localeCompare(b.file ?? "") || (a.seconds?.[0] ?? -1) - (b.seconds?.[0] ?? -1))
  const errors = findings.filter((x) => x.level === "error").length
  return {
    object: "goal.check",
    at,
    goals: verdicts,
    root,
    when: Math.floor(Date.now() / 1000),
    passed: errors === 0 && broke.length === 0,
    errors,
    warnings: findings.filter((x) => x.level === "warn").length,
    files: [...allFiles].sort(),
    checks: [...new Set([...once.map((c) => c.id), ...verdicts.flatMap((v) => v.checks)])],
    findings,
    waits,
    broke,
    plan: planOf(all),
  }
}

/** a composition's plan: `--manifest` naming a plan (or any manifest) with one composition named */
export function cutPlan(manifest: string | undefined, named: string[], cwd = process.cwd()): { abs: string; manifest: FileFacts["manifest"] & object } | null {
  if (!manifest || named.length !== 1 || !COMPOSITION.test(named[0])) return null
  const abs = path.resolve(cwd, manifest)
  return { abs, manifest: JSON.parse(readFileSync(abs, "utf8")) }
}

/** written whole or not at all: plans of several cuts are checked at once, each writing review/goal.json */
const writeWhole = (p: string, text: string) => {
  const tmp = `${p}.${process.pid}.tmp`
  writeFileSync(tmp, text)
  renameSync(tmp, p)
}

/** the report written where the review, the hook and raea cloud read it: review/goal.json, and FILE.check.json beside
 *  each file named (a plan's beside the plan: OUT.plan.check.json) */
export function writeReport(r: Report, named: string[], plan?: string) {
  const dir = path.join(r.root, "review")
  mkdirSync(dir, { recursive: true })
  writeWhole(path.join(dir, "goal.json"), `${JSON.stringify(r, null, 1)}\n`)
  const one = (f: string, out: string) => {
    const mine = r.findings.filter((x) => x.file === f)
    writeWhole(out, `${JSON.stringify({ object: "goal.check.file", at: r.at, file: f, passed: !mine.some((x) => x.level === "error"), findings: mine }, null, 1)}\n`)
  }
  for (const f of named) one(f, `${media.stem(path.join(r.root, f))}.check.json`)
  if (plan) for (const f of r.files) one(f, `${media.stem(plan)}.check.json`)
}

const secs = (s: [number, number] | null) => (!s ? "" : s[1] - s[0] <= 0.1 ? `${s[0].toFixed(1)} s  ` : `${s[0].toFixed(1)}-${s[1].toFixed(1)} s  `)
/** the report as a person or an agent reads it */
export function text(r: Report): string {
  const t: string[] = []
  for (const p of r.plan) t.push(`PLAN  ${p}`)
  for (const x of r.findings) {
    if (x.level === "note" && r.at === "edit") continue
    t.push(`${x.level === "error" ? "ERROR" : x.level === "warn" ? "WARN " : "NOTE "} ${r.goals.length > 1 && x.goal ? `${x.goal}/` : ""}${x.check}${x.file ? ` ${x.file}` : ""}  ${secs(x.seconds)}${x.says}${x.fix ? `\n      fix: ${x.fix}` : ""}`)
  }
  for (const w of r.waits) t.push(`WAITS ${w.check}${w.file ? ` ${w.file}` : ""}  ${w.says}`)
  for (const b of r.broke) t.push(`BROKE ${b.check}${b.file ? ` ${b.file}` : ""}  ${b.says}`)
  if (r.goals.length > 1) for (const g of r.goals) t.push(`${g.passed ? "ok  " : "open"} goal ${g.name} (${g.kind}${g.step ? `, step ${g.step}` : ""}${g.after.length ? `, after ${g.after.join(", ")}` : ""}): ${g.errors} errors, ${g.warnings} warnings`)
  const kinds = r.goals.map((g) => (r.goals.length > 1 ? g.name : g.kind)).join(", ")
  t.push(`${r.passed ? "PASSED" : "FAILED"}  goal check --at ${r.at} (${kinds}): ${r.files.length} file${r.files.length === 1 ? "" : "s"}, ${r.checks.length} checks, ${r.errors} errors, ${r.warnings} warnings${r.waits.length ? `, ${r.waits.length} waiting` : ""}; review/goal.json`)
  return t.join("\n")
}

function flag(a: string[], name: string): string | undefined {
  const i = a.indexOf(name)
  return i >= 0 ? a[i + 1] : undefined
}
const positional = (a: string[], valued: string[]) => a.filter((x, i) => !x.startsWith("-") && !valued.includes(a[i - 1] ?? ""))

const USAGE = `raea goal check [FILE...] [--at edit|render|publish|done] [--goal NAME] [--only ID,...] [--manifest M] [--json]
raea goal check EDIT.tsx --at edit --manifest OUT.plan.json   (a cut checked on its plan, raea render --plan, before it's drawn)
raea goal tasks [DIR] [--json] | raea goal tasks [DIR] --apply EDITS.json|-
raea goal seen FILE   (its contact sheet and its frames at full size, to look at)
raea goal seen FILE "what you see and would change" --look "its design at full size, beside a reference" [--surprise "SECONDS s: what it is"]
raea goal judge [--goal NAME]
raea make place FILE [--at S[,S...]] [--box WxH]`

export async function main(argv: string[]): Promise<number> {
  const [verb, ...a] = argv
  if (verb === "check") {
    const at = (flag(a, "--at") ?? "done") as Moment
    if (!MOMENTS.includes(at)) {
      console.error(`raea goal check: --at is one of ${MOMENTS.join(", ")}`)
      return 2
    }
    const files = positional(a, ["--at", "--only", "--manifest", "--goal"])
    let r: Report
    try {
      r = await goalCheck({ files, at, goal: flag(a, "--goal"), only: flag(a, "--only")?.split(",").filter(Boolean), manifest: flag(a, "--manifest") })
    } catch (e) {
      console.error(`raea goal check: ${(e as Error).message}`)
      return 2
    }
    const plan = cutPlan(flag(a, "--manifest"), files.map((n) => path.relative(r.root, path.resolve(n))))
    writeReport(r, r.files.filter((f) => files.some((n) => path.resolve(n) === path.join(r.root, f))), plan?.abs)
    console.log(a.includes("--json") ? JSON.stringify(r, null, 1) : text(r))
    return r.passed ? 0 : 1
  }
  if (verb === "tasks") return tasksMain(a)
  if (verb === "seen") {
    const [file, said] = positional(a, ["--surprise", "--look"])
    if (!file || !existsSync(file)) return usage()
    if (!said?.trim()) {
      const sheet = media.sheet(path.resolve(file))
      const full = kindOf(path.resolve(file)) === "video" ? media.looks(path.resolve(file)) : []
      // on raea cloud (where Clef-Omni is paid for), a second opinion on the whole cut with its sound: never the look itself
      const op = full.length && process.env.RAEA_AGENT_KEY && process.env.RAEA_API ? second(path.resolve(file)) : null
      if (op) console.log(`a second opinion (clef watched and heard all of it and answered a list of checks; a FOUND is a fix or a reason it's wrong; how it looks is still yours to judge, on the frames):\n${op}`)
      console.log(`${sheet}\n${full.join("\n")}\nlook at every frame of the sheet for what happens, and open each full-size frame for how it looks (type, captions, cards, the end: beside a reference ad's frame, not from the sheet), then: raea goal seen ${file} "what you see and would change"${full.length ? ' --look "its design at full size, beside a reference, and what you changed"' : ""}`)
      return 0
    }
    const abs = path.resolve(file)
    const sheet = `${media.stem(abs)}.sheet.jpg`
    if (kindOf(abs) === "video" && !media.freshBeside(abs, "sheet.jpg")) {
      console.error(`raea goal seen: ${path.basename(file)} has no sheet since its last render: raea goal seen ${file}, and look at it first`)
      return 1
    }
    const [st, surprise, look] = [statSync(abs), flag(a, "--surprise"), flag(a, "--look")?.trim()]
    if (kindOf(abs) === "video" && (!look || !media.looksFresh(abs))) {
      console.error(`raea goal seen: ${path.basename(file)}'s design isn't judged yet: raea goal seen ${file} makes its frames at full size; open them, then say --look "its type, captions and cards beside a reference, and what you changed"`)
      return 1
    }
    writeFileSync(`${media.stem(abs)}.seen.json`, `${JSON.stringify({ video: path.basename(abs), render: `${Math.round(st.mtimeMs)} ${st.size}`, sheet: path.basename(sheet), seen: said.trim(), ...(look ? { look } : {}), ...(surprise ? { surprise } : {}), at: new Date().toISOString() }, null, 1)}\n`)
    console.log(`${media.stem(path.basename(abs))}.seen.json: seen as it is now`)
    return 0
  }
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
  if (verb === "judge") {
    const root = rootOf(process.cwd())
    const { goals } = root ? await goalsIn(root) : { goals: [] as Contract[] }
    const name = flag(a, "--goal")
    const said = goals.filter((g) => (name ? nameOf(g) === name : true) && saysOf(g).length)
    if (!root || said.length !== 1) {
      console.error(`raea goal judge: ${!root ? "no brief.ts here or above" : !said.length ? `no goal${name ? ` named ${name}` : ""} here has \`says\` rules` : `several goals have \`says\` rules (${said.map(nameOf).join(", ")}): name one with --goal`}`)
      return 2
    }
    const v = await judge(said[0], root)
    for (const [id, r] of Object.entries(v.rules)) console.log(`${r?.pass ? "ok  " : "open"} ${id}: ${r?.why ?? ""}`)
    return 0
  }
  return usage()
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
