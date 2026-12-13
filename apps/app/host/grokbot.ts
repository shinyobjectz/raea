// Grok Bot (xAI's desktop agent, made by Anysphere: /Applications/Grok Bot.app, bundle com.anysphere.sand) as an app
// raea connects to, not an AI raea runs (raea docs/skills.feature SK13). Read from its app.asar, 1.1.0 (11-14): Grok
// Bot has no ACP and no command line, and its agent works on a computer of its own in the cloud, so raea can't start
// it or give it a session. Its skills are held on that computer and its MCP servers on the person's account, a
// server's command running there, not here. What reaches this computer is its Execution on this computer (the Bot runs a
// command here), so raea gives it the raea skill, which says to run raea here, and opens Grok Bot's own links:
// POST /host/grokbot {op, ...}
//   find          -> Found   the app (RAEA_GROKBOT_APP names it, for tests; else /Applications or ~/Applications), its
//                    version, and from Grok Bot's own desktop-status.json in its Application Support folder
//                    (RAEA_GROKBOT_SUPPORT) whether it's signed in and running; nothing else of Grok Bot's is read
//   add           -> Added   `raea skills install --agent grokbot`: the skill staged here, and the links that finish it
//   open {url}    -> {opened, url}   one of Grok Bot's links (grokbot://app/v1/open, settings, prompt) or its download
//                    page, opened; under RAEA_NO_OPEN=1 recorded, never opened, so a test puts nothing on the screen
//   ask {text}    -> {url}   the link that opens Grok Bot with a message filled in, not sent (Open in Grok Bot)
import { execFile } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { readPrefs, writePref } from "./app-prefs.ts"
import { openCmd } from "./os-open.ts"

export const DOWNLOAD = "https://cursor.com/download/bot"

export interface Found {
  installed: boolean
  app?: string
  version?: string
  /** from Grok Bot's desktop-status.json: undefined when it has never written one */
  signedIn?: boolean
  running?: boolean
  /** the copy `add` staged, while it's there, and the message that has the Bot make the skill from it */
  skill?: { dir: string; at: number; make?: string }
}
export interface Added {
  said: string
  dir: string
  /** Execution on this computer, in Grok Bot's settings */
  settings: string
  /** the message that has the Bot make the skill from the staged copy */
  make: string
}

const apps = () => (process.env.RAEA_GROKBOT_APP ? [process.env.RAEA_GROKBOT_APP] : ["/Applications/Grok Bot.app", path.join(os.homedir(), "Applications/Grok Bot.app")])
const support = () => process.env.RAEA_GROKBOT_SUPPORT ?? path.join(os.homedir(), "Library/Application Support/Grok Bot")

/** A query value as Grok Bot builds its own links (encodeURIComponent), in grokbot://app/v1/ROUTE?KEY=VALUE. */
export const link = (route: string, key: string, value: string) => `grokbot://app/v1/${route}?${key}=${encodeURIComponent(value)}`

// Grok Bot's own checks on a link it's handed (its deep-link parser): printable ASCII, no fragment or backslash, at
// most 2048 characters, a known route; a prompt's text at most 1000 characters, with no control or format characters
const FORMAT = /[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u{E0000}-\u{E007F}]/u
const ROUTES: Record<string, string | null> = { "/v1/open": null, "/v1/settings": "id", "/v1/prompt": "text" }

/** Why Grok Bot would refuse a link, or null when it takes it. */
export function refused(url: string): string | null {
  if (url === DOWNLOAD) return null
  if (url.length > 2048) return "longer than 2048 characters"
  if (![...url].every((c) => c.charCodeAt(0) >= 33 && c.charCodeAt(0) <= 126)) return "not printable ASCII"
  if (url.includes("#") || url.includes("\\") || /%(?![0-9A-Fa-f]{2})/.test(url)) return "a fragment, backslash or broken escape"
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return "not a URL"
  }
  if (u.protocol !== "grokbot:" || u.host !== "app" || !(u.pathname in ROUTES)) return "not one of Grok Bot's links"
  const key = ROUTES[u.pathname]
  const keys = [...u.searchParams.keys()]
  if (keys.some((k) => k !== key) || new Set(keys).size !== keys.length) return "a query Grok Bot doesn't take"
  const v = key ? u.searchParams.get(key) : null
  if (key && !v?.trim()) return `no ${key}`
  if (key === "text" && (v!.length > 1000 || FORMAT.test(v!))) return "text over 1000 characters, or with control characters"
  if (key === "id" && !/^[a-z-]+$/.test(v!)) return "not a settings id"
  return null
}

