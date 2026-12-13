// The person's plugins (docs/ecosystem.feature EC1, EC2): installed once for every project, in ~/.raea/plugins
// (RAEA_PLUGINS), from npm by name, from a Git URL (npm installs both, with --ignore-scripts: installing runs none of
// the package's code), or from a folder on this computer (linked, not copied, so its author's edits reload in place).
// raea resolves a composition's imports from here after the project's own packages (engine/bundle edit.rs), and the
// app runs each app contribution's .tsx sandboxed (host/artifact.ts builds it; src/plugins/PluginFrame.tsx). A new
// plugin waits, turned off, until the person reads what it adds and asks for (its manifest) and approves it.
import { execFile } from "node:child_process"
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { readManifest, type Manifest } from "../src/plugins/manifest.ts"
import { launch } from "./acp/command.ts"

export type Source = { kind: "npm" | "git" | "folder"; spec: string }
export interface Installed {
  name: string
  source: Source
  /** the package's folder: node_modules/<name> for npm and git, the person's own folder for a folder */
  dir: string
  /** approved by the person (what it adds and asks for, read before it ran); off until then */
  approved: boolean
  enabled: boolean
  installedAt: string
}
export type PluginInfo = Installed & { manifest?: Manifest; problems?: string[] }

export const pluginsDir = () => process.env.RAEA_PLUGINS ?? path.join(os.homedir(), ".raea", "plugins")
const listFile = () => path.join(pluginsDir(), "plugins.json")

function readList(): Installed[] {
  try {
    const j = JSON.parse(readFileSync(listFile(), "utf8")) as { plugins?: Installed[] }
    return Array.isArray(j.plugins) ? j.plugins : []
  } catch {
    return []
  }
}
function writeList(list: Installed[]) {
  mkdirSync(pluginsDir(), { recursive: true })
  const tmp = `${listFile()}.tmp`
  writeFileSync(tmp, `${JSON.stringify({ plugins: list }, null, 2)}\n`)
  renameSync(tmp, listFile())
}

