import { mkdtempSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it, vi } from "vitest"
import { Bridge } from "./bridge.ts"
import { cmdArg, launch, launchFor, removeDir, start, stop, which } from "./command.ts"
import { installedApp } from "../installed.ts"
import { gitOnPath, WIN_GIT } from "../tools.ts"
import { installer, OFFICIAL } from "./official.ts"
import { installed, unpacker } from "./registry.ts"

// Starting agents on Windows (0.1.7: on a Windows 10 PC no agent connected, OpenCode, ChatGPT and Claude alike). These
// run on any computer: a Windows PC is stood in by its paths, its PATH and PATHEXT, and the files that exist on it. The
// same cases ran on a Windows 11 PC as real processes (host/acp/win-check.ts).

const PC = { PATH: "C:\\Windows\\system32;C:\\Program Files\\nodejs;C:\\Users\\Pat\\AppData\\Roaming\\npm", PATHEXT: ".COM;.EXE;.BAT;.CMD;.VBS;.JS", ComSpec: "C:\\Windows\\system32\\cmd.exe", SystemRoot: "C:\\Windows" }
const on = (...files: string[]) => (f: string) => files.some((g) => g.toLowerCase() === f.toLowerCase())

describe("which: a command found as cmd finds it", () => {
  it("tries PATHEXT's extensions in PATH's order: npm's npx.cmd, a global install's .cmd, an .exe before a .cmd", () => {
    expect(which("npx", { env: PC, exists: on("C:\\Program Files\\nodejs\\npx.cmd") })).toBe("C:\\Program Files\\nodejs\\npx.cmd")
    expect(which("claude", { env: PC, exists: on("C:\\Users\\Pat\\AppData\\Roaming\\npm\\claude.cmd") })).toBe("C:\\Users\\Pat\\AppData\\Roaming\\npm\\claude.cmd")
    expect(which("tool", { env: PC, exists: on("C:\\Program Files\\nodejs\\tool.cmd", "C:\\Program Files\\nodejs\\tool.exe") })).toBe("C:\\Program Files\\nodejs\\tool.exe")
  })

  it("takes a name with its extension as it is, reads Path in any case, and finds nothing that isn't there", () => {
    expect(which("opencode.exe", { env: { Path: "C:\\bin", PATHEXT: ".EXE" }, exists: on("C:\\bin\\opencode.exe") })).toBe("C:\\bin\\opencode.exe")
    expect(which("opencode", { env: PC, exists: () => false })).toBeUndefined()
  })
})

