// A test agent that keeps its sessions in a file between runs, as Kimi and Claude keep theirs: what each session was
// told. RESUME_BY says how it offers to take one up again ("resume": session/resume, "load": session/load, which
// replays the history; "none"). Each turn answers with how many turns its session has had, so a test can tell a
// session taken up from a new one, and the model it runs on: its sessions have a model option (alpha, beta; alpha to
// start), as Kimi's and Claude's do. Used by bridge-resume.test.ts and bridge-model.test.ts.
//   RESUME_STORE=FILE RESUME_BY=resume|load|none node host/acp/resume-agent.ts
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { Readable, Writable } from "node:stream"
import * as acp from "@agentclientprotocol/sdk"

const file = process.env.RESUME_STORE!
const by = process.env.RESUME_BY ?? "resume"
const kept = (): Record<string, string[]> => (existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, string[]>) : {})
const keep = (s: Record<string, string[]>) => writeFileSync(file, JSON.stringify(s))
const text = (u: acp.ContentBlock[]) => u.flatMap((b) => (b.type === "text" ? [b.text] : [])).join(" ")
/** each session's model in this run (an agent started again opens each on alpha, as a real one opens on its default) */
const on = new Map<string, string>()
/** each session's other options (effort, fast), as Claude has them: what a turn's answer reports when not the default */
const set = new Map<string, { effort?: string; fast?: boolean }>()
const options = (id: string): acp.SessionConfigOption[] => [
  { type: "select", id: "model", name: "Model", category: "model", currentValue: on.get(id) ?? "alpha", options: [{ value: "alpha", name: "Alpha" }, { value: "beta", name: "Beta", description: "the other one" }] },
  { type: "select", id: "effort", name: "Effort", category: "thought_level", currentValue: set.get(id)?.effort ?? "medium", options: [{ value: "low", name: "Low" }, { value: "medium", name: "Medium" }, { value: "max", name: "Max" }] },
  { type: "boolean", id: "fast", name: "Fast mode", category: "model_config", currentValue: set.get(id)?.fast ?? false },
]

const extra = (id: string) => {
  const o = set.get(id)
  return `${o?.effort && o.effort !== "medium" ? ` effort ${o.effort}` : ""}${o?.fast ? " fast" : ""}`
}

const stream = acp.ndJsonStream(Writable.toWeb(process.stdout) as WritableStream<Uint8Array>, Readable.toWeb(process.stdin) as ReadableStream<Uint8Array>)
new acp.AgentSideConnection(
  (conn) => ({
    initialize: async () => ({
      protocolVersion: acp.PROTOCOL_VERSION,
      agentCapabilities: { loadSession: by === "load", sessionCapabilities: by === "resume" ? { resume: {} } : by === "fork" ? { resume: {}, fork: {} } : {}, promptCapabilities: { embeddedContext: true } },
      authMethods: [],
    }),
    newSession: async () => {
      const s = kept()
      const id = `s-${Object.keys(s).length + 1}`
      keep({ ...s, [id]: [] })
      return { sessionId: id, configOptions: options(id) }
    },
    unstable_forkSession: async ({ sessionId }) => {
      const s = kept()
      if (!s[sessionId]) throw acp.RequestError.resourceNotFound(sessionId)
      const id = `s-${Object.keys(s).length + 1}`
      keep({ ...s, [id]: [...s[sessionId]] })
      return { sessionId: id, configOptions: options(id) }
    },
    resumeSession: async ({ sessionId }) => {
      if (!kept()[sessionId]) throw acp.RequestError.resourceNotFound(sessionId)
      return { configOptions: options(sessionId) }
    },
    loadSession: async ({ sessionId }) => {
      const said = kept()[sessionId]
      if (!said) throw acp.RequestError.resourceNotFound(sessionId)
      for (const t of said) await conn.sessionUpdate({ sessionId, update: { sessionUpdate: "user_message_chunk", content: { type: "text", text: t } } })
      return {}
    },
    authenticate: async () => ({}),
    setSessionConfigOption: async ({ sessionId, configId, value }) => {
      if (configId === "effort" && typeof value === "string" && ["low", "medium", "max"].includes(value)) set.set(sessionId, { ...set.get(sessionId), effort: value })
      else if (configId === "fast" && typeof value === "boolean") set.set(sessionId, { ...set.get(sessionId), fast: value })
      else if (configId === "model" && (value === "alpha" || value === "beta")) on.set(sessionId, String(value))
      else throw acp.RequestError.invalidParams({ configId, value })
      return { configOptions: options(sessionId) }
    },
    prompt: async ({ sessionId, prompt }) => {
      const s = kept()
      const said = [...(s[sessionId] ?? []), text(prompt)]
      keep({ ...s, [sessionId]: said })
      await conn.sessionUpdate({ sessionId, update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: `turn ${said.length} of ${sessionId} on ${on.get(sessionId) ?? "alpha"}${extra(sessionId)}` } } })
      return { stopReason: "end_turn" }
    },
    cancel: async () => {},
  }),
  stream,
)
