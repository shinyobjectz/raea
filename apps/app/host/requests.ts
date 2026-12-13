import type { IncomingMessage, ServerResponse } from "node:http"
import { noteError } from "./bugs.ts"

// How the feed's host reads a request and answers it, so that no one request can take the host down (raea 0.1.4
// review: one malformed POST body to any /host/* route threw inside the request's "end" handler, outside any try, and
// the whole host stopped, every chat and render with it). A body that isn't JSON is the asker's mistake: 400. A route
// that throws answers 500 (or what its error says). And whatever still slips past (an error thrown in a callback, a
// promise nobody waited on) is logged and the host stays up.

/** An error that is the asker's: its status is what the host answers. */
export class BadRequest extends Error {
  readonly status = 400
}

/** A request's body as a JSON object (an empty one is {}); a body that isn't one rejects with a BadRequest. */
export function jsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((ok, no) => {
    let s = ""
    req.on("data", (c) => (s += c))
    req.on("error", no)
    req.on("end", () => {
      let v: unknown
      try {
        v = JSON.parse(s || "{}")
      } catch (e) {
        return no(new BadRequest(`the body isn't JSON: ${(e as Error).message}`))
      }
      if (!v || typeof v !== "object" || Array.isArray(v)) return no(new BadRequest("the body is a JSON object"))
      ok(v as Record<string, unknown>)
    })
  })
}

/** The status an error answers with: its own (a BadRequest's 400), else `otherwise`. */
export const statusOf = (e: unknown, otherwise: number) => {
  const s = (e as { status?: unknown } | undefined)?.status
  return typeof s === "number" && s >= 400 && s < 600 ? s : otherwise
}

/** A request whose route threw: answered with the error, unless an answer has already gone, in which case it's ended. */
export function failed(res: ServerResponse, e: unknown) {
  const err = e instanceof Error ? e : new Error(String(e))
  if (statusOf(err, 500) >= 500) noteError(err, "route")
  if (res.headersSent) return void (res.writableEnded || res.end())
  res.statusCode = statusOf(err, 500)
  res.end(err.message)
}

let guarded = false
/** Keeps the host up whatever slips past the routes: an uncaught error or a promise nobody caught is logged (and kept
 *  for a bug report, bugs.ts), never the end of the process. Once per process. */
export function keepUp(log: (what: string, e: unknown) => void = (what, e) => console.error(`raea host: ${what} (the host carries on):`, e)) {
  if (guarded) return
  guarded = true
  // the crash is still seen by uncaughtExceptionMonitor (telemetry.ts, server.ts): this only keeps the host up
  process.on("uncaughtException", (e) => log("an uncaught error", e))
  process.on("unhandledRejection", (e) => {
    log("a promise nobody caught", e)
    noteError(e instanceof Error ? e : { message: String(e) }, "rejection")
  })
}