describe("launch: an agent's command on this computer", () => {
  it("leaves a Mac's and Linux's as they are", () => {
    expect(launch("npx", ["-y", "pkg@1"], { platform: "darwin" })).toEqual({ command: "npx", args: ["-y", "pkg@1"] })
    expect(launch("npx", ["-y", "pkg@1"], { platform: "linux" })).toEqual({ command: "npx", args: ["-y", "pkg@1"] })
  })

  it("runs npx on Windows as node and npm's npx-cli.js, no shell: the app's own node\\ first", () => {
    const app = "C:\\Users\\Pat\\AppData\\Local\\raea\\node"
    const l = launch("npx", ["-y", "@agentclientprotocol/codex-acp@2.7.0"], { platform: "win32", env: PC, node: `${app}\\node.exe`, exists: on(`${app}\\node.exe`, `${app}\\node_modules\\npm\\bin\\npx-cli.js`) })
    expect(l).toEqual({ command: `${app}\\node.exe`, args: [`${app}\\node_modules\\npm\\bin\\npx-cli.js`, "-y", "@agentclientprotocol/codex-acp@2.7.0"] })
  })

  it("else the npx on PATH's npx-cli.js, with the node beside it", () => {
    const nodejs = "C:\\Program Files\\nodejs"
    const l = launch("npx", ["-y", "p"], { platform: "win32", env: PC, node: "D:\\elsewhere\\node.exe", exists: on(`${nodejs}\\npx.cmd`, `${nodejs}\\node.exe`, `${nodejs}\\node_modules\\npm\\bin\\npx-cli.js`) })
    expect(l).toEqual({ command: `${nodejs}\\node.exe`, args: [`${nodejs}\\node_modules\\npm\\bin\\npx-cli.js`, "-y", "p"] })
  })

  it("runs npm on Windows as node and npm's npm-cli.js, no shell, its arguments as given: a home with a space in it stays one --prefix", () => {
    const app = "C:\\Users\\Pat Doe\\AppData\\Local\\raea\\node"
    const args = ["install", "--save", "--prefix", "C:\\Users\\Pat Doe\\.raea\\plugins", "git+https://example.com/a.git#x&y"]
    expect(launch("npm", args, { platform: "win32", env: PC, node: `${app}\\node.exe`, exists: on(`${app}\\node.exe`, `${app}\\node_modules\\npm\\bin\\npm-cli.js`) })).toEqual({ command: `${app}\\node.exe`, args: [`${app}\\node_modules\\npm\\bin\\npm-cli.js`, ...args] })
    expect(launch("npm", args, { platform: "darwin" })).toEqual({ command: "npm", args })
  })

  it("gives another program's spawn (an MCP server the agent starts) npx as node and npx-cli.js, a bare name's .exe, and a .cmd as it was", () => {
    const app = "C:\\Users\\Pat\\AppData\\Local\\raea\\node"
    const win = { platform: "win32" as const, env: PC, node: `${app}\\node.exe`, exists: on(`${app}\\node.exe`, `${app}\\node_modules\\npm\\bin\\npx-cli.js`, "C:\\Users\\Pat\\AppData\\Roaming\\npm\\uvx.exe", "C:\\Users\\Pat\\AppData\\Roaming\\npm\\tool.cmd") }
    expect(launchFor("npx", ["-y", "mcp-remote", "https://x.example/mcp?a=1&b=2"], win)).toEqual({ command: `${app}\\node.exe`, args: [`${app}\\node_modules\\npm\\bin\\npx-cli.js`, "-y", "mcp-remote", "https://x.example/mcp?a=1&b=2"] })
    expect(launchFor("uvx", ["--from", "git+https://github.com/o/r", "srv"], win)).toEqual({ command: "C:\\Users\\Pat\\AppData\\Roaming\\npm\\uvx.exe", args: ["--from", "git+https://github.com/o/r", "srv"] })
    expect(launchFor("tool", ["a b"], win)).toEqual({ command: "tool", args: ["a b"] })
    expect(launchFor("npx", ["-y", "p"], { platform: "darwin" })).toEqual({ command: "npx", args: ["-y", "p"] })
  })

  it("finds a bare name's .exe, and runs a .cmd through cmd.exe /d /s /c with its line quoted", () => {
    expect(launch("opencode", ["acp"], { platform: "win32", env: PC, exists: on("C:\\Windows\\system32\\opencode.exe") })).toEqual({ command: "C:\\Windows\\system32\\opencode.exe", args: ["acp"] })
    const cursor = "C:\\Users\\Pat\\.cache\\raea\\acp\\cursor\\2026.11.13\\dist-package\\cursor-agent.cmd"
    const l = launch(cursor, ["acp"], { platform: "win32", env: PC, exists: on(cursor) })
    expect(l.command).toBe("C:\\Windows\\system32\\cmd.exe")
    expect(l.verbatim).toBe(true)
    expect(l.args).toEqual(["/d", "/s", "/c", `"${cursor} ^"acp^""`])
  })

  it("quotes an argument for cmd: spaces, quotes, &, %, and backslashes before a quote", () => {
    expect(cmdArg("acp")).toBe('^"acp^"')
    expect(cmdArg("a b")).toBe('^"a^ b^"')
    expect(cmdArg('say "hi" & go')).toBe('^"say^ \\^"hi\\^"^ ^&^ go^"')
    expect(cmdArg("100%")).toBe('^"100^%^"')
    expect(cmdArg("C:\\dir\\")).toBe('^"C:\\dir\\\\^"')
    // an npm shim's %* is read by cmd again: escaped twice
    expect(cmdArg("a&b", true)).toBe('^^^"a^^^&b^^^"')
  })
})

