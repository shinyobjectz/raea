import { readFileSync } from "node:fs"
import { createInterface } from "node:readline"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"
import type { Recorded } from "./bridge.ts"

// An agent that replays a recorded ACP session (bridge.ts's RAEA_ACP_RECORD), for the bridge's offline tests: node
// replay-agent.ts REC.jsonl. Each message the client sends must be the next one recorded (by method); what the agent
// sent after it is sent again, with responses carrying the client's own ids. A recorded feed tool call is made again
// through the MCP server the client named in session/new, so the replay goes through feed-mcp.ts as the agent did.
// A mismatch exits 2 with what was expected on stderr.

type Msg = { id?: number | string; method?: string; params?: Record<string, unknown>; result?: unknown; error?: unknown }

const rec = readFileSync(process.argv[2], "utf8").trim().split("\n").map((l) => JSON.parse(l) as Recorded)
let at = 0
const ids = new Map<Msg["id"], Msg["id"]>()
let mcp: Promise<Client> | undefined
let servers: { command: string; args: string[]; env: { name: string; value: string }[] }[] = []

const send = (m: Msg) => process.stdout.write(JSON.stringify(m) + "\n")
const fail = (why: string) => {
  process.stderr.write(`replay: ${why}\n`)
  process.exit(2)
}

function feed(): Promise<Client> {
  mcp ??= (async () => {
    const s = servers[0]
    if (!s) fail("a tool call was recorded but session/new named no MCP server")
    const c = new Client({ name: "replay", version: "0" })
    await c.connect(new StdioClientTransport({ command: s.command, args: s.args, env: { ...(process.env as Record<string, string>), ...Object.fromEntries(s.env.map((e) => [e.name, e.value])) } }))
    return c
  })()
  return mcp
}

async function take(m: Msg) {
  const want = rec[at]
  if (!want || want.dir !== "out") return fail(`got ${m.method ?? `a response to ${m.id}`}, but the recording has ${want ? want.dir : "ended"} at line ${at + 1}`)
  const w = want.msg as Msg
  if ((w.method ?? "") !== (m.method ?? "")) return fail(`got ${m.method ?? "a response"} at line ${at + 1}, recorded ${w.method ?? "a response"}`)
  if (m.method && m.id !== undefined) ids.set(w.id, m.id)
  if (m.method === "session/new") servers = (m.params?.mcpServers as typeof servers) ?? []
  at++
  // what the agent did next, up to the client's next message
  while (rec[at] && rec[at].dir !== "out") {
    const r = rec[at++]
    if (r.dir === "tool") {
      const res = await (await feed()).callTool({ name: r.name, arguments: r.input as Record<string, unknown> })
      if (res.isError) process.stderr.write(`replay: ${r.name} answered an error: ${JSON.stringify(res.content)}\n`)
      continue
    }
    const out = r.msg as Msg
    send(out.method ? out : { ...out, id: ids.get(out.id) ?? out.id })
  }
}

let chain = Promise.resolve()
createInterface({ input: process.stdin }).on("line", (l) => {
  if (!l.trim()) return
  const m = JSON.parse(l) as Msg
  chain = chain.then(() => take(m))
})
process.stdin.on("end", () => chain.then(() => mcp?.then((c) => c.close())).then(() => process.exit(0)))
