// The dashboard's one door to the network (sdk/contract: one contract, a transport per base). The web's transport is
// fetch to raea cloud's Worker; the desktop's is raeaDesktop.fetch (apps/app v3/desktop.ts: a workspace on this computer
// goes to its local Worker, a cloud one to raea cloud). No other module calls fetch (test/net.test.ts), and nothing is
// sent that the contract doesn't hold (contract.js, from sdk/contract/src/api.ts; test/contract.test.ts holds every path
// a module names to it).
//   useTransport(fn)   a guest's page answers api() itself (guest.js: the link's own routes); fn(path, init) -> JSON
//   onSignedOut(fn)    what a 401 does: app.js puts up its sign-in screen
// Where the API is. Locally the dev server (server.ts) proxies it with the staff key; on app.raea.cloud the page calls
// api.raea.cloud itself with the sign-in cookie (Google through WorkOS, auth.ts), like the studio does.
// raea.app runs these same pages in its window (docs/app-v3.md) and says where the workspace's API is
// (globalThis.raeaDesktop: { api, key, … }, set before this module runs; desktop.js): there "local" is never the page's
// own origin, which the window serves from files
import { listed } from "/contract.js"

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
let ws = () => ""
/** where the open workspace is read from (base.js: its state) */
export const workspaceIs = (fn) => { ws = fn }
let signedOut = () => {}
let wrote = () => {}
/** what a change made through api() does (store.js: its kept reads go stale) */
export const onWrite = (fn) => { wrote = fn }
export const useTransport = (fn) => { transport = fn }
export const onSignedOut = (fn) => { signedOut = fn }

/** the workspace's requests as the API wants them: its workspace, the studio's mark, and the key or session */
const headers = (w) => ({ ...(w ? { "x-raea-workspace": w } : {}), ...(LOCAL ? {} : { "x-requested-with": "raea-studio" }), ...(authHeader() ? { authorization: authHeader() } : {}) })
// the desktop's transport (apps/app v3/desktop.ts: a workspace on this computer goes to its local Worker), else the page's
const net = (url, init) => (DESKTOP?.fetch ?? globalThis.fetch)(url, init)

/** a path the contract (sdk/contract) doesn't hold is never sent: the page asks only for what every base answers */
function contracted(path, method) {
  if (!/^https?:/.test(path) && !listed(method, path)) throw Object.assign(new Error(`${method ?? "GET"} ${path.replace(/\?.*/s, "")} isn't in raea's contract (sdk/contract/src/api.ts)`), { name: "ApiError", status: 0, code: "not_in_contract" })
}

/** an API request (a path on BASE, or a URL the API gave), signed in, for the open workspace or init.ws: its Response */
export async function request(path, init = {}) {
  contracted(path, init.method)
  // search by meaning: the dev server answers it itself, at /search
  if (LOCAL && /^\/v1\/search\?scope=(projects|library)&/.test(path)) path = path.replace(/^\/v1\/search\?scope=(projects|library)&/, (_, s) => `/search?${s === "library" ? "scope=library&" : ""}`)
  const { ws: w, headers: own, ...rest } = init
  const res = await net(/^https?:/.test(path) ? path : BASE + path, { ...rest, credentials: LOCAL ? "same-origin" : "include", headers: { ...(typeof rest.body === "string" ? { "content-type": "application/json" } : {}), ...headers(w ?? ws()), ...own } })
  // raea.app's session, renewed by the API every few minutes (auth.ts): kept by the desktop
  const renewed = DESKTOP && res.headers.get("x-raea-session")
  if (renewed) DESKTOP.renew?.(renewed)
  return res
}

/** anything else on the network (a file's signed link, a source's address, the page's own files), as fetch */
export const fetchUrl = (url, init) => net(url, init)

/** an API call's JSON answer, or its refusal (sdk/contract's ApiError: message, status, code) */
export async function api(path, init = {}) {
  if (transport) return contracted(path, init.method), transport(path, init)
  const res = await request(path, init)
  const j = await res.text().then((t) => JSON.parse(steady(t))).catch(() => ({}))
  if (res.status === 401 && !LOCAL) signedOut()
  // something was changed: what's kept of the workspace's reads is read again when next asked for (store.js)
  if (res.ok && init.method && init.method !== "GET") wrote()
  if (!res.ok) throw Object.assign(new Error(j?.error?.message || `${res.status}`), { name: "ApiError", status: res.status, code: j?.error?.code ?? null })
  return j
}

// the capabilities raea cloud answers, as its build wrote them in the page (capabilities.ts); null in a page no build
// wrote them in (a review link's, whose guest asks for none)
const CLOUD = globalThis.document?.querySelector('meta[name="raea-capabilities"]')?.getAttribute("content")?.split(" ") ?? null
/** whether the open workspace's base answers a capability (zoo/routes.json, sdk/contract's Desktop.has): the desktop
 *  says for this computer's workspace and the cloud's; the web page is raea cloud's, which answers those its page lists */
export const has = (capability) => DESKTOP?.has?.(capability) ?? CLOUD?.includes(capability) ?? true
