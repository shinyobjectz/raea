// `raea show` into this Mac's own raea cloud (shown.ts): a show waits in Needs you with its files, notes go back to the
// session's inbox, shown again it's the same project's next version, the approval ends it, and a folder's shows are
// one project. Needs the Worker built
// with the shown route (node host/local-cloud/build.mjs from raea-platform's v3-desktop-review).
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { expect, test } from "vitest"
import type { Shown } from "../show"
import { hereLinks } from "./api"
import { compositionsIn } from "../compositions"
import { localCloud } from "./run"
import { filesOf, optionsOf, shownRoutes, summaryOf } from "./shown"

const built = path.join(import.meta.dirname, "out", "worker.mjs")
const hasShown = existsSync(built) && readFileSync(built, "utf8").includes("/v1/projects/shown")

test("a show's files and words: its own files and previews, its questions with their choices", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "raea-shown-"))
  const a = path.join(dir, "a.png")
  writeFileSync(a, "x")
  expect(filesOf({ files: [a, "/nope/b.png", "relative.png"], questions: [{ preview: a, choices: [{ preview: a }] }] })).toEqual([a])
  expect(summaryOf({ question: "Which ending?", choices: ["Dawn", "Dusk"], ask: "Pick one" })).toBe("Which ending?\n- Dawn\n- Dusk\nPick one")
  expect(summaryOf({ questions: [{ ask: "Colour?", choices: [{ label: "Red" }, { label: "Blue" }] }] })).toBe("Colour?\n- Red\n- Blue")
})

test("a stop's stored file links are given at the origin the host is at now; other links are left", () => {
  const f = "/f/axtest_library/file-da5776b5ce7f8b8ddc5a2005?exp=1&sig=a"
  for (const o of ["http://local", "http://127.0.0.1:5000", "http://localhost:81"]) expect(hereLinks(JSON.stringify({ links: [o + f] }), "http://127.0.0.1:9")).toBe(JSON.stringify({ links: ["http://127.0.0.1:9" + f] }))
  for (const l of ["https://api.raea.cloud" + f, "http://127.0.0.1:5000/page", "http://local.example" + f]) expect(hereLinks(l, "http://127.0.0.1:9")).toBe(l)
})

