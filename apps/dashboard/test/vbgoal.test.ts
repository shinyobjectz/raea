// Ideate's goal (vbgoal.js): a playable ad is a playable goal, never a cut, both orientations unless the person names one
// (raea integrations/playable/specs/playables.feature PA19).
import { expect, test } from "bun:test"
import { goalMd, goalOf, goalTs } from "../vbgoal.js"
import { delivers, postRows } from "../vbpost.js"

test("a playable is a playable goal: playable.tsx, both orientations unless named", () => {
  const g = goalOf({ kind: "playable", aim: "A runner playable for Ardenquay", networks: ["applovin", "vungle"], rules: [{ id: "brand", says: "Ardenquay gear powers the run" }] })
  expect(g).toMatchObject({ kind: "playable", orientation: "both", networks: ["applovin"], video: false })
  const ts = goalTs(g)
  expect(ts.startsWith("playable(")).toBe(true)
  const value = JSON.parse(ts.slice("playable(".length, -1))
  expect(value).toEqual({ aim: "A runner playable for Ardenquay", playable: { game: "playable.tsx", networks: ["applovin"] }, rules: [{ id: "brand", says: "Ardenquay gear powers the run" }] })
  expect(goalMd(g)).toContain("portrait and landscape")
  expect(delivers(g)).toBe("a playable ad, portrait and landscape, applovin")
  // Done when is kept for a playable (the aim isn't in Delivers)
  expect(postRows({ goal: g }).some((r) => r.key === "done")).toBe(true)
})

test("an orientation they name is kept, and a video is asked for", () => {
  const g = goalOf({ kind: "playable", aim: "x", orientation: "portrait", video: true, seconds: [15, 30] })
  expect(JSON.parse(goalTs(g).slice(9, -1)).playable).toEqual({ game: "playable.tsx", orientation: "portrait", seconds: [15, 30], video: true })
  expect(delivers(g)).toBe("a playable ad, portrait, every network, and its video")
})

test("cuts and rules are unchanged", () => {
  expect(goalOf({ kind: "cut", aim: "x", count: 2 })?.kind).toBe("cut")
  expect(goalOf({ kind: "rules", aim: "x" })?.kind).toBe("rules")
  expect(goalOf({ kind: "anything", aim: "x" })?.kind).toBe("rules")
})

test("a cut goal holds only what the brief asks: each cut by its id, never beats, angles or hooks the session wrote", () => {
  const g = goalOf({
    kind: "cut", aim: "two cuts", count: 2, formats: ["9:16"], seconds: [20, 40], cta: "Get it today.",
    cuts: [{ id: "a_hook_v1", angle: "the angle", hook: "a question", beats: [{ at: 0, feel: "curious" }] }, { id: "b_v1" }],
  })
  expect(g?.cuts).toEqual([{ id: "a_hook_v1" }, { id: "b_v1" }])
  const ts = goalTs(g)
  expect(ts).not.toMatch(/beats|angle|hook"|feel/)
  expect(goalMd(g)).not.toContain("the viewer feels")
})
