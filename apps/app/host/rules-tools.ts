// The rules tools as an agent calls them (src/acp/protocol.ts rules_read, rule_add), answered by the host
// whether or not a page is open (acp/hub.ts), from the rules files (rules.ts). An agent reads
// every rule its work follows and adds the person's standing preferences to the project (never to the person's own taste:
// moving a rule up to hold everywhere is the person's call). Nothing holds its work to them inside its loop: raea's one check runs
// after each render (raea docs/check.feature), and the person reviews the rest.
import { execFile } from "node:child_process"
import { existsSync } from "node:fs"
import path from "node:path"
import { existingProjectDir } from "./projects.ts"
import { applying, change, type Place, raeaReader, type Reader, type RuleRow, rulesOf, today } from "./rules.ts"
import { putRule } from "./rules-file.ts"
import { checkOf, FORMS, validCheck } from "./taste.ts"
import { root, slug } from "./workspace.ts"
import { osWords } from "../src/lib/machine.ts"
import { say } from "../../../zoo/prompts.ts"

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
  ...(r.by ? { by: r.by, ...(r.kept ? {} : { waiting: true }) } : {}),
})

async function read(ctx: Ctx, d: Deps) {
  const { ws, dir } = await d.folders(ctx)
  const files = await Promise.all((await applying(ws, dir, ctx.workspace, ctx.project)).map((p) => rulesOf(p, d.reader)))
  return { files, ws, dir }
}

export async function rulesTool(name: string, input: Record<string, unknown>, ctx: Ctx, d: Deps = DEPS): Promise<unknown> {
  if (name === "rules_read") {
    const { files } = await read(ctx, d)
    const levels = files.filter((f) => !f.missing || f.level !== "yours").map((f) => ({ level: f.level, place: f.place, file: f.file, title: f.title, ...(f.error ? { error: f.error } : {}), rules: f.sections.flatMap((s) => s.rules.map(said)) }))
    return {
      rules: levels,
      count: levels.reduce((n, l) => n + l.rules.length, 0),
      how: say("tool.feed.rules_read.how"),
    }
  }
  if (name === "rule_add") return add(input, ctx, d)
  throw new Error(`no rules tool ${name}`)
}

async function add(input: Record<string, unknown>, ctx: Ctx, d: Deps) {
  const text = typeof input.text === "string" ? input.text.trim().replace(/\s+/g, " ") : ""
  if (!text) throw new Error(say("tool.feed.refused.rule.text"))
  if (text.length > 300) throw new Error(say("tool.feed.refused.rule.long"))
  const level = input.level ?? (ctx.project?.startsWith("ws-") ? "workspace" : "project")
  if (level !== "project" && level !== "workspace") throw new Error(say("tool.feed.refused.rule.level"))
  const why = typeof input.why === "string" ? input.why.trim() : ""
  if (!why) throw new Error(say("tool.feed.refused.rule.why"))
  const raw = input.check && typeof input.check === "object" ? `${(input.check as { form?: unknown }).form} ${(input.check as { value?: unknown }).value}` : input.check
  const check = raw === undefined || raw === null || raw === "" ? undefined : validCheck(raw)
  if (raw !== undefined && raw !== null && raw !== "" && !check) throw new Error(say("tool.feed.refused.rule.check", { check: JSON.stringify(raw), forms: Object.keys(FORMS).join(", ") }))
  const { ws, dir } = await d.folders(ctx)
  const home = level === "project" ? dir : ws
  if (!home) throw new Error(level === "project" ? osWords(say("tool.feed.refused.rule.no_project_folder")) : osWords(say("tool.feed.refused.rule.no_workspace_folder")))
  const run = typeof input.run === "string" && input.run.trim() ? input.run.trim() : undefined
  if (run && (path.isAbsolute(run) || run.split(/[\\/]/).includes("..") || !existsSync(path.join(home, run)))) throw new Error(say("tool.feed.refused.rule.run", { level, run }))
  const section = typeof input.section === "string" && input.section.trim() ? input.section.trim() : "Always"
  const when = typeof input.when === "string" && input.when.trim() ? input.when.trim() : undefined
  const [place] = (await applying(ws, dir, ctx.workspace, ctx.project)).filter((p) => p.level === level)
  if (!place) throw new Error(osWords(say("tool.feed.refused.rule.no_place", { level })))
  await change(
    place,
    (spec, about) => {
      if (spec.sections.some((s) => s.rules.some((r) => r.text === text))) throw new Error(say("tool.feed.refused.rule.have", { text, level }))
      return { spec: putRule(spec, section, { text, check: checkOf(check) }), about: { ...about, [text]: { by: ctx.agent, why, added: today(), ...(when ? { when } : {}), ...(run ? { run } : {}) } } }
    },
    `rule by ${ctx.agent}: ${text}`,
    d.reader,
  )
  return { added: { level, place: place.place, file: place.file, section, text, ...(when ? { when } : {}), ...(check ? { check } : {}), ...(run ? { run } : {}) }, note: say("tool.feed.rule_add.added") }
}
