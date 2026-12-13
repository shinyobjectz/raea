// A project's plan: its brief's `plan` (raea docs/plan.feature, docs/goal.feature MK44), written in brief.ts or in a
// module the brief imports, the one list of its work that people, raea's agents and agents outside raea all read and
// write. The host never reads a project's TypeScript itself: `raea goal tasks` runs the brief and answers the plan's
// value, applies edits by task id and writes each back where that task is written, and puts a whole plan back for
// Undo only while the brief's is still the one the page last saw. The page keeps the value as its JSON text.
//
// Moved once, the first time a project is read: a plan.org becomes the brief's plan (@raea/task/from-org, the old file
// kept at .raea/plan.org.was), and a plan.ts beside the brief that the brief doesn't import is registered in it.
import { execFile } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs"
import path from "node:path"
import type { PlanFile } from "../../../sdk/task/src/doc.ts"
import { newPlan, type PlanEdit } from "../../../sdk/task/src/edit.ts"
import { planFromOrg } from "../../../sdk/task/src/from-org.ts"
import { readPlan } from "../../../sdk/task/src/model.ts"
import { registerPlan } from "../../../sdk/task/src/source.ts"
import { APP_KEYWORDS } from "../src/plan/keywords.ts"
import { existingProjectDir, projectDir, titleOf } from "./projects.ts"

/** `raea goal tasks DIR ARGS`, `stdin` given; its stdout, or what it said on failing */
function goalTasks(dir: string, args: string[], stdin?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const p = execFile(process.env.RAEA_BIN ?? "raea", ["goal", "tasks", dir, ...args], { cwd: dir, encoding: "utf8", timeout: 120_000, maxBuffer: 1 << 26, env: { ...process.env, RAEA_RECORD: "off" } }, (e, out, err) => (e ? reject(new Error(String(err || e.message).trim())) : resolve(out)))
    if (stdin !== undefined) p.stdin?.end(stdin)
  })
}

const textOf = (plan: PlanFile | null | undefined): string | null => (plan ? JSON.stringify(plan) : null)
const stampOf = (text: string | null): string | null => (text === null ? null : createHash("sha1").update(text).digest("hex").slice(0, 16))

export interface PlanRead {
  /** the plan's value as JSON; null when the brief has none yet */
  text: string | null
  stamp: string | null
}

const SKIP = new Set(["node_modules", ".git", ".raea", "out", "assets", "media", "review"])
const SOURCE = /\.(m?[jt]sx?)$/

/** What changes when any file the brief could take its plan from does: every source file's time and size, four deep */
function sourcesStamp(dir: string): string {
  const parts: string[] = []
  const walk = (d: string, depth: number) => {
    let names: string[]
    try {
      names = readdirSync(d).sort()
    } catch {
      return
    }
    for (const n of names) {
      if (SKIP.has(n) || n.startsWith(".")) continue
      const p = path.join(d, n)
      try {
        const s = statSync(p)
        if (s.isDirectory()) {
          if (depth < 4) walk(p, depth + 1)
        } else if (SOURCE.test(n)) parts.push(`${path.relative(dir, p)}:${s.mtimeMs}:${s.size}`)
      } catch {
        // gone while being read
      }
    }
  }
  walk(dir, 0)
  return createHash("sha1").update(parts.join("\n")).digest("hex")
}

/** each project's last read, by its sources' stamp: the page asks every few seconds, and the brief runs only when a
 *  file it could read has changed */
const reads = new Map<string, { sources: string; plan: PlanFile | null }>()

/** The brief's plan as `raea goal tasks` reads it; a project with no brief.ts has none */
async function read(dir: string): Promise<PlanFile | null> {
  if (!existsSync(path.join(dir, "brief.ts"))) return null
  const sources = sourcesStamp(dir)
  const kept = reads.get(dir)
  if (kept?.sources === sources) return kept.plan
  const r = JSON.parse(await goalTasks(dir, ["--json"])) as { plan: PlanFile | null }
  reads.set(dir, { sources, plan: r.plan })
  return r.plan
}

async function put(dir: string, plan: PlanFile, base: PlanFile | null): Promise<{ put: boolean; plan: PlanFile | null }> {
  return JSON.parse(await goalTasks(dir, ["--put", "-"], JSON.stringify({ plan, base }))) as { put: boolean; plan: PlanFile | null }
}

