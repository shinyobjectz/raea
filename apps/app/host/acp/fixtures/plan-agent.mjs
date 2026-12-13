// A stand-in ACP agent that plans and then stops with its tasks open, as the person's agents did (Shane 11-16: "it
// makes tasks but never completes them itself"): e2e/chat-plan.spec.ts. Plain JSON-RPC over stdio, no SDK:
//   node plan-agent.mjs DIR
// "PLAN a, b, c" adds a task for each through the feed's tool port (plan_add; the first with two checkboxes) and ends
// the turn with them open; "CLOSE" closes the first open one, refused for its unticked boxes, then with all: true
// (raea docs/plan.feature PL7d). raea asks nothing more when it stops (PL8: the keeper is gone).
// It lists two commands as Claude's adapter does (available_commands_update): /compact, which like Claude's local one
// answers nothing, and /raea, a skill. It runs a command only when the command is the whole prompt, as Claude does
// (11-16: "/context" after raea's context, or before it, was answered as words); otherwise it answers "Read it as
// words." (e2e/chat-commands.spec.ts). "LATER" ends the turn and acts once DIR/go appears, as an agent's background
// job reporting back does while the person is elsewhere (e2e/chat-away.spec.ts): it posts a card, adds a task and
// lists the feed's items. "BUSY" starts a long command, as a screen recording is, and holds the turn until DIR/done
// appears; a message steered in meanwhile (`_session/steering`, which it takes as Claude's adapter does unless started
// `node plan-agent.mjs DIR nosteer`) is answered "Noted: ...", the command going on, while a session/cancel stops the
// command, as an interrupt killed the person's recording (e2e/chat-steer.spec.ts). Every prompt (with its blocks'
// kinds and resources), steer, cancel and tool answer is a line of DIR/log.jsonl.
import { appendFileSync, existsSync, watch, writeFileSync } from "node:fs"
import path from "node:path"
import { createInterface } from "node:readline"

const dir = process.argv[2]
const log = (o) => appendFileSync(path.join(dir, "log.jsonl"), JSON.stringify({ at: new Date().toISOString(), ...o }) + "\n")
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n")
const say = (sessionId, text) => send({ method: "session/update", params: { sessionId, update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text } } } })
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
  return answer
}
const sessions = {}
const steers = process.argv[3] !== "nosteer"

