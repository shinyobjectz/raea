// A chat's mark in the sidebar is its own session's state (Shane 11-09: chats "just keep running always even when the
// agent isnt running"): every chat on one provider is the same member, so the member's state would turn them all.
import { expect, test } from "vitest"
import { agentState, sessionState } from "./rules"
import type { Item, World } from "./types"

test("only the session whose turn runs is working; an ask it posted is its own wait", () => {
  const w = { connections: [{ id: "c-a", agent: "p-kimi-w", project: "p1", working: { since: "", on: "Cut a teaser" } }, { id: "c-b", agent: "p-kimi-w", project: "p2" }] } as unknown as World
  const ask = { id: "i-1", type: "ask", status: "posted", connection: "c-b" } as unknown as Item
  expect(agentState(w, [], "p-kimi-w")).toBe("working")
  expect(sessionState(w, [ask], "c-a")).toBe("working")
  expect(sessionState(w, [ask], "c-b")).toBe("waiting")
  expect(sessionState(w, [], "c-b")).toBe("idle")
  expect(sessionState(w, [], "c-gone")).toBe("idle")
})
