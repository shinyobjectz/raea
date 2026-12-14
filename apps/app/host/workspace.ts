// The feed's workspaces on disk (raea docs/projects.feature PJ1): each is a raea workspace, a git repo at
// <raea.root>/<name> (`git config --global raea.root`, else ~/Documents/raea: defaultRoot) that raea makes and changes.
import { execFile } from "node:child_process"
import { existsSync, mkdirSync, readFileSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"
import { gitOnPath, lfsOnPath } from "./tools.ts"
import { keptStore, keptWhile, stampOf } from "./kept.ts"

const RAEA = () => process.env.RAEA_BIN ?? "raea"

/** raea in a folder: its output, or its refusal in its own words. */
export async function raea(args: string[], cwd: string): Promise<string> {
  // raea commits with git: a new project's assets/.gitkeep goes through LFS's filter (tools.ts lfsOnPath)
  await lfsOnPath().catch(() => {})
  return new Promise((ok, fail) =>
    // raea says why it refused on stdout (REFUSED  why), anything else on stderr
    execFile(RAEA(), args, { cwd, maxBuffer: 16 << 20 }, (err, out, errOut) => (err ? fail(new Error((/REFUSED/.test(out) ? out : errOut || String(err)).replace(/^[\s\S]*?REFUSED\s+/, "").trim())) : ok(out.trim()))),
  )
}

/** A workspace folder's name on this computer when it was given one: a shared workspace cloned here (clone.ts) is
 *  "<name> (<owner>)" by raea.name in its own .git/config, so it never meets one of the person's. Else null. */
export function localName(ws: string): Promise<string | null> {
  const cfg = path.join(ws, ".git/config")
  let text = ""
  try {
    text = readFileSync(cfg, "utf8")
  } catch {
    return Promise.resolve(null)
  }
  if (!text.includes("[raea]")) return Promise.resolve(null)
  return new Promise((ok) => execFile("git", ["config", "--file", cfg, "--get", "raea.name"], (e, out) => ok(e ? null : out.trim() || null)))
}

/** A name as raea makes it a folder (engine/cli workspace.rs slug). */
export const slug = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")

/** Where a workspace the person names goes with no raea.root set, as raea's own (engine/io/workspace workspace.rs
 *  default_root): ~/Documents/raea, or ~/raea when iCloud keeps the Documents folder (a workspace's git history and
 *  footage don't belong in a synced folder). Nothing is made there until the person or an agent sets a workspace up;
 *  ~/Studio, the root on raea's own Mac before 11-10, is no one else's (Shane 11-14: "no internal no studio"). */
export function defaultRoot(home = homedir()): string {
  if (existsSync(path.join(home, "Library/Mobile Documents/com~apple~CloudDocs/Documents"))) return path.join(home, "raea")
  return path.join(home, "Documents", "raea")
}

export function root(): Promise<string> {
  // git asked once for as long as its global config files stand as they were (kept.ts: every request for a project
  // asked it)
  return keptWhile(roots, "root", () => [process.env.GIT_CONFIG_GLOBAL ?? "", ...[process.env.GIT_CONFIG_GLOBAL ?? path.join(homedir(), ".gitconfig"), path.join(homedir(), ".config/git/config")].map(stampOf)].join(), async () => {
    // on a Windows PC without Git, raea's own first (tools.ts gitOnPath); none at all reads as no root set
    await gitOnPath().catch(() => {})
    return new Promise<string>((ok) =>
      execFile("git", ["config", "--global", "raea.root"], (err, out) => {
        const set = err ? "" : out.trim()
        ok(!set ? defaultRoot() : set.startsWith("~/") ? path.join(homedir(), set.slice(2)) : set)
      }),
    )
  })
}
const roots = keptStore<string>()

const turns = new Map<string, Promise<unknown>>()

/** One raea change at a time in a workspace: each is a commit, and two at once fight over its git config and index. */
export function inTurn<T>(dir: string, f: () => Promise<T>): Promise<T> {
  const next = (turns.get(dir) ?? Promise.resolve()).catch(() => undefined).then(f)
  const settled = next.catch(() => undefined)
  turns.set(dir, settled)
  void settled.then(() => turns.get(dir) === settled && turns.delete(dir))
  return next
}

const making = new Map<string, Promise<void>>()

/** The workspace's folder, made with `raea workspace init` the first time it's asked for (once, however many ask at once). */
export async function workspaceDir(name: string): Promise<string> {
  if (!slug(name ?? "")) throw new Error("which workspace: its name")
  const base = await root()
  const dir = path.join(base, slug(name))
  // an init under way is waited for whatever is on disk: it writes .raea/workspace before its first commit, and a
  // project made in that gap raced the commit for the new repo's HEAD ("cannot lock ref 'HEAD'", 11-16, a first launch)
  let made = making.get(dir)
  if (!made && !existsSync(path.join(dir, ".raea/workspace"))) {
    made = (async () => {
      mkdirSync(base, { recursive: true })
      // a workspace is a git repo: on a Windows PC without Git, raea's own is fetched first, and one it can't fetch is
      // said as what to do, not as raea's "git: program not found"
      await gitOnPath().catch((e: Error) => {
        throw new Error(`raea needs Git to make a workspace and couldn't get it (${e.message}). Check this PC is online and open raea again, or install Git for Windows from git-scm.com.`)
      })
      await raea(["workspace", "init", name], base)
    })().finally(() => making.delete(dir))
    making.set(dir, made)
  }
  if (made) await made
  return dir
}
