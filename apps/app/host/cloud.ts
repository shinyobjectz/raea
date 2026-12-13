// raea.app's raea cloud workspaces (docs/app-v3.md): signing in, keeping each workspace's session, and handing it to
// the page that runs cloud's dashboard in raea's window.
//
// Signing in: the page asks POST /host/cloud {op: "start"} and opens the link it gets in the person's browser, where
// they're already signed in to raea cloud: app.raea.cloud/#/link?port=<this host's>&state=<one-time>. There, on a
// click, the API hands the page a session of the app's own (POST /auth/app/hand), and the page posts it back here as a
// form (POST /host/cloud-signin: state, session, workspace, email), from raea cloud's own origin. The state must be one
// this host handed out in the last ten minutes, and is spent once used. The session goes in the keychain (service
// "raea-cloud", one entry per workspace, RAEA_CLOUD_KEYCHAIN overrides); the workspaces signed in (their id, the email,
// when: nothing secret) are ~/.raea/cloud.json (RAEA_CLOUD_FILE overrides).
//
// The page asks {op: "status"} for the list, {op: "sessions"} for the sessions to send (Authorization: Session ...),
// {op: "renew", workspace, session} when the API sent a renewed one back (x-raea-session), and {op: "signout",
// workspace}, {op: "media", url} for a cloud video's file on this computer (cloud-media.ts: the window's player
// opens files, not links), and {op: "editable", url, name} for a file opened in raea.app's editors from a review: its
// path under the feed's media folder (/media/<path>, where the editors read). Those are refused from any other web
// page (an Origin that isn't this host's).

import { randomBytes, timingSafeEqual } from "node:crypto"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import type { IncomingMessage, ServerResponse } from "node:http"
import { homedir } from "node:os"
import path from "node:path"
import { store, type Store } from "./secret-store.ts"
import { cloudMedia } from "./cloud-media.ts"

export interface CloudWorkspace {
  id: string
  email: string
  added: number
}

export const STUDIO = (process.env.RAEA_CLOUD_STUDIO ?? "https://app.raea.cloud/").replace(/\/?$/, "/")
export const CLOUD_API = (process.env.RAEA_CLOUD_API ?? "https://api.raea.cloud").replace(/\/$/, "")
const WS = /^[a-z0-9][a-z0-9_-]{0,62}$/
// a sealed session (auth.ts seal on the API): url-safe base64
const SESSION = /^[A-Za-z0-9_-]{24,8192}$/
const STATE_MS = 10 * 60_000