createInterface({ input: process.stdin }).on("line", async (line) => {
  const m = JSON.parse(line)
  const p = m.params ?? {}
  if (m.method === "initialize") {
    send({ id: m.id, result: { protocolVersion: 1, agentCapabilities: { promptCapabilities: { embeddedContext: true } }, authMethods: [], agentInfo: { name: "plan-stand-in", version: "0.0.1" }, ...(steers && { _meta: { steering: { supported: true } } }) } })
  } else if (m.method === "_session/steering") {
    const s = sessions[p.sessionId]
    const text = words(p.prompt)
    log({ ev: "steer", text, running: !!s?.busy })
    if (!s?.busy) return send({ id: m.id, result: { outcome: "promptRequired", reason: "noRunningTurn" } })
    send({ id: m.id, result: { outcome: "injected" } })
    say(p.sessionId, `Noted: ${text}`)
  } else if (m.method === "session/cancel") {
    const s = sessions[p.sessionId]
    log({ ev: "cancel", running: !!s?.busy })
    s?.busy?.("cancelled")
  } else if (m.method === "session/new") {
    const id = `s-${Object.keys(sessions).length + 1}`
    sessions[id] = { wait: false }
    remember(p.mcpServers)
    send({ id: m.id, result: { sessionId: id } })
    send({ method: "session/update", params: { sessionId: id, update: { sessionUpdate: "available_commands_update", availableCommands: [{ name: "compact", description: "Summarise the conversation so far" }, { name: "raea", description: "Make video, games and 3D with raea", input: { hint: "what to make" } }] } } })
  } else if (m.method === "session/prompt") {
    const s = sessions[p.sessionId]
    const text = words(p.prompt)
    const plan = p.prompt.find((b) => b.type === "resource" && b.resource.uri.startsWith("raea://plan/"))?.resource.text
    log({ ev: "prompt", text: text.slice(0, 3000), kinds: p.prompt.map((b) => b.type), uris: p.prompt.flatMap((b) => (b.type === "resource" ? [b.resource.uri] : [])), ...(plan && { plan: plan.slice(0, 4000) }) })
    const alone = p.prompt.length === 1 && p.prompt[0].type === "text" && /^\/\w/.test(p.prompt[0].text)
    if (/^\s*\/\w/.test(text) || (p.prompt.some((b) => b.type === "text" && /^\/\w/.test(b.text)))) {
      if (!alone) say(p.sessionId, "Read it as words.")
      else if (/^\/raea\b/.test(text)) say(p.sessionId, `Using the raea skill: ${text.slice(6).trim()}`)
      log({ ev: "command", alone, text })
      return send({ id: m.id, result: { stopReason: "end_turn" } })
    }
    if (text.startsWith("[raea /goal] Check")) {
      say(p.sessionId, "GOAL MET: the stand-in checked it.")
      return send({ id: m.id, result: { stopReason: "end_turn" } })
    }
    if (/\bBUSY\b/.test(text)) {
      say(p.sessionId, "Recording the screen.")
      log({ ev: "running" })
      const end = (how) => {
        if (!s.busy) return
        s.busy = undefined
        w.close()
        log({ ev: how === "cancelled" ? "command-killed" : "command-done" })
        if (how !== "cancelled") say(p.sessionId, "The recording is done.")
        send({ id: m.id, result: { stopReason: how === "cancelled" ? "cancelled" : "end_turn" } })
      }
      s.busy = end
      const w = watch(dir, (_, name) => name === "done" && end("done"))
      return
    }
    if (/\bLATER\b/.test(text)) {
      say(p.sessionId, "On it in the background.")
      send({ id: m.id, result: { stopReason: "end_turn" } })
      const go = async () => {
        const file = path.join(process.cwd(), "away.md")
        writeFileSync(file, "# Away\n\nMade while the person was in another workspace.\n")
        const posted = await tool("feed_post", { type: "read", title: "Away card", file })
        await tool("plan_add", { tasks: [{ title: "Grade the away cut", under: "Work" }] })
        await tool("feed_items", {})
        log({ ev: "later-done", posted })
      }
      if (existsSync(path.join(dir, "go"))) return void go()
      const w = watch(dir, (_, name) => name === "go" && (w.close(), void go()))
      return
    }
    const planned = /\bPLAN (.+?)$/m.exec(text)
    if (planned) {
      const titles = planned[1].split(/,\s*/)
      await tool("plan_add", { tasks: titles.map((title, i) => ({ title, under: "Work", ...(i === 0 && { checks: ["rough", "final"] }) })) })
      await tool("plan_read", {})
      say(p.sessionId, `Planned ${titles.length}.`)
    } else if (/\bCLOSE\b/.test(text)) {
      const read = JSON.parse(await tool("plan_read", {}) || "{}")
      // its own first open task (the sample project has the person's too), as plan_read lists it
      const t = /^\s*- (\S+) {2}TODO {2}(.+?) {2}.*\bagent a-plan-e2e\b/m.exec(read.output?.open ?? "")
      if (t) {
        const refused = await tool("plan_close", { id: t[1], item: "i-stand-in" })
        if (/unticked/.test(refused)) await tool("plan_close", { id: t[1], item: "i-stand-in", all: true })
        say(p.sessionId, `Closed ${t[2]}.`)
      }
      await tool("plan_read", {})
    } else say(p.sessionId, "Hello.")
    send({ id: m.id, result: { stopReason: "end_turn" } })
  } else if (m.id !== undefined) send({ id: m.id, result: {} })
})
