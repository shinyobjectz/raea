// A dev server for the radically simple studio (Symphony's idea: the board is the instruction). Serves the page and
// ui.js (the component library), proxies /v1/* to the live raea cloud API with the staff token (which never reaches
// the page), and answers /search: the board searched by meaning, on the same Workers AI embeddings (bge-small) the
// Worker's model search uses, called over Cloudflare's REST API with wrangler's own login. Local only:
//   RAEA_CLOUD_TOKEN=$(doppler secrets get CLOUD_DEV_TOKEN --plain --project raea-cloud --config prd) RAEA_BOARD_HIDE=<ids> bun board-simple/server.ts
// The staff token reaches every customer, so RAEA_BOARD_HIDE names the workspaces this server keeps out of reach (ids,
// comma separated; empty for none): they are left out of every list it passes on, and a request for one is refused.
// It has no default, so that nobody starts the server on live data without saying which.
import { readFileSync } from "node:fs"
import { homedir } from "node:os"
import { hiddenIds, withoutHidden } from "./hidden"
import { effectsCatalog } from "./effectscatalog"
import { withCapabilities } from "./capabilities"
import { embed as zooEmbed, Refused } from "../../zoo/providers/cloudflare/workers-ai.ts"

const API = process.env.RAEA_CLOUD_API ?? "https://api.raea.cloud"
const TOKEN = process.env.RAEA_CLOUD_TOKEN
// RAEA_MOCK=<persona>: /v1/* is answered by the stand-in API (mock.ts), with no token and no network
const MOCK = process.env.RAEA_MOCK ? await import("./mock") : null
if (!TOKEN && !MOCK) throw new Error("set RAEA_CLOUD_TOKEN (the staff token), or RAEA_MOCK=<persona> for the stand-in API")
if (!MOCK && process.env.RAEA_BOARD_HIDE === undefined) throw new Error("set RAEA_BOARD_HIDE: the workspace ids this server keeps out of reach on the staff token, comma separated (empty for none)")
const HIDDEN = hiddenIds(process.env.RAEA_BOARD_HIDE)
const PORT = Number(process.env.PORT ?? 5190)
const CF_ACCOUNT = "6d4b74aeb10f455fbf88141901e7595d"
const here = import.meta.dir

const raea = (path: string, ws: string, init: RequestInit = {}) =>
  fetch(`${API}${path}`, { ...init, headers: { authorization: `Bearer ${TOKEN}`, "user-agent": "raea-board-dev", "x-raea-workspace": ws, ...(init.headers as Record<string, string>) } })

/* ---------- search by meaning ---------- */

const WRANGLER = `${homedir()}/Library/Preferences/.wrangler/config/default.toml`
const cfToken = () => /oauth_token = "([^"]+)"/.exec(readFileSync(WRANGLER, "utf8"))?.[1] ?? ""
// the zoo's Workers AI client (its model is raea/bge-small-en), on the account wrangler is signed in to, with its token
async function embed(texts: string[], again = true): Promise<number[][]> {
  try {
    return await zooEmbed(texts, { account: CF_ACCOUNT, token: cfToken() })
  } catch (e) {
    if (!(e instanceof Refused) || !again) throw e
    // wrangler's login lasts an hour; asking it who we are refreshes it
    await Bun.spawn(["npx", "wrangler", "whoami"], { cwd: `${here}/..`, stdout: "ignore", stderr: "ignore" }).exited
    return embed(texts, false)
  }
}

