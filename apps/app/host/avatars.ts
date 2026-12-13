// The avatar collection files this computer has (docs/avatars.md, src/avatars): the person's own in ~/.raea/avatars, the
// workspace's in its avatars/ folder (it travels with the workspace's repo, so a team shares them), and those each
// approved, enabled plugin ships (raea.app.avatars in its package.json). The host only finds and reads them; the page
// checks each against the format and its type (src/avatars/format.ts) and says what's wrong with any.
// POST /host/avatars:
//   {op: "ls", workspace}  -> {files: AvatarFile[]}  every file, its JSON or why it couldn't be read
//   {op: "folder"}         -> {dir}                  this computer's folder, made if it isn't there
//   {op: "open"}           -> {dir, opened}          ... shown in Finder (not under RAEA_NO_OPEN=1)
import { execFile } from "node:child_process"
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"
import { openCmd } from "./os-open.ts"
import { list as plugins } from "./packages.ts"
import { root, slug } from "./workspace.ts"

export type AvatarSource = { kind: "mac"; file: string } | { kind: "workspace"; file: string } | { kind: "plugin"; plugin: string; file: string }
export interface AvatarFile {
  source: AvatarSource
  json?: unknown
  error?: string
}

/** This computer's own collections. */
export const macFolder = () => process.env.RAEA_AVATARS ?? path.join(homedir(), ".raea", "avatars")

const MAX_BYTES = 1 << 20
const MAX_FILES = 64

/** One file read: its JSON, or why not, in words. */
export function readFile(file: string, source: AvatarSource): AvatarFile {
  try {
    const size = statSync(file).size
    if (size > MAX_BYTES) return { source, error: `${path.basename(file)} is ${Math.round(size / 1024)} KB; a collection is 1 MB at most` }
    return { source, json: JSON.parse(readFileSync(file, "utf8")) }
  } catch (e) {
    const m = (e as Error).message
    return { source, error: e instanceof SyntaxError ? `${path.basename(file)} isn't JSON: ${m}` : `${path.basename(file)} couldn't be read: ${m}` }
  }
}

/** The .json files in a folder (not its subfolders), by name; none when there's no folder. */
export function readFolder(dir: string, source: (file: string) => AvatarSource): AvatarFile[] {
  let names: string[] = []
  try {
    names = readdirSync(dir).filter((n) => n.endsWith(".json") && !n.startsWith(".")).sort()
  } catch {
    return []
  }
  return names.slice(0, MAX_FILES).map((n) => readFile(path.join(dir, n), source(path.join(dir, n))))
}

/** A plugin's files, each inside its package (the manifest check refuses one outside). */
export function pluginFiles(p: { name: string; dir: string; avatars: string[] }): AvatarFile[] {
  return p.avatars.map((rel) => {
    const file = path.resolve(p.dir, rel)
    const source: AvatarSource = { kind: "plugin", plugin: p.name, file }
    if (!file.startsWith(path.resolve(p.dir) + path.sep)) return { source, error: `${rel} isn't inside ${p.name}` }
    return readFile(file, source)
  })
}

export async function ls(workspace: string): Promise<AvatarFile[]> {
  const mine = readFolder(macFolder(), (file) => ({ kind: "mac", file }))
  // the workspace's folder as it is: reading doesn't make the workspace (workspace.ts workspaceDir would)
  const ws = slug(workspace ?? "") ? readFolder(path.join(await root(), slug(workspace), "avatars"), (file) => ({ kind: "workspace", file })) : []
  const theirs = plugins()
    .filter((p) => p.approved && p.enabled && p.manifest?.avatars?.length)
    .flatMap((p) => pluginFiles({ name: p.name, dir: p.dir, avatars: p.manifest!.avatars! }))
  return [...mine, ...ws, ...theirs]
}

const run = (bin: string, args: string[]) => new Promise<void>((ok, no) => execFile(bin, args, (err) => (err ? no(err) : ok())))

export async function avatars(b: { op?: string; workspace?: string }): Promise<unknown> {
  if (b.op === "ls") return { files: await ls(String(b.workspace ?? "")) }
  if (b.op === "folder" || b.op === "open") {
    const dir = macFolder()
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
    if (b.op === "folder") return { dir }
    if (process.env.RAEA_NO_OPEN === "1") return { dir, opened: false }
    const c = openCmd(dir)
    await run(c.bin, c.args).catch((e: Error) => {
      if (!c.anyExit) throw e
    })
    return { dir, opened: true }
  }
  throw new Error(`no avatars op ${String(b.op)}`)
}
