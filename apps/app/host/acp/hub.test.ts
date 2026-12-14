import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { createServer, type Server } from "node:http"
import os from "node:os"
import path from "node:path"
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "vitest"
import type { BridgeEvent } from "./bridge.ts"
import { act, closeAll, events, open } from "./hub.ts"
import { say } from "../../../../zoo/prompts.ts"

// The hub when an agent's process dies (raea 0.1.4 review B5): crash-agent.mjs exits mid-turn, as an adapter crash or
// an out-of-memory kill does. The hub kept the dead connection for the life of the host, so every later prompt,
// Send again and review answered "ACP connection closed" until raea restarted. Now the next open starts the agent
// again and takes up its session (the page opens again when the agent exits: src/acp/respawn.test.ts).

const FIXTURE = path.join(import.meta.dirname, "fixtures/crash-agent.mjs")
let dir = ""
let saved: Record<string, string | undefined> = {}
beforeAll(() => {
  // nothing of this Mac's: no AI keys from its Keychain, the sessions and prefs in the test's folder
  saved = { RAEA_KEYS_KEYCHAIN: process.env.RAEA_KEYS_KEYCHAIN, RAEA_SESSIONS_DIR: process.env.RAEA_SESSIONS_DIR, RAEA_APP_PREFS: process.env.RAEA_APP_PREFS }
  process.env.RAEA_KEYS_KEYCHAIN = "raea-test-no-keys"
})
afterAll(() => Object.entries(saved).forEach(([k, v]) => (v === undefined ? delete process.env[k] : (process.env[k] = v))))
beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "raea-hub-"))
  process.env.RAEA_SESSIONS_DIR = path.join(dir, "sessions")
  process.env.RAEA_APP_PREFS = path.join(dir, "app-prefs.json")
})
afterEach(() => {
  closeAll()
  rmSync(dir, { recursive: true, force: true })
})

const launchIn = (d: string) => ({ command: process.execPath, args: [FIXTURE, d], cwd: path.join(d, "work") })
const log = () => (existsSync(path.join(dir, "log.jsonl")) ? readFileSync(path.join(dir, "log.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as { ev: string; pid: number; session?: string; feed?: { url: string; key: string } }) : [])
const text = (t: string) => [{ type: "text" as const, text: t }]

/** the events a link gives from now until one matches */
function next(link: { bridge: { subscribe: (f: (e: BridgeEvent) => void) => () => void } }, ok: (e: BridgeEvent) => boolean): Promise<BridgeEvent[]> {
  const seen: BridgeEvent[] = []
  return new Promise((done) => {
    const off = link.bridge.subscribe((e) => {
      seen.push(e)
      if (!ok(e)) return
      off()
      done(seen)
    })
  })
}
const said = (es: BridgeEvent[]) => es.flatMap((e) => (e.kind === "update" && e.update.sessionUpdate === "agent_message_chunk" && e.update.content.type === "text" ? [e.update.content.text] : [])).join("")
const ended = (e: BridgeEvent) => e.kind === "turn" && !e.busy

test("an agent whose process exited is started again on the next open, which takes up its session", { timeout: 30_000 }, async () => {
  const agent = "c-hub-crash"
  const launch = launchIn(dir)
  const first = await open(agent, "p-hub", launch)
  // a page following the connection's events, as the page's EventSource does
  const server: Server = createServer((req, res) => void events(req, res))
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok))
  const stream = await fetch(`http://127.0.0.1:${(server.address() as { port: number }).port}/host/acp/events?agent=${agent}`)
  const reading = stream.body!.getReader()

  let turn = next(first, ended)
  await act({ op: "prompt", agent, prompt: text("Warm up") })
  expect(said(await turn)).toBe(`turn 1 of s-1 (pid ${log()[0].pid})`)

  const exit = next(first, (e) => e.kind === "exit")
  await act({ op: "prompt", agent, prompt: text("Now CRASH") })
  expect((await exit).at(-1)).toMatchObject({ kind: "exit", code: 3 })
  expect(first.bridge.alive).toBe(false)
  // a turn sent to it now is refused, rather than failing as "ACP connection closed": the page opens it again first
  await expect(act({ op: "prompt", agent, prompt: text("Are you back?") })).rejects.toThrow(/stopped: open it again/)

  // the page opens it again: a new process, on the agent's own session
  // (the stand-in agent takes no message into a turn: steers false)
  expect(await act({ op: "open", agent, project: "p-hub", launch })).toEqual({ session: "s-1", resumed: true, steers: false })
  const again = await open(agent, "p-hub", launch)
  expect(again).not.toBe(first)
  expect(again.bridge.alive).toBe(true)
  // the page that followed the dead connection is told its stream is over
  for (let r = await reading.read(); !r.done; r = await reading.read());
  turn = next(again, ended)
  await act({ op: "prompt", agent, prompt: text("Are you back?") })
  const pids = log().filter((l) => l.ev === "start").map((l) => l.pid)
  expect(pids).toHaveLength(2)
  expect(pids[1]).not.toBe(pids[0])
  expect(said(await turn)).toBe(`turn 2 of s-1 (pid ${pids[1]})`)
  expect(log().map((l) => l.ev)).toEqual(["start", "new", "prompt", "prompt", "exit", "start", "resume", "prompt"])
  server.close()
})

test("an open of a live agent keeps its connection", { timeout: 30_000 }, async () => {
  const launch = launchIn(dir)
  const a = await open("c-hub-live", "p-hub", launch)
  expect(await open("c-hub-live", "p-hub", launch)).toBe(a)
  expect(log().filter((l) => l.ev === "start")).toHaveLength(1)
})

test("a body that isn't a tool call, sent to the agent's tool port, is answered 400 and the host carries on", { timeout: 30_000 }, async () => {
  const launch = launchIn(dir)
  const link = await open("c-hub-port", "p-hub", launch)
  const feed = log().find((l) => l.ev === "new")!.feed!
  const post = (body: string, key = feed.key) => fetch(feed.url, { method: "POST", headers: { "content-type": "application/json", "x-feed-key": key }, body })
  for (const bad of ["{", "", "null", '{"input":{}}']) {
    const r = await post(bad)
    expect([bad, r.status]).toEqual([bad, 400])
    expect(((await r.json()) as { error: string }).error).toMatch(/^not a tool call/)
  }
  expect((await post("{", "wrong")).status).toBe(403)
  // the port still answers a real call (here no page is open to take it), and the agent still takes turns
  const real = await post(JSON.stringify({ name: "feed_items", input: {} }))
  expect([real.status, ((await real.json()) as { error: string }).error]).toEqual([500, say("tool.feed.refused.no_page")])
  const turn = next(link, ended)
  await act({ op: "prompt", agent: "c-hub-port", prompt: text("Still there?") })
  expect(said(await turn)).toMatch(/^turn 1 of s-1/)
})
