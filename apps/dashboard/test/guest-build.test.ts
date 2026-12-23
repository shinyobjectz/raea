import {expect, test} from "bun:test"
import {moduleSet} from "../guest-build"

test("guest review includes relative dependencies, each served once, without the dashboard", () => {
  const files=moduleSet()
  expect(files).toContain("brief-questions.js")
  expect(files).toContain("deliver.js")
  expect(files).toContain("player.js")
  expect(new Set(files).size).toBe(files.length)
  expect(files).not.toContain("app.js")
  expect(files).not.toContain("projects.js")
})
