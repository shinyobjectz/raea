// raea's own hosts through macOS's networking when Node's fails (Shane 11-17: "This Mac couldn't reach raea.io
// (ERR_SSL_WRONG_VERSION_NUMBER)" on "Continue on raea.io", while the browser reached raea.io). Node's fetch has its
// own TLS, its own trusted certificates and no proxy but the one net-proxy.ts hands it, so a Mac whose network only
// lets traffic out the way the system sends it reached nothing: a proxy set by an automatic configuration file (PAC),
// a network that answers direct connections on port 443 with a block page of its own (the wrong-version error: plain
// HTTP where TLS was expected), or a company's inspecting proxy whose certificate is trusted in the Mac's keychain but
// not by Node. The browser goes the system's way, so it worked there and not here.
//
// When a request to a raea host fails with no answer at all, the host asks again through Foundation's URL loading (the
// one Safari uses: the system's proxies, PAC, VPN and trusted certificates, with the same certificate checks), run by
// osascript, which every Mac has. Once that has worked, raea's hosts go that way first for PREFER_MS. Only small
// requests are asked again (no body, or a text body): a stream or an upload fails as before.
import { execFile } from "node:child_process"

/** How long raea's hosts go the system's way first after it worked where Node's didn't. */
export const PREFER_MS = 5 * 60_000

/** One request, as the script reads it from stdin: the headers, the body as text, the reply's body as base64. */
interface Spec { url: string; method: string; headers: Record<string, string>; body?: string; timeout: number }
interface Reply { status?: number | string; headers?: Record<string, string>; body?: string; error?: string; code?: number | string }

// JXA: the spec on stdin (so a bearer token never shows in a process list), the reply as JSON on stdout. Cocoa, not
// Foundation: osascript's bridge leaves NSURLSession and NSMutableURLRequest out of Foundation's import.
const SCRIPT = `
ObjC.import("Cocoa")
function run() {
  const input = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile
  const spec = JSON.parse(ObjC.unwrap($.NSString.alloc.initWithDataEncoding(input, $.NSUTF8StringEncoding)))
  const req = $.NSMutableURLRequest.requestWithURLCachePolicyTimeoutInterval($.NSURL.URLWithString(spec.url), 1, spec.timeout)
  req.HTTPMethod = spec.method
  for (const k of Object.keys(spec.headers)) req.setValueForHTTPHeaderField(spec.headers[k], k)
  if (spec.body !== undefined && spec.body !== null) req.HTTPBody = $(spec.body).dataUsingEncoding($.NSUTF8StringEncoding)
  let out = null
  const task = $.NSURLSession.sharedSession.dataTaskWithRequestCompletionHandler(req, (data, resp, err) => {
    if (err && !err.isNil()) return (out = { error: ObjC.unwrap(err.localizedDescription), code: err.code })
    const headers = {}
    const h = resp.allHeaderFields
    for (const k of ObjC.deepUnwrap(h.allKeys)) headers[k] = ObjC.unwrap(h.objectForKey(k))
    out = { status: resp.statusCode, headers, body: data.isNil() ? "" : ObjC.unwrap(data.base64EncodedStringWithOptions(0)) }
  })
  task.resume
  const until = Date.now() + spec.timeout * 1000 + 2000
  while (out === null && Date.now() < until) $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(0.05))
  return JSON.stringify(out === null ? { error: "no answer in " + spec.timeout + " s" } : out)
}`

/** Runs the script with the spec on stdin; resolves with its stdout. A test hands in its own. */
export type Runner = (spec: string, signal?: AbortSignal) => Promise<string>

const osascript: Runner = (spec, signal) =>
  new Promise((ok, fail) => {
    const p = execFile("/usr/bin/osascript", ["-l", "JavaScript", "-e", SCRIPT], { maxBuffer: 64 << 20, signal }, (e, out) => (e ? fail(e) : ok(out)))
    p.stdin?.end(spec)
  })

/** A failure of the system's way, said as it said it. */
export class SystemNetError extends Error {
  readonly code?: string
  constructor(message: string, code?: string) {
    super(message)
    this.name = "SystemNetError"
    this.code = code
  }
}

const SKIP = new Set(["host", "content-length", "connection", "accept-encoding"])

