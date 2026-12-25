// A Google AI subscription (Google One AI Pro or Ultra) for the agent VM's Gemini agent, Google Antigravity (the ACP
// registry's antigravity-acp; what its pinned version reads is antigravity.ts). Since 2026-06-18 Gemini CLI refuses
// personal Google sign-ins, and Antigravity is where Google sends them; it is also where Pro and Ultra get Gemini 4
// Neon. Its sign-in on an agent VM is `agy acp --login`: it prints Google's link, whose last step sends the browser to
// Antigravity's own page (antigravity.google/oauth-callback), and reads back the code that page shows or the page's
// whole address. The person signs in in their own browser and pastes either back; the agent VM hands it to the login.
//
// Off macOS Antigravity keeps its Google token as one file under its folder (antigravity.ts AGY_TOKEN). After a
// sign-in that file goes back to the caller once, as one string (agy1:BASE64 of {path under the folder: text}), and is
// never kept here: each sign-in runs in a folder of its own that's removed when it ends, and one left waiting is
// stopped after 15 minutes. An agent socket that's given the string (x-raea-agent-env RAEA_GOOGLE_CREDENTIAL, main.ts)
// has it written into its own GEMINI_HOME before Antigravity starts.
// Where the agent VM has a Chrome (google-screen.ts) the sign-in can run in a browser on the agent VM instead, which the person
// works from the dashboard: the address Google's last step lands on is read off that browser, and nothing is pasted.
//   POST /v1/google-token {screen?}          {id, url, screen}: a sign-in started, the link to open, and whether it
//                                            runs in the agent VM's own browser (WS /v1/google-token/ID/screen shows it)
//   POST /v1/google-token/ID {address?}      {credential, email?}: with the address the browser landed on (or the code
//                                            it shows); with none, once the agent VM's browser has landed there
//                                            ({pending: true} while it hasn't, after waiting up to 25 s); or {error}
//   POST /v1/google-token/check {credential} {ok, said, models, current}: one short turn on a credential or a Gemini
//                                            API key (AIza…)
import { type ChildProcess, spawn } from "node:child_process"
import { randomBytes } from "node:crypto"
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { say } from "./prompts.gen.ts"
import { spawnFor } from "./agents.ts"
import { AGY_ENV, AGY_TOKEN, agentArgs, agyLogin, GOOGLE_AGENT, withAgyToken } from "./antigravity.ts"
import { canShow, openScreen, type Screen } from "./google-screen.ts"

const PREFIX = "agy1:"
const API_KEY = /^AIza[0-9A-Za-z_-]{30,}$/
/** what never reaches Antigravity from the container: its own Google sign-ins and keys */
const GOOGLE_ENV = ["GEMINI_API_KEY", "GOOGLE_API_KEY", "GOOGLE_APPLICATION_CREDENTIALS", "GOOGLE_CLOUD_PROJECT", "GOOGLE_GENAI_USE_VERTEXAI", "GEMINI_HOME"]

// ---- one Antigravity process, spoken to over ACP on its stdin and stdout ----
interface Agy {
  child: ChildProcess
  /** everything it printed, both streams (its sign-in link goes to either) */
  out: string
  ended: boolean
  request<T = any>(method: string, params: Record<string, unknown>, ms?: number): Promise<T>
  onUpdate?: (u: any) => void
}

/** Antigravity on its folder `home` (its --gemini-dir), with none of the container's Google sign-ins or keys */
function spawnAgy(env: NodeJS.ProcessEnv, home: string, cwd: string, args: (a: { id: string; args: string[] }) => string[], own: Record<string, string> = {}): ChildProcess {
  const a = spawnFor(GOOGLE_AGENT)
  const clean: NodeJS.ProcessEnv = { ...env, ...a.env }
  for (const k of GOOGLE_ENV) delete clean[k]
  Object.assign(clean, own, AGY_ENV, { BROWSER: "true", NO_BROWSER: "true" })
  return spawn(a.command, args(a), { cwd, env: clean, stdio: ["pipe", "pipe", "pipe"] })
}

