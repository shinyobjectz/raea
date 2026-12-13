// A playable ad's page, played in the feed (raea integrations/playable/specs/playables.feature PA16): the .html `raea playable` exported,
// posted as a play item (`raea show PAGE.html`) and copied under the media folder. The page is served here, not as
// media, under a policy of its own: its inline script runs, it reaches no network, and `sandbox allow-scripts` gives
// it an opaque origin, so it can't touch the feed's storage or the host's routes even though it's on the same origin.
// raea cloud's review plays the same page the same way on a host of its own (raea-platform harness/play.ts).
import { existsSync, readFileSync, statSync } from "node:fs"
import type { IncomingMessage, ServerResponse } from "node:http"
import path from "node:path"

export const PLAY_CSP = [
  "sandbox allow-scripts",
  "default-src 'none'",
  "script-src 'unsafe-inline' 'wasm-unsafe-eval'",
  "style-src 'unsafe-inline'",
  "img-src data: blob:",
  "font-src data:",
  "media-src data: blob:",
  "connect-src 'none'",
  "frame-ancestors 'self'",
].join("; ")

/** The page a media path names: an .html under the media folder's renders/, or a refusal */
export function playableFile(media: string, root: string): string {
  const rel = path.normalize(media.replace(/^\/?media\//, "")).replace(/^([/\\]|\.\.[/\\])+/, "")
  const file = path.join(root, rel)
  if (!/\.html?$/i.test(file)) throw new Error("a playable is an .html page")
  if (!file.startsWith(path.join(root, "renders") + path.sep) || !existsSync(file) || !statSync(file).isFile()) throw new Error("this playable isn't on this machine")
  return file
}

/** GET /host/playable?media=renders/NAME.html: the page under PLAY_CSP */
export function servePlayable(req: IncomingMessage, res: ServerResponse, root: string) {
  const q = new URL(req.url ?? "/", "http://host").searchParams
  let file: string
  try {
    file = playableFile(q.get("media") ?? "", root)
  } catch (e) {
    res.statusCode = 404
    return void res.end((e as Error).message)
  }
  res.writeHead(200, { "content-type": "text/html; charset=utf-8", "content-security-policy": PLAY_CSP, "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "cache-control": "no-store" })
  res.end(req.method === "HEAD" ? undefined : readFileSync(file))
}