/** One request through macOS's URL loading. Throws SystemNetError when it got no answer either. */
export async function systemFetch(url: string, init: RequestInit = {}, run: Runner = osascript): Promise<Response> {
  const headers: Record<string, string> = {}
  new Headers(init.headers).forEach((v, k) => void (SKIP.has(k) || (headers[k] = v)))
  const spec: Spec = { url, method: (init.method ?? "GET").toUpperCase(), headers, timeout: 20 }
  if (typeof init.body === "string") spec.body = init.body
  else if (init.body instanceof URLSearchParams) spec.body = init.body.toString()
  const out = await run(JSON.stringify(spec), init.signal ?? undefined)
  let r: Reply
  try {
    r = JSON.parse(out) as Reply
  } catch {
    throw new SystemNetError(`macOS's connection gave no reply (${out.slice(0, 120).trim() || "nothing"})`)
  }
  if (r.error || r.status === undefined) throw new SystemNetError(r.error ?? "no answer", r.code === undefined ? undefined : String(r.code))
  const status = Number(r.status)
  const body = [101, 204, 205, 304].includes(status) ? null : Buffer.from(r.body ?? "", "base64")
  return new Response(body, { status, headers: r.headers })
}

/** A request Node got no answer to at all (a refused, reset or untrusted connection), not one the caller gave up on. */
function unanswered(e: unknown, signal?: AbortSignal | null): boolean {
  if (signal?.aborted) return false
  const err = e as { name?: string; cause?: unknown }
  if (err?.name === "AbortError" || err?.name === "TimeoutError") return false
  return err instanceof TypeError && err.cause !== undefined
}

/** Whether a request can be asked again the system's way: raea's own hosts over https, with no body or a text one. */
function fallsBack(input: unknown, init: RequestInit | undefined, hosts: () => string[]): string | null {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : null
  if (!url) return null
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return null
  }
  if (u.protocol !== "https:") return null
  const host = u.hostname
  if (!hosts().some((h) => host === h || host.endsWith(`.${h}`))) return null
  const body = init?.body
  if (body !== undefined && body !== null && typeof body !== "string" && !(body instanceof URLSearchParams)) return null
  return url
}

export interface Fallback {
  fetch: typeof fetch
  /** when raea's hosts go the system's way first until (ms), 0 when they don't */
  preferring: () => number
}

/** fetch, with raea's hosts asked again the system's way when Node's connection gets no answer. `hosts` are the
 *  domains it covers (raea.io and RAEA_API's host). Node's error is what's thrown when both fail, with the system's
 *  reason beside it as `system`. */
export function withSystemFallback(base: typeof fetch, hosts: () => string[], run: Runner = osascript, log: (s: string) => void = console.warn): Fallback {
  let prefer = 0
  const wrapped = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = fallsBack(input, init, hosts)
    if (!url) return base(input, init)
    if (Date.now() < prefer) {
      try {
        return await systemFetch(url, init, run)
      } catch (e) {
        if (init?.signal?.aborted) throw e
        // the system's way stopped working too: Node's again, from here on
        prefer = 0
      }
    }
    try {
      return await base(input, init)
    } catch (e) {
      if (!unanswered(e, init?.signal)) throw e
      try {
        const r = await systemFetch(url, init, run)
        if (!prefer) log(`[net] Node's connection to ${new URL(url).host} failed (${(e as { cause?: { code?: string } }).cause?.code ?? (e as Error).message}); macOS's own reached it, so raea's hosts go that way for ${PREFER_MS / 60_000} minutes`)
        prefer = Date.now() + PREFER_MS
        return r
      } catch (s) {
        if (s instanceof SystemNetError) Object.assign(e as object, { system: s.message })
        throw e
      }
    }
  }) as typeof fetch
  return { fetch: wrapped, preferring: () => (Date.now() < prefer ? prefer : 0) }
}

/** The domains the fallback covers: raea.io's, and RAEA_API's host when it names another. */
export function raeaHosts(api = process.env.RAEA_API): string[] {
  const hosts = ["raea.io"]
  try {
    if (api) hosts.push(new URL(api).hostname)
  } catch {}
  return hosts
}

/** Installs the fallback as the host's fetch (macOS only: host/node.ts). */
export function takeSystemFallback(): Fallback {
  const f = withSystemFallback(globalThis.fetch.bind(globalThis), () => raeaHosts())
  globalThis.fetch = f.fetch
  return f
}
