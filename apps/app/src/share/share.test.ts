import { afterEach, beforeEach, expect, test, vi } from "vitest"
import type { Item } from "@/model/types"
import { rootOf, sharedFile, shareTool } from "./agent"
import { addresses, at, expiry, planRequired, sentLine, tally, whoIs, DAY_MS } from "./api"

// The page's side of sharing: which file an item shares, the version chain's first item that keys its link, what the
// feed's share tools send the host, and the words the panel shows for a link.

const item = (id: string, o: Partial<Record<string, unknown>> = {}) =>
  ({ id, project: "p-1", type: "watch", title: `Cut ${id}`, status: "posted", about: [], when: "", notes: [], media: [{ path: `/media/renders/${id}.mp4` }], ...o }) as unknown as Item

let sent: Record<string, unknown>[] = []
beforeEach(() => {
  sent = []
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    expect(url).toBe("/host/share/agent")
    sent.push(JSON.parse(String(init?.body)) as Record<string, unknown>)
    return new Response(JSON.stringify({ ok: true }), { status: 200 })
  })
})
afterEach(() => vi.unstubAllGlobals())

test("a link is kept under the first item of the version chain, so v3 goes onto v1's link", () => {
  const v1 = item("a")
  const v2 = item("b", { replaces: "a" })
  const v3 = item("c", { replaces: "b" })
  expect(rootOf(v3, [v1, v2, v3]).id).toBe("a")
  expect(rootOf(v1, [v1, v2, v3]).id).toBe("a")
  // a chain whose first item is gone stops at the oldest one still there, and a loop doesn't hang
  expect(rootOf(v3, [v2, v3]).id).toBe("b")
  const x = item("x", { replaces: "y" })
  const y = item("y", { replaces: "x" })
  expect(["x", "y"]).toContain(rootOf(x, [x, y]).id)
})

test("only a video, a still or a sound with a file has something to share", () => {
  expect(sharedFile(item("a"))).toBe("/media/renders/a.mp4")
  expect(sharedFile(item("a", { type: "look", media: [{ path: "/media/s.png" }] }))).toBe("/media/s.png")
  expect(sharedFile(item("a", { type: "listen", media: [{ path: "/media/s.wav" }] }))).toBe("/media/s.wav")
  expect(sharedFile(item("a", { type: "play" }))).toBeUndefined()
  expect(sharedFile(item("a", { media: [] }))).toBeUndefined()
})

test("share_link shares the item's own file on its chain's link, in this project only", async () => {
  const items = [item("a"), item("b", { replaces: "a" }), item("z", { project: "p-2" })]
  await shareTool("share_link", { item: "b", days: 7, password: " " }, { items, project: "p-1" })
  expect(sent[0]).toEqual({ op: "share", path: "/media/renders/b.mp4", item: "a", project: "p-1", title: "Cut a", days: 7, download: false })
  await expect(shareTool("share_link", { item: "z" }, { items, project: "p-1" })).rejects.toThrow(/no item z in this project/)
  await expect(shareTool("share_link", { item: "a" }, { items: [item("a", { type: "read" })], project: "p-1" })).rejects.toThrow(/shares a video, a still or a sound/)
})

test("share_link refuses an older version, whose file would go on the link as its newest (0.1.4 review)", async () => {
  const items = [item("a"), item("b", { replaces: "a" }), item("c", { replaces: "b" })]
  await expect(shareTool("share_link", { item: "a" }, { items, project: "p-1" })).rejects.toThrow(/a is an older version: c is the newest/)
  await expect(shareTool("share_link", { item: "b" }, { items, project: "p-1" })).rejects.toThrow(/b is an older version: c is the newest/)
  expect(sent).toEqual([])
  await shareTool("share_link", { item: "c" }, { items, project: "p-1" })
  expect(sent[0]).toMatchObject({ op: "share", path: "/media/renders/c.mp4", item: "a" })
})

test("share_links lists by link, by item (its chain's link) or all", async () => {
  const items = [item("a"), item("b", { replaces: "a" })]
  await shareTool("share_links", { link: "rl_1" }, { items, project: "p-1" })
  await shareTool("share_links", { item: "b" }, { items, project: "p-1" })
  await shareTool("share_links", {}, { items, project: "p-1" })
  expect(sent).toEqual([{ op: "link", id: "rl_1" }, { op: "links", item: "a" }, { op: "links" }])
})

test("share_change stops, replies, resolves or changes, and an empty password takes it off", async () => {
  const ctx = { items: [], project: "p-1" }
  await expect(shareTool("share_change", {}, ctx)).rejects.toThrow(/which link/)
  await shareTool("share_change", { link: "rl_1", stop: true }, ctx)
  await shareTool("share_change", { link: "rl_1", reply: "Fixed in v2", parent: "rc_1" }, ctx)
  await shareTool("share_change", { link: "rl_1", resolve: "rc_1" }, ctx)
  await shareTool("share_change", { link: "rl_1", days: 90, password: "" }, ctx)
  expect(sent).toEqual([
    { op: "stop", id: "rl_1" },
    { op: "reply", id: "rl_1", body: "Fixed in v2", parent: "rc_1" },
    { op: "resolve", id: "rl_1", comment: "rc_1", resolved: true },
    { op: "change", id: "rl_1", days: 90, password: null },
  ])
})

test("the panel's words for a link", () => {
  const now = Date.UTC(2026, 10, 11)
  expect(expiry(now + 29.6 * DAY_MS, now)).toBe("ends in 30 days")
  expect(expiry(now + DAY_MS, now)).toBe("ends in 1 day")
  expect(expiry(now + 5 * 3_600_000, now)).toBe("ends in 5 h")
  expect(expiry(now - 3 * DAY_MS, now)).toBe("ended 3 days ago")
  expect(expiry(null, now)).toBe("never ends")
  expect(tally({ views: 1, comments_count: 0, versions_count: 1, approved: null })).toBe("1 view · 0 comments")
  expect(tally({ views: 4, comments_count: 2, versions_count: 3, approved: { by: "Dana", at: now, version: 3 } })).toBe("4 views · 2 comments · v3 · approved by Dana")
  expect(at(42.9)).toBe("0:42")
  expect(at(3787)).toBe("1:03:07")
  expect(whoIs({ login: "pal", email: "p@x.test" })).toBe("@pal")
  expect(whoIs({ login: null, email: "p@x.test" })).toBe("p@x.test")
  expect(planRequired({ plan_required: true, message: "m" })).toBe(true)
  expect(planRequired({ links: [] })).toBe(false)
})

test("a link's Email field: addresses split on commas, spaces and new lines, each once; what went out, in a line", () => {
  expect(addresses(" ana@example.com, bo@example.com;\ncy@example.com  ana@example.com ")).toEqual(["ana@example.com", "bo@example.com", "cy@example.com"])
  expect(addresses("  ")).toEqual([])
  expect(sentLine({ sent: 1, suppressed: 0, results: [{ to: "ana@example.com", status: "sent" }] })).toBe("Sent to ana@example.com.")
  const mixed = sentLine({
    sent: 2,
    suppressed: 1,
    results: [
      { to: "ana@example.com", status: "sent" },
      { to: "bo@example.com", status: "sent" },
      { to: "cy@example.com", status: "suppressed" },
      { to: "di@example.com", status: "failed" },
    ],
  })
  expect(mixed).toBe("Sent to 2 people. raea can't mail cy@example.com (they've turned off review links by email, or mail there bounced): send them the link yourself. di@example.com didn't go out. Try it again.")
})
