// A stand-in for Claude's ACP adapter's background work (bridge-air.test.ts), on the raw wire as the adapter writes it:
// to a client that declares the AIR extension's asyncTasks and nativeSubagentSessions (probe.ts INIT), a turn leaves a
// shell running in the background (async_task_spawned) and runs a subagent in a session of its own (subagent_spawned,
// the subagent's own tool call under its session, subagent_state_update); "end it" ends the shell
// (async_task_state_update). To a client that doesn't declare it, a turn says nothing of either, as the adapter does.
import { createInterface } from "node:readline"

const send = (m: unknown) => process.stdout.write(JSON.stringify(m) + "\n")
const update = (sessionId: string, u: Record<string, unknown>) => send({ jsonrpc: "2.0", method: "session/update", params: { sessionId, update: u } })
let air = false
let turn = 0

createInterface({ input: process.stdin }).on("line", (line) => {
  const m = JSON.parse(line) as { id?: number; method?: string; params?: Record<string, unknown> }
  const answer = (result: unknown) => send({ jsonrpc: "2.0", id: m.id, result })
  if (m.method === "initialize") {
    const meta = (m.params?.clientCapabilities as { _meta?: { jetbrains?: { air?: { capabilities?: string[] } } } } | undefined)?._meta
    const caps = meta?.jetbrains?.air?.capabilities ?? []
    air = caps.includes("asyncTasks") && caps.includes("nativeSubagentSessions")
    return answer({ protocolVersion: 1, agentCapabilities: {}, authMethods: [] })
  }
  if (m.method === "session/new") return answer({ sessionId: "s-main" })
  if (m.method === "session/prompt") {
    const text = ((m.params?.prompt as { text?: string }[]) ?? []).map((b) => b.text ?? "").join("")
    const s = "s-main"
    if (/end it/.test(text)) {
      if (air) update(s, { sessionUpdate: "async_task_state_update", asyncTaskId: "bt1", state: "completed" })
    } else {
      turn++
      update(s, { sessionUpdate: "tool_call", toolCallId: `bash-${turn}`, title: "Terminal", kind: "execute", status: "pending", rawInput: { command: "npm run build", run_in_background: true } })
      update(s, { sessionUpdate: "tool_call_update", toolCallId: `bash-${turn}`, status: "completed", content: [{ type: "content", content: { type: "text", text: "Command running in background with ID: bt1." } }] })
      if (air) {
        update(s, { sessionUpdate: "async_task_spawned", asyncTaskId: "bt1", name: "Build", taskType: "shell", description: "npm run build", showInTranscript: false, canStop: true, toolCallId: `bash-${turn}` })
        update(s, { sessionUpdate: "subagent_spawned", subagentSessionId: "s-child", name: "Check the seams", task: "Look over the cut's seams", capabilities: {} })
        // the subagent's own work, in its own session
        update("s-child", { sessionUpdate: "tool_call", toolCallId: "child-1", title: "Read cut.tsx", kind: "read", status: "in_progress" })
        update("s-child", { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "the seams hold" } })
        update(s, { sessionUpdate: "subagent_state_update", subagentSessionId: "s-child", state: "completed" })
      }
    }
    update(s, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "started" } })
    return answer({ stopReason: "end_turn" })
  }
  if (m.id !== undefined && m.method) send({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: `${m.method} isn't here` } })
})
