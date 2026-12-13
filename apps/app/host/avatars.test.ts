import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, test } from "vitest"
import { pluginFiles, readFolder } from "./avatars.ts"

// docs/avatars.md: the host finds and reads collection files; the page checks them.

let dir = ""
beforeEach(() => (dir = mkdtempSync(path.join(tmpdir(), "avatars-"))))
afterEach(() => rmSync(dir, { recursive: true, force: true }))

test("a folder's .json files are read by name, each its JSON or why not; no folder is none", () => {
  writeFileSync(path.join(dir, "b.json"), '{"id":"you/b"}')
  writeFileSync(path.join(dir, "a.json"), "{ not json")
  writeFileSync(path.join(dir, "notes.txt"), "x")
  writeFileSync(path.join(dir, ".hidden.json"), "{}")
  const files = readFolder(dir, (file) => ({ kind: "mac", file }))
  expect(files.map((f) => path.basename(f.source.file))).toEqual(["a.json", "b.json"])
  expect(files[0].error).toMatch(/^a\.json isn't JSON/)
  expect(files[1].json).toEqual({ id: "you/b" })
  expect(readFolder(path.join(dir, "missing"), (file) => ({ kind: "mac", file }))).toEqual([])
})

test("a plugin's files are read from inside its package, never outside it", () => {
  mkdirSync(path.join(dir, "avatars"))
  writeFileSync(path.join(dir, "avatars", "r.json"), '{"format":1}')
  const files = pluginFiles({ name: "@you/faces", dir, avatars: ["./avatars/r.json", "../escape.json"] })
  expect(files[0]).toMatchObject({ source: { kind: "plugin", plugin: "@you/faces" }, json: { format: 1 } })
  expect(files[1].error).toBe("../escape.json isn't inside @you/faces")
})