/** The once-only moves: a plan.org into the brief's plan, and a plan.ts the brief doesn't import registered in it */
async function moveOld(dir: string, plan: PlanFile | null): Promise<PlanFile | null> {
  if (plan || !existsSync(path.join(dir, "brief.ts"))) return plan
  const org = path.join(dir, "plan.org")
  const loose = path.join(dir, "plan.ts")
  if (existsSync(loose)) {
    const brief = path.join(dir, "brief.ts")
    writeFileSync(brief, registerPlan(readFileSync(brief, "utf8")))
    return read(dir)
  }
  if (!existsSync(org)) return null
  const moved = await put(dir, planFromOrg(readFileSync(org, "utf8")), null)
  mkdirSync(path.join(dir, ".raea"), { recursive: true })
  renameSync(org, path.join(dir, ".raea", "plan.org.was"))
  return moved.plan
}

export async function readPlanFile(dir: string): Promise<PlanRead> {
  const text = textOf(await moveOld(dir, await read(dir)))
  return { text, stamp: stampOf(text) }
}

/** The edits made on the brief's plan (or, with none yet, on a new plan titled `title`), and the plan answered with the
 *  one they were made on (`base`, what Undo puts back). Edits that name a task by its place (#N) are made only while
 *  the plan is `expect`, the one those places were counted in. */
export async function applyPlanFile(dir: string, edits: PlanEdit[], title?: string, expect?: string): Promise<PlanRead & { refs: string[]; base: string }> {
  if (!Array.isArray(edits)) throw new Error("edits: a list of plan edits")
  const now = (await readPlanFile(dir)).text
  if (expect !== undefined && now !== null && now !== expect) throw new Error("the plan has changed since it was read: read it again and name the task by its id")
  let base = now
  if (now === null) {
    const fresh = newPlan(title || titleOf(dir) || path.basename(dir), APP_KEYWORDS)
    await put(dir, fresh, null)
    base = textOf(fresh)
  }
  const r = JSON.parse(await goalTasks(dir, ["--apply", "-", "--json"], JSON.stringify(edits))) as { written: string[]; refs: string[] }
  const after = r.written.length ? (await readPlanFile(dir)).text : base
  return { text: after, stamp: stampOf(after), refs: r.refs, base: base ?? "" }
}

/** The plan read, with every task written without an id (by hand) given one and written back first: an agent and the
 *  page name tasks by id, never by their place. */
export async function readPlanNamed(dir: string): Promise<PlanRead> {
  const r = await readPlanFile(dir)
  return r.text === null || readPlan(JSON.parse(r.text) as PlanFile).tasks.every((t) => t.id) ? r : applyPlanFile(dir, [])
}

/** `text` (a plan's JSON) written back only while the brief's plan is `base` (null: none yet); else the plan as it is */
export async function putPlanFile(dir: string, text: string, base: string | null): Promise<PlanRead & { put: boolean }> {
  if (typeof text !== "string") throw new Error("a plan is its JSON")
  const r = await put(dir, JSON.parse(text) as PlanFile, base === null ? null : (JSON.parse(base) as PlanFile))
  const now = textOf(r.plan)
  return { text: now, stamp: stampOf(now), put: r.put }
}

/** POST /host/plan: {op: "read", stamp?, name?} | {op: "apply", edits, title?, expect?} | {op: "put", text, base},
 *  each with the project's workspace and id. A read with the stamp the page has answers {same: true} when nothing
 *  changed; with name, its tasks without ids are given them first (an agent is about to read it). */
export async function planRoute(b: Record<string, unknown>): Promise<unknown> {
  const { op, workspace, project } = b as { op?: string; workspace?: string; project?: string }
  if (typeof project !== "string" || !project) throw new Error("which project")
  // the e2e host (playwright.config.ts) runs on the real projects: nothing it does is kept
  const keep = process.env.RAEA_FEED_KEEP !== "0"
  if (op === "read") {
    const dir = keep ? await existingProjectDir(workspace, project) : null
    if (!dir) return { text: null, stamp: null }
    const r = b.name ? await readPlanNamed(dir) : await readPlanFile(dir)
    return r.stamp !== null && r.stamp === b.stamp ? { same: true, stamp: r.stamp } : r
  }
  if (!keep) return { text: null, stamp: null, kept: false }
  const dir = await projectDir(workspace, project)
  if (op === "apply") return applyPlanFile(dir, b.edits as PlanEdit[], typeof b.title === "string" ? b.title : undefined, typeof b.expect === "string" ? b.expect : undefined)
  if (op === "put") return putPlanFile(dir, b.text as string, (b.base ?? null) as string | null)
  throw new Error(`no plan op ${String(op)}: read, apply or put`)
}
