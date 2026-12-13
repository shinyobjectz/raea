import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, statSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { tool } from "../tools.ts"
import { which } from "./command.ts"
import { bundledAgent } from "./bundled.ts"
import { npmCache, npxDir, npxInstall } from "./npx.ts"
import { installOfficial } from "./official.ts"

// The ACP registry (github.com/agentclientprotocol/registry): how to start each agent it lists. The feed launches an
// agent from its registry entry, so any agent listed there can be connected, not only the ones named here. A binary
// already installed on this machine (on PATH, or in the agent's own ~/.<id>-code or ~/.<id> bin folder) is used as
// it is, so the agent runs on the person's own login; otherwise its archive is fetched once and checked by sha256.

export const REGISTRY_URL = "https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json"
const CACHE = path.join(os.homedir(), ".cache/raea/acp")

interface Binary {
  archive: string
  cmd: string
  args?: string[]
  env?: Record<string, string>
  sha256?: string
}
interface Distribution {
  binary?: Record<string, Binary>
  npx?: { package: string; args?: string[]; env?: Record<string, string> }
  uvx?: { package: string; args?: string[]; env?: Record<string, string> }
}
export interface RegistryAgent {
  id: string
  name: string
  version: string
  description?: string
  distribution: Distribution
}

/** A process to start: the agent's launch spec, resolved. */
export interface Spawn {
  command: string
  args: string[]
  env?: Record<string, string>
}

/** An AI whose registry entry its maker has replaced, by the entry it runs now. Google stopped serving Gemini CLI to
 *  personal Google accounts (free, Google AI Pro and Ultra) on 2026-06-18: its "Login with Google" answers "This client
 *  is no longer supported for Gemini Code Assist for individuals ... migrate to the Antigravity suite". Google's own ACP
 *  server for Antigravity is the registry's antigravity-acp, which signs in with a personal or Enterprise Google account,
 *  a Gemini API key or Agent Platform. The app still calls Google's AI "gemini", as onboarding picks, raea.io's answers
 *  and saved agents do, so all of those run Antigravity with nothing to move. */
export const SUCCESSORS: Record<string, string> = { gemini: "antigravity-acp" }

/** The registry entry an AI runs: its successor's, when its maker replaced it. */
export const entryFor = (agents: RegistryAgent[], id: string) => agents.find((x) => x.id === (SUCCESSORS[id] ?? id))

/** The registry's agents, read from a copy at most a day old (fetched again after that, or when there is none). */
export async function registry(url = REGISTRY_URL): Promise<RegistryAgent[]> {
  const file = path.join(CACHE, "registry.json")
  const fresh = existsSync(file) && Date.now() - JSON.parse(readFileSync(file, "utf8")).fetched < 86_400_000
  if (!fresh) {
    const res = await fetch(url)
    if (!res.ok) {
      if (existsSync(file)) return JSON.parse(readFileSync(file, "utf8")).agents
      throw new Error(`ACP registry: ${res.status} from ${url}`)
    }
    mkdirSync(CACHE, { recursive: true })
    writeFileSync(file, JSON.stringify({ fetched: Date.now(), agents: ((await res.json()) as { agents: RegistryAgent[] }).agents }))
  }
  return JSON.parse(readFileSync(file, "utf8")).agents
}

const platform = () => `${process.platform === "win32" ? "windows" : process.platform}-${process.arch === "arm64" ? "aarch64" : "x86_64"}`

/** Where an installed copy of `cmd` would be: PATH first, then the agent's own install folders. On Windows a name is
 *  found as cmd finds it, with PATHEXT's extensions (`claude` is claude.exe or claude.cmd), in Windows' install folders. */
