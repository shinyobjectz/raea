import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, expect, test, vi } from "vitest"

// raea.app's PATH has no Homebrew, and since 0.1.2 a new project's assets/.gitkeep goes through LFS's filter: the host
// adds the folder with git-lfs to the end of PATH before raea commits (v0.1.2's app check, 11-13)
const saved = { PATH: process.env.PATH, RAEA_TOOLS_CACHE: process.env.RAEA_TOOLS_CACHE }
const dirs: string[] = []
afterEach(() => {
  process.env.PATH = saved.PATH
  if (saved.RAEA_TOOLS_CACHE === undefined) delete process.env.RAEA_TOOLS_CACHE
  else process.env.RAEA_TOOLS_CACHE = saved.RAEA_TOOLS_CACHE
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
  vi.resetModules()
})

function cacheWithLfs(): string {
  const cache = mkdtempSync(path.join(os.tmpdir(), "raea-tools-"))
  dirs.push(cache)
  const core = path.join(cache, "git/libexec/git-core")
  mkdirSync(core, { recursive: true })
  writeFileSync(path.join(core, "git-lfs"), "#!/bin/sh\n")
  chmodSync(path.join(core, "git-lfs"), 0o755)
  return core
}

test("raea's own git-lfs goes at the end of a PATH that has none, and nothing else moves", async () => {
  const core = cacheWithLfs()
  process.env.RAEA_TOOLS_CACHE = path.resolve(core, "../../..")
  process.env.PATH = "/usr/bin:/bin"
  const { lfsOnPath } = await import("./tools.ts")
  await lfsOnPath()
  expect(process.env.PATH).toBe(`/usr/bin:/bin:${core}`)
  await lfsOnPath()
  expect(process.env.PATH).toBe(`/usr/bin:/bin:${core}`)
})

test("a PATH that already finds git-lfs is left as it is", async () => {
  const core = cacheWithLfs()
  process.env.RAEA_TOOLS_CACHE = path.join(os.tmpdir(), "raea-tools-none")
  process.env.PATH = `${core}:/usr/bin:/bin`
  const { lfsOnPath } = await import("./tools.ts")
  await lfsOnPath()
  expect(process.env.PATH).toBe(`${core}:/usr/bin:/bin`)
})
