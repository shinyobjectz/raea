// raea cloud's server (docs/cloud.feature CL4-CL8): raea and an ACP agent behind one port and one token.
//
//   GET  /healthz                       "ok", no token (platform health checks)
//   GET  /v1/health                     {raea, agent, agents, workspace, device, offload, jobs}: device says whether
//                                       raea renders on a GPU here, and which (gpu.ts)
//   GET  /v1/files?path=P               a file in the workspace, or a folder's entries as JSON
//   PUT  /v1/files?path=P               writes the body to P, making its folders
//   POST /v1/run {args, cwd?}           `raea ARGS` in the workspace: NDJSON {out} and {err} lines, then {exit}
//   POST /v1/shell {command, cwd?, timeout_ms?}
//                                       a bash command line in the workspace, the same NDJSON; past its timeout
//                                       (10 min unless given, 1 h at most) its process group is stopped and the last
//                                       line says {exit, timed_out: true}. For an agent's shell tool (raea cloud)
//   POST /v1/login?agent=ID             an agent's terminal sign-in: {url, code, state, output}; GET says where it is
//   POST /v1/claude-token               a Claude subscription sign-in in a browser: {id, url} (claude-token.ts)
//   POST /v1/claude-token/ID {code}     the code claude.com showed, in: {token}, handed back once and never kept
//   POST /v1/claude-token/check {token} one short Claude Code turn on it: {ok, said}
//   POST /v1/codex-token                a ChatGPT subscription sign-in by device code (Codex): {id, url, code} (codex-token.ts)
//   POST /v1/codex-token/ID             {credential, email?} once signed in, else {pending: true}; handed back once
//   POST /v1/codex-token/check {credential} one short Codex turn on it (or an OpenAI API key): {ok, said}
//   POST /v1/google-token {screen?}     a Google AI subscription sign-in (Antigravity): {id, url, screen} (google-token.ts)
//   POST /v1/google-token/ID {address?} the address Google's sign-in landed on, in (none when it ran in the box's own
//                                       browser): {credential, email?}, handed back once, or {pending: true}
//   WS   /v1/google-token/ID/screen     the box's own browser for that sign-in, over VNC (google-screen.ts)
//   POST /v1/google-token/check {credential} one short Antigravity turn on it (or a Gemini API key): {ok, said, models}
//   WS   /v1/acp?agent=ID               one agent process per socket: a text frame is one ACP message to its stdin,
//                                       each line it prints is one frame back. A caller signing the agent in as one of
//                                       its own clients (raea cloud, per workspace) sends x-raea-agent-env: JSON of the
//                                       model keys below, and x-raea-agent-home: a short name. That socket's agent gets
//                                       only those keys (never the container's) and its own config folder under
//                                       ~/.agent-homes/NAME, so one client's sign-in never runs another's work. Two
//                                       sign-ins are written instead: a Google one (RAEA_GOOGLE_CREDENTIAL), its token
//                                       file into that socket's own GEMINI_HOME, where Antigravity reads it; and a
//                                       ChatGPT one (RAEA_CODEX_CREDENTIAL), into its CODEX_HOME, handed back as
//                                       _raea/codex_credential {credential} each time Codex renews it there.
//                                       x-raea-agent-cwd names the folder the agent starts in (its session's own,
//                                       in the workspace); without it, the work folder.
//   POST /v1/jobs?args=JSON             a render job: a folder in (tar.zst), `raea ARGS` on it, followed with
//   GET  /v1/jobs/ID?from=N             short requests, the files it made read from /out (as often as asked), and
//   GET  /v1/jobs/ID/out                the job dropped once they have arrived (jobs.ts); how a CPU box hands renders
//   DELETE /v1/jobs/ID                  to a GPU worker (offload.ts)
//
// Every route but /healthz needs RAEA_CLOUD_TOKEN: `Authorization: Bearer TOKEN`, or ?token= (a browser's WebSocket
// can't set headers). The agent and raea get the container's environment without the token or the state keys, and
// without the farm's token: they reach the farm through this server (ANY /host/farm/v1/..., farm-door.ts).

