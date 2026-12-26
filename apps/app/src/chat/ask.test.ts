// An ask has to arrive where the dashboard reads it, whole.
import { afterEach, expect, it, vi } from "vitest"
import chats from "../../../dashboard/chats.js?raw"
import { askAgent } from "./ask"

afterEach(() => vi.unstubAllGlobals())

it("opens a new chat with the words in its box, as chats.js reads them", () => {
  const at = { hash: "" }
  vi.stubGlobal("location", at)
  const words = 'A note on "Cut one" at 0:02:\nWarmer & slower? 100% #1'
  askAgent(words)
  // the dashboard's own reading of the route, taken from its source: a change there fails here
  const reads = /const ask = \/(.+)\/\.exec\(arg/.exec(chats)?.[1]
  expect(reads).toBeTruthy()
  const arg = at.hash.replace("#/chats/", "")
  expect(decodeURIComponent(new RegExp(reads!).exec(arg)![1])).toBe(words)
})