export function installed(id: string, cmd: string, home = os.homedir(), PATH = process.env.PATH ?? "", o: { platform?: NodeJS.Platform; env?: Record<string, string | undefined>; exists?: (f: string) => boolean } = {}): string | undefined {
  const exists = o.exists ?? existsSync
  if ((o.platform ?? process.platform) === "win32") {
    const P = path.win32
    const env = o.env ?? process.env
    const name = P.basename(cmd)
    const bare = name.replace(/\.(exe|cmd|bat|com)$/i, "")
    // where Windows installers put a CLI: Claude Code's and uv's (.local\bin), npm's global folder, bun's, scoop's
    const appdata = env.APPDATA ?? P.join(home, "AppData", "Roaming")
    const usual = [P.join(home, ".local", "bin"), P.join(appdata, "npm"), P.join(home, ".bun", "bin"), P.join(home, "scoop", "shims")]
    const dirs = [...PATH.split(";").filter(Boolean), P.join(home, `.${id}-code`, "bin"), P.join(home, `.${id}`, "bin"), P.join(home, `.${bare}`, "bin"), ...usual]
    return which(name, { env: { PATH: dirs.join(";"), PATHEXT: env.PATHEXT }, exists })
  }
  const name = path.basename(cmd)
  // an app opened from the Finder gets a bare PATH (/usr/bin:/bin…): the places installers put a CLI are looked at too
  const usual = [path.join(home, ".local/bin"), "/opt/homebrew/bin", "/usr/local/bin", path.join(home, `.${name}/local`), path.join(home, ".npm-global/bin"), path.join(home, ".bun/bin"), path.join(home, ".volta/bin")]
  const dirs = [...PATH.split(path.delimiter).filter(Boolean), path.join(home, `.${id}-code/bin`), path.join(home, `.${id}/bin`), ...usual]
  return dirs.map((d) => path.join(d, name)).find((f) => exists(f))
}

/** How to start a registry agent on this machine. npx and uvx entries run through those; a binary entry runs an
 *  installed copy, or the registry's archive for this platform once fetched. */
/** How an agent is started on this device: its command, arguments and environment. */
export async function spawnFor(a: RegistryAgent, o: SpawnOptions = {}): Promise<Spawn> {
  const s = await spawnOf(a, o)
  return a.id === "codex-acp" ? codexOnWindows(s, { home: o.home }) : s
}

type SpawnOptions = { home?: string; PATH?: string; fetchArchive?: typeof fetchArchive; install?: typeof installOfficial; npx?: typeof npxInstall; bundled?: typeof bundledAgent; npxHas?: (pkg: string, env?: Record<string, string | undefined>) => boolean; node?: string; uvx?: () => Promise<string>; progress?: (got: number, total?: number) => void }

/** Codex's Windows sandbox, picked for an agent raea starts (#244, 11-26). Codex picks the elevated sandbox when it isn't
 *  told otherwise, and its one-time setup waits on a UAC prompt that nobody answers inside a chat: on the Windows PC it
 *  waited until stopped (consent.exe left open), and from an elevated session it failed every command at once
 *  ("CreateProcessWithLogonW failed: 267"), so a reporter's every shell call was "The tool call failed", even raea guide.
 *  The unelevated sandbox needs no setup: there, from the desktop session, a command ran and wrote in its workspace.
 *  A person's own choice stands: their Codex config's `[windows]` sandbox, or a CODEX_CONFIG of their own. */
