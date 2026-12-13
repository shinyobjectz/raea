// What Settings asks of this computer that the page can't do itself in raea's window, which has no clipboard and opens no
// links (its Blitz page has no navigation provider, 11-04): POST /host/desk {op, ...}
//   open {url}          -> {opened}   the browser at an https page on raea's list (GitHub's device page, Stripe, raea),
//                                     on the Mac the host runs on. The page no longer asks it: it opens pages itself
//                                     (settings/ui openPage: raea's window's app.open, or a browser's tab)
//   copy {text}         -> {copied}   onto the clipboard (pbcopy)
//   reveal {path}       -> {opened}   the log file in Finder
//   diag                -> what Settings → Debugging shows and copies: version, host, account, link, update, log
//   layers {on?}        -> {on, known}   Selectable layers: renders made here carry their layers (render-layers.ts)
//   backup {project, to, folder?|remote?} -> {to, when, where}   a project's repo copied out: a Git bundle of every
//                          branch plus its LFS objects into a folder, or pushed with its LFS objects to a remote
// RAEA_NO_OPEN=1 (headless runs, tests) touches nothing of the person's desktop: what would open, be revealed or be
// copied is recorded in `opened` (diag shows the last five) instead, so a test never puts a window on their screen or
// replaces their clipboard.

import { execFile } from "node:child_process"
import { existsSync } from "node:fs"
import { cp, mkdir, stat } from "node:fs/promises"
import { homedir, hostname } from "node:os"
import path from "node:path"
import { API, readAccount } from "./auth.ts"
import { type Cmd, copyCmd, openCmd, revealCmd } from "./os-open.ts"
import { system } from "./telemetry.ts"
import { tool } from "./tools.ts"
import { approveAllSetting } from "./app-prefs.ts"
import { workFolderSetting } from "./local-cloud/home.ts"
import { secretCheck } from "./secret-store.ts"
import { layersSetting } from "./render-layers.ts"
import { osWords } from "../src/lib/machine.ts"
import { installedApp } from "./installed.ts"

/** pages the host opens: sign-in, billing, raea's own (and the connect pages of the raea-api this host uses, e.g. Drive's
 *  picker from a test's local one); anything else is refused */
const OPENS = /^https:\/\/(github\.com\/login\/device|checkout\.stripe\.com\/|billing\.stripe\.com\/|([a-z0-9-]+\.)?raea\.io\/)/
const opens = (url: string) => OPENS.test(url) || url.startsWith(`${API()}/connect/`)

export const LOG = () => process.env.RAEA_LOG ?? path.join(homedir(), "Library/Logs/raea/app.log")

