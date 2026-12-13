import { describe, expect, it } from "vitest"
import { agentOf, turnTap, type Turn } from "./turns.ts"

const tap = () => {
  const seen: Turn[] = []
  let t = 1000
  const x = turnTap("claude", (turn) => seen.push(turn), () => t)
  return { x, seen, at: (ms: number) => (t = ms) }
}
const prompt = (id: number) => JSON.stringify({ jsonrpc: "2.0", id, method: "session/prompt", params: { sessionId: "s", prompt: [{ type: "text", text: "a brief nobody should keep" }] } })

describe("a local workspace's turns, read off the box's socket", () => {
  it("names the agent from the socket's address", () => {
    expect(agentOf("ws://127.0.0.1:5000/v1/acp?agent=claude-acp&token=x")).toBe("claude")
    expect(agentOf("ws://127.0.0.1:5000/v1/acp?agent=codex-acp")).toBe("codex")
    expect(agentOf("ws://127.0.0.1:5000/v1/acp")).toBe("other")
    expect(agentOf("not an address")).toBe("other")
  })

  it("counts a turn from its prompt to its answer, with ACP's stop reason and nothing of what was said", () => {
    const { x, seen, at } = tap()
    x.sent(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "session/new", params: {} }))
    x.got(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { sessionId: "s" } }))
    expect(seen).toEqual([])
    x.sent(prompt(2))
    expect(x.waiting).toBe(1)
    // the agent's updates and its own requests pass by
    x.got(JSON.stringify({ jsonrpc: "2.0", method: "session/update", params: { update: { text: "words" } } }))
    x.got(JSON.stringify({ jsonrpc: "2.0", id: 2, method: "session/request_permission", params: {} }))
    expect(seen).toEqual([])
    at(5200)
    x.got(JSON.stringify({ jsonrpc: "2.0", id: 2, result: { stopReason: "end_turn" } }))
    expect(seen).toEqual([{ agent: "claude", ms: 4200, stop: "end_turn" }])
    expect(JSON.stringify(seen)).not.toContain("brief")
    expect(x.waiting).toBe(0)
  })

  it("counts a refused turn by its error's class, and a socket that closed mid-turn as closed", () => {
    const { x, seen } = tap()
    x.sent(prompt(7))
    x.got(JSON.stringify({ jsonrpc: "2.0", id: 7, error: { code: -32000, message: "Authentication required: run claude /login" } }))
    x.sent(prompt(8))
    x.sent(prompt(9))
    x.closed()
    x.closed()
    expect(seen.map((t) => [t.stop, t.error])).toEqual([["failed", "auth"], ["failed", "closed"], ["failed", "closed"]])
  })

  it("is not thrown by a frame that isn't JSON or isn't text", () => {
    const { x, seen } = tap()
    x.sent(prompt(1))
    x.got("{not json")
    x.got(new ArrayBuffer(4))
    x.sent(new ArrayBuffer(4))
    expect(seen).toEqual([])
    expect(x.waiting).toBe(1)
  })
})