export function codexOnWindows(s: Spawn, o: { platform?: NodeJS.Platform; home?: string; env?: Record<string, string | undefined>; read?: (f: string) => string } = {}): Spawn {
  const env = o.env ?? process.env
  if ((o.platform ?? process.platform) !== "win32" || env.CODEX_CONFIG || s.env?.CODEX_CONFIG) return s
  const codexHome = env.CODEX_HOME || path.join(o.home ?? os.homedir(), ".codex")
  let config = ""
  try {
    config = (o.read ?? ((f) => readFileSync(f, "utf8")))(path.join(codexHome, "config.toml"))
  } catch {}
  // `[windows]` then a `sandbox =` line before the next table, or a dotted `windows.sandbox =`
  const own = /^\s*windows\.sandbox\s*=/m.test(config) || /^\s*\[windows\][^[]*^\s*sandbox\s*=/m.test(config)
  return own ? s : { ...s, env: { ...s.env, CODEX_CONFIG: JSON.stringify({ windows: { sandbox: "unelevated" } }) } }
}

async function spawnOf(a: RegistryAgent, o: SpawnOptions = {}): Promise<Spawn> {
  const d = a.distribution
  // Kimi before the per-platform lookup: the registry lists Kimi CLI 1.x for Apple silicon only, while Kimi Code 2.x
  // (installed by its makers' script, official.ts) is built for Intel Macs too, and only its login can sign in at kimi.ai
  if (a.id === "kimi") {
    const b = d.binary?.[platform()] ?? Object.values(d.binary ?? {})[0]
    // none here: Kimi Code installed by its makers' script (official.ts), where kimiBinary finds it next time
    return { command: kimiBinary(o.home, o.PATH) ?? (await (o.install ?? installOfficial)("kimi", { home: o.home, progress: o.progress })), args: b?.args ?? ["acp"], env: b?.env }
  }
  // Claude's adapter goes through npx at the registry's version even when the registry also lists a binary (it has
  // since 11-09): a file of the binary's name found on this device is whatever was installed once, not the person's
  // own tool (their `claude` is, and the npx one runs it). An adapter from March on a Mac answered "There's an issue
  // with the selected model" for a model the installed claude runs.
  if (d.binary && !(a.id === "claude-acp" && d.npx)) {
    const b = d.binary[platform()]
    if (b) {
      const local = installed(a.id, b.cmd, o.home, o.PATH)
      if (local) return { command: local, args: b.args ?? [], env: b.env }
      return { command: await (o.fetchArchive ?? fetchArchive)(a, b, o.progress), args: b.args ?? [], env: b.env }
    }
  }
  if (d.npx) {
    // Claude's adapter runs the Claude already on this device, signed in as it is, instead of fetching its own copy
    // (546 MB with it, 115 MB without: npm leaves the SDK's native CLI, an optional dependency, out)
    // (none on this computer: Claude Code installed by Anthropic's own script first, official.ts. Without it the adapter has
    // no claude to run, and a clean Mac's Claude never connected: 0.1.5)
    // (on Windows its claude.exe: npm's claude.cmd can't be spawned as the adapter's executable without a shell)
    const claude = a.id === "claude-acp" ? (installed(a.id, process.platform === "win32" ? "claude.exe" : "claude", o.home, o.PATH) ?? (await (o.install ?? installOfficial)("claude-acp", { home: o.home, progress: o.progress }))) : undefined
    const env = claude ? { ...d.npx.env, CLAUDE_CODE_EXECUTABLE: claude, npm_config_omit: "optional" } : d.npx.env
    // the adapter the app carries (bundled.ts): started by the app's own Node, with no download and no npm. It runs
    // when it is the registry's version, and also when the registry has moved on and that version isn't on this
    // computer yet: the newer one is fetched behind it for the next start, and a download that fails (a proxy, a
    // certificate, a locked file) never costs anyone their turn
    const own = (o.bundled ?? bundledAgent)(a.id)
    if (own) {
      const here = { command: o.node ?? process.execPath, args: [own.entry, ...(d.npx.args ?? [])], env }
      if (own.package === d.npx.package) return here
      if (!(o.npxHas ?? npxHas)(d.npx.package, env)) {
        void (o.npx ?? npxInstall)(d.npx.package, { env }).catch(() => {})
        return here
      }
    }
    // its package fetched now, before the agent starts and is timed: a first codex-acp on a Windows PC was 2 min 20 s
    // of download inside a 60 s answer timeout (npx.ts)
    await (o.npx ?? npxInstall)(d.npx.package, { env, progress: o.progress && ((got) => o.progress!(got)) })
    return { command: "npx", args: ["-y", d.npx.package, ...(d.npx.args ?? [])], env }
  }
  if (d.uvx) return { command: await (o.uvx ?? uvx)(), args: [d.uvx.package, ...(d.uvx.args ?? [])], env: d.uvx.env }
  throw new Error(`${a.name} has no distribution for ${platform()}`)
}

/** The Kimi this computer has that raea runs: Kimi Code 2.x where its installer puts it (KIMI_CODE_HOME/bin, ~/.kimi-code/bin)
 *  first, then a kimi installed elsewhere unless it's the old Python Kimi CLI 1.x (`uv tool install kimi-cli`: its login
 *  has no --region and always signs in at kimi.com, so a kimi.ai account can't). None: Kimi Code is fetched. */
export function kimiBinary(home = os.homedir(), PATH = process.env.PATH ?? ""): string | undefined {
  const exe = process.platform === "win32" ? "kimi.exe" : "kimi"
  const own = [...(process.env.KIMI_CODE_HOME ? [path.join(process.env.KIMI_CODE_HOME, "bin", exe)] : []), path.join(home, ".kimi-code/bin", exe)].find((f) => existsSync(f))
  if (own) return own
  const other = installed("kimi", exe, home, PATH)
  return other && !oldKimiCli(other) ? other : undefined
}

/** Whether a kimi is the old Kimi CLI: a Python script (its console entry point), where Kimi Code is one binary. On
 *  Windows pip's entry point is a small kimi.exe launcher (about 45 KB) naming the kimi_cli module, as Kimi's own
 *  install.ps1 finds it; Kimi Code's kimi.exe is tens of MB. */
export function oldKimiCli(file: string): boolean {
  try {
    if (/\.exe$/i.test(file) && statSync(file).size < 1 << 20) return readFileSync(file).includes("kimi_cli")
    const fd = openSync(file, "r")
    const head = Buffer.alloc(256)
    const n = readSync(fd, head, 0, 256, 0)
    closeSync(fd)
    const line = head.subarray(0, n).toString("latin1").split("\n")[0]
    return line.startsWith("#!") && /python/i.test(line)
  } catch {
    return false
  }
}

/** uvx: on PATH, else beside the uv tools/ensure.sh finds or installs (raea.app on a clean Mac has neither) */
async function uvx(): Promise<string> {
  const on = installed("uv", "uvx")
  if (on) return on
  const uv = await tool("uv")
  return uv === "uv" ? "uvx" : path.join(path.dirname(uv), "uvx")
}

/** Whether npx's cache already holds `pkg` (the folder `npx -y PKG` runs from, npx.ts). */
export function npxHas(pkg: string, env: Record<string, string | undefined> = process.env): boolean {
  return existsSync(path.join(npxDir(npmCache({ ...process.env, ...env }), pkg), "node_modules"))
}

/** Fetches a binary agent's archive into the cache (once per version), checks its sha256 and unpacks it. */
export async function fetchArchive(a: RegistryAgent, b: Binary, progress?: (got: number, total?: number) => void): Promise<string> {
  const dir = path.join(CACHE, a.id, a.version)
  const exe = path.join(dir, b.cmd)
  if (existsSync(exe)) return exe
  const res = await fetch(b.archive)
  if (!res.ok || !res.body) throw new Error(`${a.name}: ${res.status} fetching ${b.archive}`)
  // read as it comes, so Your AI can say "Getting Kimi… 12 of 31 MB" (raea docs/onboarding.feature OB2)
  const total = Number(res.headers.get("content-length")) || undefined
  const parts: Uint8Array[] = []
  let got = 0
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    parts.push(chunk)
    got += chunk.length
    progress?.(got, total)
  }
  const bytes = Buffer.concat(parts)
  const sum = createHash("sha256").update(bytes).digest("hex")
  if (b.sha256 && sum !== b.sha256) throw new Error(`${a.name}: archive sha256 ${sum}, the registry says ${b.sha256}`)
  mkdirSync(dir, { recursive: true })
  const file = path.join(dir, path.basename(new URL(b.archive).pathname))
  writeFileSync(file, bytes)
  const u = unpacker(file, dir)
  execFileSync(u.command, u.args, { windowsHide: true })
  if (!existsSync(exe)) throw new Error(`${a.name}: ${b.cmd} isn't in ${b.archive}`)
  return exe
}

