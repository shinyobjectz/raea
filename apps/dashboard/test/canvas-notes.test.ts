// A canvas's marks (board-simple/canvas.js) reach the agent as one note (canvasnote.js): each on its file, at its
// region or point and moment, with the person's tags for the part.
import { expect, test } from "bun:test"
// @ts-ignore: a page module, plain JS
import { composeCanvas, placeWords, tagsOf } from "../canvasnote.js"

test("tags are words, with or without #, once each, lower case", () => {
  expect(tagsOf("#Logo hand, #logo  ##type-face bad!tag")).toEqual(["logo", "hand", "type-face"])
  expect(tagsOf("")).toEqual([])
})

test("each note names its file, where on the picture, its moment and its tags", () => {
  const text = composeCanvas(
    [
      { name: "hero.png", file: "https://x/f/a.png", box: { x: 0.1, y: 0.2, w: 0.35, h: 0.35 }, t: null, tags: ["account", "type"], text: "Too small" },
      { name: "cut.mp4", file: "https://x/f/b.mp4", pin: { x: 0.5, y: 0.25 }, t: 4.25, tags: [], text: "Sky flickers" },
    ],
    "Launch",
  )
  expect(text).toContain("Notes on Launch's pictures")
  expect(text).toContain("- hero.png (https://x/f/a.png), the region from 10% to 45% across and 20% to 55% down [#account #type]: Too small")
  expect(text).toContain("- cut.mp4 (https://x/f/b.mp4) at 4.3 s, at 50% across and 25% down: Sky flickers")
  expect(composeCanvas([], "Launch")).toBe("")
})

// one way to comment (11-26): a pin dropped on a review's stage (a picture, a scene) is written in the review's composer
test("a pin from the review's stage says where it is: on the picture, or the point in a scene", () => {
  expect(placeWords({ kind: "place", x: 0.25, y: 0.5 })).toBe("On the picture (25% across, 50% down)")
  expect(placeWords({ kind: "place", x: 0.1, y: 0.9, part: "logo", t: 2.25, marks: [{}, {}] })).toBe("On the picture (10% across, 90% down), on logo at 2.3 s [I marked 2 things there]")
  expect(placeWords({ kind: "place", x: 0.5, y: 0.5, space: { point: [1, 0.333, -2], key: "scene.tsx:12:4", issue: "clipping" } })).toBe("In the scene at (1, 0.33, -2), on scene.tsx:12:4 (clipping)")
})

// 12-01: a still opens on a canvas of its own (picview.js), where a comment can be about the whole picture
test("a comment on the whole picture names its file and no place", async () => {
  // @ts-ignore: a page module, plain JS
  const { noteWhere } = await import("../canvasnote.js")
  const n = { name: "storyboard.png", file: "https://x/f/s.png", t: null, tags: [], text: "Frames 3 and 4 drag" }
  expect(composeCanvas([n], "Launch")).toContain("- storyboard.png (https://x/f/s.png): Frames 3 and 4 drag")
  expect(noteWhere(n)).toBe("storyboard")
})
