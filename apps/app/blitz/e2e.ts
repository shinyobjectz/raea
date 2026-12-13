// The e2e build's probe (docs/app.feature AP5): what the smoke spec (e2e/smoke.spec.ts) needs from inside the page to
// run on raea's Blitz window through blitz/pw.mjs, as page actions an MCP client runs (page.action+watch). It stands in
// for "parity" in that build only (BLITZ_E2E=1, blitz/vite.config.ts), so it keeps parity.read. Clicks, keys and text
// are not here: they go through the window's input (the MCP `input` tool), as a person's would.
//   e2e.query {chain, op?, arg?}   the elements a locator chain matches: rect, visible, text, value, attributes;
//                                  op focus | scroll | attr runs on the first (or the only) one
//   e2e.goto {hash}                location.hash, as a navigation to /#... is in a page already at /
//   e2e.eval {src, arg}            (src)(arg), for page.evaluate
//   e2e.evalOn {chain, src, arg}   (src)(the chain's one element, arg), for locator.evaluate
//   e2e.frame {css, testid, chain?} an element in the <iframe> at css (inside the chain's element), asked of its frame (blitz/frame-e2e.ts), its
//                                  boxes in the window's coordinates
//   e2e.routes {patterns}          fetches whose URL matches one of these globs wait for the runner's answer
//   e2e.pending                    those waiting: [{id, url, method, body}]
//   e2e.fulfill {id, status?, body?, json?, headers?, fallback?}   answers one (fallback: the real fetch)
//   e2e.console                    what the page's console said since the last ask: [{type, text}]
//   (and it runs page.addInitScript's scripts, queued ahead of the bundle in __e2eInits, as it loads)
import { emit, on } from "@raea/ui/wire"
import * as selection from "@/compositions/selection"

// page.addInitScript's scripts (blitz/pw.mjs queues them ahead of the bundle): here, after @raea/ui/dom-globals (the
// entry's first import) and before the app's modules, each in turn; one that throws is said, and the rest still run
for (const init of (globalThis as { __e2eInits?: (() => void)[] }).__e2eInits ?? []) {
  try {
    init()
  } catch (e) {
    console.error(`an init script threw: ${e}`)
  }
}

// the page's own modules a spec reaches with import(path) (TL9c's agent tools): the window serves no /src, so this
// build hands over the bundle's own instance of each, the one the app imported
const MODULES: Record<string, unknown> = { "/src/compositions/selection.ts": selection }
;(globalThis as { __e2eImport?: (p: string) => Promise<unknown> }).__e2eImport = (p) =>
  p in MODULES ? Promise.resolve(MODULES[p]) : Promise.reject(new Error(`the window's e2e build has no module ${p}: add it to MODULES in blitz/e2e.ts`))

// the page's console since the runner last asked (e2e.console, for page.on("console")); at most the last 500
const said: { type: string; text: string }[] = []
for (const type of ["log", "info", "warn", "error", "debug"] as const) {
  const was = console[type].bind(console)
  console[type] = (...a: unknown[]) => {
    const text = a.map((x) => {
      if (typeof x === "string") return x
      try {
        return JSON.stringify(x)
      } catch {
        return String(x)
      }
    })
    said.push({ type: type === "warn" ? "warning" : type, text: text.join(" ") })
    if (said.length > 500) said.shift()
    was(...a)
  }
}

export const side = "bevy"
const log: unknown[] = []
export function trace(ev: string, on: string, data?: unknown) {
  log.push(data === undefined ? { ev, on } : { ev, on, data: JSON.parse(JSON.stringify(data ?? null)) })
}

type Match = string | { re: string; flags: string }
type Step =
  | { css: string }
  | { testid: Match }
  | { role: string; name?: Match; exact?: boolean }
  | { text: Match; exact?: boolean }
  | { label: Match; exact?: boolean }
  | { hasText: Match }
  | { has: Step[] }
  | { hasNot: Step[] }
  | { nth: number }

const norm = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim()
function matches(m: Match, s: string, exact = false): boolean {
  if (typeof m !== "string") return new RegExp(m.re, m.flags).test(s)
  return exact ? norm(s) === norm(m) : norm(s).toLowerCase().includes(norm(m).toLowerCase())
}
const all = (root: Element): Element[] => [...root.querySelectorAll("*")]