import { claudeStopHook, jobsOf, markedEnd, sessionIn, watchEnd, watchTurnEnd } from "./turn-end.ts"
import { execFile, spawn } from "node:child_process"
import { timingSafeEqual } from "node:crypto"
import { existsSync, mkdirSync, readFileSync } from "node:fs"
import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import path from "node:path"
import { homedir } from "node:os"
import { keepAlive } from "./alive.ts"
import { files } from "./files.ts"
import { stopWhenIdle } from "./idle.ts"
import { WebSocketServer } from "ws"
import { installed, spawnFor } from "./agents.ts"
import { guard, keepRoom } from "./memguard.ts"
import { device } from "./gpu.ts"
import * as jobs from "./jobs.ts"
import { checkClaude, finishClaudeSignIn, startClaudeSignIn } from "./claude-token.ts"
import { checkCodex, finishCodexSignIn, renewals, startCodexSignIn } from "./codex-token.ts"
import { checkGoogle, finishGoogleSignIn, screenPort, startGoogleSignIn } from "./google-token.ts"
import { connect as tcp } from "node:net"
import { login, loginState } from "./login.ts"
import { Outside, resolve, WORK } from "./workspace.ts"
import { DOOR, farmDoor, readTold } from "./farm-door.ts"
import { codexGiven, RUN_DEFAULTS, socketDir, socketEnv, withoutKeys } from "./agent-env.ts"
import { agentArgs, GOOGLE_AGENT } from "./antigravity.ts"

const TOKEN = process.env.RAEA_CLOUD_TOKEN ?? ""
if (TOKEN.length < 16) {
  console.error("raea-cloud: set RAEA_CLOUD_TOKEN to a secret of 16 characters or more (openssl rand -hex 32); every request must carry it")
  process.exit(1)
}
const PORT = Number(process.env.PORT ?? 8080)
const RAEA = process.env.RAEA_BIN ?? "raea"

/** the farm as what this server starts reaches it (farm-door.ts): its own build's, and the farm's token stays here */
const door = farmDoor({ url: process.env.RAEA_CLOUD_GPU_URL, token: process.env.RAEA_CLOUD_GPU_TOKEN, build: buildOf()?.commit }, PORT)

/** The environment raea and the agents run with: the container's, less this server's own secrets, and the farm named
 *  by this server's door to it. */
const childEnv = (): NodeJS.ProcessEnv => {
  const env = { ...process.env }
  for (const k of Object.keys(env)) if (k === "RAEA_CLOUD_TOKEN" || k === "RAEA_CLOUD_GPU_TOKEN" || k.startsWith("RAEA_CLOUD_STATE")) delete env[k]
  return { ...env, ...door.env }
}

let version: string | undefined

/** the agent processes running for open sockets now (GET /v1/health running) */
const running = new Set<unknown>()

/** the box's build, as setup.sh wrote it (/opt/raea-cloud/BUILD.json); null on a box made before builds were stamped */
function buildOf(): Record<string, unknown> | null {
  try {
    return JSON.parse(readFileSync(path.join(process.env.RAEA_CLOUD_ROOT ?? "/opt/raea-cloud", "BUILD.json"), "utf8"))
  } catch {
    return null
  }
}

/** raea's version, asked once as the server starts and never on a request: asked synchronously, on a Sprite whose
 *  disk was cold it held every request (health included) for 6 s, and up to its 20 s timeout after the restarts on
 *  12-02, which also left it "unknown" for good. "reading" until it answers */
const raeaVersion = () => version ?? "reading"
const versionKnown = new Promise<void>((resolve) =>
  execFile(RAEA, ["--version"], { encoding: "utf8", timeout: 120_000, env: childEnv() }, (e, out) => {
    version = e ? "unknown" : out.trim()
    resolve()
  }),
)

function authorized(req: IncomingMessage, url: URL): boolean {
  const given = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1] ?? url.searchParams.get("token") ?? ""
  const a = Buffer.from(given)
  const b = Buffer.from(TOKEN)
  return a.length === b.length && timingSafeEqual(a, b)
}

const json = (res: ServerResponse, v: unknown, status = 200) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(v))

async function body(req: IncomingMessage): Promise<Buffer> {
  const parts: Buffer[] = []
  for await (const c of req) parts.push(c as Buffer)
  return Buffer.concat(parts)
}

/** An NDJSON answer's headers sent at once, and an empty line ({}) every KEEPALIVE_MS until it ends: the box sits
 *  behind Cloudflare, which answers 524 when nothing comes back for 100 s, and `raea check --json` over seven
 *  cuts prints nothing until it's done (11-30, client D's stop at Client sign-off was sent back on it). Readers skip a
 *  line with no out, err or exit. */