const STATE: Record<string, string> = {
  queued: "To do: waiting for the agent to start",
  working: "Working: the agent is on it right now",
  needs_you: "Needs you: waiting on your review, approval or sign-off",
  needs_info: "Needs you: missing a brief or information",
  failed: "Needs you: it failed and stopped, start it again",
  done: "Done: delivered and finished",
  delivered: "Done: delivered and finished",
}
/** what a project is about, as one passage */
function passage(p: any): string {
  const reports = (p.reports ?? []).slice(-2).map((r: any) => r.summary ?? "").join("\n")
  return [p.title, STATE[p.status] ?? p.status, p.waiting?.step, p.waiting?.summary, p.error, String(p.input ?? "").slice(0, 1500), reports.slice(0, 1500)]
    .filter(Boolean)
    .join("\n")
    .slice(0, 3500)
}
const cache = new Map<string, number[]>() // project id + passage -> its vector
const cos = (a: number[], b: number[]) => { let s = 0, x = 0, y = 0; for (let i = 0; i < a.length; i++) { s += a[i] * b[i]; x += a[i] * a[i]; y += b[i] * b[i] } return s / Math.sqrt(x * y) }

async function search(q: string, ws: string) {
  const list = (((await (await raea("/v1/projects?limit=100", ws)).json()) as any).data ?? []) as any[]
  const docs = list.map((p) => ({ p, text: passage(p) }))
  return rank(q, docs, INTENTS.filter(([re]) => re.test(q)).flatMap(([, states]) => states))
}