/** What the person typed, as a source: a folder (absolute, or ~/...), a Git URL, or an npm name with a version. */
export function sourceOf(input: string): Source {
  const s = input.trim()
  if (!s) throw new Error("name a plugin: an npm package (@you/raea-grain), a Git URL, or a folder")
  if (s.startsWith("/") || s.startsWith("~/") || /^[A-Za-z]:[\\/]/.test(s)) return { kind: "folder", spec: s.startsWith("~/") ? path.join(os.homedir(), s.slice(2)) : s }
  if (/^(git\+|git:|github:|gitlab:|bitbucket:)/.test(s) || /^https?:\/\/.+\.git(#.*)?$/.test(s) || /^https?:\/\/(github\.com|gitlab\.com|bitbucket\.org)\//.test(s)) return { kind: "git", spec: s }
  if (!/^(@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*(@[^\s]+)?$/.test(s)) throw new Error(`${s} isn't an npm package name, a Git URL or a folder`)
  return { kind: "npm", spec: s }
}

/** The name in an npm spec: @scope/name@1.2 -> @scope/name. */
const npmName = (spec: string) => (spec.startsWith("@") ? `@${spec.slice(1).split("@")[0]}` : spec.split("@")[0])

function npm(args: string[]): Promise<string> {
  const env = { ...process.env, npm_config_update_notifier: "false" }
  // on Windows npm is npm.cmd, run as node and npm's npm-cli.js with no shell (acp/command.ts launch). Through a shell
  // its arguments reached cmd unquoted: a home with a space in it (C:\Users\Pat Doe) split --prefix in two, and an & in
  // a Git URL ended the line
  const l = launch("npm", args, { env })
  return new Promise((ok, no) =>
    execFile(l.command, l.args, { cwd: pluginsDir(), timeout: 5 * 60_000, maxBuffer: 16 << 20, env, windowsHide: true, windowsVerbatimArguments: !!l.verbatim }, (err, stdout, stderr) =>
      err ? no(new Error(`npm ${args[0]}: ${(stderr || err.message).trim().split("\n").slice(-4).join("\n")}`)) : ok(stdout),
    ),
  )
}

function root() {
  const dir = pluginsDir()
  mkdirSync(dir, { recursive: true })
  const pkg = path.join(dir, "package.json")
  if (!existsSync(pkg)) writeFileSync(pkg, `${JSON.stringify({ name: "raea-plugins", private: true, description: "The plugins the raea app installed for this person (host/plugins.ts)", dependencies: {} }, null, 2)}\n`)
  return pkg
}
const deps = (): Record<string, string> => {
  try {
    return (JSON.parse(readFileSync(root(), "utf8")) as { dependencies?: Record<string, string> }).dependencies ?? {}
  } catch {
    return {}
  }
}

function manifestAt(dir: string): { manifest?: Manifest; problems?: string[] } {
  let pkg: unknown
  try {
    pkg = JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8"))
  } catch {
    return { problems: [`no package.json in ${dir}`] }
  }
  const r = readManifest(pkg)
  if (!r.ok) return { problems: r.errors }
  const missing = [
    ...r.manifest.contributes.filter((c) => !existsSync(path.join(dir, c.entry))).map((c) => `${c.entry} (${c.title}) isn't in the package`),
    ...(r.manifest.avatars ?? []).filter((f) => !existsSync(path.join(dir, f))).map((f) => `${f} (avatars) isn't in the package`),
  ]
  return missing.length ? { manifest: r.manifest, problems: missing } : { manifest: r.manifest }
}

/** Every installed plugin, with its manifest as it is now (a folder's is read again each time). */
export function list(): PluginInfo[] {
  return readList().map((p) => ({ ...p, ...manifestAt(p.dir) }))
}

const linkPath = (name: string) => path.join(pluginsDir(), "node_modules", ...name.split("/"))

/** Installs a plugin, turned off until approved; refused (and nothing left behind) when it isn't a raea plugin. */
export async function install(input: string): Promise<PluginInfo> {
  const source = sourceOf(input)
  root()
  let name: string
  let dir: string
  if (source.kind === "folder") {
    dir = path.resolve(source.spec)
    if (!existsSync(dir) || !statSync(dir).isDirectory()) throw new Error(`no folder at ${dir}`)
    const m = manifestAt(dir)
    if (!m.manifest) throw new Error(m.problems?.join("; "))
    name = m.manifest.name
    // linked into node_modules, so a composition imports it by name as it would an installed one
    const link = linkPath(name)
    mkdirSync(path.dirname(link), { recursive: true })
    if (existsSync(link) || isLink(link)) rmSync(link, { recursive: true, force: true })
    symlinkSync(dir, link, process.platform === "win32" ? "junction" : "dir")
  } else {
    const before = deps()
    await npm(["install", "--save", "--ignore-scripts", "--no-audit", "--no-fund", "--prefix", pluginsDir(), source.spec])
    const after = deps()
    name = source.kind === "npm" ? npmName(source.spec) : (Object.keys(after).find((k) => before[k] !== after[k]) ?? "")
    if (!name || !after[name]) throw new Error(`npm installed ${source.spec}, but raea can't tell which package it is`)
    dir = linkPath(name)
    const m = manifestAt(dir)
    if (!m.manifest) {
      await npm(["uninstall", "--save", "--prefix", pluginsDir(), name]).catch(() => {})
      throw new Error(m.problems?.join("; "))
    }
  }
  const all = readList().filter((p) => p.name !== name)
  const entry: Installed = { name, source, dir, approved: false, enabled: false, installedAt: new Date().toISOString() }
  writeList([...all, entry])
  return { ...entry, ...manifestAt(dir) }
}

const isLink = (p: string) => {
  try {
    return lstatSync(p).isSymbolicLink()
  } catch {
    return false
  }
}

function update(name: string, f: (p: Installed) => Installed): PluginInfo {
  const all = readList()
  const i = all.findIndex((p) => p.name === name)
  if (i < 0) throw new Error(`no plugin ${name} is installed`)
  all[i] = f(all[i])
  writeList(all)
  return { ...all[i], ...manifestAt(all[i].dir) }
}

/** The person read what it adds and asks for, and said yes: it's on. */
export function approve(name: string): PluginInfo {
  const m = manifestAt(readList().find((p) => p.name === name)?.dir ?? "")
  if (m.problems?.length) throw new Error(`${name} can't run: ${m.problems.join("; ")}`)
  return update(name, (p) => ({ ...p, approved: true, enabled: true }))
}

export function setEnabled(name: string, enabled: boolean): PluginInfo {
  return update(name, (p) => {
    if (enabled && !p.approved) throw new Error(`${name} isn't approved yet`)
    return { ...p, enabled }
  })
}

export async function remove(name: string): Promise<void> {
  const p = readList().find((x) => x.name === name)
  if (!p) throw new Error(`no plugin ${name} is installed`)
  if (p.source.kind === "folder") {
    const link = linkPath(name)
    if (isLink(link)) rmSync(link, { force: true })
  } else await npm(["uninstall", "--save", "--prefix", pluginsDir(), name])
  writeList(readList().filter((x) => x.name !== name))
}

/** An approved, enabled plugin's contribution: its entry's absolute path, and what the frame needs to run it. */
export function contribution(name: string, id: string): { src: string; dir: string; permissions: string[]; network: string[]; title: string } {
  const p = list().find((x) => x.name === name)
  if (!p) throw new Error(`no plugin ${name} is installed`)
  if (!p.approved || !p.enabled) throw new Error(`${name} is turned off`)
  const c = p.manifest?.contributes.find((x) => x.id === id)
  if (!p.manifest || !c) throw new Error(`${name} has no ${id}`)
  const src = path.resolve(p.dir, c.entry)
  if (!src.startsWith(path.resolve(p.dir) + path.sep)) throw new Error(`${c.entry} is outside ${name}`)
  return { src, dir: path.resolve(p.dir), permissions: p.manifest.permissions, network: p.manifest.network, title: c.title }
}

/** The host's /host/packages (the Plugins page's Installed section; /host/plugins is the keyed services' accounts). */
export async function ask(b: Record<string, unknown>): Promise<unknown> {
  const name = String(b.name ?? "")
  switch (b.op) {
    case "list":
      return { plugins: list(), dir: pluginsDir() }
    case "install":
      return install(String(b.input ?? ""))
    case "approve":
      return approve(name)
    case "enable":
      return setEnabled(name, b.enabled !== false)
    case "remove":
      return (await remove(name), { removed: name })
    default:
      throw new Error(`no packages op ${String(b.op)}: list, install, approve, enable or remove`)
  }
}