test.skipIf(!hasShown)("a show waits in Needs you; notes reach the inbox; shown again it's version 2; approved it ends", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "raea-shown-"))
  const inboxDir = path.join(dir, "inbox")
  process.env.RAEA_INBOX_DIR = inboxDir
  const worker = await import(built)
  const c = await localCloud({ dir, worker, origin: "http://127.0.0.1:9" })
  try {
    const call = async (m: string, p: string, b?: unknown) =>
      (await (await c.fetch(new Request(`http://127.0.0.1:9${p}`, { method: m, headers: { "content-type": "application/json" }, body: b === undefined ? undefined : JSON.stringify(b) }))).json()) as any
    await call("POST", "/v1/agents", { name: "Mac agent" })
    const root = path.join(dir, "root")
    mkdirSync(root)
    const shown = shownRoutes({ cloud: async () => c, dir, root: async () => root })
    const still = path.join(dir, "cut.png")
    writeFileSync(still, "png")
    const s: Shown = { kind: "item", id: "i-show-1", type: "look", title: "The cut", project: "game", workspace: "Raea", url: "", inbox: path.join(inboxDir, "sess-1.jsonl") } as Shown
    const by = { name: "Claude Code", inbox: "sess-1" }
    const first = await shown.post({ files: [still], title: "The cut", by }, s)
    expect(first?.workspace).toBe("default")
    // the session that showed it, for the Inbox's connected sessions and "Move this into raea?"
    expect(shown.inboxOf(first!.project)).toBe("sess-1")
    let t = await call("GET", `/v1/projects/${first!.project}`)
    expect(t).toMatchObject({ status: "needs_you", from: "outside" })
    expect(t.waiting.links).toHaveLength(1)
    // signed at this host's own origin, so the page can read it (a made-up one opened a .md in the video player, 11-23)
    expect(t.waiting.links[0]).toMatch(/^http:\/\/127\.0\.0\.1:9\/f\//)
    expect((await call("GET", "/v1/inbox")).data?.some((e: { project?: string; id?: string }) => JSON.stringify(e).includes(first!.project))).toBe(true)

    await call("POST", `/v1/projects/${first!.project}/decide`, { approve: false, note: "Shorter intro" })
    expect(await shown.forward()).toBe(1)
    const lines = readFileSync(path.join(inboxDir, "sess-1.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l))
    expect(lines[0]).toMatchObject({ item: "i-show-1", project: "game", title: "The cut", kind: "note", text: "Shorter intro" })
    expect(await shown.forward()).toBe(0)

    const again = await shown.post({ files: [still], title: "The cut", by, replaces: "i-show-1" }, { ...s, id: "i-show-2" })
    expect(again?.project).toBe(first!.project)
    t = await call("GET", `/v1/projects/${first!.project}`)
    expect(t.status).toBe("needs_you")
    expect(t.reports).toHaveLength(2)

    await call("POST", `/v1/projects/${first!.project}/decide`, { approve: true, note: "" })
    expect(await shown.forward()).toBe(1)
    // its raea:// link finds it, past its end too
    expect(shown.projectOf("i-show-2")).toEqual({ project: first!.project, workspace: "default" })
    expect(shown.projectOf("i-show-9")).toBeUndefined()
    expect(shown.projectOf("i-show-2", "game")).toBeDefined()
    expect(shown.projectOf("i-show-2", "another")).toBeUndefined()
    const last = JSON.parse(readFileSync(path.join(inboxDir, "sess-1.jsonl"), "utf8").trim().split("\n").at(-1)!)
    expect(last).toMatchObject({ item: "i-show-2", kind: "answer", text: "Approved" })
    expect((await call("GET", `/v1/projects/${first!.project}`)).status).toBe("done")
    expect(JSON.parse(readFileSync(path.join(dir, "shown.json"), "utf8")).projects).toEqual({})

    // 11-27, Shane: a folder is one project, not one per show. Approved, it waits again with what's shown next; another
    // session's show from the folder joins it; each answer goes to every session with a file in it, the comments on a
    // file only to the session that showed it; a show that --replaces one takes its place; another folder is its own
    const lines2 = (f: string) => readFileSync(path.join(inboxDir, f), "utf8").trim().split("\n").map((l) => JSON.parse(l))
    const teaser = path.join(dir, "teaser.png")
    const lineup = path.join(dir, "lineup.png")
    writeFileSync(teaser, "teaser")
    writeFileSync(lineup, "lineup")
    const one = await shown.post({ files: [teaser], title: "The teaser", by }, { ...s, id: "i-tz-1", title: "The teaser" })
    expect(one?.project).toBe(first!.project)
    t = await call("GET", `/v1/projects/${one!.project}`)
    expect(t).toMatchObject({ status: "needs_you", title: "game" })
    expect(t.waiting.links).toHaveLength(1)
    const s2 = { ...s, id: "i-lu-1", title: "Lineup", inbox: path.join(inboxDir, "sess-2.jsonl") } as Shown
    const two = await shown.post({ files: [lineup], title: "Lineup", by: { name: "Claude Code", inbox: "sess-2" } }, s2)
    expect(two?.project).toBe(one!.project)
    t = await call("GET", `/v1/projects/${one!.project}`)
    expect(t.waiting.links).toHaveLength(2)
    expect(t.waiting.summary).toBe("The teaser\nLineup")
    const elsewhere = await shown.post({ files: [lineup], title: "Lineup", by }, { ...s, id: "i-o-1", title: "Lineup", project: "other" })
    expect(elsewhere?.project).not.toBe(one!.project)

    // a comment pinned on the lineup (the stop's second file), and notes on the whole
    const pinned = await (await c.fetch(new Request(`http://127.0.0.1:9/v1/projects/${one!.project}/comments`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ body: "Legs drift apart", media: 1, kind: "note" }) }))).json() as any
    expect(pinned.media).toBe(1)
    await call("POST", `/v1/projects/${one!.project}/decide`, { approve: false, note: "Brighter, both" })
    expect(await shown.forward()).toBeGreaterThan(0)
    const toOne = lines2("sess-1.jsonl").at(-1)
    const toTwo = lines2("sess-2.jsonl").at(-1)
    expect(toOne).toMatchObject({ item: "i-tz-1", title: "The teaser", kind: "note", text: "Brighter, both" })
    expect(toOne.comments).toBeUndefined()
    expect(toTwo).toMatchObject({ item: "i-lu-1", title: "Lineup", kind: "edits", comments: [{ text: "Legs drift apart" }] })

    const fixed = await shown.post({ files: [lineup], title: "Lineup, fixed", by: { name: "Claude Code", inbox: "sess-2" }, replaces: "i-lu-1" }, { ...s2, id: "i-lu-2", title: "Lineup, fixed" })
    expect(fixed?.project).toBe(one!.project)
    t = await call("GET", `/v1/projects/${one!.project}`)
    expect(t.status).toBe("needs_you")
    expect(t.waiting.summary).toBe("The teaser\nLineup, fixed")
    await call("POST", `/v1/projects/${one!.project}/decide`, { approve: true, note: "" })
    await shown.forward()
    expect(lines2("sess-1.jsonl").at(-1)).toMatchObject({ item: "i-tz-1", kind: "answer", text: "Approved" })
    expect(lines2("sess-2.jsonl").at(-1)).toMatchObject({ item: "i-lu-2", kind: "answer", text: "Approved" })

    // a question answered in its own view: its project ends with it, and nothing more goes to the inbox
    const ask = await shown.post({ question: "Which?", choices: ["Red", "Blue"], title: "Which", by }, { ...s, id: "i-show-3", type: "ask", title: "Which" })
    const sentSoFar = readFileSync(path.join(inboxDir, "sess-1.jsonl"), "utf8")
    expect(await shown.settle("i-show-3", "Which? Blue")).toBe(true)
    t = await call("GET", `/v1/projects/${ask!.project}`)
    expect(t).toMatchObject({ status: "done", reports: [{ answer: "approved", note: "Which? Blue" }] })
    await shown.forward()
    expect(readFileSync(path.join(inboxDir, "sess-1.jsonl"), "utf8")).toBe(sentSoFar)
    expect(await shown.settle("i-show-3", "again")).toBe(false)

    // a composition has no feed item: its view is its editor, on its project's folder
    const proj = path.join(dir, "game")
    mkdirSync(path.join(proj, "compositions"), { recursive: true })
    writeFileSync(path.join(proj, "compositions", "intro.tsx"), "export default function Intro() { return null }\n")
    const tsx = path.join(proj, "compositions", "intro.tsx")
    const { id } = compositionsIn(proj).compositions[0]
    const comp = await shown.post({ files: [tsx], title: "Intro", by }, { ...s, kind: "composition", id, type: "composition", title: "intro" } as Shown)
    expect(await shown.viewOf(comp!.project, async () => proj)).toMatchObject({ type: "composition", id, root: proj, project: "game" })
  } finally {
    c.close()
    delete process.env.RAEA_INBOX_DIR
  }
}, 20_000)

