// The storage tools as an agent calls them (src/acp/protocol.ts storage_status, storage_plan, storage_trash,
// footage_add), answered by the host whether or not a page is open (acp/hub.ts), from the same service Settings ›
// Storage draws (service.ts). They follow raea's SOP for old video (docs/storage.md): look, list, and let the person
// confirm. An agent never moves a file itself: storage_trash only puts its list in front of the person.
import path from "node:path"
import { footage } from "../footage.ts"
import { projectFiles } from "./files.ts"
import type { Plan } from "./plan.ts"
import { storageService } from "./service.ts"
import type { Usage } from "./usage.ts"

export const STORAGE_TOOLS = new Set(["storage_status", "storage_plan", "storage_trash", "footage_add"])

const mb = (n: number) => (n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(1)} GB` : `${Math.round(n / 1024 ** 2)} MB`)

/** One tool call. `cwd` is the session's folder (its project), `agent` who's asking. */
export async function storageTool(name: string, input: Record<string, unknown>, ctx: { cwd: string; agent: string; workspace?: string; project?: string }): Promise<unknown> {
  const s = storageService()
  if (!s) throw new Error("raea's storage isn't running in this helper")
  switch (name) {
    case "storage_status": {
      const [u, status] = (await Promise.all([s.ask({ op: "usage" }), s.ask({ op: "status" })])) as [Usage, { cloud: unknown; last: unknown; asks: unknown[] }]
      // the session's project, by its folder (a workspace session's is the workspace)
      const files = await projectFiles(ctx.cwd, { max: typeof input.max === "number" ? input.max : 50 }).catch((e: Error) => ({ error: e.message }))
      return {
        mac: { total: mb(u.total), free: u.disk ? mb(u.disk.free) : null, places: u.places.map((p) => ({ place: p.id, label: p.label, bytes: p.bytes, size: mb(p.bytes), files: p.files, about: p.about, dirs: p.dirs, ...(p.kinds ? { kinds: p.kinds } : {}) })) },
        cloud: status.cloud,
        project: { dir: ctx.cwd, ...files },
        asks: status.asks,
        sop: "To free space: storage_plan lists old and unused files (a dry run), show the person that list, then storage_trash with its id and the paths they agree to: they confirm in Settings › Storage, and the files go to the Trash. Never rm a render or a project's file yourself.",
      }
    }
    case "storage_plan": {
      const p = (await s.ask({ op: "plan" })) as Plan
      const max = typeof input.max === "number" ? Math.max(1, Math.min(1000, input.max)) : 300
      return {
        plan: p.id,
        bytes: p.bytes,
        size: mb(p.bytes),
        totals: p.totals,
        candidates: p.candidates.slice(0, max).map((c) => ({ path: c.path, class: c.class, bytes: c.bytes, size: mb(c.bytes), why: c.why, ...(c.with ? { with: c.with.map((w) => path.basename(w)) } : {}) })),
        more: Math.max(0, p.candidates.length - max),
        listed: p.listed,
        looked: p.looked,
        ...(p.partial ? { partial: p.partial } : {}),
        next: `Show the person this list (paths, sizes, why) and ask which may go. Then call storage_trash with plan and the paths they agreed to. Nothing has moved. "Nothing mentions it" means none of the ${p.looked.files} files read writes its name or a template fitting it; a name a program builds another way can't be seen, so say that.${p.totals.unowned.files ? " Class unowned: raea doesn't know which project posted these, so ask the person whether they keep workspaces outside raea's folder before suggesting any." : ""}`,
      }
    }
    case "storage_trash":
      return s.ask({ op: "ask", plan: input.plan, paths: input.paths, why: input.why, agent: ctx.agent })
    case "footage_add": {
      const files = (Array.isArray(input.files) ? input.files : []).filter((f): f is string => typeof f === "string")
      if (!files.length) throw new Error("files: the clips' or folders' absolute paths")
      if (!ctx.workspace || !ctx.project) throw new Error("footage_add works in a project's session")
      return footage({ op: input.go === true ? "footage-add" : "footage", workspace: ctx.workspace, project: ctx.project, files })
    }
  }
  throw new Error(`no storage tool ${name}`)
}