// the roles the spec asks for, as Chrome's accessibility tree gives them
const ROLE: Record<string, (e: Element) => boolean> = {
  button: (e) => e.localName === "button" || (e.localName === "input" && /^(button|submit|reset)$/.test(e.getAttribute("type") ?? "")) || (e.localName === "summary"),
  radio: (e) => e.localName === "input" && e.getAttribute("type") === "radio",
  slider: (e) => e.localName === "input" && e.getAttribute("type") === "range",
  checkbox: (e) => e.localName === "input" && e.getAttribute("type") === "checkbox",
  dialog: (e) => e.localName === "dialog",
  navigation: (e) => e.localName === "nav",
  link: (e) => e.localName === "a" && e.hasAttribute("href"),
  textbox: (e) => e.localName === "textarea" || (e.localName === "input" && /^(|text|search|email|url)$/.test(e.getAttribute("type") ?? "")),
}
function role(e: Element): string | null {
  const r = e.getAttribute("role")
  if (r) return r
  for (const [k, f] of Object.entries(ROLE)) if (f(e)) return k
  return null
}
function label(e: Element): string {
  const a = e.getAttribute("aria-label")
  if (a) return a
  const by = e.getAttribute("aria-labelledby")
  if (by) return by.split(/\s+/).map((id) => norm(document.getElementById(id)?.textContent)).join(" ")
  const id = e.getAttribute("id")
  const lab = (id && document.querySelector(`label[for="${id}"]`)) || e.closest("label")
  if (lab && lab !== e) return norm(lab.textContent)
  return ""
}
const name = (e: Element) => label(e) || (e.localName === "input" ? (e.getAttribute("title") ?? "") : norm(e.textContent)) || (e.getAttribute("title") ?? "")

// Playwright's visible: a box with some size and not visibility: hidden. display: none is read from the box alone (the
// window lays nothing out for it, so its box is empty): the window's getComputedStyle answers from sdk/ui's own cascade,
// which doesn't evaluate @container, so a container query's "hidden @min-[640px]:inline" read as display: none at any
// width while the layout showed it (the chat header's link and Edit agent, chat-panel.spec)
function visible(e: Element): boolean {
  const r = e.getBoundingClientRect()
  if (!(r.width > 0 && r.height > 0)) return false
  for (let n: Element | null = e; n; n = n.parentElement) if (getComputedStyle?.(n)?.visibility === "hidden") return false
  return true
}

function step(roots: Element[], s: Step): Element[] {
  const out = new Set<Element>()
  if ("nth" in s) {
    const e = s.nth < 0 ? roots[roots.length + s.nth] : roots[s.nth]
    return e ? [e] : []
  }
  if ("hasText" in s) return roots.filter((e) => matches(s.hasText, e.textContent ?? ""))
  // filter({ has }): the inner locator from each element, never the element itself (Playwright's)
  if ("has" in s) return roots.filter((e) => s.has.reduce<Element[]>((r, x) => step(r, x), [e]).some((d) => d !== e))
  if ("hasNot" in s) return roots.filter((e) => !s.hasNot.reduce<Element[]>((r, x) => step(r, x), [e]).some((d) => d !== e))
  for (const root of roots) {
    if ("css" in s) {
      // Playwright's :visible at the end of a selector ("video:visible"): the matches that show
      const shown = s.css.endsWith(":visible")
      const css = shown ? s.css.slice(0, -":visible".length) : s.css
      if (css === "..") root.parentElement && out.add(root.parentElement)
      else for (const e of root.querySelectorAll(css)) if (!shown || visible(e)) out.add(e)
    } else if ("testid" in s) {
      for (const e of all(root)) {
        const t = e.getAttribute("data-testid")
        if (t !== null && (typeof s.testid === "string" ? t === s.testid : matches(s.testid, t))) out.add(e)
      }
    } else if ("role" in s) {
      for (const e of all(root)) if (role(e) === s.role && (s.name === undefined || matches(s.name, name(e), s.exact))) out.add(e)
    } else if ("label" in s) {
      for (const e of all(root)) if (matches(s.label, label(e), s.exact)) out.add(e)
    } else if ("text" in s) {
      // the innermost elements whose text matches, as Playwright's getByText
      const hit = all(root).filter((e) => e.localName !== "script" && e.localName !== "style" && matches(s.text, e.textContent ?? "", s.exact))
      for (const e of hit) if (!hit.some((c) => c !== e && e.contains(c))) out.add(e)
    }
  }
  return [...out]
}

function resolve(chain: Step[]): Element[] {
  return chain.reduce<Element[]>((roots, s) => step(roots, s), [document.documentElement])
}

