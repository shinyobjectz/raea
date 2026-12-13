// raea docs/agents.feature A1/A2: chats run on a provider, the workspace's agents are only the templates the person
// made, and the built app's sample world carries its agents as authors' names only.
import { describe, expect, it as test } from "vitest"
import fixtures from "./fixtures.json"
import { agentsIn, membersIn, raeaAgent } from "./agents"
import { sampleAuthors, world } from "./data"
import { authorOf } from "./rules"
import type { World } from "./types"
import { chatMember, memberOf, primaryOf, provider, PROVIDERS } from "@/chat/provider"

describe("providers (A1)", () => {
  test("Claude Code is first in the menus, the rest in the catalog's one order, and nothing is a default: with no pick a chat runs on nothing (Shane)", () => {
    expect(PROVIDERS[0]).toEqual({ id: "claude-acp", name: "Claude" })
    expect(PROVIDERS.map((p) => p.id)).toEqual(["claude-acp", "codex-acp", "kimi", "gemini", "opencode"])
    expect(chatMember("w-a1")).toBeUndefined()
    const kimi = chatMember("w-a1", "kimi")!
    expect(kimi).toMatchObject({ name: "Kimi", provider: "kimi", launch: { registry: "kimi" } })
    expect(kimi.instructions).toBeUndefined()
  })

  test("a provider is a member of the workspace's sessions, never one of its agents", () => {
    const claude = provider("w-a1b", "claude-acp")
    expect(claude).toMatchObject({ name: "Claude", provider: "claude-acp", launch: { registry: "claude-acp" } })
    expect(agentsIn("w-a1b")).toEqual([])
    expect(membersIn("w-a1b").map((a) => a.id)).toEqual([claude.id])
    // the same provider is the same member, however many chats run on it
    expect(provider("w-a1b", "claude-acp")).toBe(claude)
  })

  test("the last pick holds while it's still there; a template gone or an unknown id is no pick, not another AI", () => {
    expect(chatMember("w-a1c", "gemini")?.provider).toBe("gemini")
    expect(chatMember("w-a1c", "a-gone")).toBeUndefined()
    world.agents.push({ id: "a-t1", name: "Lighting", role: "lights scenes", hue: 2, workspace: "w-a1c", launch: { registry: "claude-acp", command: "", args: [] } })
    expect(chatMember("w-a1c", "a-t1")?.name).toBe("Lighting")
  })

  test("threads made before 11-09 with the Director go on with the primary, if any; a provider's thread finds it again", () => {
    expect(memberOf("w-a1d", "a-director-w-a1d")).toBeUndefined()
    expect(memberOf("w-a1d", "a-director-w-a1d", "claude-acp")?.provider).toBe("claude-acp")
    expect(memberOf("w-a1d", "p-codex-acp-w-a1d")).toMatchObject({ name: "ChatGPT", provider: "codex-acp" })
    expect(memberOf("w-a1d", "a-nobody")).toBeUndefined()
  })
})

describe("no agent types (A2)", () => {
  test("a workspace has no agents until the person makes one: raea itself isn't one", () => {
    const raea = raeaAgent("w-a2")
    expect(raea).toMatchObject({ name: "raea", provider: "raea" })
    expect(raea.launch).toBeUndefined()
    expect(agentsIn("w-a2")).toEqual([])
  })

  test("the built app's sample keeps its authors as names and colours, with no agent or session behind them (A2c)", () => {
    const w = structuredClone(fixtures) as unknown as World
    const posted = w.items.find((i) => w.connections.some((c) => c.id === i.connection))!
    const conn = w.connections.find((c) => c.id === posted.connection)!
    const agent = w.agents.find((a) => a.id === conn.agent)!
    sampleAuthors(w)
    expect(w.connections).toEqual([])
    expect(w.agents.every((a) => a.sample)).toBe(true)
    const after = w.items.find((i) => i.id === posted.id)!
    expect(after.by).toEqual({ name: agent.name, role: agent.role, hue: agent.hue })
    expect(after.connection).toBe("")
    // the sample authors are never the workspace's agents, the dev page's included (it keeps their sessions only)
    world.agents.push({ ...agent, id: "a-sample-x", sample: true })
    expect(agentsIn("w-default").some((a) => a.id === "a-sample-x")).toBe(false)
  })

  test("the dev page's sample agents are authors too: no list offers Planner, Builder or Cutter (Shane 11-12)", () => {
    const shipped = ["a-boards", "a-grade", "a-score", "a-check", "a-plan", "a-build", "a-play", "a-reel"]
    expect(world.agents.filter((a) => shipped.includes(a.id)).map((a) => [a.id, a.sample])).toEqual(shipped.map((id) => [id, true]))
    expect(agentsIn("w-default").filter((a) => shipped.includes(a.id))).toEqual([])
  })

  test("an author by name only reads as that poster", () => {
    const w = structuredClone(fixtures) as unknown as World
    sampleAuthors(w)
    const item = w.items.find((i) => i.by)!
    expect(authorOf(item, w)).toMatchObject({ name: item.by!.name })
  })
})

describe("the primary (A6a)", () => {
  test("unset, there is none (no default: the place asks for a pick); a provider's model is the one picked for it", () => {
    expect(primaryOf("w-a6", {})).toEqual({ member: undefined, model: undefined })
    expect(primaryOf("w-a6", { chatModel: { kimi: "kimi-code/k3" } })).toEqual({ member: undefined, model: undefined })
    const p = primaryOf("w-a6", { chatOn: "claude-acp", chatModel: { kimi: "kimi-code/k3", "claude-acp": "opus" } })
    expect(p.member?.provider).toBe("claude-acp")
    expect(p.model).toBe("opus")
  })

  test("one of the person's agents can be the primary: it runs its own model, and a gone one leaves none", () => {
    world.agents.push({ id: "a-lead-1", name: "Lead", role: "", hue: 1, workspace: "w-a6b", launch: { registry: "kimi", command: "", args: [], model: "kimi-code/k3" } })
    const p = primaryOf("w-a6b", { chatOn: "a-lead-1", chatModel: { kimi: "other" } })
    expect(p.member?.name).toBe("Lead")
    expect(p.model).toBeUndefined()
    expect(primaryOf("w-a6b", { chatOn: "a-gone" }).member).toBeUndefined()
  })
})