const KEEPALIVE_MS = 30_000
function streamOpen(res: ServerResponse) {
  res.writeHead(200, { "content-type": "application/x-ndjson" })
  res.flushHeaders()
  const beat = setInterval(() => res.write("{}\n"), KEEPALIVE_MS)
  const stop = () => clearInterval(beat)
  res.on("finish", stop)
  res.on("close", stop)
}

async function run(req: IncomingMessage, res: ServerResponse) {
  const { args, cwd } = JSON.parse((await body(req)).toString() || "{}") as { args?: unknown; cwd?: string }
  if (!Array.isArray(args) || !args.every((a) => typeof a === "string")) return json(res, { error: "args must be an array of strings: raea's own arguments" }, 400)
  const dir = resolve(cwd ?? ".")
  mkdirSync(dir, { recursive: true })
  streamOpen(res)
  const child = spawn(RAEA, args, { cwd: dir, env: childEnv(), stdio: ["ignore", "pipe", "pipe"] })
  const line = (v: unknown) => res.write(JSON.stringify(v) + "\n")
  child.stdout.setEncoding("utf8").on("data", (out: string) => line({ out }))
  child.stderr.setEncoding("utf8").on("data", (err: string) => line({ err }))
  child.on("error", (e) => (line({ err: String(e) }), res.end(JSON.stringify({ exit: 127 }) + "\n")))
  child.on("close", (code, signal) => res.end(JSON.stringify({ exit: code ?? 128, signal: signal ?? undefined }) + "\n"))
  // the caller went away: the run stops with it
  res.on("close", () => child.exitCode === null && child.kill("SIGTERM"))
}

const SHELL_DEFAULT_MS = 600_000
/** an ACP agent silent both ways this long is ended (the /v1/acp socket below) */
const IDLE_AGENT_MS = Number(process.env.RAEA_CLOUD_IDLE_AGENT_MS ?? 45 * 60_000)
const SHELL_MAX_MS = 3_600_000

