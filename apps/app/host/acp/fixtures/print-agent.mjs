// A stand-in ACP agent that works with the person's fingerprint and rules the way Claude's adapter shows it
// (e2e/chat-fingerprint.spec.ts, e2e/fingerprint-rules.spec.ts). Plain JSON-RPC over stdio, no SDK:
//   node print-agent.mjs DIR
// "SCORE" runs a fingerprint score as Claude's Bash tool reports one (through antsy, cut with tail), its output in
// raea's own lines, between a file read and a render, so the run folds as tool calls do; "SCORE then WAIT" leaves the
// score running until DIR/go appears. "RULE <words>" adds the rule to the project through the feed's tool port
// (rule_add), shown as the MCP call Claude makes; "READ" reads the rules (rules_read). Every prompt and tool answer is a
// line of DIR/log.jsonl.
import { appendFileSync, existsSync, watch } from "node:fs"
import path from "node:path"
import { createInterface } from "node:readline"

const dir = process.argv[2]
const log = (o) => appendFileSync(path.join(dir, "log.jsonl"), JSON.stringify({ at: new Date().toISOString(), ...o }) + "\n")
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n")
const update = (sessionId, u) => send({ method: "session/update", params: { sessionId, update: u } })
const say = (sessionId, text) => update(sessionId, { sessionUpdate: "agent_message_chunk", content: { type: "text", text } })
const words = (blocks) => (blocks ?? []).flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n")
let feed
const remember = (servers) => {
  const env = Object.fromEntries(((servers ?? []).find((m) => m.name === "feed")?.env ?? []).map((e) => [e.name, e.value]))
  if (env.RAEA_FEED_TOOLS) feed = { url: env.RAEA_FEED_TOOLS, key: env.RAEA_FEED_KEY }
}
async function tool(name, input) {
  const r = await fetch(feed.url, { method: "POST", headers: { "content-type": "application/json", "x-feed-key": feed.key }, body: JSON.stringify({ name, input }) })
  const answer = await r.text()
  log({ ev: "tool", name, input, status: r.status, answer })
  // what the agent reads, as feed-mcp.ts hands it on: the output as text, or the refusal
  const out = JSON.parse(answer || "{}")
  return { ok: r.ok, answer: r.ok ? (typeof out.output === "string" ? out.output : JSON.stringify(out.output)) : (out.error ?? answer) }
}

const SCORE = `out/cut.mp4 (0:53), fingerprint me: 35 moments to look at, 5 gating
  0:00-0:04  dark: "a very dark, underexposed picture" (gating)
  0:04-0:17  clip: "harsh clipped distorted audio" (strong, gating; the clipping check found none)
  0:21-0:23  flash: "a sudden white flash frame" (weak, gating)
against the cut before: 3 of 8 flags fixed
judged by me: the account's default
checks: no findings`
const SCORE_CMD = 'antsy run --name fp --for "score the cut" -- raea fingerprint score out/cut.mp4 --was out/v1.mp4 2>&1 | tail -40'

let n = 0
/** a call as Claude's adapter sends it: started, then (unless held) finished with its output */
function call(sessionId, title, kind, rawInput) {
  const id = `toolu_${++n}`
  update(sessionId, { sessionUpdate: "tool_call", toolCallId: id, title, kind, status: "in_progress", rawInput })
  return (status, rawOutput) => update(sessionId, { sessionUpdate: "tool_call_update", toolCallId: id, status, rawOutput })
}
const until = (file) => new Promise((ok) => (existsSync(file) ? ok() : (() => { const w = watch(dir, (_, f) => f === path.basename(file) && (w.close(), ok())) })()))

createInterface({ input: process.stdin }).on("line", async (line) => {
  const m = JSON.parse(line)
  const p = m.params ?? {}
  if (m.method === "initialize") {
    send({ id: m.id, result: { protocolVersion: 1, agentCapabilities: { promptCapabilities: { embeddedContext: true } }, authMethods: [], agentInfo: { name: "print-stand-in", version: "0.0.1" } } })
  } else if (m.method === "session/new") {
    remember(p.mcpServers)
    send({ id: m.id, result: { sessionId: "s-1" } })
  } else if (m.method === "session/prompt") {
    const s = p.sessionId
    const text = words(p.prompt)
    log({ ev: "prompt", text: text.slice(0, 20000), cwd: process.cwd() })
    if (/\bSCORE\b/.test(text)) {
      call(s, "Read brief.ts", "read", { file_path: path.join(process.cwd(), "brief.ts") })("completed", "export default brief({})")
      const done = call(s, SCORE_CMD, "execute", { command: SCORE_CMD, description: "Score the cut with the fingerprint" })
      if (/then WAIT/.test(text)) await until(path.join(dir, "go"))
      done("completed", SCORE)
      call(s, "raea render cut.tsx -o out/cut.mp4", "execute", { command: "raea render cut.tsx -o out/cut.mp4", description: "Render the cut" })("completed", "wrote out/cut.mp4")
      say(s, "Scored it: the opening is too dark and the drop clips.")
    }
    const rule = /\bRULE (.+)$/m.exec(text)
    if (rule) {
      const input = { text: rule[1].trim(), why: "The person moved a caption off the action twice", when: "a line is on screen", section: "Captions" }
      const done = call(s, "mcp__feed__rule_add", "other", input)
      const r = await tool("rule_add", input)
      done(r.ok ? "completed" : "failed", r.answer)
      say(s, r.ok ? "Added it to the project's rules." : `Couldn't add it: ${r.answer}`)
    }
    if (/\bREAD\b/.test(text)) {
      const done = call(s, "mcp__feed__rules_read", "other", {})
      const r = await tool("rules_read", {})
      done(r.ok ? "completed" : "failed", r.answer)
    }
    send({ id: m.id, result: { stopReason: "end_turn" } })
  } else if (m.id !== undefined && m.method) {
    send({ id: m.id, result: {} })
  }
})