// Shane 11-28: "some things I'm not approving, I'm just acknowledging". A show sent only to be looked at (--fyi) waits
// as one: Got it (decide {ack}) makes it seen, never approved, and the session hears "seen". A folder's shows are the
// groups of its one project, each with what it said; an agent's own groups (--group) are kept inside its show.
test.skipIf(!hasShown)("a look-only show: Got it sends seen; a folder's shows are its groups, an agent's groups kept", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "raea-shown-"))
  const inboxDir = path.join(dir, "inbox")
  process.env.RAEA_INBOX_DIR = inboxDir
  const worker = await import(built)
  const c = await localCloud({ dir, worker, origin: "http://127.0.0.1:9" })
  try {
    const call = async (m: string, p: string, b?: unknown) =>
      (await (await c.fetch(new Request(`http://127.0.0.1:9${p}`, { method: m, headers: { "content-type": "application/json" }, body: b === undefined ? undefined : JSON.stringify(b) }))).json()) as any
    await call("POST", "/v1/agents", { name: "Mac agent" })
    const root = path.join(dir, "root")
    mkdirSync(root)
    const shown = shownRoutes({ cloud: async () => c, dir, root: async () => root })
    const [warm, cool, night] = ["warm.png", "cool.png", "night.png"].map((n) => { const f = path.join(dir, n); writeFileSync(f, n); return f })
    const by = { name: "Claude Code", inbox: "sess-1" }
    const s: Shown = { kind: "item", id: "i-l-1", type: "look", title: "Lobby looks", project: "lobby", workspace: "Raea", url: "", inbox: path.join(inboxDir, "sess-1.jsonl") } as Shown
    const lines = () => readFileSync(path.join(inboxDir, "sess-1.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l))

    const one = await shown.post({ files: [warm, cool], title: "Lobby looks", ask: "Two takes on the lobby", by, intent: "fyi", groups: [{ title: "Day", says: "Sun through the doors", files: ["warm.png", cool] }] }, s)
    let t = await call("GET", `/v1/projects/${one!.project}`)
    expect(t).toMatchObject({ status: "needs_you", poster: "Claude Code", waiting: { decides: "ack", board: { groups: [{ title: "Day", says: "Sun through the doors", files: [0, 1] }] } } })
    expect(t.reports.at(-1)).toMatchObject({ intent: "fyi" })
    const entry = (await call("GET", "/v1/inbox")).data.find((e: { project?: string }) => e.project === one!.project)
    expect(entry).toMatchObject({ intent: "fyi", poster: "Claude Code" })

    // a second show from the folder, a version to approve: the stop is one to approve, each show its own group
    const s2 = { ...s, id: "i-n-1", title: "Night" } as Shown
    await shown.post({ files: [night], title: "Night", ask: "Practicals only", by }, s2)
    t = await call("GET", `/v1/projects/${one!.project}`)
    expect(t.waiting.decides).toBe("approve")
    expect(t.waiting.board.groups.map((g: { title: string }) => g.title)).toEqual(["Lobby looks: Day", "Night"])
    expect(t.waiting.board.groups[1]).toMatchObject({ says: "Practicals only", files: [2] })

    // shown again with only looks: Got it, and the session is told it was seen
    await shown.post({ files: [night], title: "Night", by, intent: "fyi", replaces: "i-n-1" }, { ...s2, id: "i-n-2" })
    t = await call("GET", `/v1/projects/${one!.project}`)
    expect(t.waiting.decides).toBe("ack")
    const done = await call("POST", `/v1/projects/${one!.project}/decide`, { ack: true })
    expect(done.status).toBe("done")
    expect(done.reports.at(-1).answer).toBe("seen")
    expect(await shown.forward()).toBe(1)
    expect(lines().map((l) => [l.item, l.kind, l.text])).toEqual([["i-l-1", "seen", "Seen"], ["i-n-2", "seen", "Seen"]])
    // Got it where nothing waits is refused
    expect((await call("POST", `/v1/projects/${one!.project}/decide`, { ack: true })).error).toBeDefined()
  } finally {
    c.close()
    delete process.env.RAEA_INBOX_DIR
  }
}, 20_000)

