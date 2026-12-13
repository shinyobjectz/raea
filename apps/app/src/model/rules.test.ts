import { describe, expect, it } from "vitest"
import { world } from "./data"
import { agentState, agentStateUncached, authorOf, canPick, feedEntries, foldTestRuns, heads, isStatus, versionChain, versionNumber } from "./rules"
import { EMPTY_QUERY, formatQuery, matchItem, parseQuery, toggleFacet } from "./query"
import { curateFeed, DEFAULT_RULES, entryKey, type FeedRules } from "./curate"
import type { FeedEntry } from "./rules"
import { ITEM_TYPES, STATUSES, type Item, type TestItem } from "./types"

const byId = new Map(world.items.map((i) => [i.id, i]))
const item = (id: string) => byId.get(id)!
const test = (id: string, when: string, failing: string[], suite = "s"): TestItem => ({
  id,
  type: "test",
  title: id,
  project: "p",
  status: "posted",
  suite,
  about: [],
  when,
  notes: [],
  media: [],
  component: { template: "results" },
  connection: "c",
  checks: ["a", "b", "c"].map((c) => ({ id: c, name: c, pass: !failing.includes(c) })),
})

describe("status list", () => {
  it("is the fixed list, in order", () => {
    expect(STATUSES).toEqual(["planned", "making", "posted", "seen", "done"])
  })
  it("rejects anything else", () => {
    expect(isStatus("seen")).toBe(true)
    expect(isStatus("in review")).toBe(false)
    expect(isStatus("stage")).toBe(false)
  })
  it("every fixture item uses it", () => {
    for (const i of world.items) expect(isStatus(i.status), i.id).toBe(true)
  })
})

describe("version number", () => {
  it("is counted from the version chain", () => {
    expect(versionNumber(item("i-reel-1"), byId)).toBe(1)
    expect(versionNumber(item("i-reel-2"), byId)).toBe(2)
    expect(versionChain(item("i-reel-2"), byId).map((i) => i.id)).toEqual(["i-reel-1", "i-reel-2"])
  })
  it("is never stored on an item", () => {
    for (const i of world.items) expect(Object.keys(i)).not.toContain("version")
  })
  it("stops on a cycle instead of looping", () => {
    const a = { ...item("i-reel-1"), id: "x", replaces: "y" } as Item
    const b = { ...item("i-reel-1"), id: "y", replaces: "x" } as Item
    const m = new Map([a, b].map((i) => [i.id, i]))
    expect(versionNumber(a, m)).toBe(2)
  })
  it("the feed shows only the latest version", () => {
    const ids = heads(world.items).map((i) => i.id)
    expect(ids).toContain("i-reel-2")
    expect(ids).not.toContain("i-reel-1")
  })
})

describe("test-row folding", () => {
  it("folds repeat runs with the same result into one row", () => {
    const rows = foldTestRuns([test("r1", "1", ["b"]), test("r2", "2", ["b"]), test("r3", "3", ["b"])])
    expect(rows).toHaveLength(1)
    expect(rows[0].runs.map((r) => r.id)).toEqual(["r1", "r2", "r3"])
    expect(rows[0].latest.id).toBe("r3")
    expect([rows[0].passed, rows[0].total]).toEqual([2, 3])
  })
  it("opens a new row when something starts failing or is fixed", () => {
    const rows = foldTestRuns([test("r1", "1", []), test("r2", "2", ["a"]), test("r3", "3", ["a"]), test("r4", "4", [])])
    expect(rows.map((r) => r.runs.map((x) => x.id))).toEqual([["r1"], ["r2", "r3"], ["r4"]])
  })
  it("orders runs by time, not by input order", () => {
    const rows = foldTestRuns([test("r2", "2", ["a"]), test("r1", "1", [])])
    expect(rows.map((r) => r.latest.id)).toEqual(["r1", "r2"])
  })
  it("keeps suites apart", () => {
    const rows = foldTestRuns([test("a1", "1", [], "A"), test("b1", "2", [], "B"), test("a2", "3", [], "A")])
    expect(rows).toHaveLength(2)
  })
  it("folds the fixture's act-one check into two rows: the fix of loudness opens the second", () => {
    const feed = world.feeds.find((f) => f.id === "f-ides-checks")!
    const rows = feedEntries(world, feed).flatMap((e) => (e.kind === "tests" ? [e.row] : []))
    expect(rows.map((r) => r.runs.length)).toEqual([1, 2])
    expect(rows[0].passed).toBe(5)
  })
})

