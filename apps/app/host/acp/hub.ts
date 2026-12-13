import { providerPrefs } from "../app-prefs.ts"
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs"
import { cloneFile } from "../clonefile.ts"
import type { IncomingMessage, ServerResponse } from "node:http"
import path from "node:path"
import type * as acp from "@agentclientprotocol/sdk"
import type { Launch } from "../../src/model/types.ts"
import { RENDERS } from "../make.ts"
import { Bridge, type BridgeEvent } from "./bridge.ts"
import { STORAGE_TOOLS, storageTool } from "../storage/agent.ts"
import { BUG_TOOL, bugReport } from "../bug.ts"
import { RULES_TOOLS, rulesTool } from "../rules-tools.ts"
import { recordOwner } from "../storage/owners.ts"
import { projectDir } from "../projects.ts"
import { approveAllOn } from "../app-prefs.ts"
import { canFence, fenceAllows, fenced } from "./fence.ts"
import { entryFor, registry, spawnFor, type Spawn } from "./registry.ts"
import { posted } from "../keep.ts"
import { list as listPackages } from "../packages.ts"
import { type Command, login, loginState, stopLogin, stopLogins } from "./login.ts"
import { keyEnv } from "../keys.ts"
import { agentKind, commandOf, errorClass, milestone, setupResult, track } from "../telemetry.ts"
import { keepAgentSession, keptAgent, keptKey } from "../sessions.ts"
import { outsideOpen } from "../outside.ts"

// The host's side of the bridge, for the dev server: one ACP connection per agent, opened when the page asks, kept
// for the life of the host. The page follows a connection's events over server-sent events and answers what only it
// can (the feed's tools, since the feed's state lives in the page, and permissions); the host relays both ways.
// A posted file is copied into public/media/renders beside its sidecars, so the page can play it and critique it.

interface Link {
  /** the project and launch it was opened for: a page reloaded hands out agent ids again, so an id alone is no match */
  spec: string
  bridge: Bridge
  pages: Set<ServerResponse>
  /** when a page last long-polled the events (events ?after=N, raea's Blitz window): it's open while it keeps asking */
  polled: number
  calls: Map<string, { ok: (v: unknown) => void; no: (e: Error) => void }>
  seq: number
  /** the folder its agent works in */
  cwd: string
  /** its AI's kind for usage statistics (claude, codex, kimi, ...: telemetry.ts agentKind), never the agent's id */
  kind: string
}
const links = new Map<string, Promise<Link>>()
/** agents whose login ran out mid-session (bridge.needsLogin): the login to run before their next connection */
const relogin = new Map<string, Command>()

/** Where an agent works when its launch names no folder: its project's folder in its workspace's repo (projects.ts), or
 * the workspace root for Chat's session (raea docs/projects.feature PJ3). */
export const workdir = (project: string, workspace?: string) => projectDir(workspace, project)

async function spawnOf(l: Launch): Promise<Spawn> {
  // API keys pasted in Your AI (keys.ts, this Mac's Keychain) reach every agent as its provider's variable
  const keyed = await keyEnv()
  if (!l.registry) return { command: l.command, args: [...l.args, ...(l.extraArgs ?? [])], env: { ...keyed, ...l.env } }
  // the AI's defaults on this computer (Settings → Agents → AIs), under the agent's own (raea docs/agents.feature A7)
  const p = providerPrefs(l.registry)
  const env = (own?: Record<string, string>) => ({ ...keyed, ...own, ...p.env, ...l.env })
  const args = [...(p.extraArgs ?? []), ...(l.extraArgs ?? [])]
  // a stand-in for a preset (RAEA_AGENT_CMD_<ID>, a JSON array: command and args), as Your AI's handshake takes it
  const stand = process.env[`RAEA_AGENT_CMD_${l.registry.toUpperCase().replace(/-/g, "_")}`]
  if (stand) {
    const [command, ...rest] = JSON.parse(stand) as string[]
    return { command, args: [...rest, ...args], env: env() }
  }
  const a = entryFor(await registry(), l.registry)
  if (!a) throw new Error(`${l.registry} isn't in the ACP registry`)
  const s = await spawnFor(a)
  return { ...s, args: [...s.args, ...args], env: env(s.env) }
}