// Playwright scrolls an element into view inside every scroll area that holds it, not only the window: a dialog's
// option under its footer (the agent editor's Always approve, once its tool list grew) sat inside the window's bounds
// but out of its list's, so a press at its middle landed on the footer. True when its middle is outside the box of a
// scroll area (overflow auto or scroll) it's in.
function hidden(e: Element, r: DOMRect): boolean {
  const x = r.x + r.width / 2
  const y = r.y + r.height / 2
  for (let n = e.parentElement; n && n !== document.documentElement; n = n.parentElement) {
    const s = getComputedStyle?.(n)
    if (!s || !/auto|scroll/.test(`${s.overflow} ${s.overflowX} ${s.overflowY}`)) continue
    const b = n.getBoundingClientRect()
    if (x < b.x || x > b.x + b.width || y < b.y || y > b.y + b.height) return true
  }
  return false
}

function info(e: Element) {
  const r = e.getBoundingClientRect()
  const attrs: Record<string, string> = {}
  for (const a of e.getAttributeNames()) attrs[a] = e.getAttribute(a) ?? ""
  const v = (e as HTMLInputElement).value
  return { rect: { x: r.x, y: r.y, w: r.width, h: r.height }, visible: visible(e), scrolledAway: hidden(e, r), text: e.textContent ?? "", value: typeof v === "string" ? v : null, checked: (e as HTMLInputElement).checked ?? null, attrs, tag: e.localName }
}

// ---- routes: fetches the runner answers
// (a window opened again by a reload starts with the routes the runner already has, given ahead of the app's own
// script, so the fetches the app makes as it starts are caught too)
/** a route's pattern: a glob, or a RegExp's source and flags (page.route(/^https:\/\/github\.com\//)) */
type Pattern = string | { re: string; flags: string }
const routes: Pattern[] = [...((globalThis as { __raea_e2e_routes?: Pattern[] }).__raea_e2e_routes ?? [])]
const waiting = new Map<number, { url: string; method: string; body: string | null; answer: (r: Response) => void; real: () => Promise<Response> }>()
let next = 0
const glob = (g: string) => new RegExp(`^${g.split("**").map((p) => p.split("*").map((q) => q.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("[^/]*")).join(".*")}$`)
/** a route's pattern against a URL whole, as Playwright's glob is ("**\/host/attach?*" has its query), or without its
 *  query, as this runner's patterns long were (most tests' have none) */