describe("finding an installed agent on Windows", () => {
  const home = "C:\\Users\\Pat"
  it("finds OpenCode's opencode.exe on PATH, and Claude Code's claude.exe where its installer puts it", () => {
    expect(installed("opencode", "./opencode.exe", home, PC.PATH, { platform: "win32", env: PC, exists: on("C:\\Program Files\\nodejs\\opencode.exe") })).toBe("C:\\Program Files\\nodejs\\opencode.exe")
    expect(installed("claude-acp", "claude.exe", home, PC.PATH, { platform: "win32", env: PC, exists: on(`${home}\\.local\\bin\\claude.exe`) })).toBe(`${home}\\.local\\bin\\claude.exe`)
  })

  it("finds a bare name with its extension (claude is claude.cmd from npm), and Kimi Code's kimi.exe in its folder", () => {
    expect(installed("claude-acp", "claude", home, PC.PATH, { platform: "win32", env: PC, exists: on("C:\\Users\\Pat\\AppData\\Roaming\\npm\\claude.cmd") })).toBe("C:\\Users\\Pat\\AppData\\Roaming\\npm\\claude.cmd")
    expect(installed("kimi", "kimi.exe", home, "", { platform: "win32", env: PC, exists: on(`${home}\\.kimi-code\\bin\\kimi.exe`) })).toBe(`${home}\\.kimi-code\\bin\\kimi.exe`)
  })
})

describe("unpacking an agent's archive", () => {
  it("uses Windows' own tar.exe for a .zip (there's no unzip), and PowerShell where it's missing", () => {
    expect(unpacker("C:\\c\\opencode-windows-x64.zip", "C:\\c", { platform: "win32", env: PC, exists: on("C:\\Windows\\System32\\tar.exe") })).toEqual({ command: "C:\\Windows\\System32\\tar.exe", args: ["-xf", "C:\\c\\opencode-windows-x64.zip", "-C", "C:\\c"] })
    const ps = unpacker("C:\\Pat's\\a.zip", "C:\\Pat's", { platform: "win32", env: PC, exists: () => false })
    expect(ps.command).toBe("powershell.exe")
    expect(ps.args.at(-1)).toBe("Expand-Archive -LiteralPath 'C:\\Pat''s\\a.zip' -DestinationPath 'C:\\Pat''s' -Force")
  })

  it("keeps unzip and tar on a Mac and Linux", () => {
    expect(unpacker("/c/a.zip", "/c", { platform: "darwin" })).toEqual({ command: "unzip", args: ["-o", "/c/a.zip", "-d", "/c"] })
    expect(unpacker("/c/a.tar.gz", "/c", { platform: "linux" })).toEqual({ command: "tar", args: ["-xf", "/c/a.tar.gz", "-C", "/c"] })
  })
})

describe("Claude Code and Kimi Code installed on Windows", () => {
  it("runs the makers' PowerShell installer, irm | iex, in the person's home, and expects their .exe", () => {
    const i = installer(OFFICIAL["claude-acp"], "C:\\Users\\Pat", "C:\\Temp\\raea-install-1", "win32", { SystemRoot: "C:\\Windows" })
    expect(i.command).toBe("C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe")
    expect(i.args.at(-1)).toBe("$ProgressPreference = 'SilentlyContinue'; irm https://claude.ai/install.ps1 | iex")
    expect(i.env).toMatchObject({ USERPROFILE: "C:\\Users\\Pat", TEMP: "C:\\Temp\\raea-install-1" })
    expect(OFFICIAL["claude-acp"].bin("C:\\Users\\Pat", true)).toBe("C:\\Users\\Pat\\.local\\bin\\claude.exe")
    expect(OFFICIAL.kimi.bin("C:\\Users\\Pat", true)).toBe("C:\\Users\\Pat\\.kimi-code\\bin\\kimi.exe")
    expect(installer(OFFICIAL.kimi, "C:\\Users\\Pat", "C:\\T", "win32", {}).args.at(-1)).toContain("irm https://code.kimi.com/kimi-code/install.ps1 | iex")
  })

  it("keeps curl | bash on a Mac", () => {
    const i = installer(OFFICIAL["claude-acp"], "/Users/pat", "/tmp/x", "darwin", { PATH: "/usr/bin" })
    expect(i).toMatchObject({ command: "/bin/bash", args: ["-c", "set -o pipefail; curl -fsSL https://claude.ai/install.sh | bash"] })
  })
})