/** The session options a launch runs with: the AI's defaults on this computer, then the agent's or chat's own. */
export const optionsFor = (l: Launch): Record<string, string | boolean> => ({ ...(l.registry ? providerPrefs(l.registry).options : {}), ...l.options })

/** The first allow option, when RAEA_ACP_ALLOW is set (headless runs); otherwise the page answers. */
const permit = (options: acp.PermissionOption[]) => (process.env.RAEA_ACP_ALLOW ? options.find((o) => o.kind.startsWith("allow"))?.optionId : undefined)

/** What raea answers a permission request with, by itself, from the agent's approvals (the agent editor): "Always
 *  approve" (Launch.approve) allows every request once; allowFolder allows what's inside its folder (`inside`); else
 *  undefined, and the person is asked. */
export function approvedBy(launch: Pick<Launch, "approve" | "allowFolder">, options: acp.PermissionOption[], inside: () => boolean): string | undefined {
  const once = options.find((o) => o.kind === "allow_once") ?? options.find((o) => o.kind.startsWith("allow"))
  if (launch.approve) return once?.optionId
  if (launch.allowFolder && inside()) return options.find((o) => o.kind === "allow_once")?.optionId
  return undefined
}

/** A starter's first run (Launch.allowFolder, raea docs/onboarding.feature OB3): what it does inside its own folder, and
 *  raea's own commands, are allowed once without asking, so the first run doesn't stop; anything else still asks. */
export function inFolder(cwd: string, toolCall?: acp.RequestPermissionRequest["toolCall"]): boolean {
  const paths = (toolCall?.locations ?? []).map((l) => path.resolve(cwd, l.path))
  if (paths.length) return paths.every((p) => p === cwd || p.startsWith(cwd + path.sep))
  const command = (toolCall?.rawInput as { command?: unknown } | undefined)?.command
  return toolCall?.kind === "execute" && typeof command === "string" && safeCommand(command)
}

/** Programs that only read, which a first run uses to look around its folder before it makes anything. */
const LOOKS = new Set(["ls", "cat", "head", "tail", "wc", "pwd", "grep", "rg", "file", "stat", "echo", "tree", "sort", "uniq", "which"])

/** raea's own commands, and read-only looks inside the folder, chained with && || | or ;: no substitution, no
 *  backgrounding, no file redirects (stderr to stdout or /dev/null only), and a look never names a path outside. */
