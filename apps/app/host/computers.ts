import { API } from "./auth.ts"
import { machineId } from "./machine.ts"
import { osWords } from "../src/lib/machine.ts"

// Settings › Computers (11-26, Shane: "i also have too many computers despite only ever using it from one"): the
// computers signed in as the person, asked of raea-api with this computer's device token so the page never holds it.
// POST /host/computers {op, ...}:
//   list                 -> {state: "ok", computers: [{id, name, online, last_seen, current, same_as_this, counted}], count,
//                           cap, plan}: count is what the plan counts (raea-api's), counted whether this one is in it
//                           | {state: "signed-out"}
//   rename {id, name}    -> the list again
//   remove {id}          -> the list again          that computer signed out (its token and relay link revoked)
//   merge {ids}          -> {ids}                   older sign-ins of this computer folded into it (raea-api keeps them)
//   unmerge {ids}        -> {ids}                   the merge undone
// The first list a host makes also tells raea-api which machine this is (POST /v1/devices/self), so its older sign-ins
// are told apart from other computers by that and not only by their name.

interface Device { id: string; name: string; online: boolean; last_seen: number | null; current: boolean; same_as_this?: boolean; kind?: string; node?: string | null }
const PLAN: Record<string, string> = { free: "Free", pro: "Pro", team: "Studio" }

export function computers(token: () => Promise<string | null>) {
  let told = false
  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const t = await token()
    if (!t) throw Object.assign(new Error("Sign in to raea first."), { signedOut: true })
    const host = new URL(API()).host
    const r = await fetch(`${API()}${path}`, { method, headers: { authorization: `Bearer ${t}`, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20_000) }).catch(() => null)
    if (!r) throw new Error(osWords(`Can't reach ${host}. Check this Mac's connection and try again.`))
    const j = (await r.json().catch(() => ({}))) as T & { message?: string; error?: string }
    if (!r.ok) throw new Error(j.message ?? j.error ?? `${host} refused the request (${r.status}).`)
    return j
  }
  async function list() {
    if (!(await token())) return { state: "signed-out" as const }
    if (!told) {
      told = true
      // an older raea-api has no such route: nothing to tell it, and the names still tell older sign-ins apart
      await machineId().then((machine) => call("POST", "/v1/devices/self", { machine })).catch(() => undefined)
    }
    const [{ devices }, billing] = await Promise.all([
      call<{ devices: Device[] }>("GET", "/v1/devices"),
      call<{ account: { plan: string; kind: string }; included: { devices: number }; usage: { devices: number } }>("GET", "/v1/billing").catch(() => null),
    ])
    // a computer counts against the plan while it's shown on raea.io (it has a node: raea-api billing/usage.ts), one
    // machine once; the count is raea-api's own, so this page and the limit never disagree
    const list = devices.filter((d) => d.kind !== "cloud").map(({ id, name, online, last_seen, current, same_as_this, node }) => ({ id, name, online, last_seen, current, same_as_this: !!same_as_this, counted: !!node }))
    return {
      state: "ok" as const,
      computers: list,
      count: billing?.usage.devices ?? list.filter((c) => c.counted).length,
      cap: billing?.included.devices ?? 1,
      plan: billing ? (billing.account.kind === "org" ? "Enterprise" : (PLAN[billing.account.plan] ?? billing.account.plan)) : "Free",
    }
  }
  const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && /^[0-9a-f-]{36}$/.test(x)) : [])
  const one = (v: unknown) => {
    if (typeof v !== "string" || !/^[0-9a-f-]{36}$/.test(v)) throw new Error("which computer?")
    return v
  }
  return {
    async ask(b: { op?: string; id?: unknown; ids?: unknown; name?: unknown }) {
      switch (b.op ?? "list") {
        case "list":
          return list()
        case "rename":
          await call("PATCH", `/v1/devices/${one(b.id)}`, { name: typeof b.name === "string" ? b.name : "" })
          return list()
        case "remove":
          await call("DELETE", `/v1/devices/${one(b.id)}`)
          return list()
        case "merge":
          return call<{ ids: string[] }>("POST", "/v1/devices/merge", { ids: ids(b.ids) })
        case "unmerge":
          return call<{ ids: string[] }>("POST", "/v1/devices/merge", { ids: ids(b.ids), undo: true })
      }
      throw new Error(`no computers op ${b.op}`)
    },
  }
}
