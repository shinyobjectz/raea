import { statfs } from "node:fs/promises"
import { homedir } from "node:os"
import { API } from "./auth.ts"
import { osWords } from "../src/lib/machine.ts"

// The plan, for Settings (docs/app.feature AP7): raea-api's billing (~/raea apps/site/api src/billing/) asked with
// this machine's device token, so the page never holds it. POST /host/billing {op, ...}:
//   status                     -> the account's plan, what it includes, this month's usage, the bars
//   checkout {plan}            -> {url}  Stripe Checkout, opened in the browser
//   portal                     -> {url}  Stripe's portal (card, invoices, cancel)
//   limit {cents}              -> {limit_cents}  the spend limit past what's included
// A refusal comes back as the API's message. status says {state: "signed-out"} with no device token, and
// {state: "unavailable"} while raea-api has no billing (a 404: it's built but not deployed, 11-04), so the page shows
// either as what it is rather than an error. status also says this computer's own disk, {disk: {free, total}} in bytes: Pro
// is offered when the disk runs low (src/onboarding/moments.ts), never for raea storage Free doesn't include.

/** This computer's disk, where the home folder is: what's free and what there is, in bytes. */
export async function disk(): Promise<{ free: number; total: number } | undefined> {
  const s = await statfs(homedir()).catch(() => undefined)
  return s && { free: s.bavail * s.bsize, total: s.blocks * s.bsize }
}

export function billing(token: () => Promise<string | null>) {
  async function call(method: string, path: string, body?: unknown) {
    const t = await token()
    if (!t) throw new Error("Sign in to raea first (Settings → Account).")
    const host = new URL(API()).host
    const r = await fetch(`${API()}${path}`, { method, headers: { authorization: `Bearer ${t}`, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20_000) }).catch(() => null)
    if (!r) throw new Error(osWords(`Can't reach ${host}. Check this Mac's connection and try again.`))
    const j = (await r.json().catch(() => ({}))) as { message?: string; error?: string }
    if (r.status === 404) throw Object.assign(new Error("Plans aren't available yet."), { unavailable: true })
    if (!r.ok) throw new Error(j.message ?? j.error ?? `${host} refused the request (${r.status}).`)
    return j
  }
  return {
    async ask(b: { op?: string; plan?: string; cents?: number }) {
      if (!b.op || b.op === "status") {
        if (!(await token())) return { state: "signed-out" }
        const d = await disk()
        return call("GET", "/v1/billing").then((s) => ({ state: "ok", ...s, disk: d }), (e: Error & { unavailable?: boolean }) => {
          if (e.unavailable) return { state: "unavailable" }
          throw e
        })
      }
      if (b.op === "checkout") return call("POST", "/v1/billing/checkout", { plan: b.plan })
      if (b.op === "portal") return call("POST", "/v1/billing/portal", {})
      if (b.op === "limit") return call("PUT", "/v1/billing/limit", { cents: b.cents })
      throw new Error(`no billing op ${b.op}`)
    },
  }
}