test("a show's options to choose from: each file by its index among the stop's items; fewer than two is no choice", () => {
  const files = ["/w/warm-1.png", "/w/warm-2.png", "/w/cool.png"], items = ["it-a", "it-b", "it-c"]
  expect(optionsOf([{ label: "Warm", files: files.slice(0, 2) }, { label: "Cool", files: ["cool.png"], recommended: true }], files, items, items)).toEqual([{ label: "Warm", files: [0, 1] }, { label: "Cool", files: [2], recommended: true }])
  // a file that wasn't shown drops out, and an option left with none; one option is no choice
  expect(optionsOf([{ label: "Warm", files: ["/w/gone.png"] }, { label: "Cool", files: ["/w/cool.png"] }], files, items, items)).toBeUndefined()
  // two recommended: the first keeps it
  expect(optionsOf([{ label: "A", files: [files[0]], recommended: true }, { label: "B", files: [files[2]], recommended: true }], files, items, items)!.filter((o) => o.recommended)).toHaveLength(1)
  expect(optionsOf("nope", files, items, items)).toBeUndefined()
})

test.skipIf(!hasShown)("raea show --choose: the stop waits with its options; the person's pick reaches the session by name", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "raea-shown-"))
  const inboxDir = path.join(dir, "inbox")
  process.env.RAEA_INBOX_DIR = inboxDir
  const worker = await import(built)
  const c = await localCloud({ dir, worker, origin: "http://127.0.0.1:9" })
  try {
    const call = async (m: string, p: string, b?: unknown) =>
      (await (await c.fetch(new Request(`http://127.0.0.1:9${p}`, { method: m, headers: { "content-type": "application/json" }, body: b === undefined ? undefined : JSON.stringify(b) }))).json()) as any
    await call("POST", "/v1/agents", { name: "Mac agent" })
    const root = path.join(dir, "root")
    mkdirSync(root)
    const shown = shownRoutes({ cloud: async () => c, dir, root: async () => root })
    const [w1, w2, cool] = ["warm-1.png", "warm-2.png", "cool.png"].map((n) => { const f = path.join(dir, n); writeFileSync(f, n); return f })
    const by = { name: "Claude Code", inbox: "sess-c" }
    const s: Shown = { kind: "item", id: "i-g-1", type: "look", title: "Grade", project: "lobby", workspace: "Raea", url: "", inbox: path.join(inboxDir, "sess-c.jsonl") } as Shown
    const one = await shown.post({ files: [w1, w2, cool], title: "Grade", ask: "Which grade?", by, intent: "choose", options: [{ label: "Warm grade", files: [w1, w2] }, { label: "Cool grade", files: [cool], recommended: true }] }, s)
    const t = await call("GET", `/v1/projects/${one!.project}`)
    expect(t.status).toBe("needs_you")
    expect(t.reports.at(-1)).toMatchObject({ intent: "choose", options: [{ label: "Warm grade", files: [0, 1] }, { label: "Cool grade", files: [2], recommended: true }] })
    // on this Mac's own cloud (one person) it waits on "you", as the homepage's first band
    const home = await call("GET", "/v1/inbox?for=me")
    expect(home.waiting.map((e: { project?: string }) => e.project)).toContain(one!.project)
    // a choice that isn't one of them is refused; the pick ends it
    expect((await call("POST", `/v1/projects/${one!.project}/decide`, { choice: 5 })).error).toBeDefined()
    const done = await call("POST", `/v1/projects/${one!.project}/decide`, { choice: 0 })
    expect(done.reports.at(-1)).toMatchObject({ answer: "approved", choice: 0 })
    expect(await shown.forward()).toBe(1)
    const lines = readFileSync(path.join(inboxDir, "sess-c.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l))
    expect(lines.map((l) => [l.item, l.kind, l.choice, l.text])).toEqual([["i-g-1", "answer", "Warm grade", 'Chose "Warm grade"']])
  } finally {
    c.close()
    delete process.env.RAEA_INBOX_DIR
  }
}, 20_000)

