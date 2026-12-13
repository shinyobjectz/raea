// The dev server's out-of-reach workspaces (board-simple/hidden.ts): the rule the page used to hold by a workspace's id
import { expect, test } from "bun:test"
import { hiddenIds, withoutHidden } from "../hidden"

test("RAEA_BOARD_HIDE is a comma-separated list of ids; empty hides none", () => {
  expect([...hiddenIds(" acme, north ,")]).toEqual(["acme", "north"])
  expect(hiddenIds("").size).toBe(0)
  expect(hiddenIds(undefined).size).toBe(0)
})

test("the switcher's list and the admin page's lose the hidden workspaces, and a hidden current one", () => {
  const hidden = hiddenIds("acme")
  expect(withoutHidden({ data: [{ id: "default" }, { id: "acme" }], current: "acme", staff: true }, hidden)).toEqual({ data: [{ id: "default" }], staff: true })
  expect(withoutHidden({ data: [{ id: "default" }, { id: "acme" }], current: "default" }, hidden)).toEqual({ data: [{ id: "default" }], current: "default" })
  expect(withoutHidden({ workspaces: [{ id: "acme", name: "A" }, { id: "north", name: "N" }], totals: { n: 2 } }, hidden)).toEqual({ workspaces: [{ id: "north", name: "N" }], totals: { n: 2 } })
})

test("with nothing hidden, or an answer that is no list, it is passed on as it came", () => {
  const a = { data: [{ id: "acme" }] }
  expect(withoutHidden(a, hiddenIds(""))).toBe(a)
  expect(withoutHidden({ error: { message: "no" } }, hiddenIds("acme"))).toEqual({ error: { message: "no" } })
})
