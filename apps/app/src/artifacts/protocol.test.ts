import { expect, test, vi } from "vitest"
import { answer, answerPlugin, type Handlers } from "./protocol"

const info = { id: "i-1", title: "Pick", ask: "Pick one", status: "posted", media: [], preview: false, answered: false }
const handlers = () => ({ item: () => info, result: vi.fn<Handlers["result"]>(), comment: vi.fn<Handlers["comment"]>(() => "cm-1") })

test("the three calls are answered", () => {
  const h = handlers()
  expect(answer("item", [], h)).toEqual({ ok: true, value: info })
  expect(answer("result", ["  Picked 2 "], h)).toEqual({ ok: true, value: { sent: true } })
  expect(h.result).toHaveBeenCalledWith("Picked 2")
  expect(answer("comment", ["Too warm", { x: 0.4, y: 0.3 }], h)).toEqual({ ok: true, value: { id: "cm-1" } })
  expect(h.comment).toHaveBeenCalledWith("Too warm", { x: 0.4, y: 0.3 })
})

test("anything else is refused, naming the call", () => {
  const h = handlers()
  const r = answer("readKeys", [], h)
  expect(r).toEqual({ ok: false, error: "readKeys isn't a call an artifact can make: item, result, comment" })
})

test("bad arguments are refused with what the call takes, and do nothing", () => {
  const h = handlers()
  expect(answer("result", [42], h)).toMatchObject({ ok: false, error: expect.stringContaining("result takes") })
  expect(answer("comment", ["ok", { x: 2, y: 0 }], h)).toMatchObject({ ok: false, error: expect.stringContaining("pin") })
  expect(h.result).not.toHaveBeenCalled()
  expect(h.comment).not.toHaveBeenCalled()
})

const plugin = (permissions: string[], onItem = true) => ({
  permissions,
  context: () => ({ plugin: "p", contribution: "t", point: "tool" as const, project: { id: "p1", name: "P" }, ...(onItem && { itemId: "i-1" }) }),
  ...(onItem && { item: () => info }),
  items: () => [],
  comment: vi.fn<(t: string, pin: unknown, on: string) => string>(() => "cm-2"),
  notify: vi.fn<(t: string) => void>(),
})

test("a plugin's calls: what it's shown on without asking, the rest only with the permission approved", () => {
  const none = plugin([])
  expect(answerPlugin("context", [], none)).toMatchObject({ ok: true, value: { plugin: "p", itemId: "i-1" } })
  expect(answerPlugin("item", [], none)).toEqual({ ok: true, value: info })
  expect(answerPlugin("items", [], none)).toEqual({ ok: false, error: "items needs the items:read permission, which this plugin wasn't given" })
  expect(answerPlugin("comment", ["hi"], none)).toEqual({ ok: false, error: "comment needs the comments:write permission, which this plugin wasn't given" })
  expect(answerPlugin("notify", ["hi"], none)).toMatchObject({ ok: false, error: expect.stringContaining("notify permission") })
  expect(none.comment).not.toHaveBeenCalled()

  const all = plugin(["items:read", "comments:write", "notify"])
  expect(answerPlugin("comment", ["Too warm", { x: 0.2, y: 0.3 }], all)).toEqual({ ok: true, value: { id: "cm-2" } })
  expect(all.comment).toHaveBeenCalledWith("Too warm", { x: 0.2, y: 0.3 }, "i-1")
  expect(answerPlugin("comment", ["On another", null, "i-9"], all)).toEqual({ ok: true, value: { id: "cm-2" } })
  expect(all.comment).toHaveBeenLastCalledWith("On another", undefined, "i-9")
  expect(answerPlugin("notify", ["Saved"], all)).toEqual({ ok: true, value: { shown: true } })
})

test("a plugin can't make an artifact's calls or one that isn't offered, and a panel has no item", () => {
  const panel = plugin(["comments:write"], false)
  expect(answerPlugin("result", ["x"], panel)).toEqual({ ok: false, error: "result isn't a call a plugin can make here: context, items, comment, notify" })
  expect(answerPlugin("item", [], panel)).toMatchObject({ ok: false })
  expect(answerPlugin("comment", ["x"], panel)).toMatchObject({ ok: false, error: expect.stringContaining("comment needs an item") })
})

test("a stage tool's calls: offered only where the plugin runs as one, each checked, compose only with its permission", () => {
  const panel = plugin([])
  expect(answerPlugin("marks", [[]], panel)).toMatchObject({ ok: false, error: expect.stringContaining("isn't a call a plugin can make here") })
  const on = { marks: vi.fn(), compose: vi.fn(), cursor: vi.fn(), size: vi.fn(), done: vi.fn() }
  const tool = { ...plugin([]), ...on }
  expect(answerPlugin("marks", [[{ kind: "line", points: [[0.1, 0.2], [0.5, 0.5]] }, { kind: "label", points: [[0.5, 0.5]], text: "2.3 m" }]], tool)).toEqual({ ok: true, value: { drawn: 2 } })
  expect(answerPlugin("marks", [[{ kind: "laser", points: [[0, 0]] }]], tool)).toMatchObject({ ok: false, error: expect.stringContaining("marks takes a list") })
  expect(answerPlugin("marks", [[{ kind: "dot", points: [] }]], tool)).toMatchObject({ ok: false })
  expect(answerPlugin("compose", ["From A to B: 2.3 m"], tool)).toEqual({ ok: false, error: "compose needs the composer:write permission, which this plugin wasn't given" })
  expect(on.compose).not.toHaveBeenCalled()
  const allowed = { ...plugin(["composer:write"]), ...on }
  expect(answerPlugin("compose", ["From A to B: 2.3 m"], allowed)).toEqual({ ok: true, value: { written: true } })
  expect(on.compose).toHaveBeenCalledWith("From A to B: 2.3 m")
  expect(answerPlugin("cursor", ["crosshair"], tool)).toEqual({ ok: true, value: { set: true } })
  expect(answerPlugin("cursor", ["wait"], tool)).toMatchObject({ ok: false })
  expect(answerPlugin("size", [120], tool)).toEqual({ ok: true, value: { set: true } })
  expect(answerPlugin("size", [9000], tool)).toMatchObject({ ok: false })
  expect(answerPlugin("done", [], tool)).toEqual({ ok: true, value: { done: true } })
  expect(on.done).toHaveBeenCalled()
})

test("a timeline lane's film: offered only where the plugin runs as one, answered as the strip has it", () => {
  expect(answerPlugin("film", [], plugin([]))).toMatchObject({ ok: false, error: expect.stringContaining("isn't a call a plugin can make here") })
  const film = { url: "http://x/a.mp4", duration: 12, size: { width: 800, height: 56, tall: true }, peaks: [0.2, 0.9], cuts: [4] }
  const lane = { ...plugin([]), film: () => film }
  expect(answerPlugin("film", [], lane)).toEqual({ ok: true, value: film })
  // a lane draws: a stage tool's calls aren't its
  expect(answerPlugin("marks", [[]], lane)).toMatchObject({ ok: false })
})