const run = (bin: string, args: string[], opts: { cwd?: string; stdin?: string; anyExit?: boolean } = {}) =>
  new Promise<string>((ok, fail) => {
    const p = execFile(bin, args, { cwd: opts.cwd, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" }, maxBuffer: 64 << 20 }, (e, out, err) =>
      e && !(opts.anyExit && typeof e.code === "number") ? fail(new Error(`${path.basename(bin)} ${args[0] ?? ""}: ${String(err).trim() || e.message}`)) : ok(out))
    if (opts.stdin !== undefined) p.stdin?.end(opts.stdin)
  })
/** a page, a file or the clipboard on the system the host runs on (os-open.ts) */
const runCmd = (c: Cmd, stdin?: string) => run(c.bin, c.args, { stdin, anyExit: c.anyExit })

export interface Backup {
  project: string
  /** the workspace it's in, by name: its repo is the one backed up (the workspace's for an inline project) */
  workspace?: string
  to: "folder" | "git"
  folder?: string
  remote?: string
}

export function desk(o: { dir: (project: string, workspace?: string) => Promise<string>; started: number; port: () => string | undefined; reach: () => Promise<unknown>; update: () => Promise<unknown>; auth: () => Promise<unknown> }) {
  const opened: string[] = []

  async function open(url: string) {
    if (!opens(url)) throw new Error(`not a page raea opens: ${url}`)
    opened.push(url)
    if (process.env.RAEA_NO_OPEN === "1") return { opened: false, url }
    await runCmd(openCmd(url))
    return { opened: true, url }
  }

  async function backup(b: Backup) {
    if (!b.project || !/^[\w-]+$/.test(b.project)) throw new Error("project is needed")
    // "" is a project with no folder on this computer (a sample, or one made on another device); a lookup that fails says why
    const dir = await o.dir(b.project, b.workspace).catch((e: Error) => {
      throw new Error(`Couldn't find this project's folder: ${e.message}`)
    })
    if (!dir || !existsSync(path.join(dir, ".git"))) throw new Error(osWords("This project has no repository on this Mac yet, so there's nothing to back up. Projects made here get one when they're created."))
    const git = await tool("git")
    const when = new Date().toISOString()
    if (b.to === "folder") {
      const folder = (b.folder ?? "").trim().replace(/^~(?=\/|$)/, homedir())
      if (!path.isAbsolute(folder)) throw new Error("The backup folder needs a full path, like /Volumes/Archive/raea.")
      const s = await stat(folder).catch(() => null)
      if (!s?.isDirectory()) throw new Error(osWords(`${folder} isn't a folder on this Mac (is the drive mounted?).`))
      const out = path.join(folder, b.project)
      await mkdir(out, { recursive: true })
      await run(git, ["bundle", "create", path.join(out, `${b.project}.bundle`), "--all"], { cwd: dir })
      // the LFS objects this repo has here; ones only in raea's storage stay there and the bundle's pointers name them
      const lfs = path.join(dir, ".git/lfs/objects")
      if (existsSync(lfs)) await cp(lfs, path.join(out, "lfs/objects"), { recursive: true, force: false, errorOnExist: false })
      return { to: "folder", when, where: out }
    }
    if (b.to === "git") {
      const remote = (b.remote ?? "").trim()
      if (!/^(https:\/\/|ssh:\/\/|git@)[^\s]+$/.test(remote)) throw new Error("The remote needs a Git URL, like git@github.com:you/raea-archive.git.")
      await run(git, ["push", "--mirror", remote], { cwd: dir })
      await run(git, ["lfs", "push", "--all", remote], { cwd: dir }).catch((e: Error) => {
        if (!/no such|not a git command|is not a git command/i.test(e.message)) throw e
      })
      return { to: "git", when, where: remote }
    }
    throw new Error("raea cloud backups aren't available yet.")
  }

  async function diag() {
    const settle = <T,>(p: Promise<T>) => p.then((v) => v, (e: Error) => ({ error: e.message }))
    const account = await readAccount()
    const log = LOG()
    return {
      version: process.env.RAEA_APP_VERSION ?? "development",
      app: installedApp(),
      host: { url: o.port() ?? null, pid: process.pid, up: Math.round((Date.now() - o.started) / 1000), node: process.version },
      // the computer by its system's name ("Windows 10.0.26300"): it was "mac: NAME · darwin VERSION" on every
      // computer, and a Windows 10 PC's report read as a Mac (0.1.7)
      machine: { name: hostname(), system: system() },
      api: API(),
      account: account ? { login: account.user.login, device: account.device } : null,
      auth: await settle(o.auth()),
      reach: await settle(o.reach()),
      update: await settle(o.update()),
      log: { path: log, exists: existsSync(log) },
      opened: opened.slice(-5),
    }
  }

  return {
    async ask(b: { op?: string; url?: string; text?: string; path?: string; on?: boolean } & Partial<Backup>) {
      if (b.op === "open") return open(String(b.url ?? ""))
      if (b.op === "copy") {
        if (typeof b.text !== "string") throw new Error("text is needed")
        if (process.env.RAEA_NO_OPEN === "1") return opened.push(`copy:${b.text.slice(0, 40)}`), { copied: false }
        await runCmd(copyCmd(), b.text)
        return { copied: true }
      }
      if (b.op === "reveal") {
        if (b.path !== LOG()) throw new Error("only the log file is revealed")
        if (!existsSync(b.path)) throw new Error(`${b.path} doesn't exist yet: raea.app writes it.`)
        opened.push(`file://${b.path}`)
        if (process.env.RAEA_NO_OPEN === "1") return { opened: false }
        await runCmd(revealCmd(b.path))
        return { opened: true }
      }
      if (b.op === "backup") return backup(b as Backup)
      // Selectable layers (render-layers.ts): {on?} sets it; the answer says whether this computer's raea can
      if (b.op === "layers") return layersSetting(process.env.RAEA_BIN ?? "raea", typeof b.on === "boolean" ? b.on : undefined)
      // Approve everything (app-prefs.ts): {on?} sets it
      if (b.op === "approve") return approveAllSetting(typeof b.on === "boolean" ? b.on : undefined)
      // the secret store tried end to end, for a check (docs/app-stability.md): a value of its own, under a service of
      // its own, written, read back and removed, as signing in writes the person's. 0.1.8's sign-in failed on Linux
      // and Windows at exactly this step (#216, #222), and no check signed in
      if (b.op === "secret-check") return secretCheck()
      // where this computer's raea cloud keeps its work (local-cloud/home.ts): {set?: folder, forget?: true}
      if (b.op === "work-folder") return workFolderSetting(b as { set?: unknown; forget?: unknown })
      return diag()
    },
  }
}
