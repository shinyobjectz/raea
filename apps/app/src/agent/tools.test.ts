import { expect, it } from "vitest"
import { FEED_TOOLS } from "@/acp/protocol"
import { ALL_TOOLS, allowed, TOOL_GROUPS, toolsToKeep } from "./tools"

it("every feed tool is in exactly one of the editor's groups, and every group is named (none falls to Other)", () => {
  expect(TOOL_GROUPS.map((g) => g.id)).not.toContain("other")
  const listed = TOOL_GROUPS.flatMap((g) => g.tools.map((t) => t.name))
  expect([...listed].sort()).toEqual(Object.keys(FEED_TOOLS).sort())
  expect(new Set(listed).size).toBe(listed.length)
})

it("all ticked keeps nothing, so tools added later reach the agent; fewer keeps the list", () => {
  expect(toolsToKeep(new Set(ALL_TOOLS))).toBeUndefined()
  expect(toolsToKeep(new Set(["feed_post", "feed_items"]))).toEqual(ALL_TOOLS.filter((t) => t === "feed_post" || t === "feed_items"))
  expect(allowed(undefined).size).toBe(ALL_TOOLS.length)
  expect([...allowed(["feed_post"])]).toEqual(["feed_post"])
})
