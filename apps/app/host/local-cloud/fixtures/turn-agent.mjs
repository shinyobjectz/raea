// A stand-in ACP agent for run.test.ts: one turn writes made.txt in its folder and says so (or says $FAKE_ACP_SAY: what a turn that delivered a file would say). Logs each message to $FAKE_ACP_LOG.
import { appendFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { createInterface } from "node:readline"
const log = (o) => process.env.FAKE_ACP_LOG && appendFileSync(process.env.FAKE_ACP_LOG, JSON.stringify(o) + "\n")
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n")
let cwd = process.cwd()
createInterface({ input: process.stdin }).on("line", (l) => {
  const m = JSON.parse(l); log({ in: m.method ?? "answer", params: m.params ? Object.keys(m.params) : undefined })
  if (m.method === "initialize") return send({ id: m.id, result: { protocolVersion: 1, agentCapabilities: { loadSession: false }, authMethods: [] } })
  if (m.method === "session/new") { cwd = m.params.cwd; return send({ id: m.id, result: { sessionId: "s-fake-1" } }) }
  if (m.method === "session/prompt") {
    writeFileSync(path.join(cwd, "made.txt"), "made by the stand-in agent\n")
    send({ method: "session/update", params: { sessionId: m.params.sessionId, update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: process.env.FAKE_ACP_SAY ?? "Done: I wrote made.txt in the project's folder." } } } })
    return send({ id: m.id, result: { stopReason: "end_turn" } })
  }
  if (m.id !== undefined && m.method) send({ id: m.id, error: { code: -32601, message: `no ${m.method}` } })
})