const hits = (g: Pattern, href: string) => {
  const re = typeof g === "string" ? glob(g) : new RegExp(g.re, g.flags)
  return re.test(href) || re.test(href.replace(/[?#].*$/, ""))
}
const realFetch = globalThis.fetch.bind(globalThis)
/** a fetch a route let go (fallback): marked, so the runner's proxy in front of the host (blitz/pw.mjs) passes it on
 *  rather than hand it to the route again */
const passOn = (input: RequestInfo | URL, init?: RequestInit) => {
  const headers = new Headers(init?.headers)
  headers.set("x-raea-e2e", "passed-on")
  return realFetch(input, { ...init, headers })
}
globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url
  const href = new URL(raw, location.href).href
  if (!routes.some((g) => hits(g, href))) return passOn(input, init)
  const id = ++next
  return new Promise<Response>((answer) => {
    waiting.set(id, { url: new URL(raw, location.href).href, method: init?.method ?? "GET", body: typeof init?.body === "string" ? init.body : null, answer, real: () => passOn(input, init) })
  })
}) as typeof fetch

// body64: a body of bytes (a picture), base64 over the wire, which carries JSON only
type Fulfill = { id: number; status?: number; body?: string; body64?: string; json?: unknown; headers?: Record<string, string>; fallback?: boolean }
/** the request answered: by the runner's answer, or let go to the host (fallback); its answer's status */
async function fulfill(f: Fulfill): Promise<number> {
  const w = waiting.get(f.id)
  if (!w) throw new Error(`no request ${f.id}`)
  waiting.delete(f.id)
  if (f.fallback) {
    const r = await w.real()
    w.answer(r)
    return r.status
  }
  const json = f.json !== undefined
  const body = json ? JSON.stringify(f.json) : f.body64 !== undefined ? Uint8Array.from(atob(f.body64), (c) => c.charCodeAt(0)) : (f.body ?? "")
  w.answer(new Response(body, { status: f.status ?? 200, headers: { "content-type": json ? "application/json" : "text/plain", ...f.headers } }))
  return f.status ?? 200
}

// the frame probe's answers, by the query's id
const asked = new Map<number, (found: unknown[]) => void>()
addEventListener("message", (e: MessageEvent) => {
  const a = e.data as { type?: string; id?: number; found?: unknown[] }
  if (a?.type === "raea:e2e-found" && a.id !== undefined) asked.get(a.id)?.(a.found ?? [])
})
function inFrame({ css, testid, chain }: { css: string; testid: string; chain?: Step[] }) {
  // (a locator's frameLocator: the frame looked for inside that locator's element)
  const root: ParentNode | undefined = chain ? resolve(chain)[0] : document
  const f = (root?.querySelector(css) ?? null) as HTMLIFrameElement | null
  if (!f?.contentWindow) return Promise.resolve([])
  const id = ++next
  const box = f.getBoundingClientRect()
  const dx = box.x + (f.clientLeft ?? 0)
  const dy = box.y + (f.clientTop ?? 0)
  return new Promise<unknown[]>((ok) => {
    const done = (found: unknown[]) => (asked.delete(id), ok(found.map((n) => {
      const r = (n as { rect: { x: number; y: number; w: number; h: number } }).rect
      return { ...(n as object), rect: { ...r, x: r.x + dx, y: r.y + dy } }
    })))
    asked.set(id, done)
    f.contentWindow!.postMessage({ type: "raea:e2e-query", id, testid }, "*")
    setTimeout(() => asked.has(id) && done([]), 2000)
  })
}

/** a value as JSON would carry it: an object JSON can't hold (a FontFaceSet) as what it can, or null */
const plain = (v: unknown) => {
  try {
    return JSON.parse(JSON.stringify(v ?? null)) as unknown
  } catch {
    return null
  }
}

const ACTIONS: Record<string, (a: never) => unknown> = {
  "parity.read": () => ({ trace: log, now: performance.now() }),
  "e2e.query": ({ chain, op, arg }: { chain: Step[]; op?: string; arg?: string }) => {
    const els = resolve(chain)
    const e = els[0] as HTMLElement | undefined
    if (op && !e) throw new Error("no element")
    if (op === "focus") e!.focus()
    else if (op === "scroll") e!.scrollIntoView?.({ block: "center", inline: "nearest" })
    return els.map(info)
  },
  "e2e.goto": ({ hash }: { hash: string }) => {
    location.hash = hash
    return location.href
  },
  // an import() in it is answered from MODULES
  // or an expression (page.evaluate("document.fonts.ready")), awaited, its value as JSON carries it
  "e2e.eval": ({ src, expr, arg }: { src?: string; expr?: string; arg?: unknown }) =>
    expr !== undefined ? Promise.resolve((0, eval)(expr)).then(plain) : (0, eval)(`(${src!.replace(/\bimport\(/g, "__e2eImport(")})`)(arg),
  // locator.evaluate: fn(the chain's one element, arg)
  "e2e.evalOn": ({ chain, src, arg }: { chain: Step[]; src: string; arg?: unknown }) => {
    const els = resolve(chain)
    if (els.length !== 1) throw new Error(`${els.length} elements`)
    return (0, eval)(`(${src})`)(els[0], arg)
  },
  // locator.evaluateAll: fn(every element the chain matches, arg)
  "e2e.evalAll": ({ chain, src, arg }: { chain: Step[]; src: string; arg?: unknown }) => (0, eval)(`(${src})`)(resolve(chain), arg),
  "e2e.frame": inFrame,
  "e2e.routes": ({ patterns }: { patterns: Pattern[] }) => {
    routes.splice(0, routes.length, ...patterns)
    return routes.length
  },
  "e2e.console": () => said.splice(0),
  "e2e.pending": () => [...waiting].map(([id, w]) => ({ id, url: w.url, method: w.method, body: w.body })),
  "e2e.fulfill": (f: Fulfill) => fulfill(f),
}

emit("actions", Object.keys(ACTIONS).map((name) => ({ name, about: "e2e (blitz/e2e.ts)", args: {} })))
on<{ id: number; name: string; args?: unknown }>("action", ({ id, name, args }) => {
  const f = ACTIONS[name]
  if (!f) return emit("actionDone", { id, error: `no action ${name}` })
  Promise.resolve()
    .then(() => f((args ?? {}) as never))
    .then((value) => emit("actionDone", { id, value: value === undefined ? null : JSON.parse(JSON.stringify(value)) }))
    .catch((e: unknown) => emit("actionDone", { id, error: String((e as Error)?.message ?? e) }))
})
