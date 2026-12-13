import { execFileSync } from "node:child_process"
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { createServer, type Socket } from "node:net"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { npmCache, npxDir, npxInstall } from "./npx.ts"

// npx's own install of an agent's package, before the agent starts (0.1.8: a first codex-acp on a Windows PC was 2 min
// 20 s of download inside the 60 s answer timeout). Run here on a package packed on the spot, offline.
describe("npx install", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "raea-npx-"))
  writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "raea-npx-probe", version: "1.0.0", bin: { "raea-npx-probe": "cli.js" } }))
  writeFileSync(path.join(dir, "cli.js"), "#!/usr/bin/env node\nconsole.log('ready')\n")
  const tgz = path.join(dir, execFileSync("npm", ["pack", "--silent"], { cwd: dir, encoding: "utf8" }).trim().split("\n").at(-1)!)

  it("installs into the folder `npx -y PKG` runs from, once a host", async () => {
    const cache = path.join(dir, "cache")
    const heard: number[] = []
    await npxInstall(tgz, { env: { npm_config_cache: cache, npm_config_offline: "true" }, progress: (n) => heard.push(n) })
    const at = npxDir(cache, tgz)
    expect(existsSync(path.join(at, "node_modules", "raea-npx-probe", "cli.js"))).toBe(true)
    // and npx runs it from there, with nothing to fetch (offline; a path is named with --package, which npx otherwise
    // runs as a file, where an agent's registry spec is a name: the same folder either way)
    expect(execFileSync("npx", ["-y", `--package=${tgz}`, "raea-npx-probe"], { env: { ...process.env, npm_config_cache: cache, npm_config_offline: "true" }, encoding: "utf8" }).trim()).toBe("ready")
    // once installed, asked again it's done: no npx this time
    rmSync(at, { recursive: true, force: true })
    await npxInstall(tgz, { env: { npm_config_cache: cache, npm_config_offline: "true" } })
    expect(existsSync(at)).toBe(false)
  }, 60_000)

  it("says what npm said when it can't install", async () => {
    const missing = path.join(dir, "no-such-package-1.0.0.tgz")
    await expect(npxInstall(missing, { env: { npm_config_cache: path.join(dir, "cache2"), npm_config_offline: "true" } })).rejects.toThrow(/npm couldn't install .*no-such-package/)
  }, 60_000)

  it("stops a download where nothing more comes, saying so (a registry that takes the connection and never answers)", async () => {
    const held: Socket[] = []
    const server = createServer((c) => void held.push(c))
    await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok))
    const port = (server.address() as { port: number }).port
    const t0 = Date.now()
    try {
      await expect(npxInstall("raea-no-answer@1.0.0", { env: { npm_config_cache: path.join(dir, "cache3"), npm_config_registry: `http://127.0.0.1:${port}/` }, stall: 2000 })).rejects.toThrow(/nothing more came/)
      expect(Date.now() - t0).toBeLessThan(15_000)
    } finally {
      for (const c of held) c.destroy()
      server.close()
    }
  }, 30_000)

  it("finds npm's cache as npm does", () => {
    expect(npmCache({ npm_config_cache: "/c" }, "darwin", "/h")).toBe("/c")
    expect(npmCache({ NPM_CONFIG_CACHE: "C:\\c" }, "win32", "C:\\Users\\a")).toBe("C:\\c")
    expect(npmCache({}, "darwin", "/Users/a")).toBe("/Users/a/.npm")
    expect(npmCache({ LOCALAPPDATA: "C:\\Users\\a b\\AppData\\Local" }, "win32", "C:\\Users\\a b")).toBe("C:\\Users\\a b\\AppData\\Local\\npm-cache")
    expect(npmCache({}, "win32", "C:\\Users\\a")).toBe("C:\\Users\\a\\AppData\\Local\\npm-cache")
  })
})