function startAgy(env: NodeJS.ProcessEnv, home: string, cwd: string, own: Record<string, string> = {}): Agy {
  const child = spawnAgy(env, home, cwd, (a) => agentArgs(a, home), own)
  const pending = new Map<number, { ok: (v: any) => void; no: (e: Error) => void }>()
  let next = 1
  let buf = ""
  const agy: Agy = {
    child,
    out: "",
    ended: false,
    request(method, params, ms = 60_000) {
      if (agy.ended) return Promise.reject(new Error(`Antigravity has stopped: ${tail(agy.out)}`))
      const id = next++
      return new Promise((ok, no) => {
        const t = setTimeout(() => (pending.delete(id), no(new Error(`Antigravity didn't answer ${method} in ${ms / 1000} s`))), ms)
        pending.set(id, { ok: (v) => (clearTimeout(t), ok(v)), no: (e) => (clearTimeout(t), no(e)) })
        child.stdin!.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n")
      })
    },
  }
  child.stdout!.setEncoding("utf8").on("data", (c: string) => {
    agy.out += c
    buf += c
    for (let i; (i = buf.indexOf("\n")) >= 0; ) {
      const line = buf.slice(0, i).trim()
      buf = buf.slice(i + 1)
      if (!line.startsWith("{")) continue
      let m: any
      try {
        m = JSON.parse(line)
      } catch {
        continue
      }
      if (m.id !== undefined && m.method === undefined) {
        const p = pending.get(m.id)
        pending.delete(m.id)
        if (m.error) p?.no(new Error(m.error.message ?? JSON.stringify(m.error)))
        else p?.ok(m.result)
      } else if (m.method === "session/update") agy.onUpdate?.(m.params?.update)
      else if (m.id !== undefined) {
        // its requests to us: a permission is granted (a check asks for none), anything else refused
        const o = m.params?.options?.find((x: any) => x.kind === "allow_once") ?? m.params?.options?.[0]
        const reply = m.method === "session/request_permission" && o ? { result: { outcome: { outcome: "selected", optionId: o.optionId } } } : { error: { code: -32601, message: `no ${m.method} here` } }
        child.stdin!.write(JSON.stringify({ jsonrpc: "2.0", id: m.id, ...reply }) + "\n")
      }
    }
  })
  child.stderr!.setEncoding("utf8").on("data", (c: string) => (agy.out += c))
  child.on("exit", () => {
    agy.ended = true
    for (const p of pending.values()) p.no(new Error(`Antigravity stopped: ${tail(agy.out)}`))
    pending.clear()
  })
  return agy
}

const initialize = (a: Agy) => a.request("initialize", { protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: "raea-cloud", version: "1" } })
/** its last words, without its Python warnings or log prefixes */
const tail = (out: string, lines = 3) =>
  out
    .split("\n")
    .filter((l) => l.trim() && !/SyntaxWarning|^\s*[IW]\d{4} /.test(l))
    .slice(-lines)
    .join(" ")
    .slice(-300)

/** the Google sign-in link Antigravity printed, and the page it sends the browser back to (Antigravity's own) */
export function linkIn(out: string): { url: string; back: string; state: string } | undefined {
  const m = /https:\/\/accounts\.google\.com\/o\/oauth2\/[^\s"']+/.exec(out)
  if (!m) return undefined
  const u = new URL(m[0])
  let back: URL
  try {
    back = new URL(u.searchParams.get("redirect_uri") ?? "")
  } catch {
    return undefined
  }
  if (back.protocol !== "https:" || back.hostname !== "antigravity.google") return undefined
  return { url: m[0], back: back.origin + back.pathname, state: u.searchParams.get("state") ?? "" }
}

/** what the person pasted, checked against the sign-in it belongs to: the line to hand Antigravity's login (the whole
 *  address its page landed on, or the code that page shows) */
export function landedAnswer(pasted: string, s: { back: string; state: string }): string {
  const a = pasted.trim()
  if (/^https?:\/\//i.test(a)) {
    let u: URL
    try {
      u = new URL(a)
    } catch {
      throw new Error("paste the whole address of the page Google sent you to, or the code it shows")
    }
    if (u.origin + u.pathname !== s.back) throw new Error("that address isn't the page this sign-in sent you to: sign in from the newest link")
    if (u.searchParams.get("error")) throw new Error(`Google said ${u.searchParams.get("error")}`)
    if (!u.searchParams.get("code")) throw new Error("that address has no code in it: copy it from the browser's address bar after you approve")
    if (u.searchParams.get("state") !== s.state) throw new Error("that address is from another sign-in: sign in from the newest link")
    return u.toString()
  }
  if (!a || /\s/.test(a) || a.length > 512) throw new Error("paste the code the page Google sent you to shows, or that page's whole address")
  return a
}

// ---- the credential: the files under GEMINI_HOME that hold a refresh token, as one string ----
export function packCredential(home: string): string | undefined {
  const files: Record<string, string> = {}
  const walk = (dir: string) => {
    for (const d of readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, d.name)
      if (d.isDirectory()) walk(p)
      else if (d.isFile() && (d.name.endsWith(".json") || path.relative(home, p) === AGY_TOKEN) && statSync(p).size < 64_000) {
        const text = readFileSync(p, "utf8")
        if (/"refresh_token"\s*:/.test(text)) files[path.relative(home, p)] = text
      }
    }
  }
  walk(home)
  return Object.keys(files).length ? PREFIX + Buffer.from(JSON.stringify(files)).toString("base64") : undefined
}

