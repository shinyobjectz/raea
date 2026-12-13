import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { expect, test } from "vitest"
import { isMedia, LARGE, NEVER_COMMITTED, track } from "./repo"

function repo() {
  const dir = mkdtempSync(path.join(tmpdir(), "raea-repo-"))
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: dir })
  return dir
}

test("media is decided by type, then by size", async () => {
  const dir = repo()
  writeFileSync(path.join(dir, "take.MOV"), "x")
  writeFileSync(path.join(dir, "cut.tsx"), "export {}")
  writeFileSync(path.join(dir, "big.json"), Buffer.alloc(LARGE))
  expect(await isMedia(dir, "take.MOV")).toBe(true)
  expect(await isMedia(dir, "cut.tsx")).toBe(false)
  expect(await isMedia(dir, "big.json")).toBe(true)
})

test("track adds each new media file by its exact path, once", async () => {
  const dir = repo()
  writeFileSync(path.join(dir, "a take [1].wav"), "x")
  writeFileSync(path.join(dir, "brief.brief"), "# A")
  expect(await track(dir)).toEqual(["a take [1].wav"])
  const attrs = readFileSync(path.join(dir, ".gitattributes"), "utf8")
  expect(attrs).toBe("/a[[:space:]]take[[:space:]]\\[1\\].wav filter=lfs diff=lfs merge=lfs -text\n")
  // git reads the pattern back as that file, and only it
  const check = execFileSync("git", ["check-attr", "filter", "a take [1].wav", "brief.brief"], { cwd: dir, encoding: "utf8" })
  expect(check).toBe("a take [1].wav: filter: lfs\nbrief.brief: filter: unspecified\n")
  expect(await track(dir)).toEqual([])
})

test("a frame dump and half-written files are never tracked or committed, wherever they are", async () => {
  const dir = repo()
  mkdirSync(path.join(dir, "out", "hero.frames"), { recursive: true })
  for (let i = 1; i <= 3; i++) writeFileSync(path.join(dir, "out", "hero.frames", `frame-0000${i}.png`), "png")
  mkdirSync(path.join(dir, "assets", "footage"), { recursive: true })
  writeFileSync(path.join(dir, "assets", "footage", ".A001.mov.part"), "half")
  writeFileSync(path.join(dir, "out", ".promo-v2.part.mp4"), "half")
  writeFileSync(path.join(dir, "out", "promo.mp4"), "whole")
  expect(await track(dir)).toEqual(["out/promo.mp4"])
  // as commit() adds a folder
  execFileSync("git", ["add", "-A", "--", ".", ...NEVER_COMMITTED], { cwd: dir })
  const staged = execFileSync("git", ["diff", "--cached", "--name-only"], { cwd: dir, encoding: "utf8" }).split("\n").filter(Boolean)
  expect(staged.sort()).toEqual([".gitattributes", "out/promo.mp4"])
})
