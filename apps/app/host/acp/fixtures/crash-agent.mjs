// A stand-in ACP agent whose process dies mid-chat, as an adapter crash, an out-of-memory kill or a `kill` does
// (raea 0.1.4 review B5): hub.test.ts, session's e2e (e2e/respawn.spec.ts). Plain JSON-RPC over stdio, no SDK, so it
// runs from any folder:   node crash-agent.mjs DIR
// It keeps its sessions in DIR/store.json between runs and offers session/resume, as Kimi and Claude keep and take up
// theirs. A prompt that says CRASH, the first time one does, gets a line and then the process exits with code 3 and
// never answers the turn; any other turn answers "turn N of SESSION (pid P)", counted per session across runs, so a
// test tells a session taken up from a new one and a new process from the old. A prompt that says POST NAME posts
// DIR/NAME.md to the feed as a read item through the feed's tool port (feed_post), as a real agent's MCP call does.
// Each start, session and turn is a line of DIR/log.jsonl, with the feed's tool port and key as session/new gave them.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { createInterface } from "node:readline"

const dir = process.argv[2]
const store = path.join(dir, "store.json")
const kept = () => (existsSync(store) ? JSON.parse(readFileSync(store, "utf8")) : { sessions: {}, crashed: false })
const keep = (s) => writeFileSync(store, JSON.stringify(s))
const log = (o) => appendFileSync(path.join(dir, "log.jsonl"), JSON.stringify({ at: new Date().toISOString(), pid: process.pid, ...o }) + "\n")
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n")
const say = (sessionId, text) => send({ method: "session/update", params: { sessionId, update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text } } } })
const words = (blocks) => (blocks ?? []).flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n")
/** the feed's tool port and key, from the MCP server session/new or session/resume named */
let feed
const remember = (servers) => {
  const env = Object.fromEntries(((servers ?? []).find((m) => m.name === "feed")?.env ?? []).map((e) => [e.name, e.value]))
  if (env.RAEA_FEED_TOOLS) feed = { url: env.RAEA_FEED_TOOLS, key: env.RAEA_FEED_KEY }
  return feed
}

log({ ev: "start" })
createInterface({ input: process.stdin }).on("line", async (line) => {
  const m = JSON.parse(line)
  const p = m.params ?? {}
  if (m.method === "initialize") {
    send({ id: m.id, result: { protocolVersion: 1, agentCapabilities: { sessionCapabilities: { resume: {} }, promptCapabilities: { embeddedContext: true } }, authMethods: [], agentInfo: { name: "crash-stand-in", version: "0.0.1" } } })
  } else if (m.method === "session/new") {
    const s = kept()
    const id = `s-${Object.keys(s.sessions).length + 1}`
    keep({ ...s, sessions: { ...s.sessions, [id]: 0 } })
    log({ ev: "new", session: id, feed: remember(p.mcpServers) })
    send({ id: m.id, result: { sessionId: id } })
  } else if (m.method === "session/resume") {
    if (!(p.sessionId in kept().sessions)) return send({ id: m.id, error: { code: -32002, message: `no session ${p.sessionId}` } })
    log({ ev: "resume", session: p.sessionId, feed: remember(p.mcpServers) })
    send({ id: m.id, result: {} })
  } else if (m.method === "session/prompt") {
    const text = words(p.prompt)
    const s = kept()
    log({ ev: "prompt", session: p.sessionId, text: text.slice(0, 2000) })
    if (/\bCRASH\b/.test(text) && !s.crashed) {
      keep({ ...s, crashed: true })
      say(p.sessionId, "Going down.")
      log({ ev: "exit", code: 3 })
      // the line reaches the client first; the turn is never answered
      return void setTimeout(() => process.exit(3), 150)
    }
    const post = /\bPOST ([\w-]+)/.exec(text)?.[1]
    if (post && feed) {
      const file = path.join(dir, `${post}.md`)
      writeFileSync(file, `# ${post}\n\nA draft the stand-in wrote.\n`)
      const r = await fetch(feed.url, { method: "POST", headers: { "content-type": "application/json", "x-feed-key": feed.key }, body: JSON.stringify({ name: "feed_post", input: { type: "read", title: post, file } }) })
      log({ ev: "posted", status: r.status, answer: await r.text() })
    }
    const n = s.sessions[p.sessionId] + 1
    keep({ ...s, sessions: { ...s.sessions, [p.sessionId]: n } })
    say(p.sessionId, `turn ${n} of ${p.sessionId} (pid ${process.pid})`)
    send({ id: m.id, result: { stopReason: "end_turn" } })
  } else if (m.id !== undefined) send({ id: m.id, result: {} })
})
