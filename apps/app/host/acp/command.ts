import { spawn, type ChildProcess, type SpawnOptions } from "node:child_process"
import { existsSync, rmSync } from "node:fs"
import path from "node:path"

// Starting an agent's command on any computer. On a Mac or Linux it's spawned as it is. On Windows three things differ,
// and each one stopped every agent in 0.1.7 (a Windows 10 PC: OpenCode, ChatGPT and Claude all failed to connect):
//   - a bare name is found as cmd finds it, on PATH with each PATHEXT extension: `opencode` is opencode.exe, a
//     global npm install's `claude` is claude.cmd. spawn() tries only .com and .exe, so `npx` was ENOENT;
//   - npx is npx.cmd, and Node won't start a .cmd or .bat without a shell (EINVAL since 18.20.2, CVE-2024-27980). So
//     npx runs as node with npm's own npx-cli.js (the app's node\ has npm in it), with no shell between;
//   - any other .cmd (Cursor's agent is one) runs through cmd.exe /d /s /c, its line quoted as cross-spawn quotes it
//     (github.com/moxystudio/node-cross-spawn, MIT: lib/util/escape.js), so a space, quote or & in an argument stays
//     the argument's.
// A process started here is stopped with stop(): on Windows the whole tree (taskkill /T), since killing cmd.exe or
// npx's node leaves the agent it started running.

export interface Launch {
  command: string
  args: string[]
  /** the args are one line for cmd.exe, already quoted (spawn's windowsVerbatimArguments) */
  verbatim?: boolean
}

type Env = Record<string, string | undefined>
type Is = { platform?: NodeJS.Platform; env?: Env; exists?: (file: string) => boolean; node?: string }

/** `env[name]` as Windows reads it, whatever the key's case (a copy of process.env loses its case-blindness: Path). */
function envOf(env: Env, name: string): string | undefined {
  if (env[name] !== undefined) return env[name]
  const key = Object.keys(env).find((k) => k.toUpperCase() === name.toUpperCase())
  return key ? env[key] : undefined
}

/** Where cmd would find `name` on Windows: PATH's folders in order, the name as given when it ends in one of PATHEXT's
 *  extensions, else with each in turn. A name with a folder in it is that file's, extensions tried the same way. */
export function which(name: string, o: Is = {}): string | undefined {
  const env = o.env ?? process.env
  const exists = o.exists ?? existsSync
  const P = path.win32
  const exts = (envOf(env, "PATHEXT") ?? ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean)
  const has = exts.some((e) => name.toUpperCase().endsWith(e.toUpperCase()))
  const names = has ? [name] : exts.map((e) => name + e.toLowerCase())
  const dirs = /[\\/]/.test(name) ? [""] : (envOf(env, "PATH") ?? "").split(";").filter(Boolean)
  for (const d of dirs) for (const n of names) {
    const f = d ? P.join(d.replace(/^"(.*)"$/, "$1"), n) : n
    if (exists(f)) return f
  }
  return undefined
}

// cmd's special characters, escaped with ^ outside quotes (cross-spawn's metaCharsRegExp)
const META = /([()\][%!^"`<>&|;, *?])/g

/** One argument for cmd.exe's line: quoted for the program's own parsing (backslashes before a quote doubled, the quote
 *  escaped), then cmd's characters escaped; twice for an npm shim (node_modules\.bin\x.cmd), whose %* cmd reads again. */
export function cmdArg(arg: string, twice = false): string {
  let a = arg.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\*)$/, "$1$1")
  a = `"${a}"`.replace(META, "^$1")
  return twice ? a.replace(META, "^$1") : a
}

