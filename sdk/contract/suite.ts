// The contract's shared test suite (the plan: one suite run against every base): each route of api.ts asked of a base,
// as a caller would, and its answer held to the route. A base fails a route it answers "no route" (an error whose code
// is no_route, a base's answer to a route it doesn't serve) or doesn't answer by the deadline, and one it answers 2xx
// with what isn't the route's shape (JSON, a {data: [...]} list, an event stream). Any other refusal (a probe's
// made-up id not found, a body it finds wrong, a service the base has no key for) shows the route has a handler, which
// is what a probe can know. Each route is asked once: its :names filled by `params` (else "probe"; a base whose ids
// have a shape gives one of that shape), a JSON body for a method that takes one, a stream read only to its headers.
//   const results = await suite((req) => worker.fetch(req, env, ctx), { origin, params })
//   failures(results)   the routes that failed, each with why: [] when the base answers the contract
// The cloud's Worker runs it in raea-platform's gate (its test folder, at raea.pin), on raea.app's local cloud
// (apps/app/host/local-cloud), which is how a computer runs the same Worker.
import { ROWS, type Row } from "./src/api.ts"

export type Base = (req: Request) => Promise<Response>
export type Result = { route: Row; status: number | null; why: string | null }
export type Options = {
  /** the base's origin the requests are made on (default http://contract.test) */
  origin?: string
  /** headers every request carries: its key, its workspace */
  headers?: Record<string, string>
  /** a :name's value for a route (default "probe") */
  params?: (name: string, route: Row) => string
  /** a route's body (default {}) */
  body?: (route: Row) => unknown
  /** the routes asked (default every route) */
  only?: (route: Row) => boolean
  /** how long a route has to answer, in ms (default 15 s) */
  deadline?: number
}

const urlOf = (r: Row, o: Options) => (o.origin ?? "http://contract.test") + r[1].replace(/:(\w+)/g, (_, n: string) => encodeURIComponent(o.params?.(n, r) ?? "probe"))

/** one route asked of a base, and whether its answer is the route's */
export async function ask(base: Base, r: Row, o: Options = {}): Promise<Result> {
  const [method, , , shape] = r
  const signal = AbortSignal.timeout(o.deadline ?? 15_000)
  const has = method !== "GET" && method !== "DELETE"
  // held to the deadline whether or not the base heeds the signal
  const late = new Promise<never>((_, no) => signal.addEventListener("abort", () => no(new Error("deadline"))))
  const bounded = <T>(p: Promise<T>) => Promise.race([p, late])
  try {
    const res = await bounded(base(new Request(urlOf(r, o), { method, signal, headers: { ...(has ? { "content-type": "application/json" } : {}), ...o.headers }, body: has ? JSON.stringify(o.body?.(r) ?? {}) : undefined })))
    const type = res.headers.get("content-type") ?? ""
    const done = (why: string | null) => (res.body?.cancel().catch(() => {}), { route: r, status: res.status, why })
    if (res.ok && shape === "stream") return done(/event-stream/.test(type) ? null : `answered ${type || "no type"}, not an event stream`)
    if (res.ok && shape === "bytes") return done(null)
    const text = await bounded(res.text())
    const body = json(text)
    const code = (body as { error?: { code?: unknown } } | undefined)?.error?.code
    if (code === "no_route") return { route: r, status: res.status, why: `no route: ${(body as { error: { message?: string } }).error.message ?? ""}` }
    if (!res.ok) return { route: r, status: res.status, why: null }
    if (res.status === 204) return { route: r, status: res.status, why: shape === "json" ? null : "answered nothing" }
    if (body === undefined || typeof body !== "object" || body === null) return { route: r, status: res.status, why: `answered ${type || "no type"} that isn't a JSON object` }
    if (shape === "list" && !Array.isArray((body as { data?: unknown }).data)) return { route: r, status: res.status, why: "answered JSON without a data list" }
    return { route: r, status: res.status, why: null }
  } catch (e) {
    return { route: r, status: null, why: signal.aborted ? `no answer in ${o.deadline ?? 15_000} ms` : `failed: ${e instanceof Error ? e.message : String(e)}` }
  }
}

/** a body's JSON, or undefined when it isn't JSON */
function json(text: string): unknown {
  try {
    return text ? JSON.parse(text) : undefined
  } catch {
    return undefined
  }
}

/** every route of the contract asked of a base, one at a time (a base's own state moves with each) */
export async function suite(base: Base, o: Options = {}): Promise<Result[]> {
  const out: Result[] = []
  for (const r of ROWS) if (!o.only || o.only(r)) out.push(await ask(base, r, o))
  return out
}

/** the routes a base failed, as "METHOD /path: why" */
export const failures = (results: Result[]) => results.filter((x) => x.why).map((x) => `${x.route[0]} ${x.route[1]}: ${x.why}`)
