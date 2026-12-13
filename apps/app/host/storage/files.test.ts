// Each media file's cloud state (files.ts), Sync now (service.ts sync) and a let-go file brought back before a render
// (back.ts bringBackFor), against real git and git-lfs: a bare repo stands in for GitHub and its lfs/ folder for
// raea's storage (lfs.url file://), so nothing leaves the machine.
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterAll, afterEach, beforeEach, expect, test, vi } from "vitest"
import { bringBackFor, isPointerSync } from "./back"
import { projectFiles, pushError } from "./files"
import { letGo, lfsFiles } from "./lfs"
import { storage } from "./service"

const made: string[] = []
const run = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: "pipe", env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } })
const bytes = (n: number, seed: number) => Buffer.alloc(n, seed)

/** a saved project: two takes pushed, one committed and not pushed */
function project() {
  const root = mkdtempSync(path.join(tmpdir(), "raea-files-"))
  made.push(root)
  const bare = path.join(root, "remote.git")
  run(root, "init", "-q", "--bare", "-b", "main", bare)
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
  writeFileSync(path.join(dir, "cut.tsx"), `import { Shot } from "./parts/shot"\nexport default () => <Shot />\n`)
  mkdirSync(path.join(dir, "parts"))
  writeFileSync(path.join(dir, "parts/shot.tsx"), `export const Shot = () => <Video src="media/hero.mp4" />\n`)
  run(top, "add", "-A")
  run(top, "commit", "-qm", "takes")
  run(top, "push", "-q", "origin", "main")
  writeFileSync(path.join(dir, "media/new.mp4"), bytes(4096, 3))
  run(top, "add", "-A")
  run(top, "commit", "-qm", "not pushed")
  const month = new Date(Date.now() - 30 * 24 * 3600_000)
  for (const f of ["old-take.mp4", "hero.mp4", "new.mp4"]) utimesSync(path.join(dir, "media", f), month, month)
  return { root, top, dir, bare }
}

const states = async (dir: string) => Object.fromEntries((await projectFiles(dir)).files.map((f) => [f.path, f.state]))

beforeEach(() => {
  process.env.RAEA_STORAGE_AUTO = "0"
  process.env.RAEA_STORAGE_FILE = path.join(mkdtempSync(path.join(tmpdir(), "raea-files-state-")), "storage.json")
  process.env.RAEA_STORAGE_USED = path.join(path.dirname(process.env.RAEA_STORAGE_FILE), "used.json")
  made.push(path.dirname(process.env.RAEA_STORAGE_FILE))
})
afterEach(() => vi.unstubAllGlobals())
afterAll(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })))

test("each file's state: synced, to upload, not committed, only in the cloud; a folder with no LFS server is this Mac's only", async () => {
  const { top, dir } = project()
  expect(await states(dir)).toEqual({ "media/hero.mp4": "synced", "media/old-take.mp4": "synced", "media/new.mp4": "upload" })
  // one let go, one changed, one new and never committed
  const old = (await lfsFiles(top)).find((f) => f.name.endsWith("old-take.mp4"))!
  await letGo(top, old)
  writeFileSync(path.join(dir, "media/hero.mp4"), bytes(5000, 9))
  writeFileSync(path.join(dir, "media/fresh.mov"), bytes(3000, 4))
  writeFileSync(path.join(dir, "notes.md"), "not media")
  const f = await projectFiles(dir)
  expect(Object.fromEntries(f.files.map((x) => [x.path, x.state]))).toEqual({ "media/hero.mp4": "uncommitted", "media/old-take.mp4": "cloud", "media/new.mp4": "upload", "media/fresh.mov": "uncommitted" })
  expect(f.totals).toMatchObject({ synced: { files: 0, bytes: 0 }, upload: { files: 1, bytes: 4096 }, uncommitted: { files: 2, bytes: 8000 }, cloud: { files: 1, bytes: 4096 } })
  expect(f).toMatchObject({ saved: true, server: "ok" })
  // without an LFS server: everything is this computer's only
  run(top, "config", "-f", ".lfsconfig", "--unset", "lfs.url")
  const local = await projectFiles(dir)
  expect(local).toMatchObject({ saved: false, server: "none", totals: { local: { files: 4 } } })
})

test("raea's storage that doesn't answer leaves committed files unchecked, never called synced", async () => {
  const { top, dir } = project()
  run(top, "config", "lfs.url", "http://127.0.0.1:9/lfs")
  const f = await projectFiles(dir)
  expect(f.server).toBe("unreachable")
  expect(f.totals.unchecked.files).toBe(3)
  expect(f.totals.synced.files).toBe(0)
})

const cloudWith = (allowance: number) =>
  vi.stubGlobal("fetch", async (url: string) => (String(url).endsWith("/v1/storage/usage") ? new Response(JSON.stringify({ used: 0, allowance })) : new Response("{}", { status: 404 })))

