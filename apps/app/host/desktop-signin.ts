// Signing this device in with Google or Apple (raea docs/onboarding.feature OB-E1; raea-api src/desktop.ts), as RFC 8252
// asks of native apps: a listener on this computer's loopback address for one answer, the provider's sign-in opened in the
// browser through raea-api with the SHA-256 of a secret made here (PKCE), and the one-time code that comes back to the
// listener swapped, with that secret, for this computer's device token. Nothing to type or press besides the sign-in itself.
// The listener takes one answer carrying this sign-in's own state and closes; it gives up after ten minutes.

import { createHash, randomBytes } from "node:crypto"
import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import { machineId } from "./machine.ts"

export type Signed = { token: string; device: string; user: { id: string; email: string } }

const TTL_MS = 10 * 60_000
const PATH = "/raea/signed-in"
const b64url = (b: Buffer) => b.toString("base64url")

/** The page the browser shows at the end: what happened, in raea's colours. */
function page(res: ServerResponse, status: number, title: string, line: string) {
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
  res.writeHead(status, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer" })
  res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(title)}</title>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#111113;color:#f2f2f2;font:15px/1.5 -apple-system,system-ui,sans-serif">
<main style="max-width:380px;padding:24px"><h1 style="font-size:22px;font-weight:500;margin:0 0 8px">${esc(title)}</h1><p style="margin:0;color:#bdbdbd">${esc(line)}</p></main>`)
}

/** A one-answer listener on this device's loopback address for a PKCE sign-in in the browser (RFC 8252): `url` builds
 *  the page to open from the redirect, the challenge and the state; `exchange` swaps the code that comes back, with the
 *  verifier, for what the sign-in gives. Google and Apple through raea-api use it, and OpenRouter's key (openrouter.ts). */
export async function loopbackSignIn<T>(o: {
  url: (q: { redirect: string; challenge: string; state: string }) => string | Promise<string>
  exchange: (code: string, verifier: string) => Promise<T>
  done: { title: string; line: string }
  /** "localhost" for a service that asks for that name (OpenRouter); raea-api's own check wants 127.0.0.1 */
  host?: "127.0.0.1" | "localhost"
  ttlMs?: number
}) {
  const verifier = b64url(randomBytes(32))
  const challenge = b64url(createHash("sha256").update(verifier).digest())
  const state = b64url(randomBytes(16))
  let settle!: { ok: (t: T) => void; no: (e: Error) => void }
  const done = new Promise<T>((ok, no) => (settle = { ok, no }))
  // an answer that comes before anyone asks (or after they stopped asking) isn't an unhandled rejection
  done.catch(() => {})
  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1")
    // only this sign-in's answer; anything else on this port is turned away and the listener keeps waiting
    if (url.pathname !== PATH || url.searchParams.get("state") !== state) return page(res, 404, "Not this sign-in", "Go back to raea and start signing in again.")
    stop()
    const error = url.searchParams.get("error")
    const code = url.searchParams.get("code")
    if (error || !code) {
      page(res, 400, "Couldn't sign in", error ?? "No sign-in came back.")
      return settle.no(new Error(error ?? "No sign-in came back. Try again."))
    }
    try {
      const t = await o.exchange(code, verifier)
      page(res, 200, o.done.title, o.done.line)
      settle.ok(t)
    } catch (e) {
      page(res, 502, "Couldn't sign in", (e as Error).message)
      settle.no(e as Error)
    }
  }
  const servers = [createServer(handle)]
  await new Promise<void>((ok, no) => servers[0].once("error", no).listen(0, "127.0.0.1", () => ok()))
  const port = (servers[0].address() as { port: number }).port
  // "localhost" may reach the IPv6 loopback first: listen there too, on the same port, when it's free
  if (o.host === "localhost") {
    const six = createServer(handle)
    await new Promise<void>((ok) => six.once("error", () => ok()).listen(port, "::1", () => (servers.push(six), ok())))
  }
  const timer = setTimeout(() => (stop(), settle.no(new Error("The sign-in took longer than ten minutes. Try again."))), o.ttlMs ?? TTL_MS)
  function stop() {
    clearTimeout(timer)
    for (const s of servers) (s.close(), s.closeIdleConnections?.())
  }
  // a service that registers this redirect first (made.app's dynamic registration) builds its page asynchronously
  const url = await Promise.resolve(o.url({ redirect: `http://${o.host ?? "127.0.0.1"}:${port}${PATH}`, challenge, state })).catch((e: Error) => (stop(), Promise.reject(e)))
  return {
    url,
    expires: Date.now() + (o.ttlMs ?? TTL_MS),
    done,
    /** gives up on this sign-in (a new one started, or the person went back) */
    cancel: () => (stop(), settle.no(new Error("cancelled"))),
  }
}

/** Starts a sign-in to raea: the URL to open in the browser, and the device token once it's done (or why it isn't). */
export function desktopSignIn(o: { api: string; provider: "google" | "apple"; deviceName: string; fetch?: typeof fetch; ttlMs?: number }) {
  const go = o.fetch ?? fetch
  return loopbackSignIn<Signed>({
    ttlMs: o.ttlMs,
    done: { title: "Signed in to raea", line: "You can close this tab and go back to raea." },
    url: ({ redirect, challenge, state }) => `${o.api}/auth/${o.provider}/desktop?${new URLSearchParams({ redirect, challenge, state, device_name: o.deviceName })}`,
    async exchange(code, verifier) {
      // which machine this is, so signing in again here is the same computer (machine.ts)
      const machine = await machineId().catch(() => undefined)
      const r = await go(`${o.api}/auth/desktop/token`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code, verifier, machine }), signal: AbortSignal.timeout(15_000) })
      const j = (await r.json().catch(() => ({}))) as Partial<Signed> & { message?: string }
      if (!r.ok || !j.token || !j.user) throw new Error(j.message ?? `raea answered ${r.status}`)
      return j as Signed
    },
  })
}
