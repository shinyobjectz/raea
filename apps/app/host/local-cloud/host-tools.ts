import { randomBytes, timingSafeEqual } from "node:crypto"
import type { IncomingMessage, ServerResponse } from "node:http"
import path from "node:path"
import { FEED_TOOLS } from "../../src/acp/protocol.ts"
import { bugReport } from "../bug.ts"
import { storageTool } from "../storage/agent.ts"

// The tools only this computer can answer, for the agents of its own raea cloud (the coverage pass of
// 11-26): v3's chats run through the local Worker (run.ts) with raea cloud's tools, and the feed's own MCP server
// (acp/feed-mcp.ts) reached no v3 chat. These are the feed tools the host answered page or no page (acp/hub.ts):
// what raea keeps on this computer and the person's yes to moving old files (Settings › Storage shows the ask), a bug in
// raea itself (`raea bug`). The rest of the feed's tools lived in v2's page; v3's own places answer for them.
//
// Served as Streamable HTTP, JSON answers only, at POST /v1/host-tools?folder=threads/<id> on this host: the Worker
// adds it to every run's MCP servers (raea cloud's harness/bot.ts, HOST_MCP_URL), with the run's folder on the agent server, so
// a file an agent names is read from where it works. The token is made each start; nothing else on the Mac has it.

// no `ask`: a model's opinion of the work is no check (raea docs/check.feature, 12-04)
export const HOST_TOOLS = ["storage_status", "storage_plan", "storage_trash", "bug_report"] as const
type HostTool = (typeof HOST_TOOLS)[number]

export const HOST_TOOLS_PATH = "/v1/host-tools"

export interface Deps {
  storage: typeof storageTool
  bug: typeof bugReport
}
const DEPS: Deps = { storage: storageTool, bug: bugReport }

/** a run's folder on the agent server as the Worker names it (computer.ts: threads/<id>), under `work`; null for anything else */
export function folderIn(work: string, folder: string | null): string | null {
  if (!folder || !/^threads\/[A-Za-z0-9_-]{1,120}$/.test(folder)) return null
  return path.join(work, folder)
}

/** one tool call's answer, as the agent reads it */
export async function call(name: string, input: Record<string, unknown>, ctx: { cwd: string | null; agent: string }, d: Deps = DEPS): Promise<unknown> {
  if (!(HOST_TOOLS as readonly string[]).includes(name)) throw new Error(`${name} isn't one of this computer's tools`)
  const tool = name as HostTool
  if (tool === "bug_report") return d.bug(input, { agent: ctx.agent })
  if (!ctx.cwd) throw new Error(`${name} works in a project's run, with its folder`)
  return d.storage(tool, input, { cwd: ctx.cwd, agent: ctx.agent })
}

/** tools/list's answer: the feed's own words and schemas for each */
export function listed() {
  return HOST_TOOLS.map((name) => ({ name, description: FEED_TOOLS[name].description, inputSchema: FEED_TOOLS[name].inputSchema }))
}

type Rpc = { jsonrpc?: string; id?: string | number | null; method?: string; params?: { name?: string; arguments?: Record<string, unknown> } }

/** one JSON-RPC message's answer; null for a notification */
export async function answer(m: Rpc, ctx: { cwd: string | null; agent: string }, d: Deps = DEPS): Promise<Record<string, unknown> | null> {
  const id = m.id ?? null
  if (m.id === undefined) return null
  const ok = (result: unknown) => ({ jsonrpc: "2.0", id, result })
  if (m.method === "initialize") return ok({ protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "raea-host", version: "1" } })
  if (m.method === "ping") return ok({})
  if (m.method === "tools/list") return ok({ tools: listed() })
  if (m.method === "tools/call") {
    try {
      const r = await call(m.params?.name ?? "", m.params?.arguments ?? {}, ctx, d)
      return ok({ content: [{ type: "text", text: typeof r === "string" ? r : JSON.stringify(r) }] })
    } catch (e) {
      return ok({ content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }], isError: true })
    }
  }
  return { jsonrpc: "2.0", id, error: { code: -32601, message: `no method ${m.method}` } }
}

/** the route on this host and what the Worker is told of it */
export function hostTools(o: { work: string; agent: () => string; token?: string; d?: Deps }) {
  const token = o.token ?? `rht_${randomBytes(24).toString("base64url")}`
  const want = Buffer.from(`Bearer ${token}`)
  const allowed = (h: string | undefined) => !!h && h.length === want.length && timingSafeEqual(Buffer.from(h), want)
  return {
    /** the Worker's env: where the tools are and the key that opens them */
    env: (origin: string) => ({ HOST_MCP_URL: `${origin}${HOST_TOOLS_PATH}`, HOST_MCP_TOKEN: token }),
    /** true when this request was the route's (answered here) */
    handle(req: IncomingMessage, res: ServerResponse, url: string): boolean {
      if (url !== HOST_TOOLS_PATH && !url.startsWith(`${HOST_TOOLS_PATH}?`)) return false
      const send = (status: number, body: unknown) => {
        res.statusCode = status
        res.setHeader("content-type", "application/json")
        res.end(JSON.stringify(body))
      }
      if (req.method !== "POST") return send(405, { error: "POST only" }), true
      if (!allowed(req.headers.authorization)) return send(401, { error: "not this host's key" }), true
      const cwd = folderIn(o.work, new URL(url, "http://host").searchParams.get("folder"))
      const chunks: Buffer[] = []
      req.on("data", (c: Buffer) => chunks.push(c))
      req.on("end", () => {
        let m: Rpc
        try {
          m = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Rpc
        } catch {
          return send(400, { jsonrpc: "2.0", id: null, error: { code: -32700, message: "not JSON" } })
        }
        void answer(m, { cwd, agent: o.agent() }, o.d).then((r) => (r ? send(200, r) : (res.statusCode = 202, res.end())))
      })
      return true
    },
  }
}
