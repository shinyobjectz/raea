// The artifact frame's own page (artifact.html; on the Blitz page, blitz/frame.tsx): sandboxed (scripts only, no same
// origin), it fetches no code. The feed hands it the artifact's build (host/artifact.ts) as text with raea:load, and
// each new version with raea:hmr; the frame runs it with its own copies of the packages an artifact imports and mounts
// its default export, unmounting the version before, so an edit shows without the frame reopening. A compile error
// (raea:error) shows in the artifact's place with its file and line until the next version builds.
import * as React from "react"
import * as jsx from "react/jsx-runtime"
import * as client from "react-dom/client"
import * as bridge from "./bridge"
import type { BuildError, FrameMessage, PageMessage } from "./protocol"
import "../index.css"

// what an artifact may import that isn't its own file (host/artifact.ts PACKAGES): this frame's copies
const PACKAGES: Record<string, unknown> = { react: React, "react/jsx-runtime": jsx, "react-dom/client": client, "@raea/app": bridge }
const need = (spec: string) => {
  if (spec in PACKAGES) return PACKAGES[spec]
  throw new Error(`${spec} can't be imported in an artifact`)
}

const root = document.getElementById("root")!
let unmount: (() => void) | undefined
let shown = -1

const tell = (m: FrameMessage) => window.parent.postMessage(m, "*")

function clear() {
  try {
    unmount?.()
  } catch {}
  unmount = undefined
  root.replaceChildren()
}

let style: HTMLStyleElement | undefined
let policed = false

/** The network this frame may reach, set once before any of its code runs: the hosts a plugin's manifest names and
 *  the person approved, none for an artifact. Chrome enforces the Content-Security-Policy; the same check wraps every
 *  way to the network the frame's JS has, which is what holds on the Blitz page. Pictures and media may also come
 *  from the page's own origin (an item's media); nothing may reach its /host/*. */
function police(network: string[], page: string) {
  if (policed) return
  policed = true
  const hosts = network.flatMap((h) => [`https://${h}`, `wss://${h}`])
  const csp = document.createElement("meta")
  csp.httpEquiv = "Content-Security-Policy"
  csp.content = [`connect-src ${hosts.join(" ") || "'none'"}`, `img-src data: blob: ${page} ${hosts.join(" ")}`, `media-src data: blob: ${page} ${hosts.join(" ")}`, `form-action 'none'`].join("; ")
  document.head.prepend(csp)
  const ok = (u: string | URL) => {
    let url: URL
    try {
      url = new URL(String(u), "https://invalid.local")
    } catch {
      return false
    }
    if (url.protocol === "data:" || url.protocol === "blob:") return true
    const h = url.hostname.toLowerCase()
    return (url.protocol === "https:" || url.protocol === "wss:") && network.some((n) => (n.startsWith("*.") ? h.endsWith(n.slice(1)) : h === n))
  }
  const refuse = (u: unknown) => new Error(`${String(u)} isn't reachable from here: ${network.length ? `this plugin may reach ${network.join(", ")}` : "an artifact has no network"}`)
  const w = window as unknown as Record<string, unknown>
  const plainFetch = window.fetch?.bind(window)
  if (plainFetch) window.fetch = (input, init) => (ok(input instanceof Request ? input.url : String(input)) ? plainFetch(input, init) : Promise.reject(refuse(input instanceof Request ? input.url : input)))
  const X = w.XMLHttpRequest as { prototype: { open: (...a: unknown[]) => void } } | undefined
  if (X) {
    const open = X.prototype.open
    X.prototype.open = function (this: unknown, ...a: unknown[]) {
      if (!ok(String(a[1]))) throw refuse(a[1])
      return open.apply(this, a)
    }
  }
  for (const name of ["WebSocket", "EventSource"]) {
    const C = w[name] as (new (u: string, ...r: unknown[]) => object) | undefined
    if (!C) continue
    w[name] = new Proxy(C, {
      construct: (T, a: unknown[]) => {
        if (!ok(String(a[0]))) throw refuse(a[0])
        return new T(String(a[0]), ...a.slice(1))
      },
    })
  }
  const beacon = navigator.sendBeacon?.bind(navigator)
  if (beacon) navigator.sendBeacon = (u: string | URL, data?: BodyInit | null) => ok(u) && beacon(u, data)
}

function load(version: number, code: string, css: string) {
  if (version < shown) return
  try {
    const exports = new Function("require", code)(need) as { default?: React.ComponentType }
    const Artifact = exports.default
    if (typeof Artifact !== "function") throw new Error("the artifact's file has no default export: export default function YourArtifact() { ... }")
    clear()
    style ??= document.head.appendChild(document.createElement("style"))
    style.textContent = css
    const el = document.createElement("div")
    el.id = "artifact"
    root.append(el)
    const r = client.createRoot(el)
    r.render(React.createElement(React.StrictMode, null, React.createElement(Artifact)))
    unmount = () => r.unmount()
    shown = version
    document.body.dataset.version = String(version)
    delete document.body.dataset.error
    tell({ type: "raea:mounted", version })
  } catch (e) {
    showError(version, { message: (e as Error).message })
  }
}

function showError(version: number, error: BuildError) {
  clear()
  shown = version
  document.body.dataset.version = String(version)
  document.body.dataset.error = "1"
  const box = document.createElement("div")
  box.setAttribute("role", "alert")
  box.dataset.testid = "artifact-error"
  box.style.cssText = "margin:24px;padding:16px;border:1px solid #7f1d1d;border-radius:10px;background:#1c0a0a;color:#fecaca;font:13px/1.5 ui-monospace,Menlo,monospace;white-space:pre-wrap"
  const where = error.file ? `${error.file}${error.line ? `:${error.line}${error.column !== undefined ? `:${error.column}` : ""}` : ""}` : ""
  const head = document.createElement("div")
  head.style.cssText = "font-weight:600;margin-bottom:6px;color:#fca5a5"
  head.textContent = "This artifact doesn't compile"
  const at = document.createElement("div")
  at.dataset.testid = "artifact-error-at"
  at.style.cssText = "color:#f87171"
  at.textContent = where
  const msg = document.createElement("div")
  msg.dataset.testid = "artifact-error-message"
  msg.textContent = error.message
  box.append(head, ...(where ? [at] : []), msg)
  root.append(box)
}

window.addEventListener("message", (e: MessageEvent<PageMessage>) => {
  if (e.source !== window.parent) return
  const d = e.data
  if (d?.type === "raea:load" || d?.type === "raea:hmr") (police(d.network ?? [], e.origin), load(d.version, d.code, d.css))
  else if (d?.type === "raea:error") showError(d.version, d.error)
})

document.documentElement.classList.add("dark")
// the open artifact fills its item and the feed's toolbar floats over its bottom: room to scroll its end clear of it
document.body.style.cssText = "margin:0;background:transparent;padding-bottom:72px"
tell({ type: "raea:ready" })
