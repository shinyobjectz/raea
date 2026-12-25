// The computer a local workspace's agents work on: raea cloud's own agent server
// (sdk/cloud/server/main.ts, what runs on an agent server in the cloud) run on this Mac as a child of the host, with its
// workspace folder under the local cloud's. Its agents are the Mac's own (host/acp/registry.ts spawnFor: Claude Code's
// adapter running the person's own `claude`, Codex, Kimi...), each registered as the agent server's image registers one
// (<agents>/<id>/spawn.json, sdk/cloud/server agents.ts installed()): a command run directly, no shell, so it runs on
// Windows too. Which one a project runs on is the Account's answer (run.ts). raea cloud's Bot reaches the agent server as it
// reaches an agent server (RAEA_CLOUD_URL, RAEA_CLOUD_TOKEN). It listens on 127.0.0.1 only (loopback.mjs), behind a token made
// each start.

import { spawn, type ChildProcess } from "node:child_process"
import { randomBytes } from "node:crypto"
import { existsSync, readdirSync } from "node:fs"
import { winBash } from "../tools.ts"
import { mkdir, writeFile } from "node:fs/promises"
import { createServer } from "node:net"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { launch } from "../acp/command.ts"
import { osWords } from "../../src/lib/machine.ts"

export interface Box {
  url: string
  token: string
  work: string
  /** where its agents are registered (registerAgent) */
  agents: string
  /** the ids of the agents it can run */
  registered(): string[]
  stop(): void
}

const freePort = () =>
  new Promise<number>((ok, no) => {
    const s = createServer()
    s.once("error", no)
    s.listen(0, "127.0.0.1", () => {
      const p = (s.address() as { port: number }).port
      s.close(() => ok(p))
    })
  })

/** an agent's command as the agent server's own spawn() can start it, with no shell: on Windows npx is node and npm's npx-cli.js,
 *  and a bare name its .exe (acp/command.ts). One that only cmd.exe runs (Cursor's .cmd) is refused, in words. */
export function boxSpawn(s: { command: string; args: string[] }, o: Parameters<typeof launch>[2] = {}): { command: string; args: string[] } {
  const l = launch(s.command, s.args, o)
  if (l.verbatim) throw new Error(`${path.win32.basename(s.command)} can't run projects on Windows yet: pick another AI in Settings`)
  return { command: l.command, args: l.args }
}

/** what node is started with for it: loopback.mjs first (it listens on 127.0.0.1 only), by its URL, since a
 *  Windows path (C:\...) isn't one --import takes */
export const boxArgs = (loopback: string, server: string) => ["--import", pathToFileURL(loopback).href, server]

/** an agent the agent server can run, as its image registers one (agents.ts Spawn): read by the agent server on every run */
export async function registerAgent(agents: string, id: string, spawn: { command: string; args: string[]; env?: Record<string, string> }, version = "") {
  if (!/^[\w.-]{1,80}$/.test(id)) throw new Error(`not an agent id: ${id}`)
  await mkdir(path.join(agents, id), { recursive: true })
  await writeFile(path.join(agents, id, "spawn.json"), JSON.stringify({ id, version, ...boxSpawn(spawn), env: spawn.env ?? {} }, null, 2))
}

/** the agent server started, answering /healthz, its agents those registered in `agents` (default <work>/../agents) */
export async function startBox(o: { work: string; server: string; agents?: string; log?: (line: string) => void }): Promise<Box> {
  await mkdir(o.work, { recursive: true })
  const agents = o.agents ?? path.join(path.dirname(o.work), "agents")
  await mkdir(agents, { recursive: true })
  const token = randomBytes(24).toString("hex")
  const port = await freePort()
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !k.startsWith("RAEA_CLOUD_") && k !== "RAEA_AGENT_CMD" && k !== "RAEA_AGENT") env[k] = v
  // RAEA_BOX_PARENT: this host, which the agent server outlives by no more than a few seconds (loopback.mjs)
  Object.assign(env, { RAEA_CLOUD_TOKEN: token, PORT: String(port), RAEA_CLOUD_WORK: o.work, RAEA_CLOUD_AGENTS: agents, RAEA_BOX_PARENT: String(process.pid) })
  // Windows has no /bin/sh: the agent server's shell is the bash beside Git (tools.ts winBash)
  const winSh = await winBash()
  if (winSh) env.RAEA_CLOUD_BASH = winSh
  const child: ChildProcess = spawn(process.execPath, boxArgs(path.join(import.meta.dirname, "loopback.mjs"), o.server), { env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true })
  const say = (b: Buffer) => b.toString().split("\n").filter(Boolean).forEach((l) => o.log?.(l))
  child.stdout?.on("data", say)
  child.stderr?.on("data", say)
  const url = `http://127.0.0.1:${port}`
  // up when it answers its health check; an agent server that exits first never was
  const up = await new Promise<boolean>((ok) => {
    let done = false
    child.once("exit", () => !done && ((done = true), ok(false)))
    // an agent server that neither answers nor exits after 300 tries is stopped and counted as never up
    let tries = 0
    const probe = () =>
      fetch(`${url}/healthz`)
        .then((r) => r.ok && !done && ((done = true), ok(true)))
        .catch(() => {
          if (done) return
          if (++tries > 300) return void ((done = true), child.kill(), ok(false))
          setTimeout(probe, 100)
        })
    probe()
  })
  if (!up) throw new Error(osWords(`raea cloud's agent server didn't start on this Mac (${path.basename(o.server)})`))
  const registered = () => (existsSync(agents) ? readdirSync(agents).filter((id) => existsSync(path.join(agents, id, "spawn.json"))) : [])
  return { url, token, work: o.work, agents, registered, stop: () => void child.kill() }
}
