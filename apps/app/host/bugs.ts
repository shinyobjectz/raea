// Report a bug (Settings -> Debugging; Shane, 11-09: "a report a bug feature ... and send traces or session replay or
// something if on desktop"). raea's page is drawn by the engine, not a browser, so there's no DOM to replay; what's
// sent instead is the session's trail, kept here in memory and sent only with a report the person sends:
//   trail     the last 20 minutes of the page's /host/* calls: route, how long, its status (no bodies)
//   screens   the screens the person went through (the page's hash route), and when
//   errors    the page's and the host's uncaught errors, paths outside raea.app taken out (telemetry.ts scrub)
//   log       the last 300 lines of ~/Library/Logs/raea/app.log, the same way
//   this raea Settings -> Debugging's diagnostics (version, host, account login, link, updates)
// The page shows all of it before sending ("See what's sent") and the person can leave it off; then only their words,
// the version and macOS go. To raea-api POST /v1/bugs, which tells raea's admin agent (Shane hears by text).
//   POST /host/bug {op: "note", kind: "screen", to} | {op: "note", kind: "error", message, stack?, where?}
//   POST /host/bug {op: "preview"}                                   -> what "send" attaches
//   POST /host/bug {op: "send", text, diagnostics: boolean, page?}   -> {id}
import { closeSync, existsSync, openSync, readSync, statSync } from "node:fs"
import { API } from "./auth.ts"
import { scrub, system } from "./telemetry.ts"

const WINDOW_MS = 20 * 60_000
const KEEP = 400
const LOG_LINES = 300

type Call = { at: number; route: string; ms: number; status: number }
type Screen = { at: number; to: string }
type Err = { at: number; message: string; stack?: string; where?: string }

const calls: Call[] = []
const screens: Screen[] = []
const errors: Err[] = []
const recent = <T extends { at: number }>(a: T[]) => a.filter((x) => x.at > Date.now() - WINDOW_MS)
const push = <T,>(a: T[], x: T) => (a.push(x), a.length > KEEP && a.splice(0, a.length - KEEP))

/** a /host/* call done (server.ts): kept in memory for a report, never sent on its own */
export function noteCall(route: string, ms: number, status: number) {
  if (route === "/host/bug" || route.endsWith("/events")) return
  push(calls, { at: Date.now(), route, ms: Math.round(ms), status })
}

/** the host's own uncaught error (server.ts) */
export function noteError(e: { message?: string; stack?: string }, where = "host") {
  push(errors, { at: Date.now(), message: scrub(String(e.message ?? "")).slice(0, 500), stack: e.stack ? scrub(e.stack).slice(0, 4000) : undefined, where })
}

/** the log's last lines, private paths taken out */
function logTail(path: string): string[] {
  if (!existsSync(path)) return []
  const size = statSync(path).size
  const n = Math.min(size, 128 * 1024)
  const buf = Buffer.alloc(n)
  const fd = openSync(path, "r")
  try {
    readSync(fd, buf, 0, n, size - n)
  } finally {
    closeSync(fd)
  }
  return buf.toString("utf8").split("\n").slice(1).filter(Boolean).slice(-LOG_LINES).map((l) => scrub(l).slice(0, 600))
}

export function bugs(o: { token: () => Promise<string | null>; diag: () => Promise<Record<string, unknown>>; log: () => string }) {
  const app = () => ({ version: process.env.RAEA_APP_VERSION ?? "development", os: system() })

  async function attached() {
    const since = (at: number) => Math.round((at - Date.now()) / 1000) // seconds before now, negative
    const d = await o.diag().catch((e: Error) => ({ error: e.message }))
    // the diagnostics' account is a login and a device id; the log path is the person's home: kept as ~
    const diag = JSON.parse(scrub(JSON.stringify(d)))
    return {
      app: app(),
      at: new Date().toISOString(),
      diag,
      screens: recent(screens).map((s) => ({ s: since(s.at), to: s.to })),
      errors: recent(errors).map((e) => ({ s: since(e.at), where: e.where, message: e.message, stack: e.stack })),
      trail: recent(calls).map((c) => ({ s: since(c.at), route: c.route, ms: c.ms, status: c.status })),
      log: logTail(o.log()),
    }
  }

  return {
    async ask(b: { op?: string; kind?: string; to?: unknown; message?: unknown; stack?: unknown; where?: unknown; text?: unknown; diagnostics?: unknown; page?: unknown }) {
      if (b.op === "note") {
        if (b.kind === "screen" && typeof b.to === "string") {
          const to = b.to.slice(0, 120)
          if (screens.at(-1)?.to !== to) push(screens, { at: Date.now(), to })
        } else if (b.kind === "error") noteError({ message: String(b.message ?? ""), stack: typeof b.stack === "string" ? b.stack : undefined }, typeof b.where === "string" ? `page ${b.where.slice(0, 40)}` : "page")
        return { ok: true }
      }
      if (b.op === "preview") return attached()
      if (b.op === "send") {
        const text = typeof b.text === "string" ? b.text.trim() : ""
        if (!text) throw new Error("Say what went wrong first.")
        const t = await o.token().catch(() => null)
        if (!t) throw new Error("Sign in to raea to send a report (Settings → Account), or email hello@raea.io.")
        const diagnostics = b.diagnostics === true ? await attached() : undefined
        const r = await fetch(`${API()}/v1/bugs`, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${t}` },
          body: JSON.stringify({ text: text.slice(0, 5000), source: "desktop", app: app(), page: typeof b.page === "string" ? b.page.slice(0, 120) : undefined, diagnostics }),
          signal: AbortSignal.timeout(30_000),
        })
        const j = (await r.json().catch(() => ({}))) as { id?: string; message?: string }
        if (!r.ok || !j.id) throw new Error(j.message ?? `raea's server answered ${r.status}. Email hello@raea.io instead.`)
        return { id: j.id }
      }
      throw new Error("op: note, preview or send")
    },
  }
}