async function rank(q: string, docs: { p: any; text: string }[], want: string[]) {
  const key = (d: { p: any; text: string }) => `${d.p.id}|${Bun.hash(d.text)}`
  const missing = docs.filter((d) => !cache.has(key(d)))
  for (let i = 0; i < missing.length; i += 50) {
    const vs = await embed(missing.slice(i, i + 50).map((d) => d.text))
    missing.slice(i, i + 50).forEach((d, j) => cache.set(key(d), vs[j]))
  }
  const [qv] = await embed([`Represent this sentence for searching relevant passages: ${q}`])
  const words = q.toLowerCase().split(/\W+/).filter((w) => w.length > 2)
  const ranked = docs
    .map((d) => {
      const meaning = cos(qv, cache.get(key(d))!)
      const lower = d.text.toLowerCase()
      const hit = words.length ? words.filter((w) => lower.includes(w)).length / words.length : 0
      const inTitle = words.some((w) => String(d.p.title ?? d.p.name ?? "").toLowerCase().includes(w))
      const state = want.includes(d.p.status) ? 0.15 : 0
      return { id: d.p.id, state: state > 0, score: +(meaning + 0.12 * hit + (inTitle ? 0.08 : 0) + state).toFixed(3), meaning: +meaning.toFixed(3) }
    })
    .sort((a, b) => b.score - a.score)
  // a match is near the best one, and the best one has to mean something (bge-small: unrelated text scores ~0.3-0.45)
  const bar = Math.max(0.5, (ranked[0]?.score ?? 0) - 0.06)
  return ranked.map(({ state, ...h }) => ({ ...h, match: h.score >= bar || state }))
}
/** the workspace's libraries searched by meaning: each item as a passage (its name, type, the project it came from) */
async function searchLibrary(q: string, ws: string) {
  const [items, projects] = await Promise.all([
    raea("/v1/library?limit=500", ws).then((r) => r.json()).then((j: any) => j.data ?? []),
    raea("/v1/projects?limit=100", ws).then((r) => r.json()).then((j: any) => j.data ?? []),
  ])
  const title = new Map(projects.map((p: any) => [p.id, p.title]))
  const docs = (items as any[]).map((i) => ({ p: i, text: [i.name, i.type, i.kind === "delivery" ? "delivered final" : i.kind, i.status, title.get(i.project) ?? "", String(i.url ?? i.src ?? "").replace(/[?#].*/, "")].join("\n") }))
  return rank(q, docs, [])
}

/** status questions: what the words ask for, as project states */
const INTENTS: [RegExp, string[]][] = [
  [/waiting on (me|us)|needs? (me|us|you)|my turn|to (review|approve|sign)|approv|sign.?off/i, ["needs_you", "needs_info", "failed"]],
  [/deliver|finished|done|shipped|complete/i, ["done", "delivered"]],
  [/working|in progress|running|rendering|busy/i, ["working"]],
  [/fail|stuck|broke|error|stopped/i, ["failed", "stopped"]],
  [/missing|no brief|needs? (a )?brief|info/i, ["needs_info"]],
  [/queued|to ?do|not started|waiting to start/i, ["queued"]],
]

/* ---------- serving ---------- */

Bun.serve({
  // a chat's turn streams for minutes with quiet stretches: Bun's 10 s default cut them off ("Load failed")
  idleTimeout: 0,
  hostname: "127.0.0.1",
  port: PORT,
  async fetch(req) {
    const url = new URL(req.url)
    const ws = req.headers.get("x-raea-workspace") ?? url.searchParams.get("ws") ?? process.env.RAEA_BOARD_WS ?? "default"
    if (url.pathname === "/") return new Response(withCapabilities(readFileSync(`${here}/index.html`, "utf8")), { headers: { "content-type": "text/html; charset=utf-8" } })
    // the studio's form editor (Tiptap), one copy in shared/ for the site too: page.js imports ../vendor/tiptap.js
    // and its tool list (apps.js: each tool's own words for its containers and the changes that start work)
    if (url.pathname === "/document.js") return new Response(await (await import("./document-build")).documentBundle(), {headers:{"content-type":"text/javascript","cache-control":"no-store"}})
    if (url.pathname === "/studio/page.js" || url.pathname === "/studio/apps.js") return new Response(Bun.file(`${here}/shared${url.pathname}`), { headers: { "content-type": "text/javascript", "cache-control": "no-store" } })
    if (url.pathname === "/vendor/tiptap.js") return new Response(Bun.file(`${here}/shared/vendor/tiptap.js`), { headers: { "content-type": "text/javascript", "cache-control": "max-age=3600" } })
    // the React bundles (built into vendor/ by ai/, deck/ and raea3d/ build.ts; build.ts runs them)
    if (/^\/vendor\/ai(-home|-stage|-pages)?\/[\w.-]+\.(js|css)$/.test(url.pathname)) return new Response(Bun.file(`${here}${url.pathname}`), { headers: { "content-type": url.pathname.endsWith(".css") ? "text/css" : "text/javascript", "cache-control": "no-store" } })
    if (url.pathname === "/sprite.svg") return new Response(Bun.file(`${here}/sprite.svg`), { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } })
    if (url.pathname === "/vendor/tone.js") return new Response(Bun.file(`${here}/shared/vendor/tone.js`), { headers: { "content-type": "text/javascript", "cache-control": "max-age=3600" } })
    // the studio's pixel heads, shared rather than copied
    if (url.pathname === "/heads.js") return new Response(Bun.file(`${here}/shared/studio/heads.js`), { headers: { "content-type": "text/javascript" } })
    // the sprite-stacked bot (the site's own avatar, its gear, face and stacker) and three.js, which index.html's import
    // map names "three"; three.module.min.js imports ./three.core.min.js beside it
    if (/^\/js\/(avatar|gear|face|stack)\.js$/.test(url.pathname)) return new Response(Bun.file(`${here}/shared${url.pathname}`), { headers: { "content-type": "text/javascript", "cache-control": "no-store" } })
    if (/^\/vendor\/three\.(module|core)\.min\.js$/.test(url.pathname)) return new Response(Bun.file(`${here}/shared${url.pathname}`), { headers: { "content-type": "text/javascript", "cache-control": "max-age=3600" } })
    // the API's logo route (the studio's logos for tools Composio has no SVG for)
    if (url.pathname.startsWith("/logo/")) { const r = await fetch(`${API}${url.pathname}`); return new Response(r.body, { status: r.status, headers: { "content-type": r.headers.get("content-type") ?? "image/png", "cache-control": "max-age=86400" } }) }
    if (url.pathname === "/effectscatalog.js") return new Response(effectsCatalog(here), { headers: { "content-type": "text/javascript", "cache-control": "no-store" } })
    // spaces are the signed-in app's; the stand-in has them too (its other personas answer that they have none)
    if (MOCK && url.pathname === "/startup.js") return new Response(readFileSync(`${here}/startup.js`, "utf8").replace("!LOCAL && !DESKTOP && api(", "api("), { headers: { "content-type": "text/javascript", "cache-control": "no-store" } })
    if (url.pathname === "/assistant/index.js" || /^\/[a-z-]+\.js$/.test(url.pathname)) return new Response(Bun.file(`${here}${url.pathname}`), { headers: { "content-type": "text/javascript", "cache-control": "no-store" } })
    // the pages' own stylesheets (review.css, details.css), beside index.html's shell styles
    if (/^\/[a-z-]+\.css$/.test(url.pathname)) return new Response(Bun.file(`${here}${url.pathname}`), { headers: { "content-type": "text/css", "cache-control": "no-store" } })
    if (url.pathname.startsWith("/fonts/")) return new Response(Bun.file(`${here}/shared${url.pathname.replace(/\.\./g, "")}`))
    if (url.pathname === "/search") {
      const q = (url.searchParams.get("q") ?? "").trim()
      if (!q) return Response.json({ data: [] })
      try {
        return Response.json({ data: url.searchParams.get("scope") === "library" ? await searchLibrary(q, ws) : await search(q, ws) })
      } catch (e) {
        return Response.json({ error: { message: e instanceof Error ? e.message : String(e) } }, { status: 502 })
      }
    }
    if (MOCK && url.pathname === "/__mock/writes") return Response.json(MOCK.writes)
    if (MOCK && url.pathname === "/__mock/reset" && req.method === "POST") { MOCK.reset(); return Response.json({ ok: true }) }
    if (MOCK && url.pathname === "/__mock/arrive" && req.method === "POST") { const b = await req.json(); MOCK.arrive(b.ws, b.n); return Response.json({ ok: true }) }
    // cuts for the stand-in's projects from a folder of your own (RAEA_MOCK_MEDIA): media is never kept in git
    if (MOCK && process.env.RAEA_MOCK_MEDIA && /^\/mock-media\/[\w-]+\.\w+(\/|$)/.test(url.pathname)) return new Response(Bun.file(`${process.env.RAEA_MOCK_MEDIA}/${url.pathname.split("/")[2]}`))
    if (MOCK && url.pathname.startsWith("/mock-pic/")) { const n = Number(url.pathname.match(/(\d+)/)?.[1] ?? 0); return new Response(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 160"><rect width="90" height="160" fill="hsl(${n * 70 + 20} 55% 55%)"/><text x="45" y="86" font-size="28" text-anchor="middle" fill="#fff" font-family="sans-serif">${n + 1}</text></svg>`, { headers: { "content-type": "image/svg+xml" } }) }
    if (MOCK && url.pathname.startsWith("/v1/")) return MOCK.mockApi(req, url)
    if (url.pathname.startsWith("/v1/")) {
      if (HIDDEN.has(ws)) return Response.json({ error: { message: "this workspace is out of the dev server's reach (RAEA_BOARD_HIDE)" } }, { status: 403 })
      const headers: Record<string, string> = {}
      if (req.headers.get("content-type")) headers["content-type"] = req.headers.get("content-type")!
      const res = await raea(`${url.pathname}${url.search}`, ws, { method: req.method, headers, body: req.method === "GET" ? undefined : await req.arrayBuffer() })
      const type = res.headers.get("content-type") ?? "application/json"
      // the two lists that name every workspace (the switcher's and the admin page's) lose the hidden ones here
      if (HIDDEN.size && res.ok && req.method === "GET" && (url.pathname === "/v1/workspaces" || url.pathname === "/v1/admin/overview")) return Response.json(withoutHidden(await res.json(), HIDDEN))
      return new Response(res.body, { status: res.status, headers: { "content-type": type } })
    }
    return new Response("not here", { status: 404 })
  },
})
console.log(`board: http://127.0.0.1:${PORT}`)

/** the studio's editor styles: the question blocks, their handle and menus (studio.css, taken by its section comments) */
