// Slash commands reach the agent as commands (Shane 11-16: "skills or commands like /goal ... dont seem to actually
// work"): which words are one (acp/protocol.ts commandOf, ui/commands.ts agentCommand), and a New chat's first line that
// is raea's /goal setting the chat's goal (chat/sessions.ts startChat).
import { describe, expect, it } from "vitest"
import { commandOf } from "@/acp/protocol"
import { goalStart } from "@/chat/goal"
import { agentCommand } from "./commands"

const CLAUDE = ["compact", "context", "model", "raea", "goal", "stripe:explain-error"].map((name) => ({ name, description: "" }))

describe("a slash command", () => {
  it("is /name and the words after it; a path or a bare slash isn't", () => {
    expect(commandOf("/compact")).toEqual({ name: "compact", args: "" })
    expect(commandOf("  /raea a teaser\nfor act one ")).toEqual({ name: "raea", args: "a teaser\nfor act one" })
    expect(commandOf("/stripe:explain-error card_declined")).toEqual({ name: "stripe:explain-error", args: "card_declined" })
    expect(commandOf("/Users/you/cut.mp4 is too dark")).toBeNull()
    expect(commandOf("/")).toBeNull()
    expect(commandOf("make it /darker")).toBeNull()
    expect(commandOf("/2 of them")).toBeNull()
  })

  it("is the agent's when it lists that name, or any while it has listed none", () => {
    expect(agentCommand("/compact", CLAUDE)).toEqual({ name: "compact", args: "" })
    expect(agentCommand("/Raea a teaser", CLAUDE)?.name).toBe("Raea")
    expect(agentCommand("/tmp is full", CLAUDE)).toBeNull()
    expect(agentCommand("/tmp is full", undefined)?.name).toBe("tmp")
    expect(agentCommand("/tmp is full", [])?.name).toBe("tmp")
    expect(agentCommand("compact it", CLAUDE)).toBeNull()
  })
})

describe("the box's search", () => {
  it("opens for / and @ wherever a word starts with them, not inside one", async () => {
    const { tokenAt } = await import("./Composer")
    const at = (t: string) => tokenAt(t, t.length)
    expect(at("/rae")).toEqual({ kind: "/", start: 0, query: "rae" })
    expect(at("use /Rae")).toEqual({ kind: "/", start: 4, query: "rae" })
    expect(at("then (/compact")).toEqual({ kind: "/", start: 6, query: "compact" })
    expect(at("try /stripe:expl")).toEqual({ kind: "/", start: 4, query: "stripe:expl" })
    expect(at("ask @kim")).toEqual({ kind: "@", start: 4, query: "kim" })
    expect(at("@")).toEqual({ kind: "@", start: 0, query: "" })
    expect(at("and/or")).toBeNull()
    expect(at("me@x")).toBeNull()
    expect(at("/raea then more")).toBeNull()
    // the caret where it's being typed, mid-text
    expect(tokenAt("say /ra and go", 7)).toEqual({ kind: "/", start: 4, query: "ra" })
  })
})

describe("a New chat's first line", () => {
  it("that is /goal sets the chat's goal, named by its condition, and asks the agent to work toward it", async () => {
    const { firstPrompts, startChat } = await import("@/chat/sessions")
    const { world } = await import("@/model/data")
    const threads = new Map<string, unknown>()
    const set = (id: string, f: (t: never) => unknown) => threads.set(id, f(threads.get(id) as never))
    const member = { id: "a-test-goal", name: "Claude", role: "", provider: "claude" }
    const id = startChat("ws-test", member as never, "p-test", "/goal the trailer is posted with captions", set as never)
    const plain = startChat("ws-test", member as never, "p-test", "/raea a teaser", set as never)
    try {
      const t = threads.get(id) as { goal?: { text: string; status: string }; title: string }
      expect(t.goal).toMatchObject({ text: "the trailer is posted with captions" })
      expect(t.title).not.toMatch(/^\/goal/)
      expect(firstPrompts.get(id)).toBe(goalStart(t.goal as never))
      // anything else goes as written
      expect((threads.get(plain) as { goal?: unknown }).goal).toBeUndefined()
      expect(firstPrompts.get(plain)).toBe("/raea a teaser")
    } finally {
      for (const c of [id, plain]) {
        firstPrompts.delete(c)
        world.connections.splice(world.connections.findIndex((x) => x.id === c), 1)
      }
    }
  })
})
