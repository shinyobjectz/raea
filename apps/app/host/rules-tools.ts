// The rules tools as an agent calls them (src/acp/protocol.ts rules_read, rule_add), answered by the host
// whether or not a page is open (acp/hub.ts), from the same files Fingerprint › Rules shows (rules.ts). An agent reads
// every rule its work follows and adds the person's standing preferences to the project (never to the person's own taste:
// they move a rule up when it should hold everywhere). Nothing holds its work to them inside its loop: raea's one check runs
// after each render (raea docs/check.feature), and the person reviews the rest.
import { execFile } from "node:child_process"
import { existsSync } from "node:fs"
import path from "node:path"
import { fingerprint, type Judge } from "./fingerprint.ts"
import { existingProjectDir } from "./projects.ts"
import { applying, change, type Place, raeaReader, type Reader, type RuleRow, rulesOf, today } from "./rules.ts"
import { putRule } from "./rules-file.ts"
import { axesOf } from "./rules-train.ts"
import { checkOf, FORMS, validCheck } from "./taste.ts"
import { root, slug } from "./workspace.ts"
import { osWords } from "../src/lib/machine.ts"

export const RULES_TOOLS = new Set(["rules_read", "rule_add"])

export type Exec = (cmd: string, args: string[], o: { cwd?: string; timeout: number }) => Promise<{ code: number; out: string }>

const exec: Exec = (cmd, args, o) =>
  new Promise((ok) =>
    execFile(cmd, args, { cwd: o.cwd, timeout: o.timeout, maxBuffer: 16 << 20 }, (e, out, err) => {
      const code = e ? (typeof (e as { code?: unknown }).code === "number" ? ((e as { code: number }).code) : 127) : 0
      ok({ code, out: `${out ?? ""}${err ? `\n${err}` : ""}` })
    }),
  )

export interface Ctx {
  cwd: string
  agent: string
  workspace?: string
  project?: string
}

export interface Deps {
  reader: Reader
  exec: Exec
  /** the fingerprint that judges the project, and its axes */
  judge: (ctx: Ctx) => Promise<Judge | null>
  axes: (fp: string) => string[]
  /** the session's workspace folder and project folder, as they are on this computer */
  folders: (ctx: Ctx) => Promise<{ ws: string | null; dir: string | null }>
}

/** The session's workspace folder and project folder (none for a workspace's own session). */
async function folders(ctx: Ctx): Promise<{ ws: string | null; dir: string | null }> {
  const ws = ctx.workspace && slug(ctx.workspace) ? path.join(await root(), slug(ctx.workspace)) : null
  const has = ws && existsSync(path.join(ws, ".raea/workspace")) ? ws : null
  const dir = ctx.project && !ctx.project.startsWith("ws-") ? await existingProjectDir(ctx.workspace, ctx.project) : null
  return { ws: has, dir }
}

const DEPS: Deps = {
  reader: raeaReader,
  exec,
  judge: (c) => fingerprint({ op: "which", workspace: c.workspace, project: c.project }) as Promise<Judge | null>,
  axes: axesOf,
  folders,
}

const checkWords = (c: RuleRow["check"]) => (c ? `${c.form} ${c.value}` : undefined)

/** A rule as an agent reads it: its words, when, and what checks it. */
const said = (r: RuleRow) => ({
  section: r.section,
  text: r.text,
  ...(r.when ? { when: r.when } : {}),
  ...(r.check ? { check: checkWords(r.check) } : {}),
  ...(r.run ? { run: r.run } : {}),
  ...(r.axis ? { axis: r.axis } : {}),
  ...(r.by ? { by: r.by, ...(r.kept ? {} : { waiting: true }) } : {}),
})

async function read(ctx: Ctx, d: Deps) {
  const { ws, dir } = await d.folders(ctx)
  const files = await Promise.all((await applying(ws, dir, ctx.workspace, ctx.project)).map((p) => rulesOf(p, d.reader)))
  const judge = await d.judge(ctx).catch(() => null)
  return { files, judge, ws, dir }
}

