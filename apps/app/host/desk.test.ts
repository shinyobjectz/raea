import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { expect, test } from "vitest"
import { trouble } from "./auth"
import { desk } from "./desk"

process.env.RAEA_NO_OPEN = "1"
const tmp = () => mkdtempSync(path.join(tmpdir(), "raea-desk-"))
const at = (projects: string) =>
  desk({ dir: async (p) => path.join(projects, p), started: Date.now(), port: () => "http://127.0.0.1:1", reach: async () => ({ on: false }), update: async () => ({ state: "off" }), auth: async () => ({ state: "signed-out" }) })

test("sign-in failures read as what happened, never a bare status", () => {
  process.env.RAEA_API = "https://api.raea.io"
  expect(trouble({ status: 0, json: {} })).toMatch(/Can't reach api\.raea\.io/)
  expect(trouble({ status: 502, json: { error: "upstream_error", message: "github: 429" } })).toMatch(/GitHub is limiting/)
  expect(trouble({ status: 400, json: { error: "expired_token" } })).toMatch(/code expired/)
  expect(trouble({ status: 503, json: { message: "maintenance" } })).toMatch(/isn't answering properly \(503: maintenance\)/)
})

test("open takes only raea's pages, and under RAEA_NO_OPEN records them", async () => {
  const d = at(tmp())
  await expect(d.ask({ op: "open", url: "https://evil.example/login" })).rejects.toThrow(/not a page raea opens/)
  expect(await d.ask({ op: "open", url: "https://github.com/login/device" })).toEqual({ opened: false, url: "https://github.com/login/device" })
  expect(await d.ask({ op: "copy", text: "ABCD-1234" })).toEqual({ copied: false })
  expect(((await d.ask({ op: "diag" })) as { opened: string[] }).opened).toEqual(["https://github.com/login/device", "copy:ABCD-1234"])
})

test("a folder backup is a bundle of every branch that clones back; a project with no repo says so", async () => {
  const projects = tmp()
  const repo = path.join(projects, "p-one")
  mkdirSync(repo)
  const git = (...a: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: repo })
  git("init", "-q", "-b", "main")
  writeFileSync(path.join(repo, "brief.brief"), "# One\n")
  git("add", ".")
  git("commit", "-qm", "first")
  const to = tmp()
  const d = at(projects)
  const r = (await d.ask({ op: "backup", project: "p-one", to: "folder", folder: to })) as { where: string }
  const bundle = path.join(r.where, "p-one.bundle")
  expect(existsSync(bundle)).toBe(true)
  const back = path.join(tmp(), "back")
  execFileSync("git", ["clone", "-q", bundle, back])
  expect(existsSync(path.join(back, "brief.brief"))).toBe(true)
  await expect(d.ask({ op: "backup", project: "p-none", to: "folder", folder: to })).rejects.toThrow(/no repository/)
  await expect(d.ask({ op: "backup", project: "p-one", to: "folder", folder: "relative/dir" })).rejects.toThrow(/full path/)
  await expect(d.ask({ op: "backup", project: "p-one", to: "folder", folder: path.join(to, "missing") })).rejects.toThrow(/isn't a folder/)
})

test("a project with no folder here says so, and a lookup that fails says why", async () => {
  const with_ = (dir: () => Promise<string>) =>
    desk({ dir, started: Date.now(), port: () => undefined, reach: async () => ({}), update: async () => ({}), auth: async () => ({}) })
  const folder = tmp()
  await expect(with_(async () => "").ask({ op: "backup", project: "p-reel", workspace: "w", to: "folder", folder })).rejects.toThrow(/no repository on this Mac yet/)
  await expect(with_(async () => Promise.reject(new Error("raea: command not found"))).ask({ op: "backup", project: "p-reel", workspace: "w", to: "folder", folder })).rejects.toThrow(
    "Couldn't find this project's folder: raea: command not found",
  )
})
