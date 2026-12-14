import { existsSync, statSync } from "node:fs"
import { createServer } from "node:http"
import path from "node:path"
import { takeSystemProxy } from "./net-proxy.ts"
import { takeSystemFallback } from "./net-system.ts"
import { APP, MEDIA } from "./paths.ts"
import { sendFile } from "./send-file.ts"
import { host } from "./server.ts"

// A node: the feed's host on its own, with no dev server (raea-platform docs/nodes.feature ND1). It serves the built page (dist/,
// from `bun run build`), the media beside it (public/, where renders are written, read live so new renders play), and
// the host's /host/* routes. Run `node host/node.ts [--port N] [--link]` (RAEA_NODE_PORT; default 5180). It listens on
// this machine only. With --link it registers this machine as a node of the signed-in person (once, host/link.ts) and
// keeps a link to raea's relay, which is how the web app and the person's other devices reach it (ND2): never an open
// port. The device token is the Keychain's (host/auth.ts), or RAEA_API_TOKEN.

// RAEA_FEED_PAGE: the page's own folder first (the Tauri app's: its shell names where its built page is, src-tauri)
const ROOTS = [...(process.env.RAEA_FEED_PAGE ? [process.env.RAEA_FEED_PAGE] : []), path.join(APP, "dist"), path.join(APP, "public")]

/** The file a path names under dist/ or public/ (/media/* under MEDIA, wherever it is), or none; never outside them. */
function find(pathname: string): string | undefined {
  const rel = path.normalize(decodeURIComponent(pathname)).replace(/^([/\\]|\.\.[/\\])+/, "")
  const media = rel.startsWith(`media${path.sep}`) ? [{ root: MEDIA, rel: rel.slice("media/".length) }] : []
  for (const { root, rel: r } of media) {
    const file = path.join(root, r)
    if (file.startsWith(root) && existsSync(file) && statSync(file).isFile()) return file
  }
  for (const root of ROOTS) {
    const file = path.join(root, rel)
    if (file.startsWith(root) && existsSync(file) && statSync(file).isFile()) return file
  }
}

export function serve(port: number) {
  const h = host()
  // the host's own close (its local clouds, their box servers and agents), once: from the server's "close", or at once
  // from a stop (below), which must not wait on that event
  let closed = false
  const shutdown = () => {
    if (closed) return
    closed = true
    h.close()
  }
  const server = Object.assign(createServer((req, res) => {
    if (h.handle(req, res)) return
    const { pathname } = new URL(req.url ?? "/", "http://node")
    const file = find(pathname === "/" ? "index.html" : pathname) ?? (path.extname(pathname) ? undefined : find("index.html"))
    if (!file) return void ((res.statusCode = 404), res.end("not found"))
    sendFile(req, res, file)
  }), { reach: h.reach, shutdown })
  server.on("close", shutdown)
  // this machine only, except in a raea cloud node's container, where raea-api is the only way in (RAEA_NODE_HOST)
  const at = process.env.RAEA_NODE_HOST ?? "127.0.0.1"
  return new Promise<typeof server>((ok) => server.listen(port, at, () => void h.listening(`http://127.0.0.1:${port}`).then(() => ok(server))))
}

if (import.meta.main) {
  const i = process.argv.indexOf("--port")
  const port = Number(i > 0 ? process.argv[i + 1] : process.env.RAEA_NODE_PORT ?? 5180)
  if (!existsSync(path.join(APP, "dist/index.html"))) console.warn("no dist/index.html: run `bun run build` for the page; /host/* answers either way")
  // the Mac's web proxy, as a browser would take it (host/net-proxy.ts), before anything asks the network
  const proxied = process.platform === "darwin" ? takeSystemProxy() : undefined
  if (proxied) console.log(`[net] through the Mac's proxy ${proxied.https ?? proxied.http} (not for ${proxied.noProxy})`)
  // and raea's own hosts asked again through macOS's networking when Node's gets no answer (host/net-system.ts)
  if (process.platform === "darwin" && !process.env.RAEA_NO_SYSTEM_NET) takeSystemFallback()
  const server = await serve(port)
  console.log(`raea node on http://127.0.0.1:${port}`)
  // --link turns "Reach from the web" on (host/reach.ts), as the desktop's switch does
  if (process.argv.includes("--link")) await server.reach("on")
  // close() alone waits on kept-alive connections, the link's own requests to this server among them
  // and at most two seconds on: a request still under way (a still queued behind a heavy one) kept the host up after
  // the window closed, and raea-after.sh waits on it to swap in an update
  // The local box is stopped first, never only from the server's "close": that waits on every connection, an upgraded
  // one too, and the two seconds ran out first, so each quit left its box server (and the agents under it) running on
  // the workspace with no host (11-26: boxes from 09:15 and 15:04 still up at 15:30, parented to launchd)
  const stop = () => (server.shutdown(), server.close(() => process.exit(0)), server.closeAllConnections(), setTimeout(() => process.exit(0), 2000).unref())
  process.on("SIGINT", stop)
  process.on("SIGTERM", stop)
}
