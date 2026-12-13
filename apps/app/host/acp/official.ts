import { execFileSync, spawn } from "node:child_process"
import { removeDir, stop } from "./command.ts"
import { existsSync, lstatSync, mkdtempSync, readdirSync } from "node:fs"
import os from "node:os"
import path from "node:path"

// An agent raea doesn't find on this computer is installed the way its makers say to (Shane 11-15: "all agents should be
// installed officially headlessly if possible"): their own install script, `curl -fsSL <script> | bash` as their docs
// give it, run by the host with no terminal (both scripts below ask nothing when stdin isn't one). On Windows it's
// their PowerShell one, `irm <script> | iex` as their docs give it (until 0.1.7 Windows was refused here, so neither
// Claude nor Kimi could connect on a PC that didn't have them already). It lands where the
// makers put it, so the person's terminal finds the same agent, signed in the same way. A clean Mac had no `claude`,
// so Claude never connected (0.1.5): its adapter needs the installed Claude Code to run.
//
// How far it has got is read off the disk: the script's download grows in the TMPDIR raea gives it, or in the
// folders the makers' script downloads into, against the size the makers' manifest says, when it says one.

export interface Official {
  /** the makers' install script */
  script: string
  /** their Windows installer, a PowerShell script */
  ps1?: string
  /** where it puts the agent's command, under the person's home (`win`: on Windows, where it's an .exe) */
  bin: (home: string, win: boolean) => string
  /** folders its download grows in besides its TMPDIR (Claude's script downloads into ~/.claude/downloads) */
  downloads?: (home: string) => string[]
  /** whether its script makes its download folder with a bare `mktemp -d`: macOS's ignores TMPDIR and makes it in the
   *  person's own temp folder (/var/folders/…/T), so the new tmp.* folders there are watched too */
  bareMktemp?: boolean
  /** the download's size from the makers' manifest, for a bar with an end */
  size?: (go: typeof fetch) => Promise<number | undefined>
}

const CLAUDE_RELEASES = "https://downloads.claude.ai/claude-code-releases"
const KIMI_BASE = "https://code.kimi.com/kimi-code"
/** this computer's name in Claude Code's manifest (install.sh's $platform), and in Kimi's (its _detect_target) */
const claudePlatform = () => `${process.platform === "darwin" ? "darwin" : process.platform === "win32" ? "win32" : "linux"}-${process.arch === "arm64" ? "arm64" : "x64"}`

export const OFFICIAL: Record<string, Official> = {
  "claude-acp": {
    script: "https://claude.ai/install.sh",
    ps1: "https://claude.ai/install.ps1",
    bin: (home, win) => (win ? path.win32.join(home, ".local", "bin", "claude.exe") : path.join(home, ".local/bin/claude")),
    downloads: (home) => [path.join(home, ".claude/downloads")],
    size: async (go) => {
      const version = (await (await go(`${CLAUDE_RELEASES}/latest`)).text()).trim()
      if (!/^[\w.-]+$/.test(version)) return undefined
      const manifest = (await (await go(`${CLAUDE_RELEASES}/${version}/manifest.json`)).json()) as { platforms?: Record<string, { size?: number }> }
      const size = manifest.platforms?.[claudePlatform()]?.size
      return typeof size === "number" && size > 0 ? size : undefined
    },
  },
  kimi: {
    script: "https://code.kimi.com/kimi-code/install.sh",
    ps1: "https://code.kimi.com/kimi-code/install.ps1",
    bin: (home, win) => (win ? path.win32.join(home, ".kimi-code", "bin", "kimi.exe") : path.join(home, ".kimi-code/bin/kimi")),
    // its script fetches into `mktemp -d`, then installs into its folder (a clean home's bar sat at 0 MB while 174 MB
    // came in)
    bareMktemp: true,
    downloads: (home) => [path.join(home, ".kimi-code")],
    // the tarball the script takes, sized as the script sizes it (a HEAD's content-length): 55 MB for 2.5.3
    size: async (go) => {
      const version = (await (await go(`${KIMI_BASE}/latest`)).text()).trim()
      if (!/^[\w.-]+$/.test(version)) return undefined
      const r = await go(`${KIMI_BASE}/binaries/${version}/kimi-code-${claudePlatform()}.tar.gz`, { method: "HEAD" })
      const size = Number(r.headers.get("content-length"))
      return r.ok && size > 0 ? size : undefined
    },
  },
}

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
      // gone while it was read (the script moves its download into place)
    }
  }
  return n
}

/** The person's own temp folder, where macOS's `mktemp -d` makes one whatever TMPDIR says. */
function userTemp(): string {
  if (process.platform !== "darwin") return os.tmpdir()
  try {
    return execFileSync("getconf", ["DARWIN_USER_TEMP_DIR"], { encoding: "utf8" }).trim() || os.tmpdir()
  } catch {
    return os.tmpdir()
  }
}

/** The tmp.* folders made in `dir` since `had` was read. */
const freshTemps = (dir: string, had: Set<string>) => {
  try {
    return readdirSync(dir).filter((n) => n.startsWith("tmp.") && !had.has(n)).map((n) => path.join(dir, n))
  } catch {
    return []
  }
}

const running = new Map<string, Promise<string>>()

