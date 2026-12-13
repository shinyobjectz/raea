import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, expect, test } from "vitest"
import { fileOf, listItems, saveItem, whole } from "./feed-items"

const made: string[] = []
const project = () => {
  const d = mkdtempSync(path.join(tmpdir(), "feed-items-"))
  made.push(d)
  return d
}
afterEach(() => made.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })))

test("a saved item is listed again, and saving it again replaces it", () => {
  const dir = project()
  expect(listItems(dir)).toEqual([])
  saveItem(dir, { id: "p-ides-check-v2", type: "test", title: "check" })
  saveItem(dir, { id: "p-ides-check-v2", type: "test", title: "check", status: "done" })
  saveItem(dir, { id: "other", type: "read", title: "x" })
  const items = listItems(dir) as { id: string; status?: string }[]
  expect(items.map((i) => i.id).sort()).toEqual(["other", "p-ides-check-v2"])
  expect(items.find((i) => i.id === "p-ides-check-v2")?.status).toBe("done")
})

test("ids that would leave the folder are refused, and a broken file is skipped", () => {
  const dir = project()
  expect(() => saveItem(dir, { id: "../escape" })).toThrow(/not a feed item id/)
  expect(() => saveItem(dir, { title: "no id" })).toThrow(/needs an id/)
  saveItem(dir, { id: "ok", type: "read" })
  writeFileSync(fileOf(dir, "broken"), "{ not json")
  expect((listItems(dir) as { id: string }[]).map((i) => i.id)).toEqual(["ok"])
})

test("a listed item is whole: the lists every item has are there, and what isn't an item is dropped", () => {
  // as an agent posted one on 11-10: no notes, and the page, which reads every item at once, drew nothing
  const posted = whole({ id: "i-1", title: "Pass 11", project: "p", type: "watch", status: "posted", when: "2026-11-10T12:15:00Z", about: [{ composition: "film", sequence: "Open" }], media: [] })!
  expect([posted.notes, posted.about, posted.media]).toEqual([[], [{ composition: "film", sequence: "Open" }], []])
  expect(whole({ id: "i-2", type: "read" }, "2026-11-10T00:00:00Z")).toMatchObject({ id: "i-2", title: "i-2", status: "posted", when: "2026-11-10T00:00:00Z", about: [], notes: [], media: [] })
  expect([whole(null), whole([1]), whole({ title: "no id" }), whole("x")]).toEqual([null, null, null, null])
  const dir = project()
  saveItem(dir, { id: "bare", type: "read" })
  writeFileSync(fileOf(dir, "list"), "[1, 2]")
  expect(listItems(dir)).toMatchObject([{ id: "bare", notes: [], about: [], media: [] }])
})

test("what an item is about is kept only as named compositions (11-16: another item's id there blanked the window)", () => {
  // as an agent left one by hand: the item it followed up, by id, in about; the feed's search names each, and threw
  const asked = whole({ id: "i-show-2", type: "ask", title: "Licence", about: ["i-show-1", null, { composition: 3 }, { composition: "sheet", sequence: 2 }, { composition: "sheet", range: [1, 2] }] })!
  expect(asked.about).toEqual([{ composition: "sheet", range: [1, 2] }])
})

test("an item of a type this raea doesn't know, or of none, isn't listed, and its file stays (0.1.4 review: a blank Inbox)", () => {
  // a later raea's new type, pulled through git onto a Mac on this one: the page has no card for it
  expect(whole({ id: "i-future", type: "future-thing", title: "From 0.1.5" })).toBeNull()
  expect(whole({ id: "i-typeless", title: "No type" })).toBeNull()
  expect(whole({ id: "i-odd", type: 7 })).toBeNull()
  const dir = project()
  saveItem(dir, { id: "i-known", type: "watch", title: "Known" })
  saveItem(dir, { id: "i-future", type: "future-thing", title: "From 0.1.5" })
  saveItem(dir, { id: "i-typeless", title: "No type" })
  expect((listItems(dir) as { id: string }[]).map((i) => i.id)).toEqual(["i-known"])
  // nothing is removed: the raea that knows the type still finds it
  expect(existsSync(fileOf(dir, "i-future"))).toBe(true)
})

test("an item is saved only into the project it says it's in (11-13: cards saved under another project's name)", () => {
  const dir = project()
  expect(() => saveItem(dir, { id: "i-walk", project: "sheet3d" }, "fingerprint")).toThrow(/sheet3d's, not fingerprint's/)
  expect(() => saveItem(dir, { id: "i-none" }, "fingerprint")).toThrow(/undefined's, not fingerprint's/)
  expect(listItems(dir)).toEqual([])
  saveItem(dir, { id: "i-film", type: "watch", project: "fingerprint" }, "fingerprint")
  expect((listItems(dir) as { id: string }[]).map((i) => i.id)).toEqual(["i-film"])
})