describe("an agent whose command can't start", () => {
  it("fails its session with why, at once, where it used to wait with nothing said", async () => {
    const t0 = Date.now()
    const cwd = mkdtempSync(path.join(os.tmpdir(), "raea-nostart-"))
    const err = await Bridge.open({ spawn: { command: "raea-no-such-agent", args: ["acp"] }, cwd, tools: async () => "" }).then(() => undefined, (e: Error) => e)
    expect(err?.message).toMatch(/raea couldn't start raea-no-such-agent: .*ENOENT/)
    expect(Date.now() - t0).toBeLessThan(5000)
  })
})

describe("start", () => {
  it("runs a command here as spawn did", () => {
    const c = start(process.execPath, ["-e", "process.exit(3)"], { stdio: "ignore" })
    return new Promise<void>((done) => c.on("exit", (code) => (expect(code).toBe(3), done())))
  })
})

describe("stopping an agent and removing its folder", () => {
  it("stop() resolves once the process has exited, so its folder can go (Windows refuses a folder a process is in)", async () => {
    const c = start(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" })
    await new Promise((ok) => c.once("spawn", ok))
    await stop(c)
    expect(c.exitCode !== null || c.signalCode !== null).toBe(true)
  })

  it("stop() of a command that never started, and removeDir() of a folder that isn't there, do nothing and don't throw", async () => {
    const c = start("raea-no-such-agent", [], { stdio: "ignore" })
    c.on("error", () => {})
    await stop(c)
    expect(() => removeDir(path.join(os.tmpdir(), "raea-not-here-" + Date.now()))).not.toThrow()
  })
})

describe("git on a Windows PC without it", () => {
  it("is fetched only as the pinned build: a download whose sha256 differs is refused, and asked again next time", async () => {
    const cache = mkdtempSync(path.join(os.tmpdir(), "raea-tools-"))
    let asked = 0
    const go = (async () => (asked++, new Response(new Uint8Array([1, 2, 3])))) as unknown as typeof fetch
    await expect(gitOnPath({ platform: "win32", fetch: go, cache, PATH: () => "" })).rejects.toThrow(/sha256 is .*, not f1e17876/)
    await expect(gitOnPath({ platform: "win32", fetch: go, cache, PATH: () => "" })).rejects.toThrow(/sha256/)
    expect(asked).toBe(2)
    expect(WIN_GIT.url).toContain("windows-x64.tar.gz")
  })

  it("asks nothing on a Mac or Linux", async () => {
    await expect(gitOnPath({ platform: "darwin", fetch: (() => Promise.reject(new Error("fetched"))) as unknown as typeof fetch })).resolves.toBeUndefined()
  })
})

describe("the installed app, on any system", () => {
  it("is the app wherever its launcher set RAEA_APP_VERSION, the Mac's bundle or not", () => {
    vi.stubEnv("RAEA_APP_BUNDLE", "")
    vi.stubEnv("RAEA_APP_VERSION", "")
    expect(installedApp()).toBe(false)
    vi.stubEnv("RAEA_APP_VERSION", "0.1.8")
    expect(installedApp()).toBe(true)
    vi.unstubAllEnvs()
  })
})
