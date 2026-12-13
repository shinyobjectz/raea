import { execFileSync } from "node:child_process"
import path from "node:path"
import { answerPlanTool, PLAN_TOOLS, type PlanTool } from "../../../../sdk/task/src/tools.ts"
import { newPlan } from "../../../../sdk/task/src/edit.ts"
import { APP_KEYWORDS } from "../../src/plan/keywords.ts"
import { applyPlanFile, readPlanFile } from "../plan.ts"
import type { PlanFile } from "../../../../sdk/task/src/doc.ts"
import { prepare } from "./hub.ts"

// A feed held in memory, for running an agent with no page (drive.ts, evals/run-acp.ts, evals/skills.ts): the feed's
// tools answered as the page answers them, with the posted items kept to read back. Given the project's folder, the
// workspace tool answers from it through the raea CLI, and the plan tools from its plan.ts (host/plan.ts, as the page's do); the whiteboard, flow and channel
// tools need the page, and say so as the page does when it lacks one.

const raea = (args: string[], cwd: string) =>
  execFileSync(process.env.RAEA_BIN ?? "raea", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 120_000 })

/** The workspace tools on a folder in a workspace, by name; undefined for the rest. */
export function workspaceTools(dir: string): Record<string, (input: Record<string, unknown>) => unknown> {
  return { workspace_read: () => ({ repo: JSON.parse(raea(["workspace", "--json"], dir)) as unknown }) }
}

export function memoryFeed(agent: string, brief: string, dir?: string) {
  const items: Record<string, unknown>[] = []
  const ws = dir ? workspaceTools(dir) : {}
  const tools = async (name: string, input: Record<string, unknown>): Promise<unknown> => {
    const id = `i-${items.length + 1}`
    if (name === "feed_post") return items.push({ id, ...prepare(agent, input, dir) }), { item: id }
    if (name === "feed_propose") return items.push({ id, status: "planned", ...input }), { item: id }
    if (name === "feed_brief") return brief
    if (name === "feed_items") return items
    if (dir && (PLAN_TOOLS as readonly string[]).includes(name))
    {
      // the brief's plan as `raea goal tasks` reads it, and edits written back by it (host/plan.ts)
      const text = (await readPlanFile(dir)).text
      const plan = text ? (JSON.parse(text) as PlanFile) : newPlan(path.basename(dir), APP_KEYWORDS)
      return answerPlanTool(name as PlanTool, input, {
        who: agent,
        file: path.join(dir, "brief.ts"),
        plan: () => plan,
        apply: async (edits) => {
          const r = await applyPlanFile(dir, edits)
          return { file: JSON.parse(r.text ?? "null") as PlanFile, refs: r.refs }
        },
      })
    }
    if (ws[name]) return ws[name](input)
    throw new Error(`${name} isn't offered here`)
  }
  return { items, tools }
}

/** Every permission allowed once (a headless run has nobody to ask). */
export const allowOnce = (o: { optionId: string; kind: string }[]) => o.find((x) => x.kind === "allow_once")?.optionId ?? o.find((x) => x.kind.startsWith("allow"))?.optionId
