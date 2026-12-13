import { readPlan } from "@raea/task"
import { describe, expect, it } from "vitest"
import type { Item, OutsideSession, SessionItem } from "@/model/types"
import { closed, followed, holds, outsideId, outsideItem, projectsOf, slug } from "./outside"
import { todosOf } from "./todo"

const s: OutsideSession = { id: "aaaaaaaa-1111", harness: "Claude Code", name: "The oil door", inbox: "claude-code-aaaaaaaa", cwd: "/x/stay", projects: ["stay"], state: "working", started: "2026-11-13T09:00:00.000Z", updated: "2026-11-13T09:30:00.000Z", said: "Lighting it now.", doing: "Edit: door.tsx" }
const item = (id: string, c: Partial<Item>): Item => ({ id, type: "watch", title: id, project: "stay", status: "posted", about: [], notes: [], when: "2026-11-13T09:00:00Z", connection: "", ...c }) as Item

describe("a session started outside raea, in the feed", () => {
  it("is in the projects it works in and the ones it has posted to", () => {
    expect(projectsOf(s, [])).toEqual(["stay"])
    expect(projectsOf({ ...s, projects: [] }, [item("i-1", { project: "reel", by: { name: "Claude Code", inbox: "claude-code-aaaaaaaa" } }), item("i-2", { project: "pong", by: { name: "Codex", inbox: "codex-1" } })])).toEqual(["reel"])
    expect(projectsOf({ ...s, projects: [] }, [])).toEqual([])
  })
  it("its bubble says who it is and what it's doing, with no chat to open or stop", () => {
    const b = outsideItem(s, "stay", "2026-11-13T10:00:00.000Z")
    expect(b).toMatchObject({ id: outsideId(s, "stay"), type: "session", title: "The oil door", connection: "", status: "making", said: "Lighting it now.", did: "Edit: door.tsx", outside: { harness: "Claude Code", state: "working", inbox: "claude-code-aaaaaaaa" } })
    expect(b.ended).toBeUndefined()
  })
  it("follows the session: unchanged, nothing is written; new words update it in place; working again brings it back up", () => {
    const b = outsideItem(s, "stay", "2026-11-13T10:00:00.000Z")
    expect(followed(b, s, "2026-11-13T10:00:04.000Z")).toBeNull()
    const spoke = followed(b, { ...s, said: "Rendering." }, "2026-11-13T10:01:00.000Z")!
    expect([spoke.said, spoke.when, spoke.turns]).toEqual(["Rendering.", b.when, 1])
    const idle = followed(spoke, { ...s, said: "Rendering.", state: "idle", doing: undefined }, "2026-11-13T10:02:00.000Z")!
    expect([idle.outside!.state, idle.did, idle.when]).toEqual(["idle", undefined, b.when])
    const again = followed(idle, { ...s, said: "Rendering." }, "2026-11-13T10:05:00.000Z")!
    expect([again.outside!.state, again.when, again.since, again.turns]).toEqual(["working", "2026-11-13T10:05:00.000Z", "2026-11-13T10:05:00.000Z", 2])
  })
  it("ends when the session is no longer open, keeping its last words, and opens again if it comes back", () => {
    const b = closed(outsideItem(s, "stay", "2026-11-13T10:00:00.000Z"), "2026-11-13T11:00:00.000Z")
    expect(b).toMatchObject({ ended: "2026-11-13T11:00:00.000Z", outcome: "done", status: "posted", said: "Lighting it now." })
    expect(followed(b, s, "2026-11-13T12:00:00.000Z")).toMatchObject({ ended: undefined, status: "making", turns: 2 })
  })
  it("has the tasks that @name it and the edits on what it posted", () => {
    expect(slug("The oil door")).toBe("the-oil-door")
    const items = [
      item("i-1", { by: { name: "Claude Code", inbox: "claude-code-aaaaaaaa" }, comments: [{ id: "c1", text: "warmer", author: { kind: "person", name: "You" }, when: "2026-11-13T10:00:00Z", sent: "n1" }] }),
      item("i-2", { comments: [{ id: "c2", text: "shorter", author: { kind: "person", name: "You" }, when: "2026-11-13T10:00:00Z", sent: "n2" }] }),
    ]
    // named as a typed @mention of no agent is kept, by its inbox, or not at all
    const plan = readPlan({
  tasks: [
    {
      keyword: "TODO",
      title: "Light the door",
      props: {
        AGENT: "@the-oil-door",
      },
    },
    {
      keyword: "TODO",
      title: "Open it",
      props: {
        AGENT: "claude-code-aaaaaaaa",
      },
    },
    {
      keyword: "TODO",
      title: "Cut the open",
      props: {
        AGENT: "a-grade",
      },
    },
  ],
})
    const rows = todosOf(["stay"], { stay: plan }, items)
    const o = (outsideItem(s, "stay", "") as SessionItem).outside!
    expect(rows.filter((r) => holds(o, r)).map((r) => r.text)).toEqual(["Light the door", "Open it", "A note on “i-1”"])
  })
})

// Whether an item's poster still reads its inbox, asked when a round is sent on the item (Shane 11-13: a send
// re-establishes the agent when its session is gone). Only a session the host can see is ever said to be gone.
describe("posterOpen", () => {
  const withHost = async (answer: unknown, f: () => Promise<void>) => {
    const was = globalThis.fetch
    globalThis.fetch = (async () => (answer instanceof Error ? Promise.reject(answer) : new Response(JSON.stringify(answer), { status: 200 }))) as typeof fetch
    try {
      await f()
    } finally {
      globalThis.fetch = was
    }
  }
  it("a Claude Code session is open while the host lists its inbox, and gone when it doesn't", async () => {
    const { posterOpen } = await import("./outside")
    await withHost({ sessions: [{ inbox: "claude-code-1234abcd" }] }, async () => {
      expect(await posterOpen("claude-code-1234abcd")).toBe(true)
      expect(await posterOpen("claude-code-ffff0000")).toBe(false)
    })
  })
  it("no inbox is nobody; another harness's inbox, and a host that can't say, are taken to be followed", async () => {
    const { posterOpen } = await import("./outside")
    await withHost({ sessions: [] }, async () => {
      expect(await posterOpen(undefined)).toBe(false)
      expect(await posterOpen("codex-film")).toBe(true)
    })
    await withHost(new Error("no host"), async () => expect(await posterOpen("claude-code-1234abcd")).toBe(true))
  })
})