describe("feed", () => {
  it("is newest first", () => {
    const feed = world.feeds.find((f) => f.id === "f-ides-all")!
    const whens = feedEntries(world, feed).map((e) => e.when)
    expect(whens).toEqual([...whens].sort().reverse())
  })
  it("the author comes from the connection", () => {
    expect(authorOf(item("i-forum-2"), world)?.name).toBe("Grade")
  })
  it("picking needs raea-made media", () => {
    expect(canPick(item("i-forum-2"))).toBe(true)
    expect(canPick({ ...item("i-forum-2"), media: [{ ...item("i-forum-2").media[0], raeaMade: false }] } as Item)).toBe(false)
  })
})

describe("agent state", () => {
  it("is working while its connection has a run, waiting while its question is unanswered, else idle", () => {
    // a run is live state (src/agent/activity.ts): the world loads with none, whatever its file said
    expect(agentState(world, world.items, "a-grade")).toBe("idle")
    const running = { ...world, connections: world.connections.map((c) => (c.agent === "a-grade" ? { ...c, working: { since: "now", on: "Regrading" } } : c)) }
    expect(agentState(running, world.items, "a-grade")).toBe("working")
    expect(agentState(world, world.items, "a-plan")).toBe("waiting")
    expect(agentState(world, world.items, "a-boards")).toBe("idle")
  })
  it("stops waiting once the person answers", () => {
    const answered = world.items.map((i) => (i.id === "i-ask" ? { ...i, status: "done" as const } : i))
    expect(agentState(world, answered, "a-plan")).toBe("idle")
  })
  it("says the same as reading every item each time, for every agent, kept once per items (a mark on every card asks it)", () => {
    const answered = world.items.map((i) => (i.id === "i-ask" ? { ...i, status: "done" as const } : i))
    for (const items of [world.items, answered, world.items])
      for (const a of world.agents) expect(agentState(world, items, a.id), a.id).toBe(agentStateUncached(world, items, a.id))
    // a connection made after the items were read: its agent's ask counts, the same items or not
    const later = { ...world, connections: [...world.connections, { ...world.connections[0], id: "c-later", agent: "a-later" }] }
    const asked = [...world.items, { ...item("i-ask"), id: "i-ask-later", connection: "c-later" }]
    expect(agentState(world, asked, "a-later")).toBe("idle")
    expect(agentState(later, asked, "a-later")).toBe("waiting")
  })
})

describe("fixtures", () => {
  it("cover every type and every status", () => {
    // every type but plugin, message and session: a plugin item is drawn by a plugin the person installed, which no
    // sample can stand in for; a message is what the person sends from a feed, to a chat in this page; a session is an
    // agent's turn in a chat as it runs here (feed/SessionKeeper.tsx)
    expect(new Set(world.items.map((i) => i.type))).toEqual(new Set(ITEM_TYPES.filter((t) => t !== "plugin" && t !== "message" && t !== "session")))
    expect(new Set(world.items.map((i) => i.status))).toEqual(new Set(STATUSES))
  })
  it("reference real projects, connections, libraries and versions", () => {
    for (const i of world.items) {
      expect(world.projects.some((p) => p.id === i.project), i.id).toBe(true)
      expect(world.connections.some((c) => c.id === i.connection), i.id).toBe(true)
      if (i.replaces) expect(byId.has(i.replaces), i.id).toBe(true)
      for (const m of i.media) {
        const library = world.libraries.find((b) => b.id === m.library)
        expect(library?.files.some((f) => f.path === m.path), `${i.id} ${m.path}`).toBe(true)
        expect(world.projects.find((p) => p.id === i.project)?.libraries, `${i.id} links ${m.library}`).toContain(m.library)
      }
    }
  })
})

