// What every page of the dashboard shares, without the dashboard: the API and how it's reached, the workspace it's in,
// and the few helpers every module draws with (esc, md, ago). app.js re-exports all of it, so a page imports it from
// either; the review (review.js) and what it needs import it from here, so a client's review link can run them
// without the rail, the routing and the sign-in (guest.js, served by the API: review-shell.ts).
//   useTransport(fn)   a guest's page answers api() itself (guest.js: the link's own routes); fn(path, init) -> JSON
//   onSignedOut(fn)    what a 401 does: app.js puts up its sign-in screen
export const $ = (s, el = document) => el.querySelector(s)
export const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c])
export const mac = /Mac|iP(hone|ad)/.test(navigator.platform)
/** what the computer the page is on is called, as the desktop app says it (apps/app src/lib/machine.ts osWords):
 *  "this Mac", "this PC" on Windows, "this computer" on Linux (11-26: Windows' menu said "This PC (on this Mac)") */
/** whether the open workspace reaches apps through Composio: raea cloud's (Enterprise) do; a workspace on this computer
 *  doesn't (11-26, Shane: "desktop connections are separate from cloud and enterprise ones, we only use composio for
 *  enterprise/cloud"). Its connections are raea.app's own Connections page (#/connections). */
export const composioHere = () => !globalThis.raeaDesktop?.onThisComputer?.()
/** the open workspace is this computer's own (raea.app's local cloud): no account, plan, invites or Composio of its own */
export const onThisComputer = () => !composioHere()
export const thisMachine = mac ? "this Mac" : /^Win/.test(navigator.platform) ? "this PC" : "this computer"
export const ago = (ms) => { if (!ms) return ""; const s = (Date.now() - ms) / 1000; return s < 60 ? "just now" : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago` }
export function md(s) {
  const lines = esc(s).split("\n")
  let out = "", list = null
  const inline = (t) => t.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?!\w)/g, "$1<em>$2</em>").replace(/`([^`]+)`/g, "<code>$1</code>")
  // a table as agents write them (a script's shot list, 11-26: it showed as rows of pipes): a row of cells, its rule
  // (|---|:---:|), then rows, each a line with a pipe in it
  const cells = (l) => l.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim())
  const rule = (l) => /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(l ?? "")
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    if (l.includes("|") && rule(lines[i + 1])) {
      if (list) { out += `</${list}>`; list = null }
      const head = cells(l), rows = []
      for (i += 2; i < lines.length && lines[i].includes("|") && lines[i].trim(); i++) rows.push(cells(lines[i]))
      i--
      out += `<div class="md-table"><table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${head.map((_, k) => `<td>${inline(r[k] ?? "")}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`
      continue
    }
    const m = /^\s*(?:[-*]|(\d+)\.)\s+(.*)/.exec(l)
    if (m) { const t = m[1] ? "ol" : "ul"; if (list !== t) { if (list) out += `</${list}>`; out += `<${t}>`; list = t } out += `<li>${inline(m[2])}</li>`; continue }
    if (list) { out += `</${list}>`; list = null }
    const h = /^(#{1,3})\s+(.*)/.exec(l)
    if (h) { out += `<h${h[1].length + 1}>${inline(h[2])}</h${h[1].length + 1}>`; continue }
    if (l.trim()) out += `<p>${inline(l)}</p>`
  }
  return out + (list ? `</${list}>` : "")
}

export const state = { ws: localStorage.getItem("board-ws") || "", workspaces: [], settings: null, staff: false, me: null }

// Where the API is. Locally the dev server (server.ts) proxies it with the staff key; on app.raea.cloud the page calls
// api.raea.cloud itself with the sign-in cookie (Google through WorkOS, auth.ts), like the studio does.
// raea.app runs these same pages in its window (docs/app-v3.md) and says where the workspace's API is
// (globalThis.raeaDesktop: { api, key, … }, set before this module runs; desktop.js): there "local" is never the page's
// own origin, which the window serves from files
export const DESKTOP = globalThis.raeaDesktop ?? null
export const LOCAL = !DESKTOP && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)
export const BASE = DESKTOP ? DESKTOP.api : LOCAL ? "" : /(^|-)staging\./.test(location.hostname) ? "https://api-staging.raea.cloud" : "https://api.raea.cloud"
window.RAEA_API = BASE
// a workspace's API key, or raea's staff key, instead of signing in (kept in this browser, as the studio keeps one):
// for scripts, tests and staff on a machine without Google. Signed-in people never need it.
export const KEY = DESKTOP ? "" : LOCAL ? "" : localStorage.getItem("raea.key") || ""
/** the request's authorization: a key (Bearer), or raea.app's signed-in session (Session <sealed>, docs/app-v3.md);
 *  none when the sign-in cookie does it. Read on every call: the desktop's session renews */
export const authHeader = () => (DESKTOP ? DESKTOP.auth?.() || "" : KEY ? `Bearer ${KEY}` : "")

// A file's link is signed afresh by every read (files.ts link(): exp is "now + a week"), so the same picture came back
// under a new address each time a page asked again, and the browser loaded every thumbnail and video again: the pages
// "kept loading and unloading" (11-30, Shane). The first link seen for a file is the one every later answer carries,
// while it still has an hour to run, so a read that changed nothing draws nothing.
const SIGNED = /(https?:\/\/[^\s"'\\<>()]+?\/f\/[\w-]+\/file-[0-9a-f]+)\?exp=(\d+)&sig=([\w-]+)/g
const links = new Map() // a file's address without its signature -> { exp, sig, at }
// Kept in this browser for a few hours too, so a page loaded again (a reload, raea.app opened again) asks for each
// picture at the address the browser already has it under, and it comes from its cache instead of the network.
// Six hours, no longer: a link that stopped working (its key changed) is let go by itself.
const LINKS_KEY = "raea.links", KEEP_S = 6 * 3600
try { const now = Date.now() / 1000; for (const [k, exp, sig, at] of JSON.parse(localStorage.getItem(LINKS_KEY) || "[]")) if (exp - now > 3600 && now - at < KEEP_S) links.set(k, { exp, sig, at }) } catch {}
let savingLinks = 0
const saveLinks = () => { clearTimeout(savingLinks); savingLinks = setTimeout(() => { try { localStorage.setItem(LINKS_KEY, JSON.stringify([...links].slice(-3000).map(([k, v]) => [k, v.exp, v.sig, v.at]))) } catch {} }, 1500) }
/** an API answer's text with each file's link as it was first seen */
export function steady(text) {
  if (typeof text !== "string" || !text.includes("/f/")) return text
  const now = Date.now() / 1000
  let added = false
  const out = text.replace(SIGNED, (m, path, exp, sig) => {
    const k = links.get(path)
    if (k && k.exp - now > 3600 && now - k.at < KEEP_S) return `${path}?exp=${k.exp}&sig=${k.sig}`
    if (links.size > 20000) links.clear()
    links.delete(path)
    links.set(path, { exp: Number(exp), sig, at: now })
    added = true
    return m
  })
  if (added) saveLinks()
  return out
}

let transport = null
let signedOut = () => {}
let wrote = () => {}
/** what a change made through api() does (store.js: its kept reads go stale) */
export const onWrite = (fn) => { wrote = fn }
export const useTransport = (fn) => { transport = fn }
export const onSignedOut = (fn) => { signedOut = fn }

export async function api(path, init = {}) {
  if (transport) return transport(path, init)
  // search by meaning: the dev server answers /search; the API answers /v1/search
  if (!LOCAL && path.startsWith("/search")) path = path.replace(/^\/search\?(scope=library&)?/, (_, lib) => `/v1/search?scope=${lib ? "library" : "projects"}&`)
  const res = await fetch(BASE + path, { ...init, credentials: LOCAL ? "same-origin" : "include", headers: { ...(typeof init.body === "string" ? { "content-type": "application/json" } : {}), ...((init.ws ?? state.ws) ? { "x-raea-workspace": init.ws ?? state.ws } : {}), ...(LOCAL ? {} : { "x-requested-with": "raea-studio" }), ...(authHeader() ? { authorization: authHeader() } : {}) } })
  // raea.app's session, renewed by the API every few minutes (auth.ts): kept by the desktop
  const renewed = DESKTOP && res.headers.get("x-raea-session")
  if (renewed) DESKTOP.renew?.(renewed)
  const j = await res.text().then((t) => JSON.parse(steady(t))).catch(() => ({}))
  if (res.status === 401 && !LOCAL) signedOut()
  // something was changed: what's kept of the workspace's reads is read again when next asked for (store.js)
  if (res.ok && init.method && init.method !== "GET") wrote()
  // the API's code goes with its message, so a caller can tell an expired connection from a failure
  if (!res.ok) throw Object.assign(new Error(j?.error?.message || `${res.status}`), { status: res.status, code: j?.error?.code ?? null })
  return j
}

// a project's status in one word, and where the board draws it: status.js (no page in it, so the tests read it too)
import { STATUS, STATUS_GROUP, statusWord, boardGroup } from "/status.js"
export { STATUS, STATUS_GROUP, statusWord, boardGroup }