/** The agent installed by its makers' script, or the one there already: its command's path. One install at a time
 *  per agent (a second chat asking while it runs waits on the same one). */
export function installOfficial(id: string, o: { home?: string; progress?: (got: number, total?: number) => void; fetch?: typeof fetch; stall?: number } = {}): Promise<string> {
  const a = OFFICIAL[id]
  if (!a) return Promise.reject(new Error(`${id} has no installer raea runs`))
  const home = o.home ?? os.homedir()
  const win = process.platform === "win32"
  const bin = a.bin(home, win)
  if (existsSync(bin)) return Promise.resolve(bin)
  if (win && !a.ps1) return Promise.reject(new Error(`install ${id} from its makers' site: they have no Windows installer raea can run`))
  let p = running.get(id)
  if (!p) {
    p = run(a, home, bin, o).finally(() => running.delete(id))
    running.set(id, p)
  }
  return p
}

/** The makers' script, as their docs say to run it: piped from curl to bash, or on Windows from PowerShell's irm to iex
 *  (progress bars off: Windows PowerShell 5.1 downloads many times slower drawing one). Exported for its test. */
export function installer(a: Official, home: string, tmp: string, platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env): { command: string; args: string[]; env: NodeJS.ProcessEnv } {
  // the URL is one of ours above, never the person's: it goes into the line as it is
  if (platform === "win32" && a.ps1) {
    const ps = path.win32.join(env.SystemRoot ?? env.SYSTEMROOT ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe")
    return {
      command: ps,
      args: ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", `$ProgressPreference = 'SilentlyContinue'; irm ${a.ps1} | iex`],
      env: { ...env, USERPROFILE: home, HOME: home, TEMP: tmp, TMP: tmp },
    }
  }
  return { command: "/bin/bash", args: ["-c", `set -o pipefail; curl -fsSL ${a.script} | bash`], env: { ...env, HOME: home, TMPDIR: tmp, PATH: [env.PATH, "/usr/bin", "/bin", "/usr/sbin", "/sbin"].filter(Boolean).join(path.delimiter) } }
}

/** An installer stopped when nothing more has come, and it's said nothing, for this long. Not a time for the whole
 *  install: Claude Code's 380 MB took 5 min on a Windows PC, and over a slower line would take longer than any fixed
 *  limit (10 min was, until 0.1.8) while still coming. */
const STALL = 3 * 60_000

async function run(a: Official, home: string, bin: string, o: { progress?: (got: number, total?: number) => void; fetch?: typeof fetch; stall?: number }): Promise<string> {
  const total = await (a.size?.(o.fetch ?? fetch) ?? Promise.resolve(undefined)).catch(() => undefined)
  const tmp = mkdtempSync(path.join(os.tmpdir(), "raea-install-"))
  const watched = [tmp, ...(a.downloads?.(home) ?? [])]
  const before = watched.reduce((n, d) => n + bytesIn(d), 0)
  // a bare mktemp's folder: the tmp.* folders in the person's temp folder that weren't there before
  const temp = a.bareMktemp ? userTemp() : undefined
  const had = new Set(temp ? freshTemps(temp, new Set()).map((f) => path.basename(f)) : [])
  const fresh = () => (temp ? freshTemps(temp, had).reduce((n, d) => n + bytesIn(d), 0) : 0)
  let got = 0
  // the last time anything came or it said anything, for the stall
  let moved = Date.now()
  let seen = before
  o.progress?.(0, total)
  const tick = setInterval(() => {
    const raw = watched.reduce((n, d) => n + bytesIn(d), 0) + fresh()
    if (raw !== seen) (seen = raw), (moved = Date.now())
    // the most it has had: the script deletes its download once it's in place
    const now = Math.max(got, raw - before)
    if (now !== got) o.progress?.((got = total ? Math.min(now, total) : now), total)
  }, 400)
  const said: string[] = []
  try {
    const code = await new Promise<number>((ok, fail) => {
      const i = installer(a, home, tmp)
      const child = spawn(i.command, i.args, { env: i.env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true })
      const keep = (b: Buffer) => {
        moved = Date.now()
        for (const line of b.toString().split(/\r?\n|\r/)) if (line.trim()) said.push(line.trim())
        said.splice(0, Math.max(0, said.length - 20))
      }
      child.stdout.on("data", keep)
      child.stderr.on("data", keep)
      const stall = o.stall ?? STALL
      const timer = setInterval(() => {
        if (Date.now() - moved < stall) return
        clearInterval(timer)
        void stop(child)
        fail(new Error(`its installer stopped: nothing more came in ${Math.round(stall / 60_000)} minutes. Check this computer is online and start again`))
      }, 1000)
      child.on("error", (e) => (clearInterval(timer), fail(e)))
      child.on("close", (c) => (clearInterval(timer), ok(c ?? 1)))
    })
    if (code !== 0 || !existsSync(bin)) {
      // ANSI colours out of what it said
      const last = said.map((l) => l.replace(/\x1b\[[0-9;]*m/g, "")).filter(Boolean).at(-1)
      throw new Error(`its installer ${code !== 0 ? `stopped (${code})` : `put nothing at ${bin}`}${last ? `: ${last.slice(0, 200)}` : ""}`)
    }
    o.progress?.(total ?? got, total)
    return bin
  } finally {
    clearInterval(tick)
    removeDir(tmp)
  }
}