describe("feed curation", () => {
  const feed = world.feeds.find((f) => f.id === "f-ides-all")!
  const ids = (es: FeedEntry[]) => es.map(entryKey)
  const rules = (r: Partial<FeedRules>): FeedRules => ({ ...DEFAULT_RULES, ...r })

  it("shows one entry per version chain and folds repeat runs, keeping what it took out", () => {
    const c = curateFeed(world, feed, DEFAULT_RULES)
    expect(c.entries).toHaveLength(14) // the room's scene, ten, plus the trailer storyboard, its shaping round and the act one whiteboard
    expect(ids(c.entries)).toContain("i-forum-2")
    expect(ids(c.entries)).not.toContain("i-forum-1")
    expect(c.hidden.find((h) => entryKey(h.entry) === "i-forum-1")?.reason).toEqual({ kind: "older-version", head: "i-forum-2" })
    expect(c.hidden.find((h) => entryKey(h.entry) === "i-check-1")?.reason).toEqual({ kind: "folded", into: "i-check-2" })
    expect(c.why.get("i-forum-2")).toContain("newest of 2 versions")
  })
  it("can show every version and every run", () => {
    const c = curateFeed(world, feed, rules({ versions: "all", foldTests: false }))
    expect(ids(c.entries)).toEqual(expect.arrayContaining(["i-forum-1", "i-forum-2", "i-check-1", "i-check-2", "i-check-3"]))
    expect(c.entries).toHaveLength(17)
  })
  it("pins by chain, so the pin follows to the newest version", () => {
    const c = curateFeed(world, feed, rules({ pinned: ["i-forum-1"] }))
    expect(ids(c.pinned)).toEqual(["i-forum-2"])
    expect(ids(c.entries)).not.toContain("i-forum-2")
  })
  it("mutes an agent or a named thing, and hides a chain with its later versions", () => {
    const byAgent = curateFeed(world, feed, rules({ muted: [{ kind: "agent", agent: "a-grade" }] }))
    expect(ids(byAgent.entries)).not.toContain("i-forum-2")
    expect(ids(byAgent.entries)).not.toContain("i-hero")
    const byAbout = curateFeed(world, feed, rules({ muted: [{ kind: "about", about: "ides › The Senate" }] }))
    expect(ids(byAbout.entries)).not.toContain("i-steps")
    expect(byAbout.hidden.find((h) => entryKey(h.entry) === "i-theme-2")?.reason).toEqual({ kind: "muted-about", about: "ides › The Senate" })
    const hidden = curateFeed(world, feed, rules({ hidden: ["i-theme-1"] }))
    expect(ids(hidden.entries)).not.toContain("i-theme-2")
  })
})

describe("search", () => {
  const none = () => false
  it("reads words and facets, and writes them back", () => {
    const q = parseQuery("forum type:look status:posted,seen")
    expect(q).toEqual({ words: ["forum"], facets: { type: ["look"], status: ["posted", "seen"] } })
    expect(formatQuery(q)).toBe("type:look status:posted,seen forum")
  })
  it("matches items by what a person would call them", () => {
    expect(matchItem(item("i-forum-2"), parseQuery("cooler"), world, none)).toBe(true)
    expect(matchItem(item("i-forum-2"), parseQuery("grade"), world, none)).toBe(true) // the agent
    expect(matchItem(item("i-forum-2"), parseQuery("about:forum type:look"), world, none)).toBe(true)
    expect(matchItem(item("i-forum-2"), parseQuery("type:watch"), world, none)).toBe(false)
    expect(matchItem(item("i-board"), parseQuery("same beat"), world, none)).toBe(true) // a note on it
  })
  it("toggles a facet value on and off", () => {
    const on = toggleFacet(EMPTY_QUERY, "type", "watch")
    expect(on.facets.type).toEqual(["watch"])
    expect(toggleFacet(on, "type", "watch").facets.type).toEqual([])
  })
})
