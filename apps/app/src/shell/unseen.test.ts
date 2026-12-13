// The sidebar's badges count only what the feed draws (Shane 11-14: "my feed and inbox count goes up but nothing
// changed on the feed its counting something else"): what the person hid or muted isn't counted, and what a session
// posted during its turn counts as the card it is.
import { describe, expect, it } from "vitest"
import { DEFAULT_RULES, rootOf } from "@/model/curate"
import { world } from "@/model/data"
import { authorOf } from "@/model/rules"
import type { Item, SessionItem } from "@/model/types"
import { unseenIn } from "./Channels"

const feed = world.feeds.find((f) => f.project === "p-ides")!
const items = world.items
const tags = new Map<string, string[]>()
const byId = new Map(items.map((i) => [i.id, i]))
const counted = unseenIn(feed, items, tags, DEFAULT_RULES)

describe("unseenIn", () => {
  it("counts the project's posted work", () => {
    expect(counted.length).toBeGreaterThan(1)
  })
  it("leaves out what the person hid", () => {
    const one = byId.get(counted[0])!
    const after = unseenIn(feed, items, tags, { ...DEFAULT_RULES, hidden: [rootOf(one, byId)] })
    expect(after).not.toContain(one.id)
    expect(after.length).toBe(counted.length - 1)
  })
  it("leaves out a muted agent's posts", () => {
    const author = counted.map((id) => authorOf(byId.get(id)!, world)).find(Boolean)!
    const after = unseenIn(feed, items, tags, { ...DEFAULT_RULES, muted: [{ kind: "agent", agent: author.id }] })
    expect(after.length).toBeLessThan(counted.length)
    expect(after.every((id) => authorOf(byId.get(id)!, world)?.id !== author.id)).toBe(true)
  })
  // (a feed is items only since 11-15: a session, in raea or outside it, is no card there, and what it posted is a card
  // of its own, counted as one whatever becomes of the session's item)
  it("counts what an outside session posted during its turn as a card of its own, and never the session", () => {
    const now = new Date().toISOString()
    const bubble: SessionItem = {
      id: "s-out-test",
      type: "session",
      title: "Somewhere else",
      project: "p-ides",
      status: "making",
      about: [],
      notes: [],
      media: [],
      component: { template: "session" },
      connection: "",
      when: now,
      since: now,
      turns: 1,
      outside: { id: "o-test", harness: "Claude Code", name: "Somewhere else", inbox: "claude-code-test", cwd: "/tmp", state: "working" },
    } as unknown as SessionItem
    const shown = { id: "i-out-shown", type: "read", title: "A note from outside", project: "p-ides", status: "posted", about: [], notes: [], media: [], component: { template: "read" }, connection: "", when: now, by: { name: "Claude Code", inbox: "claude-code-test" } } as unknown as Item
    const all = [...items, bubble, shown]
    expect(unseenIn(feed, all, tags, DEFAULT_RULES)).toContain(shown.id)
    expect(unseenIn(feed, all, tags, DEFAULT_RULES)).not.toContain(bubble.id)
    expect(unseenIn(feed, all, tags, { ...DEFAULT_RULES, hidden: [bubble.id] })).toContain(shown.id)
  })
})
