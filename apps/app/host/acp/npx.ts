import { createHash } from "node:crypto"
import { lstatSync, readdirSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { start, stop } from "./command.ts"

// An npx agent's package installed before the agent starts, as a step of its own. npx fetches a package the first time
// it runs it, and that download counted against the agent's answer timeout (probe.ts, 60 s): on a Windows PC ChatGPT's
// codex-acp is 697 MB and took 2 min 20 s, so a first connect said "no answer in 60 s", and Start again killed the
// download and began it afresh, every time. It's installed by npx itself (`npx -y --package=PKG --call "exit 0"`, into
// the folder in npx's cache that `npx -y PKG` then runs from), with how much has come shown as it comes, and it fails
// only when nothing more has come for STALL.

const STALL = 3 * 60_000
const done = new Set<string>()
const running = new Map<string, Promise<void>>()

type Env = Record<string, string | undefined>

/** npm's cache folder, as npm finds it: npm_config_cache (any case), else %LOCALAPPDATA%\npm-cache on Windows, ~/.npm elsewhere. */
export function npmCache(env: Env = process.env, platform: NodeJS.Platform = process.platform, home = os.homedir()): string {
  const set = Object.entries(env).find(([k]) => k.toLowerCase() === "npm_config_cache")?.[1]
  if (set) return set
  if (platform !== "win32") return path.join(home, ".npm")
  const local = Object.entries(env).find(([k]) => k.toUpperCase() === "LOCALAPPDATA")?.[1] ?? path.win32.join(home, "AppData", "Local")
  return path.win32.join(local, "npm-cache")
}

/** The folder in npx's cache `npx PKG` installs into: npm's libnpmexec names it by the first 16 hex digits of the sha512
 *  of its packages' specs, sorted, one a line (one package here). */
export const npxDir = (cache: string, pkg: string) => path.join(cache, "_npx", createHash("sha512").update(pkg).digest("hex").slice(0, 16))

/** bytes in the files under `dir` (links not followed; a folder that isn't there is 0) */
function bytesIn(dir: string): number {
  let n = 0
  let names: string[]
  try {
    names = readdirSync(dir)
  } catch {
    return 0
  }
  for (const name of names) {
    const f = path.join(dir, name)
    try {
      const s = lstatSync(f)
      n += s.isDirectory() ? bytesIn(f) : s.isFile() ? s.size : 0
    } catch {
      // gone while it was read (npm moves a download into its cache)
    }
  }
  return n
}

/** `pkg` in npx's cache, installed now if it isn't there: once a host (a second ask while it installs waits on the same
 *  install). `env` is the agent's own (Claude's adapter installs without its optional dependencies: npm_config_omit).
 *  `progress` hears the bytes come in: npm's download, then the package unpacked. */
export function npxInstall(pkg: string, o: { env?: Env; progress?: (got: number) => void; stall?: number } = {}): Promise<void> {
  const env: Env = { ...process.env, ...o.env, npm_config_update_notifier: "false" }
  const key = `${pkg}\n${env.npm_config_omit ?? ""}\n${npmCache(env)}`
  if (done.has(key)) return Promise.resolve()
  let p = running.get(key)
  if (!p) {
    p = install(pkg, env, o.progress, o.stall ?? STALL)
      .then(() => void done.add(key))
      .finally(() => running.delete(key))
    running.set(key, p)
  }
  return p
}

function install(pkg: string, env: Env, progress: ((got: number) => void) | undefined, stall: number): Promise<void> {
  const cache = npmCache(env)
  // what grows as it installs: npm's downloads land in _cacache/tmp, then the package unpacks into its npx folder
  const watched = [npxDir(cache, pkg), path.join(cache, "_cacache", "tmp")]
  const size = () => watched.reduce((n, d) => n + bytesIn(d), 0)
  const before = size()
  let last = before
  let moved = Date.now()
  let got = 0
  const said: string[] = []
  return new Promise<void>((ok, fail) => {
    const child = start("npx", ["-y", `--package=${pkg}`, "--call", "exit 0"], { env, stdio: ["ignore", "pipe", "pipe"] })
    let over = false
    const finish = (e?: Error) => {
      if (over) return
      over = true
      clearInterval(tick)
      if (e) fail(e)
      else ok()
    }
    const keep = (b: Buffer) => {
      moved = Date.now()
      for (const line of b.toString().split(/\r?\n/)) if (line.trim() && !/^npm notice/.test(line)) said.push(line.trim())
      said.splice(0, Math.max(0, said.length - 20))
    }
    child.stdout!.on("data", keep)
    child.stderr!.on("data", keep)
    const tick = setInterval(() => {
      const now = size()
      if (now !== last) (last = now), (moved = Date.now())
      if (now - before > got) progress?.((got = now - before))
      if (Date.now() - moved > stall) {
        void stop(child)
        finish(new Error(`its download stopped: nothing more came in ${Math.round(stall / 60_000)} minutes. Check this computer is online and start again`))
      }
    }, 1000)
    tick.unref?.()
    child.on("error", (e) => finish(new Error(`raea couldn't start npx to install ${pkg}: ${e.message}`)))
    child.on("close", (code) => {
      if (code === 0) return finish()
      const last = said.filter((l) => !/^npm (error|ERR!) (A complete log|Log files)/.test(l)).at(-1)
      // npm's own code for what went wrong (EPERM, E404, SELF_SIGNED_CERT_IN_CHAIN...), which its last line often
      // leaves out: said with the failure, so its class is known (telemetry.ts errorClass) and not "other"
      const why = said.map((l) => /^npm (?:error|ERR!) code (\S+)/.exec(l)?.[1]).find(Boolean)
      finish(new Error(`npm couldn't install ${pkg} (${code ?? "stopped"}${why ? `, ${why}` : ""})${last ? `: ${last.slice(0, 240)}` : ""}`))
    })
  })
}