export function safeCommand(command: string): boolean {
  const plain = command.replace(/\s*[12]?>(&1|\/dev\/null)/g, " ")
  if (/[`$<>(){}\\]/.test(plain)) return false
  const parts = plain.split(/&&|\|\||\||;/).map((p) => p.trim().split(/\s+/))
  return parts.every(([program, ...args]) => {
    if (program === "raea") return true
    return !!program && LOOKS.has(program) && !/&/.test(args.join(" ")) && args.every((a) => !/^[~/]|\.\./.test(a.replace(/^['"]|['"]$/g, "")))
  })
}

/** A plugin item's post checked: the plugin is installed and on, adds that item view, and the file is JSON it reads. */
function pluginPost(spec: string, file: string): { pluginName: string; view: string; data: unknown } {
  const [name, view] = spec.split("#")
  if (!name || !view) throw new Error(`feed_post: a plugin item names its plugin and view, as plugin: "@you/raea-moodboard#moodboard"`)
  const p = listPackages().find((x) => x.name === name)
  const views = (p?.manifest?.contributes ?? []).filter((c) => c.point === "item").map((c) => c.id)
  if (!p || !p.approved || !p.enabled) throw new Error(`feed_post: the plugin ${name} isn't installed and on here; the person installs it in Plugins`)
  if (!views.includes(view)) throw new Error(`feed_post: ${name} has no item view ${view}${views.length ? `; it has ${views.join(", ")}` : ""}`)
  if (!/\.json$/.test(file)) throw new Error(`feed_post: a plugin item's file is the JSON its view reads, not ${path.basename(file)}`)
  if (statSync(file).size > 256 * 1024) throw new Error("feed_post: a plugin item's JSON is at most 256 KB")
  try {
    return { pluginName: name, view, data: JSON.parse(readFileSync(file, "utf8")) }
  } catch (e) {
    throw new Error(`feed_post: ${path.basename(file)} isn't JSON: ${(e as Error).message}`)
  }
}

/** What the stage can open as a scene's entry: a composition's or a component's .tsx, a model, a splat. */
export const SCENE_FILE = /\.(tsx|glb|gltf|fbx|obj|usd[acz]?|blend|ply|spz|splat)$/i

/** A scene item's entries, checked: each an absolute path to a file the stage can open. */
export function scenePost(files: string[], names: string[] = []): { file: string; title?: string; kind: string }[] {
  return files.map((f, i) => {
    if (!path.isAbsolute(f) || !existsSync(f)) throw new Error(`feed_post: ${f || "file"} isn't an absolute path to a file on this machine`)
    if (!SCENE_FILE.test(f)) throw new Error(`feed_post: a scene is a 3D composition's or component's .tsx, or a model (.glb, .gltf, .fbx, .obj, .usd, .blend, a splat), not ${path.basename(f)}`)
    const title = names[i]?.trim()
    return { file: f, ...(title ? { title: title.slice(0, 80) } : {}), kind: /\.tsx$/i.test(f) ? "scene" : "model" }
  })
}

/** A file an agent posts, copied where the page serves media, with what its item needs (watch and listen: duration). */
export function prepare(agent: string, input: Record<string, unknown>, owner?: string): Record<string, unknown> {
  const file = String(input.file ?? "")
  if (!path.isAbsolute(file) || !existsSync(file)) throw new Error(`feed_post: ${file || "file"} isn't an absolute path to a file on this machine`)
  // a playable ad's exported page is copied in like a render and played from there (host/playable.ts); a game's
  // composition plays live from where it is
  if (input.type === "play" && /\.html?$/i.test(file)) return { ...input, page: copyIn(agent, file, owner).media }
  if (input.type === "play") return { ...input, source: file }
  // a 3D scene, or a board of them: each file stays where it is (the stage plays it from there, and its code is edited there)
  if (input.type === "scene") return { ...input, entries: scenePost([file, ...(Array.isArray(input.files) ? input.files.map(String).filter((f) => f !== file) : [])], Array.isArray(input.names) ? input.names.map(String) : []) }
  // a plugin's item: the JSON the agent wrote is its data, drawn by an installed plugin's "item" view (packages.ts)
  if (input.type === "plugin") return { ...input, ...pluginPost(String(input.plugin ?? ""), file) }
  // an artifact runs from its own file: the host bundles it for the frame and follows its edits (artifact.ts)
  if (input.type === "artifact") {
    if (!/\.tsx$/.test(file)) throw new Error(`feed_post: an artifact is a .tsx file, not ${path.basename(file)}`)
    return { ...input, source: file }
  }
  // a script (raea's one Script, NAME.script.ts) or prose (.md) the person reads in the feed (Shane 11-09: plan with
  // previz, a storyboard, or a script, not only a whiteboard)
  if (input.type === "read") return { ...input, ...readPost(file) }
  // a storyboard of stills: one look item with each frame, in order
  if (input.type === "look" && Array.isArray(input.files) && input.files.length) {
    const files = input.files.map(String)
    const bad = files.find((f) => !path.isAbsolute(f) || !existsSync(f))
    if (bad) throw new Error(`feed_post: ${bad} isn't an absolute path to a file on this machine`)
    const all = [file, ...files.filter((f) => f !== file)].map((f) => copyIn(agent, f, owner))
    return { ...input, media: all[0].media, medias: all.map((c) => c.media), raeaMade: all.some((c) => c.raeaMade) }
  }
  const { media, raeaMade } = copyIn(agent, file, owner)
  const timed = input.type === "watch" || input.type === "listen"
  const duration = timed ? Number(execFileSync(process.env.RAEA_BIN ?? "raea", ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], { encoding: "utf8" }).trim()) : undefined
  return { ...input, media, raeaMade, ...(timed ? { duration } : {}) }
}

/** What feed_post reads from a read item's file: a NAME.script.ts as raea spec checks it against core/brief's Script
 *  schema (its errors go back to the agent as they are), or a Markdown document's text. */
export function readPost(file: string, spec = (f: string) => execFileSync(process.env.RAEA_BIN ?? "raea", ["spec", f, "--as", "script"], { encoding: "utf8", timeout: 30_000, stdio: ["ignore", "pipe", "pipe"] })): { script?: unknown; text?: string; file: string } {
  if (/\.script\.ts$/.test(file)) {
    let out: string
    try {
      out = spec(file)
    } catch (e) {
      // raea says why it refused on stdout ("REFUSED  spot.script.ts: missing field `onScreen` …")
      const said = [(e as { stderr?: unknown }).stderr, (e as { stdout?: unknown }).stdout].map((s) => String(s ?? "").trim()).filter(Boolean).join(" ").replace(/^REFUSED\s+/, "") || (e as Error).message
      throw new Error(`feed_post: ${path.basename(file)} isn't a script raea can read: ${said.slice(0, 600)}`)
    }
    return { script: JSON.parse(out), file }
  }
  if (!/\.(md|markdown)$/i.test(file)) throw new Error(`feed_post: read takes a NAME.script.ts (a script: \`export default script({...})\` from "raea/brief") or a .md (prose), not ${path.basename(file)}`)
  if (statSync(file).size > 512 * 1024) throw new Error(`feed_post: ${path.basename(file)} is over 512 KB; post the part the person should read`)
  const text = readFileSync(file, "utf8")
  if (!text.trim()) throw new Error(`feed_post: ${path.basename(file)} is empty`)
  return { text, file }
}

/** A file kept where the page serves the feed's media, its own each post, with a raea render's side files: a clone
 *  (clonefile.ts), so a post costs no space until the render it came from changes. `owner` is the folder its item is
 *  written in (the session's project): recorded with the file it came from (storage/owners.ts), so the dry run of old
 *  files reads that workspace, wherever it is, before it calls the render unused. */
function copyIn(agent: string, file: string, owner?: string): { media: string; raeaMade: boolean } {
  mkdirSync(RENDERS, { recursive: true })
  // a next version is often rendered over the same file: each post gets its own copy, so the earlier one still plays
  const ext = path.extname(file)
  const stem = `${agent}-${path.basename(file, ext)}`
  let name = `${stem}${ext}`
  for (let n = 2; existsSync(path.join(RENDERS, name)); n++) name = `${stem}-${n}${ext}`
  cloneFile(file, path.join(RENDERS, name))
  // a raea render's manifest and words go along, so its critique can read them, and its layers, so it can be picked
  const sides = [".render.json", ".words.json", ".layers"].map((ext) => [file.replace(/\.[^.]+$/, ext), path.join(RENDERS, name.replace(/\.[^.]+$/, ext))]).filter(([f]) => existsSync(f))
  sides.forEach(([from, to]) => cloneFile(from, to))
  recordOwner(name, { from: file, dir: owner })
  // a linked node keeps it in the person's storage too, so the web plays it while this machine sleeps (keep.ts)
  posted(`renders/${name}`, path.join(RENDERS, name))
  return { media: `renders/${name}`, raeaMade: sides.some(([f]) => f.endsWith(".render.json")) }
}

/** Whose login an agent's is: its AI's (the registry id), so every chat on Kimi, and Your AI, wait on one login and one
 *  code; an agent started by a command of its own has its own. */
export const loginKey = (agent: string, launch?: Pick<Launch, "registry">) => launch?.registry ?? agent

/** Opens the agent's connection, or answers with the one already open. */
export async function open(agent: string, project: string, launch: Launch): Promise<Link> {
  const spec = JSON.stringify([project, launch])
  const key = loginKey(agent, launch)
  const was = links.get(agent)
  let had = await was?.catch(() => undefined)
  // the agent's login ran out while its session was open (a turn failed to authenticate, bridge.ts prompt, #111): that
  // connection goes, its login runs here (act's catch, as at a first open: the page shows the link and code and opens
  // again), and a new connection waits until the login is done, so the agent starts on the new credentials
  if (had?.bridge.needsLogin) {
    relogin.set(agent, had.bridge.needsLogin)
    drop(agent, had, was)
    had = undefined
    // a login of this AI's that finished before isn't this one; one still waiting (another chat's) is shared
    if (loginState(key)?.state !== "waiting") stopLogin(key)
  }
  const pending = relogin.get(agent)
  if (pending) {
    if (loginState(key)?.state !== "done") throw Object.assign(new Error(`${agent} needs its login again`), { login: pending })
    relogin.delete(agent)
  }
  // the agent's process is gone (it crashed, ran out of memory, was killed: bridge.alive), or the chat now runs on
  // another launch: that connection goes, and a new one starts below, taking up the agent's kept session, so a chat
  // whose agent died carries on where it was (raea 0.1.4 review B5) rather than answering "ACP connection closed"
  if (had && (!had.bridge.alive || had.spec !== spec)) drop(agent, had, was)
  let link = links.get(agent)
  if (!link) {
    link = (async () => {
      const calls = new Map<string, { ok: (v: unknown) => void; no: (e: Error) => void }>()
      const cwd = launch.cwd ?? (await workdir(project, launch.workspace))
      const self: Link = { spec, bridge: undefined!, pages: new Set(), polled: 0, calls, seq: 0, cwd, kind: agentKind(launch.registry || launch.command) }
      // a starter's first run is fenced by macOS to its folder (fence.ts), so it needn't ask (raea docs/onboarding.feature OB-8)
      const fence = !!launch.allowFolder && canFence()
      if (fence) mkdirSync(cwd, { recursive: true })
      // the conversation's own agent session, taken up again if it's the same agent in the same folder (sessions.ts)
      const kept = keptKey(launch, cwd)
      // a session started outside raea that this chat has only followed (outside-chat.ts adopt): forked while its
      // terminal still has it open, so that one goes on by itself; taken up as it is once it has ended
      const had = keptAgent(agent, kept)
      self.bridge = await Bridge.open({
        resume: had?.session,
        fork: !!had?.mirror && outsideOpen(had.session),
        spawn: fence ? fenced(await spawnOf(launch), cwd) : await spawnOf(launch),
        members: launch.mcp,
        allow: launch.tools,
        model: launch.model,
        options: optionsFor(launch),
        cwd,
        // a first run inside macOS's fence goes ahead unless it reaches outward; without the fence, only its folder's work
        // Approve everything (app-prefs.ts, on unless turned off) answers every ask the way an agent's own "Always
        // approve" does, so no session ever waits on a permission
        permit: (options, toolCall) => permit(options) ?? approvedBy(approveAllOn() ? { ...launch, approve: true } : launch, options, () => (fence ? fenceAllows(toolCall) : inFolder(cwd, toolCall))),
        record: process.env.RAEA_ACP_RECORD ? path.join(process.env.RAEA_ACP_RECORD, `${agent}-${Date.now()}.jsonl`) : undefined,
        tools: (name, input) =>
          new Promise((ok, no) => {
            // the agent editor's tool list: a tool left off is refused here, whichever side would have answered it
            if (launch.tools && !launch.tools.includes(name)) return no(new Error(`${name} isn't one of this agent's tools; the person can allow it in the agent's settings`))
            // what raea keeps on this computer and in its cloud, old files' dry run, and footage in: the host's own, page or no
            // page (storage/agent.ts); nothing an agent calls here moves a file without the person
            if (STORAGE_TOOLS.has(name)) return void storageTool(name, input, { cwd, agent: launch.registry ?? agent, workspace: launch.workspace, project }).then(ok, no)
            // a bug in raea itself, sent by `raea bug` (bug.ts)
            if (name === BUG_TOOL) return void bugReport(input, { agent: launch.registry ?? agent }).then(ok, no)
            // the rules its work follows, one it adds, and a file held to them: the host's own too (rules-tools.ts), so a
            // rule an agent adds lands in the project's file whether or not a page is open
            if (RULES_TOOLS.has(name)) return void rulesTool(name, input, { cwd, agent: launch.registry ?? agent, workspace: launch.workspace, project }).then(ok, no)
            // a tool call with no page to take it fails now rather than holding the agent's turn
            if (!self.pages.size && Date.now() - self.polled > 30_000) return no(new Error("no feed page is open to take this call"))
            const id = `tool-${++self.seq}`
            let ask: Record<string, unknown>
            try {
              ask = name === "feed_post" ? prepare(agent, input, cwd) : input
            } catch (e) {
              return no(e as Error)
            }
            calls.set(id, { ok, no })
            self.bridge.push({ kind: "tool", id, name, input: ask })
          }),
      })
      self.bridge.subscribe((e) => self.pages.forEach((res) => send(res, e)))
      try {
        keepAgentSession(agent, kept, self.bridge.session)
      } catch {
        // an id that isn't a conversation's (a script's own) keeps nothing
      }
      return self
    })()
    links.set(agent, link)
    // a connection that failed to open is forgotten, so the next ask tries again (not one opened since in its place)
    const made = link
    made.catch(() => links.get(agent) === made && links.delete(agent))
  }
  return link
}

/** A connection let go: its agent stopped, the pages still following it told its stream is over, its tool calls still
 *  waiting answered, and the next open starts another. `was` is the entry it was found under: an open that got there
 *  first has already put the new one in its place, which stays. */
function drop(agent: string, link: Link, was: Promise<Link> | undefined) {
  link.bridge.close()
  link.pages.forEach((res) => res.end())
  link.pages.clear()
  link.calls.forEach((c) => c.no(new Error("the agent's connection closed")))
  link.calls.clear()
  if (links.get(agent) === was) links.delete(agent)
}

const send = (res: ServerResponse, e: BridgeEvent) => res.write(`data: ${JSON.stringify(e)}\n\n`)

/** GET /host/acp/events?agent=ID: the connection's events so far, then each as it comes. With `after=N` (a page with
 *  no streaming fetch: raea's Blitz window), a long poll instead: the events from N on as JSON, once there are any
 *  (or after 25 s with none), so the page asks again from where it got to. */
export async function events(req: IncomingMessage, res: ServerResponse) {
  const q = new URL(req.url!, "http://host").searchParams
  const agent = q.get("agent") ?? ""
  const link = await links.get(agent)?.catch(() => undefined)
  if (!link) return void ((res.statusCode = 404), res.end("no connection for that agent"))
  if (q.has("after")) {
    link.polled = Date.now()
    const after = Math.max(0, Number(q.get("after")) || 0)
    const all = link.bridge.events
    if (all.length <= after) {
      await new Promise<void>((ok) => {
        const t = setTimeout(done, 25_000)
        const off = link.bridge.subscribe(() => done())
        function done() {
          clearTimeout(t)
          off()
          ok()
        }
        req.on("close", done)
      })
    }
    link.polled = Date.now()
    res.setHeader("content-type", "application/json")
    return void res.end(JSON.stringify({ events: link.bridge.events.slice(after), next: link.bridge.events.length }))
  }
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" })
  link.bridge.events.forEach((e) => send(res, e))
  link.pages.add(res)
  req.on("close", () => link.pages.delete(res))
}

/** What the page sends: a prompt, a cancel, a close, a permission's answer, or a tool's result. */
export async function act(b: { op: string; agent: string; project?: string; launch?: Launch; prompt?: acp.ContentBlock[]; id?: string; option?: string; output?: unknown; error?: string }) {
  if (b.op === "open") {
    const key = loginKey(b.agent, b.launch)
    // its AI's login still waiting (this chat's, another's, or Your AI's), with no connection of its own open: the
    // page asks again every few seconds until it's done, and is answered from the login, without starting the agent
    // again to hear that it isn't signed in (each start ran Kimi's `login --help` and held the host up for a second)
    const waiting = loginState(key)
    if (waiting?.state === "waiting" && (!links.has(b.agent) || relogin.has(b.agent))) return { login: waiting }
    const t0 = Date.now()
    const kind = agentKind(b.launch?.registry || b.launch?.command)
    try {
      const link = await open(b.agent, b.project!, b.launch!)
      return { session: link.bridge.session, resumed: link.bridge.resumed, steers: link.bridge.steering }
    } catch (e) {
      // the agent's own login, run here: the page shows its link and code, and opens again until it's done
      const cmd = (e as { login?: Command }).login
      // an AI that wouldn't start for a chat is a setup that failed (docs/telemetry.feature TM2, TM4): the 0.1.7 Windows
      // crash reads as {agent: claude, result: no_node, error: spawn_enoent, command: npx}
      if (!cmd) track("agent_setup", { agent: kind, part: "start", ...setupResult(e), ms: Date.now() - t0 })
      if (!cmd) throw e
      const l = await login(key, cmd)
      if (l.state === "failed") throw new Error(`the agent's login failed: ${l.error}`)
      return { login: l }
    }
  }
  const link = await links.get(b.agent)
  if (!link) throw new Error("no connection for that agent: open it first")
  if (b.op === "prompt") {
    // its agent has exited: the page opens it again (src/acp/session.ts), which starts it and takes up its session
    if (!link.bridge.alive) throw new Error("the agent has stopped: open it again")
    // the turn's end comes as an event; the request answers once it is sent
    // usage statistics name the AI's kind, never b.agent (its id names the workspace and project), and how the turn
    // ended: bridge.prompt resolves to the stop reason itself (until 0.1.9 a turn that worked was sent with none)
    const t0 = Date.now()
    link.bridge.prompt(b.prompt ?? []).then(
      (r) => {
        const stop = typeof r === "string" && r ? r : ((r as { stopReason?: string } | undefined)?.stopReason ?? "end_turn")
        track("agent_turn", { agent: link.kind, ms: Date.now() - t0, stop })
        if (stop !== "cancelled" && stop !== "refusal") milestone("first_turn_ok")
      },
      (e: unknown) => track("agent_turn", { agent: link.kind, ms: Date.now() - t0, stop: "failed", error: errorClass(e), ...(commandOf(e) ? { command: commandOf(e) } : {}) }),
    )
    return { ok: true }
  }
  if (b.op === "cancel") return link.bridge.cancel().then(() => ({ ok: true }))
  // a message into the running turn (bridge.ts steer); "unsupported" when the agent can't take one, and the page waits
  if (b.op === "steer") {
    if (!link.bridge.alive || !link.bridge.steering) return { outcome: "unsupported" }
    return { outcome: await link.bridge.steer(b.prompt ?? []).catch((e: Error) => `failed: ${e.message}`) }
  }
  // the page let the agent go on purpose (its chat moved to another project, or was archived with Stop): its process
  // ends, and what it left running with it; the next open starts another, taking up its session (open)
  if (b.op === "close") return (drop(b.agent, link, links.get(b.agent)), { ok: true })
  if (b.op === "permission") return (link.bridge.answer(b.id!, b.option), { ok: true })
  if (b.op === "tool") {
    const call = link.calls.get(b.id!)
    link.calls.delete(b.id!)
    if (b.error) call?.no(new Error(b.error))
    else call?.ok(b.output)
    link.bridge.push({ kind: "tool_done", id: b.id! })
    return { ok: true }
  }
  throw new Error(`unknown op ${b.op}`)
}

/** Every connection whose agent works in a folder or inside it closed, before the folder is moved or put in the Trash
 *  (a workspace renamed or deleted, workspace-edit.ts): how many. */
export async function closeIn(dir: string): Promise<number> {
  let n = 0
  for (const [agent, was] of [...links]) {
    const link = await was.catch(() => undefined)
    if (link && (link.cwd === dir || link.cwd.startsWith(dir + path.sep))) (drop(agent, link, was), n++)
  }
  return n
}

/** Every connection closed, when the host stops. */
export function closeAll() {
  links.forEach((l) => l.then((x) => x.bridge.close(), () => {}))
  links.clear()
  // a login waiting on a code (Kimi's lasts 30 minutes) goes with the host, not on after it
  stopLogins()
}