async function shell(req: IncomingMessage, res: ServerResponse) {
  const { command, cwd, timeout_ms } = JSON.parse((await body(req)).toString() || "{}") as { command?: unknown; cwd?: string; timeout_ms?: unknown }
  if (typeof command !== "string" || !command.trim()) return json(res, { error: "command must be a bash command line" }, 400)
  const ms = typeof timeout_ms === "number" && timeout_ms > 0 ? Math.min(timeout_ms, SHELL_MAX_MS) : SHELL_DEFAULT_MS
  const dir = resolve(cwd ?? ".")
  mkdirSync(dir, { recursive: true })
  streamOpen(res)
  // the shell on any OS: bash and a process group here, RAEA_CLOUD_BASH and taskkill on Windows (shell-os.ts)
  const { bash, groupOpts, shellEnv, stopTree } = await import("./shell-os.ts")
  // in a process group of its own, so a timeout or a caller leaving stops what the command started too
  const child = spawn(bash(), ["-c", command], { cwd: dir, env: shellEnv(childEnv()), stdio: ["ignore", "pipe", "pipe"], ...groupOpts() })
  const line = (v: unknown) => res.write(JSON.stringify(v) + "\n")
  const stop = () => stopTree(child)
  let timedOut = false
  const timer = setTimeout(() => ((timedOut = true), stop()), ms)
  child.stdout.setEncoding("utf8").on("data", (out: string) => line({ out }))
  child.stderr.setEncoding("utf8").on("data", (err: string) => line({ err }))
  child.on("error", (e) => (clearTimeout(timer), line({ err: String(e) }), res.end(JSON.stringify({ exit: 127 }) + "\n")))
  child.on("close", (code, signal) => {
    clearTimeout(timer)
    res.end(JSON.stringify({ exit: code ?? 128, signal: signal ?? undefined, timed_out: timedOut || undefined }) + "\n")
  })
  res.on("close", () => (clearTimeout(timer), stop()))
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://raea-cloud")
  // a request keeps an idle box up (idle.ts), a health read doesn't: the fleet reads every box's, which kept all up (B030)
  // a request is the box at work from when it starts until it ends: a 19-minute upload counted only its start, and the
  // box stopped as idle the moment it ended (12-03). One without the box's token keeps nothing up: anyone may send one
  // to a box's public address.
  const keep = () => (idle?.touch(`${req.method} ${url.pathname}`), res.on("close", () => idle?.touch()))
  if (url.pathname === "/healthz") return res.writeHead(200, { "content-type": "text/plain" }).end("ok")
  // the farm for this box's own runs (farm-door.ts): the door's pass, not the box's token
  if (url.pathname.startsWith(`${DOOR}/`)) return (keep(), door.handle(req, res, url))
  if (!authorized(req, url)) return json(res, { error: "unauthorized" }, 401)
  if (url.pathname !== "/v1/health") keep()
  try {
    if (url.pathname === "/v1/health" && req.method === "GET") {
      // a moment for raea's version on a fresh start, without holding anything else up
      if (version === undefined) await Promise.race([versionKnown, new Promise((r) => setTimeout(r, 3000))])
      const def = (() => {
        try {
          return spawnFor().id
        } catch {
          return null
        }
      })()
      const gpu = door.farm
      return json(res, {
        raea: raeaVersion(),
        // what the box image was built from (deploy/fly/Dockerfile's BUILD.json): the build's id, the commit, whether the tree was dirty
        build: buildOf(),
        agent: def,
        agents: installed().map((a) => ({ id: a.id, version: a.version })),
        workspace: WORK,
        device: device(childEnv()),
        offload: gpu ? { url: gpu, commands: (process.env.RAEA_CLOUD_GPU_COMMANDS ?? "render").split(/\s+/).filter(Boolean) } : null,
        // when the workspace's own render server was decided on, while the box is on it (PUT /v1/farm)
        told: door.told,
        jobs: jobs.held(),
        running: running.size, // agents running now: with jobs, what deploy/fly/busy.sh asks before a restart
      })
    }
    // the workspace's own render server, or the box's own farm again (farm-door.ts)
    if (url.pathname === "/v1/farm" && req.method === "PUT") {
      let given: unknown = null
      try {
        given = JSON.parse((await body(req)).toString())
      } catch {}
      const t = readTold(given)
      if (typeof t === "string") return json(res, { error: t }, 400)
      const took = door.tell(t)
      return json(res, { told: door.told, farm: door.farm ?? null }, took ? 200 : 409)
    }
    if (url.pathname === "/v1/files" && (req.method === "GET" || req.method === "PUT")) return await files(req, res, url, { resolve, work: WORK, json })
    if (url.pathname === "/v1/run" && req.method === "POST") return await run(req, res)
    if (url.pathname === "/v1/shell" && req.method === "POST") return await shell(req, res)
    if (url.pathname === "/v1/jobs" && req.method === "POST") {
      const args = jobs.readArgs(url.searchParams.get("args"))
      // a job runs raea here, never handed on again
      const env = childEnv()
      delete env.RAEA_CLOUD_GPU_URL
      delete env.RAEA_CLOUD_GPU_TOKEN
      return json(res, { id: jobs.start(args, await body(req), RAEA, env).id })
    }
    const job = /^\/v1\/jobs\/([0-9a-f-]{36})(\/out)?$/.exec(url.pathname)
    if (job && req.method === "GET") {
      if (job[2]) {
        const as = jobs.packing(url.searchParams.get("as"))
        const tar = jobs.out(job[1], as)
        if (!tar) return json(res, { error: "no finished job with that id" }, 404)
        const type = { zst: "application/zstd", gz: "application/gzip", tar: "application/x-tar" }[as]
        return res.writeHead(200, { "content-type": type, "content-length": tar.length }).end(tar)
      }
      const f = await jobs.follow(job[1], Number(url.searchParams.get("from") ?? 0))
      return f ? json(res, f) : json(res, { error: "no job with that id" }, 404)
    }
    if (job && !job[2] && req.method === "DELETE") return jobs.drop(job[1]) ? json(res, { id: job[1], dropped: true }) : json(res, { error: "no finished job with that id" }, 404)
    if (url.pathname === "/v1/claude-token" && req.method === "POST") return json(res, await startClaudeSignIn(childEnv()))
    if (url.pathname === "/v1/claude-token/check" && req.method === "POST") {
      const b = JSON.parse((await body(req)).toString("utf8") || "{}") as { token?: unknown }
      return json(res, await checkClaude(childEnv(), String(b.token ?? "")))
    }
    if (url.pathname === "/v1/codex-token" && req.method === "POST") return json(res, await startCodexSignIn(childEnv()))
    if (url.pathname === "/v1/codex-token/check" && req.method === "POST") {
      const b = JSON.parse((await body(req)).toString("utf8") || "{}") as { credential?: unknown }
      return json(res, await checkCodex(childEnv(), String(b.credential ?? "")))
    }
    const xt = /^\/v1\/codex-token\/([0-9a-f]{24})$/.exec(url.pathname)
    if (xt && req.method === "POST") return json(res, await finishCodexSignIn(xt[1]))
    if (url.pathname === "/v1/google-token" && req.method === "POST") {
      const b = JSON.parse((await body(req)).toString("utf8") || "{}") as { screen?: unknown }
      return json(res, await startGoogleSignIn(childEnv(), { screen: b.screen === true }))
    }
    if (url.pathname === "/v1/google-token/check" && req.method === "POST") {
      const b = JSON.parse((await body(req)).toString("utf8") || "{}") as { credential?: unknown }
      return json(res, await checkGoogle(childEnv(), String(b.credential ?? "")))
    }
    const gt = /^\/v1\/google-token\/([0-9a-f]{24})$/.exec(url.pathname)
    if (gt && req.method === "POST") {
      const b = JSON.parse((await body(req)).toString("utf8") || "{}") as { address?: unknown }
      return json(res, await finishGoogleSignIn(gt[1], typeof b.address === "string" && b.address.trim() ? b.address : undefined))
    }
    const ct = /^\/v1\/claude-token\/([0-9a-f]{24})$/.exec(url.pathname)
    if (ct && req.method === "POST") {
      const b = JSON.parse((await body(req)).toString("utf8") || "{}") as { code?: unknown }
      return json(res, await finishClaudeSignIn(ct[1], String(b.code ?? "")))
    }
    if (url.pathname === "/v1/login") {
      const a = spawnFor(url.searchParams.get("agent") ?? undefined)
      return json(res, req.method === "POST" ? await login(a, childEnv()) : loginState(a.id))
    }
    json(res, { error: `no route ${req.method} ${url.pathname}` }, 404)
  } catch (e) {
    if (e instanceof Outside) return json(res, { error: e.message }, 403)
    if (!res.headersSent) json(res, { error: (e as Error).message }, 400)
  }
})