/** writes a credential's files into an agent's GEMINI_HOME, 0600 under 0700 folders; each path stays inside it */
export function unpackCredential(credential: string, home: string): void {
  if (!credential.startsWith(PREFIX)) throw new Error("that isn't a Google sign-in from raea cloud")
  let files: Record<string, unknown>
  try {
    files = JSON.parse(Buffer.from(credential.slice(PREFIX.length), "base64").toString("utf8"))
  } catch {
    throw new Error("that Google sign-in can't be read")
  }
  // a sign-in kept before Antigravity 1.5.29 carries over into the file it reads now
  for (const [rel, text] of Object.entries(withAgyToken(files))) {
    const p = path.resolve(home, rel)
    if (typeof text !== "string" || !p.startsWith(path.resolve(home) + path.sep)) throw new Error("that Google sign-in names a file outside its folder")
    mkdirSync(path.dirname(p), { recursive: true, mode: 0o700 })
    writeFileSync(p, text, { mode: 0o600 })
  }
}

/** the account a credential is for, when its token file says */
const emailIn = (credential: string): string | undefined => /"(?:id_token_)?email"\s*:\s*"([^"]+@[^"]+)"/.exec(Buffer.from(credential.slice(PREFIX.length), "base64").toString("utf8"))?.[1]

// ---- signing in ----
interface SignIn {
  /** Antigravity's login (antigravity.ts agyLogin), waiting for the code */
  login: ChildProcess
  /** everything it printed, both streams */
  out: string
  /** its exit code, once it has ended */
  exit?: number | null
  dir: string
  home: string
  back: string
  state: string
  timer: NodeJS.Timeout
  /** the agent VM's own browser for it, when it runs there */
  screen?: Screen
}
const waiting = new Map<string, SignIn>()
/** a person is part way through a sign-in here: its process is this VM's, so the VM stays */
export const googleSigningIn = () => waiting.size > 0

function end(id: string) {
  const s = waiting.get(id)
  if (!s) return
  waiting.delete(id)
  clearTimeout(s.timer)
  s.screen?.stop()
  if (s.exit === undefined) s.login.kill("SIGTERM")
  rmSync(s.dir, { recursive: true, force: true })
}

const until = async (ok: () => boolean, ms: number) => {
  for (let t = 0; t < ms && !ok(); t += 200) await new Promise((r) => setTimeout(r, 200))
}

export async function startGoogleSignIn(env: NodeJS.ProcessEnv, o: { screen?: boolean } = {}): Promise<{ id: string; url: string; screen: boolean }> {
  const dir = mkdtempSync(path.join(tmpdir(), "google-sign-in-"))
  const home = path.join(dir, ".gemini")
  mkdirSync(home, { mode: 0o700 })
  const id = randomBytes(12).toString("hex")
  let login: ChildProcess
  try {
    login = spawnAgy(env, home, dir, () => agyLogin(home))
  } catch (e) {
    rmSync(dir, { recursive: true, force: true })
    throw new Error(`Antigravity didn't start: ${(e as Error).message}`)
  }
  const s: SignIn = { login, out: "", dir, home, back: "", state: "", timer: setTimeout(() => end(id), 15 * 60_000) }
  waiting.set(id, s)
  login.stdout!.setEncoding("utf8").on("data", (c: string) => (s.out += c))
  login.stderr!.setEncoding("utf8").on("data", (c: string) => (s.out += c))
  login.stdin!.on("error", () => {})
  login.on("error", (e) => ((s.out += `\n${e.message}`), (s.exit ??= null)))
  login.on("exit", (code) => (s.exit = code))
  await until(() => !!linkIn(s.out) || s.exit !== undefined, 30_000)
  const link = linkIn(s.out)
  if (!link) {
    const why = tail(s.out)
    end(id)
    throw new Error(`Antigravity didn't print a Google sign-in link${why ? `: ${why}` : ""}`)
  }
  s.back = link.back
  s.state = link.state
  // the agent VM's own browser, when asked for and there is one; else the person signs in in theirs and pastes
  if (o.screen && canShow()) {
    try {
      s.screen = await openScreen(dir, link.url)
    } catch (e) {
      console.error(`raea-cloud: google sign-in ${id.slice(0, 6)}: no screen, the address is pasted instead:`, (e as Error).message)
    }
  }
  return { id, url: link.url, screen: !!s.screen }
}

/** the VNC port of a sign-in's own browser, while it's up */
export function screenPort(id: string): number | undefined {
  const s = waiting.get(id)
  return s?.screen?.up() ? s.screen.port : undefined
}

export async function finishGoogleSignIn(id: string, address?: string): Promise<{ credential: string; email?: string } | { pending: true }> {
  const s = waiting.get(id)
  if (!s) throw new Error("that sign-in has ended (they last 15 minutes): start again")
  // the agent VM's own browser: the address it landed on, once Google's last step has sent it to Antigravity's page; the
  // caller asks again while it hasn't
  const landed = () => s.screen?.pages().find((u) => u.startsWith(s.back + "?"))
  if (!address) await until(() => !!landed() || s.exit !== undefined, 25_000)
  const answer = address ? landedAnswer(address, s) : landed()
  if (!answer && s.exit === undefined) return { pending: true }
  if (answer && s.exit === undefined) {
    s.login.stdin!.write(answer + "\n")
    await until(() => s.exit !== undefined, 60_000)
  }
  const credential = s.exit === 0 ? packCredential(s.home) : undefined
  // its last line says why (above it are the link and its prompt)
  const why = tail(s.out, 1)
  console.log(`raea-cloud: google sign-in ${id.slice(0, 6)} ${credential ? "got a credential" : `no credential: ${why}`}`)
  end(id)
  if (!credential) throw new Error(`Google's sign-in didn't finish${why ? `: ${why}` : ""}`)
  return { credential, email: emailIn(credential) }
}

/** whether a credential (or a Gemini API key) gets an answer from Antigravity: one short turn in a folder of its own
 *  that's removed after; the models it offers that account, and the one it picked */
export async function checkGoogle(env: NodeJS.ProcessEnv, credential: string): Promise<{ ok: boolean; said: string; models: { id: string; name: string }[]; current?: string }> {
  const c = credential.trim()
  const key = API_KEY.test(c)
  if (!key && !c.startsWith(PREFIX)) throw new Error("that isn't a Google sign-in from raea cloud or a Gemini API key (AIza…)")
  const dir = mkdtempSync(path.join(tmpdir(), "google-check-"))
  const home = path.join(dir, ".gemini")
  mkdirSync(home, { mode: 0o700 })
  if (!key) unpackCredential(c, home)
  const agy = startAgy(env, home, dir, key ? { GEMINI_API_KEY: c } : {})
  let said = ""
  agy.onUpdate = (u) => {
    if (u?.sessionUpdate === "agent_message_chunk" && u.content?.type === "text") said += u.content.text ?? ""
  }
  const timer = setTimeout(() => agy.child.kill("SIGTERM"), 120_000)
  try {
    await initialize(agy)
    // with a good credential it signs in from the file; with none it says there's no browser to sign in with, which
    // means Google wants this account signed in again
    await agy.request("authenticate", { methodId: key ? "gemini-api-key" : "oauth-personal" }, 45_000).catch((e: Error) => Promise.reject(/no browser|not logged in/i.test(e.message) ? new Error("Google wants this account signed in again") : e))
    const s = await agy.request<{ sessionId: string; models?: { availableModels?: { modelId: string; name?: string }[]; currentModelId?: string } }>("session/new", { cwd: dir, mcpServers: [] })
    const models = (s.models?.availableModels ?? []).map((m) => ({ id: m.modelId, name: m.name ?? m.modelId }))
    await agy.request("session/prompt", { sessionId: s.sessionId, prompt: [{ type: "text", text: say("probe.ready") }] }, 90_000)
    said = said.replace(/\s+/g, " ").trim().slice(0, 400)
    return { ok: /ready/i.test(said), said, models, current: s.models?.currentModelId }
  } catch (e) {
    return { ok: false, said: (e as Error).message.slice(0, 400), models: [] }
  } finally {
    clearTimeout(timer)
    if (agy.child.exitCode === null) agy.child.kill("SIGTERM")
    rmSync(dir, { recursive: true, force: true })
  }
}