/** The command that unpacks an agent's archive into `dir`. Windows has no unzip: its own bsdtar (System32\tar.exe, in
 *  every Windows since 10 1803) reads a .zip as well as a .tar.gz, and PowerShell's Expand-Archive takes a .zip where
 *  it's missing. OpenCode's Windows build is a .zip, so it never connected on Windows (0.1.7: spawnSync unzip ENOENT). */
export function unpacker(file: string, dir: string, o: { platform?: NodeJS.Platform; env?: Record<string, string | undefined>; exists?: (f: string) => boolean } = {}): { command: string; args: string[] } {
  if ((o.platform ?? process.platform) === "win32") {
    const env = o.env ?? process.env
    const tar = path.win32.join(env.SystemRoot ?? env.SYSTEMROOT ?? "C:\\Windows", "System32", "tar.exe")
    if ((o.exists ?? existsSync)(tar) || !file.endsWith(".zip")) return { command: tar, args: ["-xf", file, "-C", dir] }
    const q = (s: string) => `'${s.replace(/'/g, "''")}'`
    return { command: "powershell.exe", args: ["-NoProfile", "-NonInteractive", "-Command", `Expand-Archive -LiteralPath ${q(file)} -DestinationPath ${q(dir)} -Force`] }
  }
  return file.endsWith(".zip") ? { command: "unzip", args: ["-o", file, "-d", dir] } : { command: "tar", args: ["-xf", file, "-C", dir] }
}