export function cloud(o: { port: () => number | undefined; keys?: Store; file?: string; now?: () => number; media?: (url: string) => Promise<string>; editable?: (url: string, name: string) => Promise<string> }) {
  const media = o.media ?? cloudMedia()
  const keys = o.keys ?? store(process.env.RAEA_CLOUD_KEYCHAIN ?? "raea-cloud")
  const file = o.file ?? process.env.RAEA_CLOUD_FILE ?? path.join(homedir(), ".raea", "cloud.json")
  const now = o.now ?? Date.now
  const pending = new Map<string, number>()

  const list = async (): Promise<CloudWorkspace[]> => {
    const v = JSON.parse(await readFile(file, "utf8").catch(() => "[]")) as unknown
    return Array.isArray(v) ? (v as CloudWorkspace[]).filter((w) => w && typeof w.id === "string" && WS.test(w.id)) : []
  }
  const save = async (l: CloudWorkspace[]) => {
    await mkdir(path.dirname(file), { recursive: true })
    await writeFile(file, JSON.stringify(l, null, 2))
  }
  const spend = (state: string): boolean => {
    for (const [s, until] of pending) if (until < now()) pending.delete(s)
    const a = Buffer.from(state)
    for (const s of pending.keys()) {
      const b = Buffer.from(s)
      if (a.length === b.length && timingSafeEqual(a, b)) {
        pending.delete(s)
        return true
      }
    }
    return false
  }

  return {
    async ask(b: { op?: string; workspace?: string; session?: string; url?: string; name?: string }): Promise<unknown> {
      // a cloud video for the window's player, which opens files: downloaded once, its path (cloud-media.ts)
      if (b.op === "media") return { file: await media(String(b.url ?? "")) }
      if (b.op === "editable") {
        if (!o.editable) throw Object.assign(new Error("this host opens no files in the editors"), { status: 501 })
        return { path: await o.editable(String(b.url ?? ""), String(b.name ?? "")) }
      }
      if (b.op === "start") {
        const port = o.port()
        if (!port) throw Object.assign(new Error("this host has no address yet"), { status: 503 })
        const state = randomBytes(24).toString("base64url")
        pending.set(state, now() + STATE_MS)
        return { url: `${STUDIO}#/link?port=${port}&state=${state}` }
      }
      if (b.op === "status") return { api: CLOUD_API, workspaces: await list(), waiting: [...pending.values()].some((t) => t > now()) }
      if (b.op === "sessions") {
        const out: Record<string, string> = {}
        for (const w of await list()) {
          const s = await keys.get(`session:${w.id}`)
          if (s) out[w.id] = s
        }
        return { api: CLOUD_API, sessions: out }
      }
      const ws = String(b.workspace ?? "")
      if (!WS.test(ws)) throw Object.assign(new Error("which workspace?"), { status: 400 })
      if (b.op === "renew") {
        if (!SESSION.test(String(b.session ?? ""))) throw Object.assign(new Error("that isn't a session"), { status: 400 })
        if (!(await list()).some((w) => w.id === ws)) throw Object.assign(new Error(`${ws} isn't signed in here`), { status: 404 })
        await keys.set(`session:${ws}`, String(b.session))
        return { ok: true }
      }
      if (b.op === "signout") {
        await keys.delete(`session:${ws}`).catch(() => {})
        await save((await list()).filter((w) => w.id !== ws))
        return { ok: true }
      }
      throw Object.assign(new Error(`no op ${b.op}`), { status: 400 })
    },

    /** POST /host/cloud-signin: raea cloud's page posting the app's session back (a form, from STUDIO's origin) */
    async receive(req: IncomingMessage, res: ServerResponse) {
      const page = (status: number, title: string, says: string) => {
        res.statusCode = status
        res.setHeader("content-type", "text/html; charset=utf-8")
        res.setHeader("cache-control", "no-store")
        res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title><body style="font:15px/1.5 -apple-system,system-ui,sans-serif;background:#f7f6f3;color:#141416;display:grid;place-items:center;min-height:90vh;margin:0"><div style="max-width:420px;text-align:center"><h1 style="font-size:19px;font-weight:600">${title}</h1><p style="color:#6b6a70">${says}</p></div>`)
      }
      if (req.method !== "POST") return page(405, "Nothing here", "Sign in from raea.app.")
      const origin = req.headers.origin ?? ""
      if (origin !== new URL(STUDIO).origin) return page(403, "That didn't come from raea cloud", "Sign in from raea.app: Add a cloud workspace.")
      const form = new URLSearchParams(await text(req, 32_768).catch(() => ""))
      const state = form.get("state") ?? "", session = form.get("session") ?? "", ws = form.get("workspace") ?? "", email = form.get("email") ?? ""
      if (!state || !spend(state)) return page(400, "This sign-in link has expired", "Go back to raea.app and choose Add a cloud workspace again.")
      if (!SESSION.test(session) || !WS.test(ws)) return page(400, "That sign-in didn't work", "raea cloud sent something raea.app couldn't read. Try again from raea.app.")
      await keys.set(`session:${ws}`, session)
      const l = (await list()).filter((w) => w.id !== ws)
      await save([...l, { id: ws, email: email.slice(0, 320), added: now() }])
      page(200, "raea.app is signed in", `raea.app can now open ${ws}. You can close this tab and go back to the app.`)
    },
  }
}

function text(req: IncomingMessage, max: number): Promise<string> {
  return new Promise((ok, no) => {
    let s = ""
    req.on("data", (c: Buffer) => {
      s += c
      if (s.length > max) no(new Error("too big"))
    })
    req.on("error", no)
    req.on("end", () => ok(s))
  })
}
