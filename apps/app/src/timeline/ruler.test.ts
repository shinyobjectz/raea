import { expect, test } from "vitest"
import { autoNamed, namedAsTrack, rulerLabel } from "./Editor"

test("a ruler tick says m:ss on a whole second and its frame between", () => {
  expect([0, 30, 300, 1800, 3630].map((f) => rulerLabel(f, 30))).toEqual(["0:00", "0:01", "0:10", "1:00", "2:01"])
  expect([15, 45, 5].map((f) => rulerLabel(f, 30))).toEqual(["15f", "15f", "5f"])
  expect(rulerLabel(24, 23.976)).toBe("0:01")
})

test("a film's scene keeps its tag only once someone names it", () => {
  expect(autoNamed({ id: "scene-3", name: "Scene 3" })).toBe(true)
  expect(autoNamed({ id: "scene-3", name: "The fall" })).toBe(false)
  // a stem named as its track says it once, in the head; a clip's own words (a sound's prompt, a line) stay
  expect(namedAsTrack({ name: "bass" }, { name: "bass" })).toBe(true)
  expect(namedAsTrack({ name: "a single soft wooden knock" }, { name: "sfx" })).toBe(false)
  expect(namedAsTrack({}, {})).toBe(false)
  expect(autoNamed({ id: "scene-3", name: "Scene 4" })).toBe(false)
  expect(autoNamed({ id: "c-title", name: "Scene 1" })).toBe(false)
})
