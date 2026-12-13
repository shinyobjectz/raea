// raea.app's places in these pages (docs/app-v3.md): the desktop runs raea cloud's dashboard in its window, and adds
// what only it has. Loaded by app.js only when the window set globalThis.raeaDesktop before it ran:
//   raeaDesktop = { api, key,                       the workspace's API and its key (cloud: api.raea.cloud)
//                   workspaces?() -> [{id, name, where: "cloud"|"local"}]   besides the open one's own list; a local
//                                                   one's id is "mac" or "mac-<id>" (raea cloud's Worker on the Mac)
//                   signIn?() -> Promise<id|null>,  a cloud workspace added (signed in with the browser)
//                   newLocal?(),                    a local one made (phase 3)
//                   mount?(name, el) -> unmount?    a desktop page drawn into el (Publishing, Connections, the
//                                                   app's Settings: today's React views, v3/places.tsx) }
// The rail: the workspace dropdown above +, and Publishing, Connections and Settings in the foot beside Chats.
import { esc } from "/app.js"
import { thisMachine } from "/base.js"
import { railWorkspace } from "/wsrail.js"

const D = globalThis.raeaDesktop

const SVG = {
  publishing: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4 20-7z"/></svg>`,
  connections: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 7V3M15 7V3M7 7h10v4a5 5 0 0 1-10 0V7zM12 16v5"/></svg>`,
  settings: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>`,
}

/** a desktop page: the window's own view drawn into the page's #view, or what it will hold until that lands */
const desktopPage = (name, title, says) => ({
  title,
  mount(el) {
    const off = D?.mount?.(name, el)
    if (off !== undefined) { this._off = off; return }
    el.innerHTML = `<div class="dk-soon"><b>${esc(title)}</b><p>${esc(says)}</p></div>`
  },
  unmount() { if (typeof this._off === "function") this._off(); this._off = null },
})

export function install({ state, switchTo, wsMark, dropdown, pages, route }) {
  if (!D) return
  // Publishing isn't a page any more (11-25, Shane): a post is its project's delivery, made at the project's Publish
  // stop and shown on its card in Done (publishcard.js). An old link to the page lands on the board
  pages.publishing = { title: "Projects", mount() { location.replace("#/projects") }, unmount() {} }
  pages.connections = desktopPage("connections", "Plugins", "The AIs your agents run on, the apps they reach, and where your files live. This is raea.app's Connections, moving into this page next.")
  // one Settings (11-26, Shane: "we want only one"): raea cloud's #/settings draws the workspace's and the app's own
  // sections (settings.js). An old link to the app's (#/app/<section>) lands where that section went
  const OLD_APP = { account: "account", plan: "plan", sharing: "ai", general: "appearance", storage: "storage", debugging: "help", agents: "ai" }
  pages.app = { title: "Settings", mount(_el, arg) { location.replace(`#/settings/${OLD_APP[arg] ?? ""}`) }, unmount() {} }

  // the foot: Connections and Settings, under Chats
  const me = document.getElementById("me-btn")
  const item = (view, label, svg = view) => `<a class="r-item" href="#/${view}" data-view="${view}">${SVG[svg]}${label}</a>`
  me.setAttribute("data-testid", "rail-me")
  me.insertAdjacentHTML("beforebegin", item("connections", "Plugins").replace("#/connections", "#/plugins") + item("settings", "Settings"))

  // the workspace above + (wsrail.js): cloud's workspaces (the ones this sign-in reaches) and the Mac's own. Each cloud
  // workspace raea.app is signed in to has its own session (the API lists only the open one's), so the app's own list
  // adds the rest; a local workspace is switched to as a cloud one is (the window sends its requests to this Mac)
  const all = () => {
    const here = state.workspaces.map((w) => ({ ...w, where: /^mac(-|$)/.test(w.id) ? "local" : "cloud" }))
    const more = (D.workspaces?.() ?? []).filter((w) => !here.some((c) => c.id === w.id))
    return [...here, ...more]
  }
  // the raea account's plan, read once: an Enterprise account is offered its cloud workspaces
  let enterprise = false
  void D.plan?.().then((p) => (enterprise = p?.kind === "org"), () => {})
  let draw = () => {}
  draw = railWorkspace({ state, switchTo, wsMark, dropdown, list: all, extra: () => [
    // raea cloud is Enterprise's (11-26, Shane): another cloud workspace once this computer has one, or a first one on
    // an Enterprise account (the only way to one: Settings no longer offers it to everyone)
    { label: "Add a cloud workspace…", icon: "plus", hidden: !D.signIn || !(all().some((w) => w.where === "cloud") || enterprise), onSelect: () => Promise.resolve(D.signIn()).then((id) => id && switchTo(id).then(draw)) },
    { label: `New workspace on ${thisMachine}…`, icon: "folder", hidden: !D.newLocal, onSelect: () => D.newLocal() },
  ] })
  route()
}

if (!document.getElementById("dk-css")) {
  const s = document.createElement("style")
  s.id = "dk-css"
  s.textContent = `
    .set-app { margin-top: 8px; }
    .set-app-h { margin-bottom: 14px; }
.dk-soon { max-width: 460px; margin: 12vh auto 0; text-align: center; }
.dk-soon b { font-size: 17px; font-weight: 600; color: var(--ink); }
.dk-soon p { margin: 8px 0 0; font-size: 14px; line-height: 1.55; color: var(--ink-3); }
`
  document.head.append(s)
}
