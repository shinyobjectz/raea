import { describe, expect, it } from "vitest"
import { cleanTags, postedItem } from "./post"

describe("feed_post's labels (raea docs/callouts.feature CO2a)", () => {
  it("cleans them onto the item", () => {
    const item = postedItem({ type: "look", title: "Sheet", media: "renders/s.png", labels: [{ text: " Left ", box: [0.5, 0, 0, 1] }] }, "p-ides", "c-grade")
    expect(item.labels).toEqual([{ text: "Left", box: [0, 0, 0.5, 1] }])
    expect(postedItem({ type: "look", title: "Sheet", media: "renders/s.png" }, "p-ides", "c-grade").labels).toBeUndefined()
  })
  it("refuses a post with a label it can't read, saying why", () => {
    expect(() => postedItem({ type: "look", title: "Sheet", media: "renders/s.png", labels: [{ text: "Left", box: [0, 0] }] }, "p-ides", "c-grade")).toThrow(/labels: "Left": box is/)
  })
})

describe("feed_post's tags and uses", () => {
  it("cleans tags and adds export for a deliverable", () => {
    expect(cleanTags([" #platform:tiktok", "", "platform:tiktok", "warm"], true)).toEqual(["platform:tiktok", "warm", "export"])
    expect(cleanTags(undefined)).toEqual([])
    // a piece ready to share is tagged final (share/finals.ts): offered first for a review link
    expect(cleanTags(["warm"], false, true)).toEqual(["warm", "final"])
    expect(cleanTags(["final"], true, true)).toEqual(["final", "export"])
  })
  it("stamps tags and uses on the posted item", () => {
    const i = postedItem({ type: "look", title: "t", media: "x.png", export: true, tags: ["aspect:1x1"], uses: [{ library: "l", path: "a.jpg" }] }, "p", "c")
    expect(i.tags).toEqual(["aspect:1x1", "export"])
    expect(i.uses).toEqual([{ library: "l", path: "a.jpg" }])
  })
})

describe("an agent's next version", () => {
  it("says what changed when it names the item it replaces", () => {
    const i = postedItem({ type: "watch", title: "promo", media: "renders/a.mp4", replaces: "i-1", changed: "  title bigger " }, "p", "c")
    expect(i.edited).toEqual({ by: "agent", said: "title bigger" })
  })
  it("has no edit line for a first post, or one that says nothing", () => {
    expect(postedItem({ type: "watch", title: "promo", changed: "x" }, "p", "c").edited).toBeUndefined()
    expect(postedItem({ type: "watch", title: "promo", replaces: "i-1", changed: " " }, "p", "c").edited).toBeUndefined()
  })
})

describe("a plan the person reads: a script, a storyboard (Shane 11-09: previz, a storyboard or a script, not only a whiteboard)", () => {
  const script = { title: "Spot", logline: null, scenes: [{ heading: "INT. STORE - DAY", beats: [{ onScreen: "A freezer hums.", seconds: 3 }] }] }
  it("a NAME.script.ts is a read item holding raea's Script, said in a line", () => {
    const i = postedItem({ type: "read", title: "Spot script", script, file: "/p/spot.script.ts" }, "p", "c")
    expect(i).toMatchObject({ type: "read", script, file: "/p/spot.script.ts", summary: "1 scene, 3 s · INT. STORE - DAY · A freezer hums.", component: { template: "read" } })
  })
  it("Markdown is prose, summarised without its headings", () => {
    expect(postedItem({ type: "read", title: "Treatment", text: "# Treatment\n\nSummer, in one bite." }, "p", "c")).toMatchObject({ text: "# Treatment\n\nSummer, in one bite.", summary: "Summer, in one bite." })
  })
  it("refuses a script that isn't one, or a read with nothing in it", () => {
    expect(() => postedItem({ type: "read", title: "r", script: { title: "x" } as never }, "p", "c")).toThrow(/script\(\{ title, scenes/)
    expect(() => postedItem({ type: "read", title: "r" }, "p", "c")).toThrow(/NAME\.script\.ts/)
  })
  it("there's no board to post: a storyboard table is a script's A/V view", () => {
    expect(() => postedItem({ type: "board", title: "b" }, "p", "c")).toThrow(/can't post a board item/)
  })
  it("several stills are one storyboard, in order", () => {
    const i = postedItem({ type: "look", title: "Frames", media: "renders/a.png", medias: ["renders/a.png", "renders/b.png", "renders/c.png"] }, "p", "c")
    expect(i.media.map((m) => m.path)).toEqual(["renders/a.png", "renders/b.png", "renders/c.png"])
    expect(i.component.template).toBe("storyboard")
  })
})

describe("a scene to look around in (docs/scene-feed.feature SF1)", () => {
  it("one file is a scene item with one entry, named after its file", () => {
    const item = postedItem({ type: "scene", title: "Kitchen", entries: [{ file: "/films/kitchen/wreck-set.tsx", kind: "scene" }] }, "p", "c")
    expect(item).toMatchObject({ type: "scene", title: "Kitchen", component: { template: "scene" }, media: [], entries: [{ id: "e1", file: "/films/kitchen/wreck-set.tsx", title: "Wreck set", kind: "scene" }] })
  })
  it("several are a board, in order, each with the name it was given", () => {
    const item = postedItem({ type: "scene", title: "Props", entries: [{ file: "/a/mug.glb", title: "The mug", kind: "model" }, { file: "/a/coffee_pot.glb", kind: "model" }] }, "p", "c")
    expect(item.type === "scene" && item.entries.map((e) => [e.id, e.title])).toEqual([["e1", "The mug"], ["e2", "Coffee pot"]])
  })
  it("with no file it is refused, saying what a scene is", () => {
    expect(() => postedItem({ type: "scene", title: "x" }, "p", "c")).toThrow(/3D composition/)
  })
})
