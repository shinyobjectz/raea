import { expect, test, vi } from "vitest"
import { follow, itemIn } from "./links"

test("a link names its item", () => {
  expect(itemIn("raea://item/pong/i-acp-1")).toEqual({ project: "pong", item: "i-acp-1" })
  expect(itemIn("raea://item/a%20b/i%2F1")).toEqual({ project: "a b", item: "i/1" })
  expect(itemIn("raea://composition/pong/compositions%2Fc")).toEqual({ project: "pong", item: "compositions/c" })
  expect(itemIn("raea://settings")).toBeNull()
  expect(itemIn("raea://item/pong/%E0%A4%A")).toBeNull()
})

test("it opens the project the item became, in its workspace; an item nobody knows does nothing", async () => {
  const go = { switchTo: vi.fn(), open: vi.fn() }
  vi.stubGlobal("fetch", vi.fn(async (u: string) => new Response(JSON.stringify(u.endsWith("item=known&in=pong") ? { project: "t-1", workspace: "mac-a" } : null))))
  await follow("raea://item/pong/unknown", go)
  expect(go.open).not.toHaveBeenCalled()
  await follow("raea://item/pong/known", go)
  expect(go.switchTo).toHaveBeenCalledWith("mac-a")
  expect(go.open).toHaveBeenCalledWith("#/projects/t-1?from=inbox")
  vi.unstubAllGlobals()
})