test("Sync now commits and sends, then says each file's state; a refused push comes back in words with its code", async () => {
  const { top, dir } = project()
  writeFileSync(path.join(dir, "media/fresh.mp4"), bytes(2048, 5))
  writeFileSync(process.env.RAEA_STORAGE_FILE!, JSON.stringify({ bytes: null, home: false, modes: {}, projects: { film: { dir, name: "Film" } } }))
  // the host's commit (repo.ts) as git does it: everything in the folder, then a push whose LFS hook sends the files
  const commit = async (d: string, message: string) => {
    run(d, "add", "-A", "--", ".")
    run(d, "commit", "-qm", message)
    run(d, "push", "-q", "origin", "HEAD")
  }
  cloudWith(0)
  expect(await storage(async () => "t", { commit }).ask({ op: "sync", project: "film" })).toMatchObject({ ok: false, code: "free" })
  cloudWith(250 * 1024 ** 3)
  const r = (await storage(async () => "t", { commit }).ask({ op: "sync", project: "film" })) as { ok: boolean; files: Awaited<ReturnType<typeof projectFiles>> }
  expect(r.ok).toBe(true)
  expect(r.files.totals).toMatchObject({ synced: { files: 4 }, upload: { files: 0 }, uncommitted: { files: 0 } })
  expect(run(top, "status", "--porcelain")).toBe("")
  // raea-api's own refusal of a big object, as git-lfs prints it
  const big = async () => {
    throw new Error("git push: batch response: raea's storage takes Git LFS objects up to 5368709120 bytes for now")
  }
  expect(await storage(async () => "t", { commit: big }).ask({ op: "sync", project: "film" })).toMatchObject({ ok: false, code: "too_large" })
  expect(pushError("LFS: Insufficient Storage (507)").code).toBe("over_allowance")
})

test("before a render, a let-go file the composition (or a file it imports) names comes back; one it doesn't name stays in the cloud", async () => {
  const { top, dir } = project()
  for (const f of (await lfsFiles(top)).filter((x) => !x.name.endsWith("new.mp4"))) await letGo(top, f)
  expect(isPointerSync(path.join(dir, "media/hero.mp4"))).toBe(true)
  // hero.mp4 is named by parts/shot.tsx, which cut.tsx imports
  expect(await bringBackFor(path.join(dir, "cut.tsx"))).toEqual(["film/media/hero.mp4"])
  expect(readFileSync(path.join(dir, "media/hero.mp4")).equals(bytes(4096, 2))).toBe(true)
  expect(isPointerSync(path.join(dir, "media/old-take.mp4"))).toBe(true)
  expect(run(top, "status", "--porcelain")).toBe("")
  // nothing let go: nothing to do
  expect(await bringBackFor(path.join(dir, "cut.tsx"))).toEqual([])
})

test("a push's refusal by its bracketed status and raea-api's words, never a bare number in an oid or a byte count", () => {
  // as git-lfs prints raea-api's per-object refusals (lfs.ts: over the allowance is 507, too big is 413)
  const free = "[fae333eb2e6e53332c4f200ae5454a81833685d95fc952fd52d67b305921631c] this plan keeps nothing in raea's cloud storage (or its room is used up): files stay on your own computers until you're on Pro, or have room: [507] this plan keeps nothing in raea's cloud storage (or its room is used up)"
  const oid413 = "[fae333eb2e6e53332c4f200ae5454a81833685d95fc952fd52d6413b305921631c] this file needs 4096 bytes; 0 stored and 0 uploading of 268435456000 allowed: [507] this file needs 4096 bytes; 0 stored and 0 uploading of 268435456000 allowed"
  const bytes413 = "[bac68cf4eb758f4d0a14918fe62094d074213c31f012a55c187c26e061c9acd4] this file needs 4096 bytes; 241300000000 stored and 0 uploading of 268435456000 allowed: [507] this file needs 4096 bytes; 241300000000 stored and 0 uploading of 268435456000 allowed"
  const big = "[bac68cf4eb758f4d0a14918fe62094d074213c31f012a55c187c26e061c9acd4] raea's storage takes Git LFS objects up to 5368709120 bytes for now: [413] raea's storage takes Git LFS objects up to 5368709120 bytes for now"
  expect([free, oid413, bytes413].map((m) => pushError(m).code)).toEqual(["over_allowance", "over_allowance", "over_allowance"])
  expect(pushError(big).code).toBe("too_large")
  expect(pushError("Command failed: git push -q -u origin HEAD\n ! [rejected]        HEAD -> main (fetch first)\nerror: failed to push some refs").code).toBe("behind")
  expect(pushError("error: object 4130 not found").code).toBe("other")
})

test("Sync now when raea's cloud is ahead (another Mac pushed): code behind, in words, and nothing here replaced", async () => {
  const { root, dir, bare } = project()
  const other = path.join(root, "other")
  run(root, "clone", "-q", bare, other)
  run(other, "config", "user.email", "o@o")
  run(other, "config", "user.name", "o")
  writeFileSync(path.join(other, "film/media/hero.mp4"), bytes(5000, 3))
  run(other, "add", "-A")
  run(other, "commit", "-qm", "other mac")
  run(other, "push", "-q", "origin", "main")
  writeFileSync(path.join(dir, "media/hero.mp4"), bytes(7000, 4))
  writeFileSync(process.env.RAEA_STORAGE_FILE!, JSON.stringify({ bytes: null, home: false, modes: {}, projects: { film: { dir, name: "Film" } } }))
  cloudWith(250 * 1024 ** 3)
  const commit = async (d: string, message: string) => {
    run(d, "add", "-A", "--", ".")
    run(d, "commit", "-qm", message)
    run(d, "push", "-q", "origin", "HEAD")
  }
  const r = (await storage(async () => "t", { commit }).ask({ op: "sync", project: "film" })) as { ok: boolean; code: string; error: string }
  expect(r).toMatchObject({ ok: false, code: "behind" })
  expect(r.error).toContain("Sync only sends")
  expect(readFileSync(path.join(dir, "media/hero.mp4")).equals(bytes(7000, 4))).toBe(true)
}, 30_000)