// Shane 11-24: projects relate by raea cloud's tags, not v2's folders. A folder's shown work is filed under the client it
// names in .raea/workspace; with none, under one named for its tree's top project (an old `parent` is read so), with
// a board showing it; two shows from one folder share it.
const WS_FILE = `[workspace]
	id = ws_test
	name = Studio
[project "game"]
	path = projects/game
	client = Acme
[project "trailer"]
	path = projects/trailer
[project "teaser"]
	path = projects/teaser
	parent = trailer
`

test("a folder's client: the one it names, else its tree's top project's (an old parent's)", async () => {
  const { clientNameOf } = await import("./clients")
  const { readWorkspaceFile } = await import("./migrate")
  const { projects } = readWorkspaceFile(WS_FILE)
  expect(clientNameOf("/nowhere", projects, "game")).toEqual({ name: "Acme", top: "game", named: true })
  expect(clientNameOf("/nowhere", projects, "trailer")).toEqual({ name: "trailer", top: "trailer", named: false })
  expect(clientNameOf("/nowhere", projects, "teaser")).toEqual({ name: "trailer", top: "trailer", named: false })
  expect(clientNameOf("/nowhere", projects, "gone")).toBeNull()
})

test.skipIf(!hasShown)("raea show files a folder's work under its client, with a board for it", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "raea-shown-"))
  process.env.RAEA_INBOX_DIR = path.join(dir, "inbox")
  const worker = await import(built)
  const c = await localCloud({ dir, worker, origin: "http://127.0.0.1:9" })
  try {
    const call = async (m: string, p: string, b?: unknown) =>
      (await (await c.fetch(new Request(`http://127.0.0.1:9${p}`, { method: m, headers: { "content-type": "application/json" }, body: b === undefined ? undefined : JSON.stringify(b) }))).json()) as any
    await call("POST", "/v1/agents", { name: "Mac agent" })
    const root = path.join(dir, "root")
    mkdirSync(path.join(root, "studio", ".raea"), { recursive: true })
    writeFileSync(path.join(root, "studio", ".raea", "workspace"), WS_FILE)
    const shown = shownRoutes({ cloud: async () => c, dir, root: async () => root })
    const still = path.join(dir, "cut.png")
    writeFileSync(still, "png")
    const show = async (project: string, title: string) => {
      const s = { kind: "item", id: `i-${title}`, type: "look", title, project, workspace: "Studio", url: "", inbox: path.join(dir, "inbox", "sess.jsonl") } as Shown
      const r = await shown.post({ files: [still], title, by: { name: "Claude Code" } }, s)
      return (await call("GET", `/v1/projects/${r!.project}`)).client as string | null
    }
    const clients = async () => new Map(((await call("GET", "/v1/clients")).data as { id: string; name: string }[]).map((x) => [x.id, x.name]))
    const game = await show("game", "Hero cut")
    expect((await clients()).get(game!)).toBe("Acme")
    expect(await show("game", "Second cut")).toBe(game)
    const trailer = await show("trailer", "Trailer v1")
    expect((await clients()).get(trailer!)).toBe("trailer")
    // the old nested folder: the same client as its parent
    expect(await show("teaser", "Teaser")).toBe(trailer)
    const boards = (await call("GET", "/v1/boards")).data.map((b: { name: string; tags: { clients: string[] } }) => [b.name, b.tags.clients])
    expect(boards).toEqual(expect.arrayContaining([["Acme", [game]], ["trailer", [trailer]]]))
    expect(boards).toHaveLength(2)
  } finally {
    c.close()
    delete process.env.RAEA_INBOX_DIR
  }
})