/** How to start `command` with `args` on this computer (`o` stands in for another, in tests). */
export function launch(command: string, args: string[], o: Is = {}): Launch {
  if ((o.platform ?? process.platform) !== "win32") return { command, args }
  const env = o.env ?? process.env
  const exists = o.exists ?? existsSync
  const P = path.win32
  const npm = /^(npx|npm)(\.cmd)?$/i.exec(command)?.[1].toLowerCase()
  if (npm) {
    // npm's npx (or npm) script, run by the node beside it: the app's own node\ first (this host's), then the one on PATH's
    const node = o.node ?? process.execPath
    const onPath = which(`${npm}.cmd`, { env, exists })
    for (const dir of [P.dirname(node), ...(onPath ? [P.dirname(onPath)] : [])]) {
      const cli = P.join(dir, "node_modules", "npm", "bin", `${npm}-cli.js`)
      if (!exists(cli)) continue
      const own = P.join(dir, "node.exe")
      return { command: exists(own) ? own : node, args: [cli, ...args] }
    }
  }
  const file = which(command, { env, exists }) ?? command
  if (/\.(cmd|bat)$/i.test(file)) {
    const shim = /node_modules[\\/]\.bin[\\/][^\\/]+\.cmd$/i.test(file)
    const line = [P.normalize(file).replace(META, "^$1"), ...args.map((a) => cmdArg(a, shim))].join(" ")
    return { command: envOf(env, "ComSpec") ?? "cmd.exe", args: ["/d", "/s", "/c", `"${line}"`], verbatim: true }
  }
  return { command: file, args }
}

/** A command another program starts, such as an MCP server in session/new, which the agent spawns: npx as node and
 *  npm's npx-cli.js and a bare name with its PATHEXT extension, as launch() finds them (an agent's own spawn may find
 *  neither on Windows: Claude Code's docs say an npx MCP server needs `cmd /c` there). A .cmd stays as it was given:
 *  launch()'s cmd.exe line is quoted for windowsVerbatimArguments, which the agent's spawn doesn't use. */
export function launchFor(command: string, args: string[], o: Is = {}): { command: string; args: string[] } {
  const l = launch(command, args, o)
  return l.verbatim ? { command, args } : { command: l.command, args: l.args }
}

/** spawn(), for a command as an agent's launch spec names it: found and quoted for this computer (launch), and on
 *  Windows with no console window of its own (the app has none to share). */
export function start(command: string, args: string[], opts: SpawnOptions = {}): ChildProcess {
  const l = launch(command, args, { env: (opts.env as Env | undefined) ?? process.env })
  return spawn(l.command, l.args, { ...opts, windowsHide: true, ...(l.verbatim ? { windowsVerbatimArguments: true } : {}) })
}

/** Stops a process start() started, and on Windows everything it started (taskkill /T /F): cmd.exe's agent, npx's
 *  package. Elsewhere a SIGTERM, as child.kill() always sent. Resolves once it has exited (at most `ms`): on Windows a
 *  folder a process is still in can't be removed, so whoever removes the agent's folder waits for this first. */
export function stop(child: ChildProcess, o: { platform?: NodeJS.Platform; ms?: number } = {}): Promise<void> {
  const ended = () => child.exitCode !== null || child.signalCode !== null
  // a process that never started (ENOENT) has no pid and nothing to wait for
  if (ended() || child.pid === undefined) return Promise.resolve()
  const gone = new Promise<void>((ok) => {
    const t = setTimeout(ok, o.ms ?? 5000)
    t.unref?.()
    child.once("exit", () => (clearTimeout(t), ok()))
  })
  if ((o.platform ?? process.platform) === "win32") {
    const t = spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true })
    // no taskkill (it's in System32 on every Windows since XP): the process itself, at least
    t.on("error", () => child.kill())
  } else child.kill()
  return gone
}

/** Removes a folder an agent or installer worked in, never throwing: a cleanup must not turn an answer into a failure.
 *  On Windows a file a process just let go of can stay locked a moment (EBUSY, EPERM), so it's tried again for a
 *  second or two. 0.1.7's probe removed the folder while the agent was still in it, and a Windows PC's OpenCode, which
 *  had answered, read as "EPERM, Permission denied". */
export function removeDir(dir: string) {
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
  } catch {
    // left for the system's temp cleanup
  }
}
