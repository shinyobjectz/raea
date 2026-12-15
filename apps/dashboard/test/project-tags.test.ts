import { expect, test } from "bun:test"
import { boardFilters, pickedFilters, tagDelta, matcher, tagOptions } from "../project-tags.js"

test("editing a saved board keeps every association, including a workflow that is no longer listed", () => {
  const tags = { workflows: ["wf:older", "wf2"], clients: ["client1"], agents: ["agent1"], project_tags: ["Film: Spring", "Interviews"] }
  expect(boardFilters(pickedFilters(tags), tags.project_tags)).toEqual(tags)
  const matches = matcher(tags)
  const p = { from: "wf:older", client: "client1", agent: "agent1", tags: ["film:  spring", "Interviews", "Paris"] }
  expect(matches(p)).toBe(true)
  for (const change of [{ from: "wf3" }, { client: "c2" }, { agent: "a2" }, { tags: ["Interviews"] }, { tags: [] }]) expect(matches({ ...p, ...change })).toBe(false)
  expect(matcher({})(p)).toBe(true)
  expect(matcher({ workflows: ["wf2"] })({ from: "wf2" })).toBe(true)
})

test("tags are reusable and editing sends only what changed", () => {
  expect(tagOptions(["Café", "Cafe\u0301", " reel ", "Reel", ""])).toEqual(["Café", "reel"])
  expect(tagDelta(["Series", "Old"], ["series", "Season 3"])).toEqual({ add: ["Season 3"], remove: ["Old"] })
})
