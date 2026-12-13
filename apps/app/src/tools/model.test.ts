import { describe, expect, it } from "vitest"
import { BUILT_IN, escape, isOn, keyOf, offer, pluginTool, press, type Surface, type ToolState, toolFor } from "./model"

const flat: Surface = { live: true, three: false, parts: true, notes: true, moved: false, shows: "watch" }
const model: Surface = { live: false, three: true, parts: true, notes: true, moved: false, shows: "model" }
const ids = (s: Surface, why?: Record<string, string>) => offer(BUILT_IN, s, why).map((t) => `${t.id}${t.disabled ? `(${t.why})` : ""}`)

describe("which tools a picture offers", () => {
  it("a render in the feed: Select, Comment, Outlines; nothing of 3D", () => {
    expect(ids(flat)).toEqual(["pick", "comment", "outlines"])
  })
  it("a model opening: Move the view shown, waiting for the stage; Back to its camera once the view has moved", () => {
    expect(ids(model)).toEqual(["pick", "orbit(Works once the picture is live)", "comment", "outlines", "home(It's on its own camera)"])
    expect(ids({ ...model, live: true, moved: true })).toEqual(["pick", "orbit", "comment", "outlines", "home"])
  })
  it("a picture with no notes kept has no Comment; a reason given for Select is said instead of its own", () => {
    expect(ids({ ...flat, notes: false }, { pick: "Exported without its layers" })).toEqual(["pick(Exported without its layers)", "outlines"])
  })
})

describe("which tool is on", () => {
  const s: ToolState = { mode: "pick", toggles: {} }
  const [pick, orbit, comment, outlines, home] = offer(BUILT_IN, { ...model, live: true, moved: true })
  it("one mode at a time; pressed again, back to the resting one", () => {
    const c = press(s, comment, "pick")
    expect(c.mode).toBe("comment")
    expect(press(c, orbit, "pick").mode).toBe("orbit")
    expect(press(c, comment, "pick").mode).toBe("pick")
    expect(isOn(c, comment) && !isOn(c, pick)).toBe(true)
  })
  it("a toggle flips beside the mode; an action and a disabled tool change nothing", () => {
    const o = press(s, outlines, "pick")
    expect(o).toEqual({ mode: "pick", toggles: { outlines: true } })
    expect(press(o, outlines, "pick").toggles.outlines).toBe(false)
    expect(press(s, home, "pick")).toBe(s)
    expect(press(s, { ...comment, disabled: true }, "pick")).toBe(s)
  })
  it("Escape goes back to the resting mode, and is left to the page when it is there already", () => {
    expect(escape({ mode: "comment", toggles: {} }, "pick").mode).toBe("pick")
    expect(escape(s, "pick")).toBe(s)
  })
})

describe("keys", () => {
  const offered = offer(BUILT_IN, { ...model, live: true })
  it("a letter reaches its tool; typing, ⌘ and Alt never do", () => {
    expect(toolFor(offered, keyOf({ key: "C" }, false))?.id).toBe("comment")
    expect(toolFor(offered, keyOf({ key: "h" }, false))?.id).toBe("orbit")
    expect(keyOf({ key: "c" }, true)).toBeNull()
    expect(keyOf({ key: "c", metaKey: true }, false)).toBeNull()
    expect(keyOf({ key: "c", altKey: true }, false)).toBeNull()
    expect(keyOf({ key: "O", shiftKey: true }, false)).toBe("shift+o")
    expect(keyOf({ key: "Escape" }, false)).toBeNull()
  })
  it("a disabled tool's key does nothing", () => {
    expect(toolFor(offer(BUILT_IN, model), "h")).toBeUndefined()
  })
})

describe("a plugin's tool", () => {
  it("one that runs on the picture is a mode in the plugin group, with its own key", () => {
    const taken = new Set<string>()
    const t = pluginTool({ plugin: "@you/measure", pluginTitle: "Measure", id: "measure", title: "Measure", icon: "ruler", key: "m", runs: "stage" }, taken)
    expect(t).toMatchObject({ id: "plugin:@you/measure#measure", kind: "mode", group: "plugin", key: "m", icon: "ruler", plugin: { runs: "stage" } })
    expect(offer([...BUILT_IN, t], flat).at(-1)?.id).toBe(t.id)
  })
  it("a panel tool is a toggle; a key the app keeps or another tool took is left off", () => {
    const taken = new Set<string>(["m"])
    expect(pluginTool({ plugin: "a", pluginTitle: "A", id: "x", title: "X", key: "c" }, taken)).toMatchObject({ kind: "toggle", icon: "widget" })
    expect(pluginTool({ plugin: "a", pluginTitle: "A", id: "x", title: "X", key: "c" }, taken).key).toBeUndefined()
    expect(pluginTool({ plugin: "b", pluginTitle: "B", id: "y", title: "Y", key: "m" }, taken).key).toBeUndefined()
  })
})