/** The app's version, from its Info.plist (XML, as Electron writes it). */
function version(app: string): string | undefined {
  try {
    return readFileSync(path.join(app, "Contents/Info.plist"), "utf8").match(/<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/)?.[1]
  } catch {
    return undefined
  }
}

/** Grok Bot's own note of where it stands, {version: 1, pid, appVersion, startedAtMs, signedIn}: only those read. */
function status(): { signedIn?: boolean; running?: boolean } {
  try {
    const s = JSON.parse(readFileSync(path.join(support(), "desktop-status.json"), "utf8")) as { version?: unknown; pid?: unknown; signedIn?: unknown }
    if (s.version !== 1 || typeof s.signedIn !== "boolean") return {}
    let running = false
    if (typeof s.pid === "number" && s.pid > 0) {
      try {
        process.kill(s.pid, 0)
        running = true
      } catch (e) {
        running = (e as NodeJS.ErrnoException).code === "EPERM"
      }
    }
    return { signedIn: s.signedIn, running }
  } catch {
    return {}
  }
}

const run = (bin: string, args: string[]) =>
  new Promise<string>((ok, fail) =>
    execFile(bin, args, { env: process.env, maxBuffer: 4 << 20, timeout: 60_000 }, (e, out, err) =>
      e ? fail(new Error(String(err).trim() || String(out).trim() || e.message)) : ok(String(out)),
    ),
  )

export function grokBot(o: { raea?: () => string; exec?: typeof run } = {}) {
  const opened: string[] = []
  const exec = o.exec ?? run

  function find(): Found {
    const app = apps().find((a) => existsSync(path.join(a, "Contents/Info.plist")))
    if (!app) return { installed: false }
    const kept = readPrefs().grokbot as { dir?: unknown; at?: unknown; make?: unknown } | undefined
    const make = typeof kept?.make === "string" && !refused(kept.make) ? kept.make : undefined
    const skill = typeof kept?.dir === "string" && existsSync(path.join(kept.dir, "raea/SKILL.md")) ? { dir: kept.dir, at: Number(kept.at) || 0, ...(make && { make }) } : undefined
    return { installed: true, app, version: version(app), ...status(), ...(skill && { skill }) }
  }

  async function add(): Promise<Added> {
    const said = await exec((o.raea ?? (() => process.env.RAEA_BIN ?? "raea"))(), ["skills", "install", "--agent", "grokbot"]).catch((e: Error) => {
      throw new Error(/no agent "grokbot"/.test(e.message) ? "This raea's command line doesn't know Grok Bot yet. Update raea, then add it again." : `raea skills install: ${e.message.slice(0, 300)}`)
    })
    const dir = said.match(/the copy waits here: (.+?)\. No hooks/)?.[1]
    const settings = said.match(/grokbot:\/\/app\/v1\/settings\?\S+/)?.[0]
    const make = said.match(/grokbot:\/\/app\/v1\/prompt\?\S+/)?.[0]
    if (!dir || !settings || !make) throw new Error(`raea skills install said something raea can't read: ${said.slice(0, 300)}`)
    writePref("grokbot", { dir, at: Date.now(), make })
    return { said, dir, settings, make }
  }

  async function open(url: string) {
    const why = refused(url)
    if (why) throw new Error(`not a Grok Bot link raea opens (${why}): ${url.slice(0, 120)}`)
    opened.push(url)
    if (process.env.RAEA_NO_OPEN === "1") return { opened: false, url }
    const c = openCmd(url)
    await exec(c.bin, c.args)
    return { opened: true, url }
  }

  return {
    find,
    add,
    open,
    opened: () => [...opened],
    async ask(b: Record<string, unknown>) {
      if (b.op === "find") return find()
      if (b.op === "add") return add()
      if (b.op === "open") return open(String(b.url ?? ""))
      if (b.op === "ask") {
        const url = link("prompt", "text", String(b.text ?? "").trim())
        const why = refused(url)
        if (why) throw new Error(`Grok Bot wouldn't take that message: ${why}`)
        return { url }
      }
      if (b.op === "opened") return { opened: [...opened] }
      throw new Error(`no op ${b.op}: find, add, open, ask`)
    },
  }
}
