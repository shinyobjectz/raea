// Usage statistics and crash reports to raea-api (raea-api src/usage.ts; Shane, 11-08: "telemetry sending to our server
// ... where relevant or helpful", what's optional chosen in onboarding). The person chooses both on raea.io's Your Mac
// step, and changes them in raea.io/account or Settings -> Debugging (POST /host/telemetry {op: "share" | "set-share"}).
// raea-api checks the choice on every call too; what it answers (shared) is kept, so nothing is even queued once one is
// off. What's sent:
//   app_open    once a start: the app's version, macOS's, the chip, memory and cores
//   features    every 5 minutes, the page's /host/* routes since the last: how often each, its total ms, its errors
//               (a route's path only: no bodies, no projects, no files)
//               (a route only, up to its second slash: /host/look, never /host/look/<file>)
//   agent_turn  each AI turn: the AI's kind (claude, codex, kimi, ...: never the session's id, which names its project),
//               its ms, how it stopped (end_turn, cancelled, ...), and when it failed why (error: a class, command: the
//               program that wouldn't start)
//   agent_setup each time an AI is set up (Your AI) or started for a chat: its kind, how it went (ok, missing_cli,
//               no_node, auth_failed, no_answer, other), which part, its ms
//   milestone   once an install: first_project, first_turn_ok, first_render_ok, first_export, first_publish, with the
//               ms since raea was first opened here
//   render      a render's kind (video, game, export), ms, whether it worked and why not
//   update      raea updated (from, to) or failed to (to, error)
//   item_opened an item opened in the page: its type; action: a tool chosen, by its fixed name (POST /host/telemetry
//               {op: "event"})
//   crash       the host's uncaught error or a promise nobody caught: its message and stack with paths outside
//               raea.app taken out; written to ~/.raea/usage-queue.json as the host goes down and sent at the next start
//   page_error  the page's uncaught error, the same way (POST /host/telemetry {op: "error"})
//   engine_crash a raea engine run the app started (a render) that panicked or was killed
// Each batch carries this install's random id (~/.raea/install.json) and the start's session id. Signed out, only crash
// reports go, with the install id, to raea-api's /v1/usage/anon (docs/telemetry.feature TM3): a crash before sign-in,
// the Windows first run's, is seen too. Only raea.app sends (RAEA_APP_VERSION set); RAEA_TELEMETRY=0 turns it off, =1
// on in a dev host, whose rows raea-api marks as raea's own.
import { randomUUID } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { API } from "./auth.ts"

type Event = { name: string; at: number; data?: Record<string, unknown> }
type Shared = { usage: boolean; crashes: boolean }
const CRASHES = new Set(["crash", "page_error", "engine_crash"])
const RAEA_DIR = () => path.join(os.homedir(), ".raea")
const QUEUE = () => path.join(RAEA_DIR(), "usage-queue.json")
const EVERY = Number(process.env.RAEA_TELEMETRY_EVERY_MS) || 5 * 60_000

