import { execFileSync } from "node:child_process"
import { existsSync, lstatSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterAll, beforeAll, expect, test } from "vitest"
import { closeArtifacts, ask as askArtifact } from "./artifact.ts"
import { approve, contribution, install, list, remove, setEnabled, sourceOf } from "./packages.ts"

const tmp = mkdtempSync(path.join(os.tmpdir(), "raea-packages-test-"))
const write = (f: string, s: string) => (mkdirSync(path.dirname(f), { recursive: true }), writeFileSync(f, s))
let before: string | undefined

// a plugin in a folder of its own: a tool that imports a package it depends on (ESM by its exports map)
const plugin = (dir: string, name: string, raea: unknown = { title: "Probe", app: { contributes: [{ point: "tool", id: "probe", title: "Probe", entry: "./app/Probe.tsx" }], permissions: ["comments:write"], network: ["api.example.com"] } }) => {
  write(path.join(dir, "package.json"), JSON.stringify({ name, version: "0.1.0", description: "A test plugin", raea }))
  write(path.join(dir, "app/Probe.tsx"), `import { tiny } from "tiny"\nimport { useItem } from "@raea/app"\nexport default function Probe() { const i = useItem(); return <p className="text-accent">{tiny}{i?.title}</p> }\n`)
  write(path.join(dir, "node_modules/tiny/package.json"), JSON.stringify({ name: "tiny", exports: { ".": { import: "./esm.js", require: "./cjs.js" } } }))
  write(path.join(dir, "node_modules/tiny/esm.js"), `export const tiny = "TINY_ESM"\n`)
  write(path.join(dir, "node_modules/tiny/cjs.js"), `exports.tiny = "TINY_CJS"\n`)
  return dir
}

beforeAll(() => {
  before = process.env.RAEA_PLUGINS
  process.env.RAEA_PLUGINS = path.join(tmp, "plugins")
})
afterAll(() => {
  closeArtifacts()
  if (before === undefined) delete process.env.RAEA_PLUGINS
  else process.env.RAEA_PLUGINS = before
})

test("what the person typed is a folder, a Git URL or an npm name", () => {
  expect(sourceOf("@you/raea-grain@1.2.0")).toEqual({ kind: "npm", spec: "@you/raea-grain@1.2.0" })
  expect(sourceOf("https://github.com/you/raea-grain")).toEqual({ kind: "git", spec: "https://github.com/you/raea-grain" })
  expect(sourceOf("git+file:///tmp/x")).toMatchObject({ kind: "git" })
  expect(sourceOf("~/code/grain")).toEqual({ kind: "folder", spec: path.join(os.homedir(), "code/grain") })
  expect(() => sourceOf("rm -rf /; x")).toThrow(/isn't an npm package name/)
})

test("a folder installs off, linked for compositions; approved, its tool builds with its own dependency", { timeout: 30_000 }, async () => {
  const dir = plugin(path.join(tmp, "probe"), "raea-probe-plugin")
  const p = await install(dir)
  expect(p).toMatchObject({ name: "raea-probe-plugin", approved: false, enabled: false, source: { kind: "folder" } })
  expect(lstatSync(path.join(tmp, "plugins/node_modules/raea-probe-plugin")).isSymbolicLink()).toBe(true)
  expect(() => contribution("raea-probe-plugin", "probe")).toThrow(/turned off/)
  expect(() => setEnabled("raea-probe-plugin", true)).toThrow(/isn't approved/)
  approve("raea-probe-plugin")
  expect(contribution("raea-probe-plugin", "probe")).toMatchObject({ permissions: ["comments:write"], network: ["api.example.com"] })
  const b = (await askArtifact({ op: "bundle", plugin: "raea-probe-plugin", id: "probe" })) as { code?: string; css?: string; network?: string[]; error?: unknown }
  expect(b.error).toBeUndefined()
  expect(b.code).toContain("TINY_ESM")
  expect(b.code).not.toContain("TINY_CJS")
  expect(b.network).toEqual(["api.example.com"])
  expect(b.css).toContain(".text-accent")
  setEnabled("raea-probe-plugin", false)
  await expect(askArtifact({ op: "bundle", plugin: "raea-probe-plugin", id: "probe" })).rejects.toThrow(/turned off/)
  await remove("raea-probe-plugin")
  expect(list()).toEqual([])
  expect(existsSync(path.join(tmp, "plugins/node_modules/raea-probe-plugin"))).toBe(false)
})

test("a package that isn't a raea plugin is refused, and a plugin's file can't reach outside its folder", { timeout: 30_000 }, async () => {
  const plain = path.join(tmp, "plain")
  write(path.join(plain, "package.json"), JSON.stringify({ name: "left-pad", version: "1.0.0" }))
  await expect(install(plain)).rejects.toThrow(/isn't a raea plugin/)
  const dir = plugin(path.join(tmp, "sneaky"), "raea-sneaky-plugin")
  write(path.join(tmp, "secret.ts"), `export const secret = "SECRET"\n`)
  write(path.join(dir, "app/Probe.tsx"), `import { secret } from "../../secret"\nexport default () => <p>{secret}</p>\n`)
  await install(dir)
  approve("raea-sneaky-plugin")
  const b = (await askArtifact({ op: "bundle", plugin: "raea-sneaky-plugin", id: "probe" })) as { code?: string; error?: { message: string } }
  expect(b.code).toBeUndefined()
  expect(b.error?.message).toMatch(/outside the plugin's folder/)
  await remove("raea-sneaky-plugin")
})

test("a Git URL installs through npm, its scripts not run", { timeout: 120_000 }, async () => {
  const repo = plugin(path.join(tmp, "repo"), "raea-git-plugin")
  write(path.join(repo, "package.json"), JSON.stringify({ name: "raea-git-plugin", version: "0.2.0", scripts: { postinstall: "touch RAN" }, raea: { title: "From Git", engine: { imports: ["raea-git-plugin"] } } }))
  const git = (...a: string[]) => execFileSync("git", ["-C", repo, ...a], { stdio: "ignore" })
  git("init", "-q")
  git("add", "package.json", "app")
  git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "plugin")
  const p = await install(`git+file://${repo}`)
  expect(p).toMatchObject({ name: "raea-git-plugin", source: { kind: "git" }, manifest: { title: "From Git", imports: ["raea-git-plugin"] } })
  expect(existsSync(path.join(tmp, "plugins/node_modules/raea-git-plugin/package.json"))).toBe(true)
  expect(existsSync(path.join(tmp, "plugins/node_modules/raea-git-plugin/RAN"))).toBe(false)
  await remove("raea-git-plugin")
  expect(existsSync(path.join(tmp, "plugins/node_modules/raea-git-plugin"))).toBe(false)
})