export async function rulesTool(name: string, input: Record<string, unknown>, ctx: Ctx, d: Deps = DEPS): Promise<unknown> {
  if (name === "rules_read") {
    const { files, judge } = await read(ctx, d)
    const levels = files.filter((f) => !f.missing || f.level !== "yours").map((f) => ({ level: f.level, place: f.place, file: f.file, title: f.title, ...(f.error ? { error: f.error } : {}), rules: f.sections.flatMap((s) => s.rules.map(said)) }))
    return {
      rules: levels,
      count: levels.reduce((n, l) => n + l.rules.length, 0),
      ...(judge ? { fingerprint: { judges: judge.name, why: judge.why, axes: d.axes(judge.name) } } : {}),
      how: "Follow every rule, nearest first: the project's, then the workspace's, then the person's own; where two disagree the nearer wins. A rule's when says when it applies. When the person states a standing preference (\"make this a rule\", \"always\", \"never again\"), add it with rule_add: it holds at once, and they keep, edit or drop it in Fingerprint › Rules.",
    }
  }
  if (name === "rule_add") return add(input, ctx, d)
  throw new Error(`no rules tool ${name}`)
}

async function add(input: Record<string, unknown>, ctx: Ctx, d: Deps) {
  const text = typeof input.text === "string" ? input.text.trim().replace(/\s+/g, " ") : ""
  if (!text) throw new Error("rule_add: text is the rule, one plain sentence")
  if (text.length > 300) throw new Error("rule_add: a rule is one sentence; this is over 300 characters")
  const level = input.level ?? (ctx.project?.startsWith("ws-") ? "workspace" : "project")
  if (level !== "project" && level !== "workspace") throw new Error("rule_add: level is project or workspace. The person's own taste is theirs: add it to the project, and they move it up if it should hold everywhere")
  const why = typeof input.why === "string" ? input.why.trim() : ""
  if (!why) throw new Error("rule_add: why is one line on what the person said or did that makes it a rule")
  const raw = input.check && typeof input.check === "object" ? `${(input.check as { form?: unknown }).form} ${(input.check as { value?: unknown }).value}` : input.check
  const check = raw === undefined || raw === null || raw === "" ? undefined : validCheck(raw)
  if (raw !== undefined && raw !== null && raw !== "" && !check) throw new Error(`rule_add: raea can't measure ${JSON.stringify(raw)}; a check is one of ${Object.keys(FORMS).join(", ")} with a number, or leave it out`)
  const { ws, dir } = await d.folders(ctx)
  const home = level === "project" ? dir : ws
  if (!home) throw new Error(level === "project" ? osWords("rule_add: this session has no project folder on this Mac; use level workspace") : osWords("rule_add: this session's workspace isn't on this Mac"))
  const run = typeof input.run === "string" && input.run.trim() ? input.run.trim() : undefined
  if (run && (path.isAbsolute(run) || run.split(/[\\/]/).includes("..") || !existsSync(path.join(home, run)))) throw new Error(`rule_add: run is a script inside the ${level}'s folder, by its path there (${run} isn't one)`)
  const axis = typeof input.axis === "string" && input.axis.trim() ? input.axis.trim() : undefined
  if (axis) {
    const judge = await d.judge(ctx).catch(() => null)
    const axes = judge ? d.axes(judge.name) : []
    if (judge && !axes.includes(axis)) throw new Error(`rule_add: the fingerprint ${judge.name} has no axis ${axis}; it has ${axes.join(", ")}`)
  }
  const section = typeof input.section === "string" && input.section.trim() ? input.section.trim() : "Always"
  const when = typeof input.when === "string" && input.when.trim() ? input.when.trim() : undefined
  const [place] = (await applying(ws, dir, ctx.workspace, ctx.project)).filter((p) => p.level === level)
  if (!place) throw new Error(osWords(`rule_add: this session's ${level} isn't in a workspace on this Mac; use level workspace`))
  await change(
    place,
    (spec, about) => {
      if (spec.sections.some((s) => s.rules.some((r) => r.text === text))) throw new Error(`rule_add: “${text}” is already one of the ${level}'s rules`)
      return { spec: putRule(spec, section, { text, check: checkOf(check) }), about: { ...about, [text]: { by: ctx.agent, why, added: today(), ...(when ? { when } : {}), ...(run ? { run } : {}), ...(axis ? { axis } : {}) } } }
    },
    `rule by ${ctx.agent}: ${text}`,
    d.reader,
  )
  return { added: { level, place: place.place, file: place.file, section, text, ...(when ? { when } : {}), ...(check ? { check } : {}), ...(run ? { run } : {}), ...(axis ? { axis } : {}) }, note: "It holds from now. The person sees it under Waiting for you in Fingerprint › Rules, where they keep it, change it or drop it." }
}