/** An error's text with every path that isn't inside raea.app taken out (a project, a client's folder, a file name). */
export function scrub(text: string, home = os.homedir()): string {
  const keep = (p: string) => {
    const i = p.indexOf("raea.app/Contents/")
    return i >= 0 ? p.slice(i) : "<path>"
  }
  return text
    // a quoted path first, spaces and all ('/Users/you/Acme Spring/brief.ts')
    .replace(/(['"`])((?:file:\/\/)?(?:~|\/)[^'"`\n]*)\1/g, (_m, q: string, p: string) => `${q}${keep(p)}${q}`)
    .replace(/(?:file:\/\/)?(?:~|\/(?:Users|private|var|tmp|Volumes|home|opt))[^\s'"`()<>,]*/g, keep)
    .split(home)
    .join("~")
    .slice(0, 6000)
}

// docs/telemetry.feature TM1: the AI a turn ran on, as its kind; raea-api keeps only these words too (usage.ts)
export const AGENT_KINDS = ["claude", "codex", "gemini", "kimi", "opencode", "antigravity", "goose", "cursor", "qwen", "copilot", "grok", "glm", "minimax", "deepseek"]
export const agentKind = (v: unknown) => {
  const s = typeof v === "string" ? v.toLowerCase() : ""
  return AGENT_KINDS.find((k) => s.includes(k)) ?? "other"
}
/** A /host/* path as its route, up to its second slash: /host/look/a.jpg is /host/look (no file name is sent). */
export const routeOf = (p: string) => (p.match(/^(\/[^/?#]*\/[^/?#]*)/)?.[1] ?? p.split(/[?#]/)[0]!).slice(0, 60)

/** What went wrong, as a class (never the words): for a failed turn, a setup, a render. */
export function errorClass(e: unknown): string {
  const m = e instanceof Error ? e.message : String((e as { message?: unknown })?.message ?? e ?? "")
  if (/\bENOENT\b/.test(m) && /spawn|start/i.test(m)) return "spawn_enoent"
  // a program a shell couldn't find (cmd.exe, sh): the same miss as a spawn's ENOENT, said in the shell's words
  if (/is not recognized as an internal or external command|command not found|No such file or directory.*\b(npx|npm|node)\b/i.test(m)) return "spawn_enoent"
  if (/panicked/.test(m)) return "panic"
  // what a computer refused, before the wider words below ("permission" and "certificate" would read as auth or
  // network, and until 11-29 all of these read as "other": 51 of Windows's 59 failed installs in two weeks)
  if (/\bENOSPC\b|no space left|not enough space|disk (is )?full/i.test(m)) return "no_space"
  if (/\bE(PERM|ACCES)\b|operation not permitted|access is denied|permission denied/i.test(m)) return "permission"
  if (/\bE(BUSY|NOTEMPTY|MFILE)\b|being used by another process|resource busy/i.test(m)) return "file_locked"
  if (/\bENAMETOOLONG\b|(path|file ?name) (is )?too long/i.test(m)) return "path_too_long"
  if (/SELF_SIGNED_CERT|UNABLE_TO_(GET_ISSUER_CERT|VERIFY_LEAF_SIGNATURE)|CERT_[A-Z_]+|\bcertificate\b/i.test(m)) return "certificate"
  if (/\bEINTEGRITY\b|integrity check(sum)? failed|sha(512|256) integrity/i.test(m)) return "integrity"
  if (/\bEBADENGINE\b|Unsupported engine|requires? Node(\.js)? /i.test(m)) return "node_version"
  if (/\bE404\b|404 Not Found.*registry|is not in (this|the npm) registry/i.test(m)) return "no_package"
  if (/\bEADDRINUSE\b|address already in use/i.test(m)) return "port_in_use"
  if (/its download stopped|nothing more came in/i.test(m)) return "stalled"
  if (/killed|\bSIG[A-Z]+\b|out of memory/i.test(m)) return "killed"
  if (/rate.?limit|\b429\b|quota|overloaded/i.test(m)) return "rate_limit"
  if (/auth|log ?in|sign(ed)? ?in|unauthori[sz]ed|\b40[13]\b|credential|api key/i.test(m)) return "auth"
  if (/ECONNREFUSED|ENOTFOUND|ECONNRESET|EAI_AGAIN|fetch failed|network|socket/i.test(m)) return "network"
  if (/timed? ?out|timeout/i.test(m)) return "timeout"
  if (/cancel|abort/i.test(m)) return "cancelled"
  if (/connection closed|has stopped|exited|not running/i.test(m)) return "closed"
  if (/^REFUSED|refused/i.test(m)) return "refused"
  return "other"
}
/** The program a spawn couldn't find ("spawn npx ENOENT" -> npx), by its name alone. */
export function commandOf(e: unknown): string | undefined {
  const m = e instanceof Error ? e.message : String(e ?? "")
  const c = m.match(/spawn (.+?) ENOENT/)?.[1]
  return c ? path.basename(c.replace(/\\/g, "/")).replace(/\.(cmd|exe|bat|ps1)$/i, "").slice(0, 40) : undefined
}

/** How an AI's setup or start failed, for usage statistics: a program missing (Node's npx or node: no_node; the AI's
 *  own: missing_cli), its login, or something else, with the error's class and the missing program's name. */
export function setupResult(e: unknown): { result: string; error: string; command?: string } {
  const error = errorClass(e), command = commandOf(e)
  const result = error === "spawn_enoent" ? (command && /^(npx|node|npm)$/i.test(command) ? "no_node" : "missing_cli") : error === "auth" ? "auth_failed" : "other"
  return { result, error, ...(command ? { command } : {}) }
}

const on = () => process.env.RAEA_TELEMETRY !== "0" && (!!process.env.RAEA_APP_VERSION || process.env.RAEA_TELEMETRY === "1")

let token: () => Promise<string | null> = async () => null
let shared: Shared = { usage: false, crashes: true } // usage only once turned on, crashes unless turned off (raea-api usage.ts, 11-11)
let queue: Event[] = []
let routes: Record<string, { n: number; ms: number; errors: number }> = {}
let timer: NodeJS.Timeout | undefined

const allowed = (name: string) => (CRASHES.has(name) ? shared.crashes : shared.usage)

/** One event, kept until the next send (none while its kind is turned off). */
export function track(name: string, data?: Record<string, unknown>) {
  if (!on() || !allowed(name)) return
  queue.push({ name, at: Date.now(), data })
  if (queue.length > 200) queue = queue.slice(-200)
}

/** A /host/* request done: its route's tally (sent as one features event). */
export function tally(route: string, ms: number, failed: boolean) {
  if (!on() || !shared.usage || route.endsWith("/events")) return
  const t = (routes[routeOf(route)] ??= { n: 0, ms: 0, errors: 0 })
  t.n++, (t.ms += Math.round(ms)), failed && t.errors++
}

/** An uncaught error, the host's or the page's: queued, and written down at once in case the host is going. */
export function crash(name: "crash" | "page_error" | "engine_crash", e: { message?: string; stack?: string; where?: string }) {
  if (!on() || !shared.crashes) return
  track(name, { message: scrub(String(e.message ?? "")).slice(0, 500), stack: e.stack ? scrub(e.stack) : undefined, where: e.where })
  try {
    mkdirSync(path.dirname(QUEUE()), { recursive: true })
    writeFileSync(`${QUEUE()}.tmp`, JSON.stringify(queue))
    renameSync(`${QUEUE()}.tmp`, QUEUE())
  } catch {}
}

// this install (a random id made the first time raea runs here, and when) and this start (docs/telemetry.feature TM3)
let mine: { id: string; at: number } | undefined
export function install(): { id: string; at: number } {
  if (mine) return mine
  const file = path.join(RAEA_DIR(), "install.json")
  try {
    const j = JSON.parse(readFileSync(file, "utf8")) as { id?: unknown; at?: unknown }
    if (typeof j.id === "string" && /^[a-f0-9-]{16,40}$/.test(j.id) && typeof j.at === "number") return (mine = { id: j.id, at: j.at })
  } catch {}
  mine = { id: randomUUID(), at: Date.now() }
  try {
    mkdirSync(RAEA_DIR(), { recursive: true })
    writeFileSync(file, JSON.stringify(mine))
  } catch {}
  return mine
}
export const SESSION = randomUUID()

/** The app as each batch names it: a dev host that turned telemetry on (RAEA_TELEMETRY=1) says it's raea's own, and a
 *  run in CI says so */
const appOf = () => ({
  version: process.env.RAEA_APP_VERSION ?? "development",
  os: system(),
  ...(!process.env.RAEA_APP_VERSION && process.env.RAEA_TELEMETRY === "1" ? { internal: true } : {}),
  ...(process.env.CI ? { ci: true } : {}),
})

/** Everything queued and tallied, to raea-api; kept for the next try when it can't be sent. Signed out, only crash
 *  reports go (to /v1/usage/anon, with the install id); the rest waits for a sign-in. */
export async function flush(): Promise<{ sent: number } | null> {
  if (!on()) return null
  if (Object.keys(routes).length && shared.usage) {
    queue.push({ name: "features", at: Date.now(), data: { routes } })
    routes = {}
  }
  if (!queue.length) return { sent: 0 }
  const t = await token().catch(() => null)
  const batch = (t ? queue : queue.filter((e) => CRASHES.has(e.name))).slice(0, 50)
  if (!batch.length) return null
  try {
    const r = await fetch(`${API()}/v1/usage${t ? "" : "/anon"}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(t ? { authorization: `Bearer ${t}` } : {}) },
      body: JSON.stringify({ app: appOf(), install: install().id, session: SESSION, events: batch }),
      signal: AbortSignal.timeout(15_000),
    })
    if (!r.ok) return null
    const j = (await r.json()) as { shared?: Shared }
    // what an account chose; an anonymous answer speaks for no one's choice
    if (t && j.shared) setShared(j.shared)
    queue = queue.filter((e) => !batch.includes(e))
    try {
      if (existsSync(QUEUE())) writeFileSync(QUEUE(), JSON.stringify(queue.filter((e) => CRASHES.has(e.name))))
    } catch {}
    return { sent: batch.length }
  } catch {
    return null
  }
}

/** A milestone, once an install (docs/telemetry.feature TM4): first_project, first_turn_ok, first_render_ok,
 *  first_export, first_publish, with the ms since raea first ran here. Kept as done only once it could be sent. */
const MILESTONES = new Set(["first_project", "first_turn_ok", "first_render_ok", "first_export", "first_publish"])
let reached: Set<string> | undefined
export function milestone(name: string) {
  if (!on() || !MILESTONES.has(name) || !allowed("milestone")) return
  const file = path.join(RAEA_DIR(), "milestones.json")
  if (!reached) {
    try {
      reached = new Set(JSON.parse(readFileSync(file, "utf8")) as string[])
    } catch {
      reached = new Set()
    }
  }
  if (reached.has(name)) return
  reached.add(name)
  track("milestone", { name, ms_since_install: Date.now() - install().at })
  try {
    mkdirSync(RAEA_DIR(), { recursive: true })
    writeFileSync(file, JSON.stringify([...reached]))
  } catch {}
}

/** A render the app ran (make.ts, reexport.ts): render {kind, ms, ok, error?}, its milestone when it worked, and an
 *  engine_crash when raea panicked or was killed (docs/telemetry.feature TM3, TM4). */
export function rendered(kind: "video" | "game" | "export", t0: number, e?: unknown) {
  const ms = Date.now() - t0
  if (!e) {
    track("render", { kind, ms, ok: true })
    return milestone(kind === "export" ? "first_export" : "first_render_ok")
  }
  const error = errorClass(e)
  track("render", { kind, ms, ok: false, error })
  if (error === "panic" || error === "killed") {
    const m = e instanceof Error ? e.message : String(e)
    crash("engine_crash", { message: (m.match(/panicked at[^\n]*/)?.[0] ?? m).slice(0, 300), where: kind })
  }
}

/** The choice as raea-api last said it: anything queued of a kind now off is dropped. */
export function setShared(s: Shared) {
  shared = s
  queue = queue.filter((e) => allowed(e.name))
  if (!s.usage) routes = {}
}

let macosVersion: string | undefined
/** macOS's version, as "26.1"; off the Mac, the kernel's release */
export function macos() {
  if (macosVersion) return macosVersion
  if (process.platform !== "darwin") return (macosVersion = os.release())
  try {
    macosVersion = readFileSync("/System/Library/CoreServices/SystemVersion.plist", "utf8").match(/<key>ProductVersion<\/key>\s*<string>([^<]+)/)?.[1] ?? os.release()
  } catch {
    macosVersion = os.release()
  }
  return macosVersion
}

/** The system and its version, as usage and bug reports name it (bugs.ts too): "macOS 26.1", "Windows 10.0.26100",
 *  "Linux 6.8.0-49-generic". Every report said macOS before the Windows and Linux apps (11-10). */
export function system(platform: NodeJS.Platform = process.platform) {
  return `${platform === "darwin" ? "macOS" : platform === "win32" ? "Windows" : platform === "linux" ? "Linux" : platform} ${macos()}`
}

/** Whether sharing is this account's plan's (raea-api usage.ts sharingRequired, 11-13: Free outside the EU, EEA, UK and
 *  Switzerland), and the note raea-api gives to show beside the switches; null before raea-api has said. */
type Rule = { required: boolean; note: string | null }
let rule: Rule = { required: false, note: null }
type Onboarding = { state?: { answers?: Record<string, unknown> } | null; sharing?: Rule }

/** The two choices from an /v1/onboarding answer, read as raea-api's shared() reads them (usage only once turned on,
 *  crashes unless turned off; both on where sharing is the plan's), and its rule kept. */
function read(j: Onboarding): Shared {
  const a = j.state?.answers ?? {}
  rule = { required: j.sharing?.required === true, note: j.sharing?.note ?? null }
  return rule.required ? { usage: true, crashes: true } : { usage: a.share_usage === true, crashes: a.share_crashes !== false }
}

/** The person's two choices from their onboarding answers on raea-api. */
async function chosen(t: string): Promise<Shared> {
  const r = await fetch(`${API()}/v1/onboarding`, { headers: { authorization: `Bearer ${t}` }, signal: AbortSignal.timeout(15_000) })
  if (!r.ok) throw new Error(`raea answered ${r.status}`)
  return read((await r.json()) as Onboarding)
}

/** At start: the choices as raea-api has them, kept as they are when there's no sign-in or raea can't be reached. */
async function learn() {
  const t = await token().catch(() => null)
  if (t) await chosen(t).then(setShared, () => {})
}

/** The host started: last run's crash (if any) queued, app_open, a send every 5 minutes, and the host's own crashes. */
export function start(o: { token: () => Promise<string | null> }) {
  token = o.token
  if (!on() || timer) return
  try {
    const kept = JSON.parse(readFileSync(QUEUE(), "utf8")) as Event[]
    if (Array.isArray(kept)) queue.push(...kept.filter((e) => e && typeof e.name === "string").slice(-20))
  } catch {}
  // usage starts off (11-11), so the person's choice is learned before app_open is queued: one who turned usage on is
  // counted from the first start, and nothing of theirs is queued before raea says so
  install()
  void learn().then(() => {
    track("app_open", { version: process.env.RAEA_APP_VERSION ?? "development", os: system(), ...(process.platform === "darwin" ? { macos: macos() } : {}), arch: os.arch(), chip: os.cpus()[0]?.model, cores: os.cpus().length, memory_gb: Math.round(os.totalmem() / 1024 ** 3) })
    updatedSince()
  })
  // the monitor sees an uncaught error without changing what Node does with it (requests.ts keepUp: the host logs it
  // and carries on)
  process.on("uncaughtExceptionMonitor", (e) => crash("crash", { message: e?.message, stack: e?.stack, where: "host" }))
  // a promise nobody caught (requests.ts keepUp logs it and the host carries on): reported as a crash too (TM3)
  process.on("unhandledRejection", (e) => crash("crash", { message: e instanceof Error ? e.message : String(e), stack: e instanceof Error ? e.stack : undefined, where: "rejection" }))
  setTimeout(() => void flush(), Math.min(20_000, EVERY)).unref()
  timer = setInterval(() => void flush(), EVERY)
  timer.unref()
}

/** update: this start runs another version than the last one did (raea updated), told once (docs/telemetry.feature TM4). */
function updatedSince() {
  const now = process.env.RAEA_APP_VERSION
  if (!now) return
  const file = path.join(RAEA_DIR(), "usage-version.json")
  let was: string | undefined
  try {
    was = (JSON.parse(readFileSync(file, "utf8")) as { version?: string }).version
  } catch {}
  if (was === now) return
  if (was) track("update", { from: was.slice(0, 40), to: now.slice(0, 40), ok: true })
  try {
    writeFileSync(file, JSON.stringify({ version: now }))
  } catch {}
}

/** An update that failed to come in (update.ts): to which version, and why as a class. */
export function updateFailed(to: string | undefined, e: unknown) {
  track("update", { from: (process.env.RAEA_APP_VERSION ?? "development").slice(0, 40), ...(to ? { to: to.slice(0, 40) } : {}), ok: false, error: errorClass(e) })
}

// what the page may send as usage (POST /host/telemetry {op: "event"}): an item opened by its type, a tool by its
// fixed name, a milestone; each a word, nothing the person wrote
const PAGE_EVENTS = new Set(["item_opened", "action", "milestone"])
const WORD = /^[\w:.-]{1,60}$/

/** The page's ask (server.ts /host/telemetry): its own uncaught errors, its usage events, and the Settings switches. */
export async function ask(b: { op?: string; message?: string; stack?: string; where?: string; usage?: boolean; crashes?: boolean; name?: string; data?: Record<string, unknown> }): Promise<unknown> {
  if (b.op === "error") return crash("page_error", { message: b.message, stack: b.stack, where: b.where ?? "page" }), { ok: true }
  if (b.op === "event") {
    const name = String(b.name ?? ""), d = b.data ?? {}
    if (!PAGE_EVENTS.has(name)) throw new Error(`not a page event: ${name}`)
    if (name === "milestone") return milestone(String(d.name ?? "")), { ok: true }
    const word = name === "item_opened" ? d.type : d.name
    if (typeof word !== "string" || !WORD.test(word)) throw new Error("a page event names one word")
    track(name, name === "item_opened" ? { type: word, ...(typeof d.template === "string" && WORD.test(d.template) ? { template: d.template } : {}) } : { name: word })
    return { ok: true }
  }
  const t = await token().catch(() => null)
  if (b.op === "share") {
    if (!t) return { signedIn: false, ...shared, ...rule }
    setShared(await chosen(t))
    return { signedIn: true, ...shared, ...rule }
  }
  if (b.op === "set-share") {
    if (!t) throw new Error("Sign in to change what raea sends.")
    const next = { usage: b.usage ?? shared.usage, crashes: b.crashes ?? shared.crashes }
    const r = await fetch(`${API()}/v1/onboarding`, {
      method: "PUT",
      headers: { "content-type": "application/json", authorization: `Bearer ${t}` },
      body: JSON.stringify({ answers: { share_usage: next.usage, share_crashes: next.crashes } }),
      signal: AbortSignal.timeout(15_000),
    })
    if (!r.ok) throw new Error(`raea answered ${r.status}`)
    // what raea-api now holds, not what was asked: where sharing is the plan's, both stay on
    const j = (await r.json().catch(() => null)) as Onboarding | null
    setShared(j?.state ? read(j) : next)
    return { signedIn: true, ...shared, ...rule }
  }
  throw new Error(`unknown op ${b.op}`)
}