// the WebSocket upgrade checks the token before a socket opens
const wss = new WebSocketServer({ noServer: true })
/** how many open agents share each Claude Stop hook file (turn-end.ts) */
const stopMarks = new Map<string, number>()
const agentSockets = new Set<import("ws").WebSocket>()
server.on("upgrade", (req, socket, head) => {
  const url = new URL(req.url ?? "/", "http://raea-cloud")
  // a Google sign-in's own browser (google-screen.ts): its VNC stream, both ways, as binary frames
  const gs = /^\/v1\/google-token\/([0-9a-f]{24})\/screen$/.exec(url.pathname)
  if (gs) {
    const port = authorized(req, url) ? screenPort(gs[1]) : undefined
    if (port === undefined) return socket.end(authorized(req, url) ? "HTTP/1.1 404 Not Found\r\n\r\n" : "HTTP/1.1 401 Unauthorized\r\n\r\n")
    return wss.handleUpgrade(req, socket, head, (ws) => {
      const vnc = tcp(port, "127.0.0.1")
      vnc.on("data", (d) => ws.readyState === ws.OPEN && ws.send(d))
      ws.on("message", (m) => vnc.write(m as Buffer))
      vnc.on("close", () => ws.close(1000, "the sign-in's screen closed"))
      vnc.on("error", () => ws.close(1011, "the sign-in's screen failed"))
      ws.on("close", () => vnc.destroy())
    })
  }
  if (url.pathname !== "/v1/acp" || !authorized(req, url)) return socket.end("HTTP/1.1 401 Unauthorized\r\n\r\n")
  idle?.touch(`WS /v1/acp ${url.searchParams.get("agent") ?? ""}`.trim())
  let a
  try {
    a = spawnFor(url.searchParams.get("agent") ?? undefined)
  } catch (e) {
    return socket.end(`HTTP/1.1 400 Bad Request\r\ncontent-type: text/plain\r\n\r\n${(e as Error).message}`)
  }
  const agent = a
  let own: Record<string, string> | null
  let dir: string
  try {
    own = socketEnv(req.headers)
    dir = socketDir(req.headers)
  } catch (e) {
    return socket.end(`HTTP/1.1 400 Bad Request\r\ncontent-type: text/plain\r\n\r\n${(e as Error).message}`)
  }
  const env = own ? { ...withoutKeys(childEnv()), ...agent.env, ...RUN_DEFAULTS, ...own } : { ...childEnv(), ...agent.env }
  // a ChatGPT sign-in Codex renewed in the socket's own folder goes back along it (codex-token.ts renewals)
  const given = own?.CODEX_HOME ? codexGiven(req.headers) : ""
  const renewed = given ? renewals(own!.CODEX_HOME, given) : undefined
  // its folder named on its command line where it reads no variable for it (Antigravity, antigravity.ts)
  const args = agentArgs(agent, env.GEMINI_HOME)
  wss.handleUpgrade(req, socket, head, (ws) => {
    // its own process group, so what it started (a render left running in the background) stops with it: a killed
    // agent's renders went on as orphans, 4 GB of them on raea-2 (11-25)
    const child = spawn(agent.command, args, { cwd: dir, env, stdio: ["pipe", "pipe", "pipe"], detached: true })
    const stopAll = () => {
      if (!child.pid) return
      try {
        process.kill(-child.pid, "SIGTERM")
      } catch {}
      setTimeout(() => {
        try {
          process.kill(-child.pid!, "SIGKILL")
        } catch {}
      }, 5000).unref()
    }
    running.add(child)
    agentSockets.add(ws)
    // before the agent's next line (its answer to session/prompt among them), so raea cloud has it before it ends the
    // run; at the socket's open, a renewal an earlier socket closed before handing back
    const tellRenewed = () => {
      const credential = renewed?.()
      if (credential && ws.readyState === ws.OPEN) ws.send(JSON.stringify({ jsonrpc: "2.0", method: "_raea/codex_credential", params: { credential } }))
    }
    tellRenewed()
    const beat = keepAlive(ws, agent.id)
    // an agent that has said nothing and been sent nothing for IDLE_AGENT_MS is ended: raea cloud ends a turn whose
    // agent is quiet 30 min (acp-run.ts QUIET_TOOL_MS), and a socket whose caller went away without closing it (an API
    // restart; the Sprite's proxy kept the box's half open) otherwise kept its agent forever (11-30: two Gemini agents
    // on raea-3 for 2 h, counted as running, so no box update could go on)
    let heard = Date.now()
    const idle = setInterval(() => {
      if (Date.now() - heard < IDLE_AGENT_MS) return
      process.stderr.write(`raea-cloud: ${agent.id} said nothing and was sent nothing for ${Math.round(IDLE_AGENT_MS / 60_000)} min: ended\n`)
      ws.terminate()
      stopAll()
    }, Math.min(60_000, IDLE_AGENT_MS / 2))
    ws.on("close", () => (agentSockets.delete(ws), clearInterval(beat), clearInterval(idle)))
    child.on("exit", () => (running.delete(child), clearInterval(idle)))
    // its stderr to the box's log as before, and along the socket as _raea/stderr notifications, so raea cloud keeps
    // it with the run's trace (runtrace.ts) instead of only on this box's disk (11-25: raea-1's logs died with it)
    child.stderr.setEncoding("utf8").on("data", (c: string) => {
      process.stderr.write(c)
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ jsonrpc: "2.0", method: "_raea/stderr", params: { text: c.slice(0, 16_000) } }))
    })
    let buf = ""
    // ACP messages are newline-delimited JSON: split on \n only
    child.stdout.setEncoding("utf8").on("data", (c: string) => {
      heard = Date.now()
      buf += c
      for (let i; (i = buf.indexOf("\n")) >= 0; buf = buf.slice(i + 1)) {
        if (i <= 0) continue
        const line = buf.slice(0, i)
        if (!acpSession || !line.includes(acpSession)) acpSession = sessionIn(line) ?? acpSession
        tellRenewed()
        ws.send(line)
      }
    })
    let heardFromCaller = Date.now()
    // the ACP session this socket is on, read off its own messages: whose transcript is this turn's (turn-end.ts)
    let acpSession: string | null = null
    ws.on("message", (m) => {
      heard = heardFromCaller = Date.now()
      const line = m.toString()
      if (!acpSession || !line.includes(acpSession)) acpSession = sessionIn(line) ?? acpSession
      child.stdin.write(line + "\n")
    })
    // the turn's end from the agent's own transcript, said along the socket (turn-end.ts): raea cloud closes the turn
    // on it without waiting for an answer to session/prompt that may not come
    {
      const tellEnd = (by: string) => ws.readyState === ws.OPEN && ws.send(JSON.stringify({ jsonrpc: "2.0", method: "_raea/turn_end", params: { by } }))
      const busy = () => !!child.pid && jobsOf(child.pid, path.dirname(agent.command), WORK).length > 0
      let stopWatch: (() => void) | undefined
      if (agent.id === GOOGLE_AGENT && env.GEMINI_HOME) stopWatch = watchTurnEnd(env.GEMINI_HOME, () => acpSession, () => heardFromCaller, tellEnd, busy)
      else if (agent.id === "claude-acp" && own && env.CLAUDE_CONFIG_DIR) {
        // Claude says it itself, through a Stop hook in the socket's own settings (never the box's own home's)
        try {
          const mark = claudeStopHook(env.CLAUDE_CONFIG_DIR)
          // the hook's file is the settings folder's, which every agent on this sign-in shares: while another of
          // them is open here, a touch of it is either's turn, so nothing is said (the prompt's answer ends the turn)
          stopMarks.set(mark, (stopMarks.get(mark) ?? 0) + 1)
          const stop = watchEnd(() => (stopMarks.get(mark) === 1 ? markedEnd(mark) : null), "its Stop hook", () => heardFromCaller, tellEnd, busy)
          let left = false
          stopWatch = () => { stop(); if (!left) { left = true; stopMarks.set(mark, (stopMarks.get(mark) ?? 1) - 1) } }
        } catch {}
      }
      if (stopWatch) {
        ws.on("close", stopWatch)
        child.on("exit", stopWatch)
      }
    }
    ws.on("close", stopAll)
    child.on("error", (e) => ws.close(1011, `couldn't start ${agent.id}: ${e.message}`.slice(0, 120)))
    child.on("exit", (code) => (tellRenewed(), ws.close(1011, `${agent.id} exited ${code}`), stopAll()))
  })
})

