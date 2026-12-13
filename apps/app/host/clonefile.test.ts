import { closeSync, mkdtempSync, openSync, readFileSync, rmSync, truncateSync, writeFileSync, writeSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, test } from "vitest"
import { cloneFile, cloneFileAsync, sameBytes } from "./clonefile.ts"

let dir: string
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "raea-clonefile-"))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

test("a clone has the file's bytes, and replaces what was at its path", async () => {
  const from = path.join(dir, "render.mp4")
  writeFileSync(from, Buffer.from([0, 1, 2, 250, 251]))
  const to = path.join(dir, "posted.mp4")
  writeFileSync(to, "an older post")
  cloneFile(from, to)
  expect(readFileSync(to)).toEqual(readFileSync(from))
  const later = path.join(dir, "later.mp4")
  await cloneFileAsync(from, later)
  expect(readFileSync(later)).toEqual(readFileSync(from))
})

test("a render written again over its file leaves the posted clone as it was (each post plays its own version)", () => {
  const from = path.join(dir, "cut.mp4")
  writeFileSync(from, "version one")
  const posted = path.join(dir, "posted.mp4")
  cloneFile(from, posted)
  writeFileSync(from, "version two, rendered over the same file")
  expect(readFileSync(posted, "utf8")).toBe("version one")
})

test("a clone into a folder that isn't there fails as a copy would", async () => {
  const from = path.join(dir, "a.mp4")
  writeFileSync(from, "x")
  const to = path.join(dir, "missing", "a.mp4")
  expect(() => cloneFile(from, to)).toThrow()
  await expect(cloneFileAsync(from, to)).rejects.toThrow()
})

test("two files' bytes compared a megabyte at a time: past 2 GiB too, where reading them whole throws", () => {
  // sparse: 2.2 GB each, no space on disk
  const a = path.join(dir, "a.mov")
  const b = path.join(dir, "b.mov")
  truncateSync((writeFileSync(a, ""), a), 2.2e9)
  truncateSync((writeFileSync(b, ""), b), 2.2e9)
  expect(() => readFileSync(a)).toThrow(/2 GiB|too large/i)
  expect(sameBytes(a, b)).toBe(true)
  // one byte different, near the end
  const fd = openSync(b, "r+")
  writeSync(fd, Buffer.from([1]), 0, 1, 2.2e9 - 10)
  closeSync(fd)
  expect(sameBytes(a, b)).toBe(false)
  // a different size is different without a read
  truncateSync(b, 2.2e9 - 1)
  expect(sameBytes(a, b)).toBe(false)
}, 120_000)
