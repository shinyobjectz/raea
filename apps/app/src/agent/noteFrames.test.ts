// Which notes get a picture of where they were written (noteFrames.ts): a pin on a film's frame at its moment with its
// marks, a moment on its timeline as the frame there, a still's own picture, a look's shot; never a pin in a scene's
// space, a box on the sound, or an item with no picture. And how the agent is told where it is.
import { describe, expect, test } from "vitest"
import type { Item, Pin } from "@/model/types"
import { frameAsk, frameRefs } from "./noteFrames"

const film = { type: "watch", media: [{ library: "l", path: "renders/cut.mp4", kind: "video", storage: "local", raeaMade: true }] } as unknown as Pick<Item, "type" | "media">
const still = { type: "image", media: [{ library: "l", path: "renders/a.png", kind: "image", storage: "local", raeaMade: true }] } as unknown as Pick<Item, "type" | "media">

describe("a note's picture", () => {
  test("a pin on a film: the frame at its moment, its marks and the pin", () => {
    const pin: Pin = { kind: "place", x: 0.4, y: 0.6, t: 28, marks: [{ kind: "box", points: [[0.1, 0.1], [0.3, 0.3]] }, { kind: "box", points: [[0, 0], [1, 1]], on: "sound" }] }
    expect(frameAsk(film, pin)).toEqual({ media: "renders/cut.mp4", at: 28, marks: [{ kind: "box", points: [[0.1, 0.1], [0.3, 0.3]] }], pin: [0.4, 0.6] })
  })

  test("a moment on the timeline is the frame there; a still is its own picture", () => {
    expect(frameAsk(film, { kind: "time", t: 3.5 })).toEqual({ media: "renders/cut.mp4", at: 3.5, marks: [] })
    expect(frameAsk(still, { kind: "place", x: 0.5, y: 0.5, t: 9 })).toMatchObject({ media: "renders/a.png", at: 0 })
  })

  test("none for a scene's space, a box on the sound, no pin or no picture", () => {
    expect(frameAsk(film, { kind: "place", x: 0, y: 0, space: { point: [0, 0, 0] } })).toBeNull()
    expect(frameAsk(film, { kind: "time", t: 1, to: 2, marks: [{ kind: "box", points: [[0, 0], [1, 1]], on: "sound" }] })).toBeNull()
    expect(frameAsk(film, undefined)).toBeNull()
    expect(frameAsk({ type: "listen", media: [{ path: "a.wav", kind: "audio" }] } as unknown as Pick<Item, "type" | "media">, { kind: "time", t: 1 })).toBeNull()
  })

  test("the agent is told the path, and whether anything was drawn on it", () => {
    expect(frameRefs({ a: { path: "/s/i--a.png", drawn: true }, b: { path: "/s/i--b.png", drawn: false } })).toEqual({
      a: "the picture there, with what was drawn on it: /s/i--a.png",
      b: "the frame there: /s/i--b.png",
    })
  })
})