mkdirSync(WORK, { recursive: true })
// the box kept from running out of memory (memguard.ts: its stops in the box's log and each agent's trace) and disk (room.ts)
if (existsSync("/proc/meminfo") && process.env.RAEA_CLOUD_MEMGUARD !== "0")
  guard((line) => {
    process.stderr.write(line + "\n")
    for (const ws of agentSockets) if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ jsonrpc: "2.0", method: "_raea/stderr", params: { text: line + "\n" } }))
  })
if (process.env.RAEA_CLOUD_ROOM !== "0") keepRoom(path.join(WORK, "threads"), (line) => process.stderr.write(line + "\n"))
// a box on a Fly Machine stops itself when nothing is going on, and Fly's proxy starts it at the next request (idle.ts)
const idleMin = Number(process.env.RAEA_CLOUD_IDLE_STOP_MIN ?? 0)
const idle =
  idleMin > 0
    ? stopWhenIdle({ server, work: WORK, home: homedir(), busy: () => running.size > 0 || agentSockets.size > 0, quietMs: idleMin * 60_000 })
    : null
// a request may take as long as its body takes to come: Node's 5 minutes cut a home folder's upload off at 408
// (12-03, a Sprite's home moved to a Fly box). A client still has 60 s to send its headers.
server.requestTimeout = 0
server.headersTimeout = 60_000
server.listen(PORT, async () => {
  await versionKnown
  const d = device(childEnv())
  const gpu = door.farm
  console.log(
    `raea-cloud: :${PORT}, workspace ${WORK}, agents ${installed().map((a) => a.id).join(", ") || "none"}, raea ${raeaVersion()}, renders on ${d.renders === "gpu" ? `the GPU (${d.name})` : `the CPU (${d.name})`}${gpu ? `, renders handed to ${gpu}` : ""}`,
  )
})
