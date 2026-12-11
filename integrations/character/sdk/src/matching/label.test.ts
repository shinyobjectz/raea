import { expect, test } from "bun:test"
import { labelOf } from "./costs"

test("a clip's style is its capitalised prefix, and Kimodo's own lowercase names are neutral", () => {
  expect(labelOf("Old_walk")).toBe("Old")
  expect(labelOf("LimpLeft_turn_left")).toBe("LimpLeft")
  expect(labelOf("turn_and_sit")).toBe("")
  expect(labelOf("walk")).toBe("")
})
