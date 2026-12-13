import { removeDir, start, stop } from "./command.ts"
import { mkdtempSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { Readable, Writable } from "node:stream"
import * as acp from "@agentclientprotocol/sdk"
import type { Spawn } from "./registry.ts"
import type { AgentOption } from "../../src/model/types.ts"

// Whether an agent is ready to work, without asking it anything (raea docs/onboarding.feature OB2): start it, ACP
// initialize, open a session in an empty folder with no MCP servers, and stop it. A session that opens means signed in;
// auth_required means it needs its login (its methods said); anything else names the part that failed. It never calls
// authenticate unless asked to (`method`, once the person has picked a way to sign in), so finding agents never opens a
// browser or a login on the person's screen.

/** The models an agent offers (its session's config option in category "model", ACP session/set_config_option): the
 *  option's id, the model it opens with, and each one it can run. New chat's picker lists them (src/chat/NewChat.tsx). */
export interface Models {
  option: string
  current: string
  options: { value: string; name: string; description?: string }[]
}

/** The model option in a session's config options, if the agent has one. */
export function modelsOf(configOptions: acp.SessionConfigOption[] | null | undefined): Models | undefined {
  const o = (configOptions ?? []).find((c) => c.category === "model" && c.type === "select")
  if (!o || o.type !== "select") return undefined
  const flat = (o.options as (acp.SessionConfigSelectOption | { options: acp.SessionConfigSelectOption[] })[]).flatMap((x) => ("options" in x ? x.options : [x]))
  const options = flat.map((x) => ({ value: x.value, name: x.name, ...(x.description ? { description: x.description } : {}) }))
  return options.length ? { option: o.id, current: String(o.currentValue), options } : undefined
}

/** Every option the session reports, model included, as the settings pages draw them (src/model/types.ts AgentOption). */
export function optionsOf(configOptions: acp.SessionConfigOption[] | null | undefined): AgentOption[] {
  return (configOptions ?? []).map((o): AgentOption => {
    const base = { id: o.id, name: o.name, ...(o.description ? { description: o.description } : {}), ...(o.category ? { category: o.category } : {}) }
    if (o.type === "boolean") return { ...base, type: "boolean", current: !!o.currentValue }
    const choices = (o.options as (acp.SessionConfigSelectOption | acp.SessionConfigSelectGroup)[]).flatMap((x) =>
      "options" in x ? x.options.map((c) => ({ value: c.value, name: c.name, ...(c.description ? { description: c.description } : {}), group: x.name })) : [{ value: x.value, name: x.name, ...(x.description ? { description: x.description } : {}) }],
    )
    return { ...base, type: "select", current: String(o.currentValue), choices }
  })
}

export type Probe =
  | { state: "ready"; name?: string; version?: string; ms: number; models?: Models; options?: AgentOption[] }
  | { state: "login"; name?: string; methods: acp.AuthMethod[]; ms: number }
  | { state: "failed"; part: "start" | "answer"; error: string; ms: number }

/** What raea says it is in ACP initialize, the same for every connection (probe, bridge, quick ask). It can run a
 *  terminal login (login.ts runs it and the page shows its link and code), and says so both ways agents ask:
 *  auth.terminal, and _meta "terminal-auth" for the method's own command. Claude's adapter offers its logins only to a
 *  client that says so; told nothing, it lists none, and a signed-out Claude read as signed in (B3, 11-14).
 *  It also takes the AIR extension's word on background work (Claude's adapter, 0.107): asyncTasks says when a shell or
 *  monitor left running ends, and nativeSubagentSessions gives each subagent a session of its own, with a word when it
 *  starts and ends; told nothing, the adapter never says a background task ended (bridge.ts wire, src/agent/running.ts). */
export const INIT: acp.InitializeRequest = {
  protocolVersion: acp.PROTOCOL_VERSION,
  clientCapabilities: {
    fs: { readTextFile: false, writeTextFile: false },
    terminal: false,
    auth: { terminal: true },
    _meta: { "terminal-auth": true, jetbrains: { air: { version: 1, capabilities: ["asyncTasks", "nativeSubagentSessions"] } } },
  },
  clientInfo: { name: "raea-feed", version: "0.1.0" },
}

/** The agent's own word on its login, when it offers auth/status (Claude's adapter, in about half a second): its state
 *  ("authenticated", "unauthenticated", "unknown"), or undefined when it doesn't say. A signed-out Claude still opens a
 *  session, and only a turn fails, so this is how a probe sees it before the test question. */
/** What an agent's error says, for the person: the message in its data when it gave one, else its own. A JSON-RPC error
 *  keeps its words there: codex-acp's "Quota exceeded. Check your plan and billing details." came as "Internal error"
 *  (-32603) with that in data, and Your AI and the chat said only "Internal error" (a Windows PC, 11-17). */
export function errorText(e: { message?: string; data?: unknown }): string {
  const d = e.data as { message?: unknown; details?: unknown; error?: unknown } | string | null | undefined
  const said = typeof d === "string" ? d : [d?.message, d?.details, d?.error].find((x): x is string => typeof x === "string" && !!x.trim())
  return said?.trim() || e.message || "it gave no reason"
}

export async function authState(conn: acp.ClientSideConnection, init: acp.InitializeResponse, ms = 5000): Promise<string | undefined> {
  const status = (init.agentCapabilities?.auth as { status?: unknown } | undefined)?.status
  if (!status) return undefined
  try {
    const r = await Promise.race([conn.request<{ state?: string }>("auth/status", {}), new Promise<undefined>((ok) => setTimeout(() => ok(undefined), ms).unref())])
    return typeof r?.state === "string" ? r.state : undefined
  } catch {
    return undefined
  }
}

export async function probe(s: Spawn, o: { timeout?: number; env?: Record<string, string>; method?: string; /** stops it: a sign-in the person starts again */ signal?: AbortSignal } = {}): Promise<Probe> {
  const t0 = Date.now()
  const ms = () => Date.now() - t0
  const cwd = mkdtempSync(path.join(os.tmpdir(), "raea-probe-"))
  const child = start(s.command, s.args, { cwd, env: { ...process.env, ...s.env, ...o.env }, stdio: ["pipe", "pipe", "pipe"] })
  let stderr = ""
  child.stderr!.on("data", (d) => (stderr = (stderr + d).slice(-4000)))
  const last = () => stderr.trim().split("\n").filter(Boolean).pop() ?? ""
  const gone = new Promise<Probe>((ok) => {
    child.once("error", (e) => ok({ state: "failed", part: "start", error: e.message, ms: ms() }))
    child.once("exit", (code) => ok({ state: "failed", part: "start", error: last() || `it stopped (exit ${code}) before answering`, ms: ms() }))
  })
  const late = new Promise<Probe>((ok) => setTimeout(() => ok({ state: "failed", part: "answer", error: `no answer in ${Math.round((o.timeout ?? 60_000) / 1000)} s`, ms: ms() }), o.timeout ?? 60_000).unref())
  const stopped = new Promise<Probe>((ok) => {
    const stop = () => ok({ state: "failed", part: "answer", error: "stopped", ms: ms() })
    if (o.signal?.aborted) stop()
    o.signal?.addEventListener("abort", stop, { once: true })
  })
  const conn = new acp.ClientSideConnection(
    () => ({ sessionUpdate: async () => {}, requestPermission: async () => ({ outcome: { outcome: "cancelled" } }) }),
    acp.ndJsonStream(Writable.toWeb(child.stdin!) as WritableStream<Uint8Array>, Readable.toWeb(child.stdout!) as ReadableStream<Uint8Array>),
  )
  let started = false
  const asked = (async (): Promise<Probe> => {
    const init = await conn.initialize(INIT)
    started = true
    const name = init.agentInfo?.title ?? init.agentInfo?.name
    // a login the agent runs itself (ChatGPT's or Google's page in the browser, or a key from the environment)
    if (o.method) await conn.authenticate({ methodId: o.method })
    // signed out by its own word, with a way to sign in: a login, though a session would open
    else if (init.authMethods?.length && (await authState(conn, init)) === "unauthenticated") return { state: "login", name, methods: init.authMethods, ms: ms() }
    try {
      const s = await conn.newSession({ cwd, mcpServers: [] })
      const models = modelsOf(s.configOptions)
      const options = optionsOf(s.configOptions)
      return { state: "ready", name, version: init.agentInfo?.version, ms: ms(), ...(models ? { models } : {}), ...(options.length ? { options } : {}) }
    } catch (e) {
      if ((e as { code?: number }).code === -32000 && init.authMethods?.length) return { state: "login", name, methods: init.authMethods, ms: ms() }
      return { state: "failed", part: "answer", error: errorText(e as Error), ms: ms() }
    }
  })().catch((e: Error): Probe => ({ state: "failed", part: started ? "answer" : "start", error: last() || errorText(e), ms: ms() }))
  try {
    return await Promise.race([asked, gone, late, stopped])
  } finally {
    await stop(child)
    removeDir(cwd)
  }
}
