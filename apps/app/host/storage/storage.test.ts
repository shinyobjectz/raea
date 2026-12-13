// Making room against real git and git-lfs: a bare repo stands in for GitHub and its lfs/ folder for raea's storage
// (lfs.url file://), so nothing leaves the machine.
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { fetchBack, isPointerSync } from "./back"
import { lfsFiles, letGo, remoteHas } from "./lfs"
import { storage, STATE_FILE } from "./service"

const run = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } })
const bytes = (n: number, seed: number) => Buffer.alloc(n, seed)

/** a pushed project: two takes, one named by its composition, and a third committed but never pushed */
function project() {
  const root = mkdtempSync(path.join(tmpdir(), "raea-room-"))
  const bare = path.join(root, "remote.git")
  run(root, "init", "-q", "--bare", bare)
  const top = path.join(root, "ws")
  mkdirSync(top)
  run(top, "init", "-q", "-b", "main")
  run(top, "config", "user.email", "t@t")
  run(top, "config", "user.name", "t")
  run(top, "lfs", "install", "--local")
  run(top, "remote", "add", "origin", bare)
  run(top, "config", "-f", ".lfsconfig", "lfs.url", `file://${bare}`)
  const dir = path.join(top, "film")
  mkdirSync(path.join(dir, "media"), { recursive: true })
  writeFileSync(path.join(top, ".gitattributes"), "*.mp4 filter=lfs diff=lfs merge=lfs -text\n")
  writeFileSync(path.join(dir, "media/old-take.mp4"), bytes(4096, 1))
  writeFileSync(path.join(dir, "media/hero.mp4"), bytes(4096, 2))
  writeFileSync(path.join(dir, "cut.tsx"), `export default () => <Video src="media/hero.mp4" />\n`)
  run(top, "add", "-A")
  run(top, "commit", "-qm", "takes")
  run(top, "push", "-q", "origin", "main")
  writeFileSync(path.join(dir, "media/new.mp4"), bytes(4096, 3))
  run(top, "add", "-A")
  run(top, "commit", "-qm", "not pushed")
  // written a month ago: nothing counts as opened lately
  const month = new Date(Date.now() - 30 * 24 * 3600_000)
  for (const f of ["old-take.mp4", "hero.mp4", "new.mp4"]) utimesSync(path.join(dir, "media", f), month, month)
  return { root, top, dir }
}

test("a pushed file leaves as its pointer, Git sees no change, and it comes back byte for byte", async () => {
  const { top, dir } = project()
  const files = await lfsFiles(top)
  expect(files.map((f) => [f.name, f.here])).toEqual([["film/media/hero.mp4", true], ["film/media/new.mp4", true], ["film/media/old-take.mp4", true]])
  // the server holds what was pushed, not what wasn't
  const held = await remoteHas(top, files)
  expect(files.filter((f) => held.has(f.oid)).map((f) => f.name)).toEqual(["film/media/hero.mp4", "film/media/old-take.mp4"])
  const old = files.find((f) => f.name.endsWith("old-take.mp4"))!
  const file = path.join(dir, "media/old-take.mp4")
  expect(await letGo(top, old)).toBe(4096)
  expect(isPointerSync(file)).toBe(true)
  expect(statSync(file).size).toBeLessThan(200)
  expect(run(top, "status", "--porcelain")).toBe("")
  expect((await lfsFiles(top)).find((f) => f.oid === old.oid)?.here).toBe(false)
  await fetchBack(file)
  expect(readFileSync(file).equals(bytes(4096, 1))).toBe(true)
  expect(run(top, "status", "--porcelain")).toBe("")
})

beforeEach(() => {
  process.env.RAEA_STORAGE_AUTO = "0"
  process.env.RAEA_STORAGE_FILE = path.join(mkdtempSync(path.join(tmpdir(), "raea-room-state-")), "storage.json")
  process.env.RAEA_STORAGE_USED = path.join(path.dirname(process.env.RAEA_STORAGE_FILE), "used.json")
})
afterEach(() => vi.unstubAllGlobals())

const cloudWith = (allowance: number) =>
  vi.stubGlobal("fetch", async (url: string) => {
    if (String(url).endsWith("/v1/storage/usage")) return new Response(JSON.stringify({ used: 0, allowance }))
    return new Response("{}", { status: 404 })
  })

test("cloud only lets go what raea holds and the code doesn't name; the unpushed and the named stay", async () => {
  const { dir, top } = project()
  cloudWith(250 * 1024 ** 3)
  writeFileSync(STATE_FILE(), JSON.stringify({ bytes: null, home: false, modes: { film: "cloud" }, projects: { film: { dir, name: "Film" } } }))
  // opened long ago: nothing is recent
  const s = storage(async () => "token")
  const r = await s.makeRoom()
  expect(r).toMatchObject({ files: 1, freed: 4096 })
  expect(isPointerSync(path.join(dir, "media/old-take.mp4"))).toBe(true)
  expect(isPointerSync(path.join(dir, "media/hero.mp4"))).toBe(false)
  expect(isPointerSync(path.join(dir, "media/new.mp4"))).toBe(false)
  expect(run(top, "status", "--porcelain")).toBe("")
  // and the picture says what's away
  const st = (await s.ask({ op: "status" })) as { projects: { project: string; away: number; here: number; mode: string }[] }
  expect(st.projects[0]).toMatchObject({ project: "film", mode: "cloud", away: 4096, here: 8192 })
  // keep it here: everything comes back
  await s.ask({ op: "back", project: "film" })
  expect(isPointerSync(path.join(dir, "media/old-take.mp4"))).toBe(false)
})

test("Free keeps nothing in raea's cloud, so nothing leaves", async () => {
  const { dir } = project()
  cloudWith(0)
  writeFileSync(STATE_FILE(), JSON.stringify({ bytes: 0, home: false, modes: { film: "cloud" }, projects: { film: { dir, name: "Film" } } }))
  expect(await storage(async () => "token").makeRoom()).toMatchObject({ files: 0 })
  expect(existsSync(path.join(dir, "media/old-take.mp4")) && !isPointerSync(path.join(dir, "media/old-take.mp4"))).toBe(true)
})
