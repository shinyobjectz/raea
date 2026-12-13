// The app around the pages: the rail, routing, the one search, the panel, and what every page shares (the API, a new
// project, the workflow). Each page (projects.js, forms.js, libraries.js, settings.js) is
//   { title, placeholder, actions?() -> [{label, primary?, onClick}], mount(el, arg), unmount?(), refresh?(),
//     search?(q, meta) -> the page filters itself, menu?(target) -> right-click items or null, panelMenu?(target) }
import { contextMenu, dropdown, ask, toast, icon, menuFirst } from "/ui.js"
import { mediaAt, mediaItems } from "/media.js"
import { flow, choose, applyBrand } from "/sheet.js"
import { newProject as startProject } from "/newproject.js"
import projects, { newOnBoard } from "/projects.js"
import forms from "/forms.js"
import libraries, { newLibrary, addSync } from "/libraries.js"
import publish from "/publish.js"
import settings, { addClient, connectApp } from "/settings.js"
import agents, { newAgent } from "/agents.js"
import linkapp from "/linkapp.js"
import swipe from "/swipegraph.js"
import fingerprints, { newFingerprint } from "/fingerprints.js"
import admin from "/admin.js"
import plugins from "/plugins.js"
import * as B from "/boards.js"
import workflows from "/workflows.js"
import inbox, { badge as inboxBadge } from "/inbox.js"
import { railWorkspace } from "/wsrail.js"
import { install as installScheme, scheme, SCHEMES, setScheme } from "/scheme.js"
import chats, { newChat } from "/chats.js"
import * as ST from "/store.js"

import { $, esc, mac, ago, md, state, LOCAL, BASE, authHeader, api, useTransport, onSignedOut, composioHere } from "/base.js"
import { DESKTOP, KEY } from "/base.js"
export { $, esc, mac, ago, md, state, LOCAL, BASE, authHeader, api, useTransport, onSignedOut }
// a 401 anywhere puts up the sign-in
onSignedOut(() => signInScreen())

/** nobody signed in (app.raea.cloud): one card with two tabs, Desktop and Cloud, as raea.io's sign-in has
 *  (apps/site/src/account/signin.tsx), so someone at the wrong one can always get to the other (Shane, 11-23). Cloud is
 *  open here: Continue with Google, back here after. raea cloud is for Enterprise customers only, so anyone else is
 *  pointed at raea.cloud's form. Desktop: the raea app's account is raea.io's. */
// raea's pixel cat, as raea.cloud's header draws it (site/index.html), for the lockup and the way to raea.io
const CAT = (size) => `<svg width="${size}" height="${size}" viewBox="-1.5 0 32 32" aria-hidden="true" style="flex:none"><path fill="currentColor" fill-rule="evenodd" d="M6 0h3v2h-1v3h1v1h1v2h1v2h1v-4h1v-2h1v-1h3v1h1v2h4v-1h1v-1h3v7h1v7h-1v1h-1v1h1v2h1v2h1v2h1v2h-1v1h-2v-1h-2v-1h-1v-1h-1v-1h-3v1h-3v2h-1v3h-1v1h-3v-1h-1v-6h-1v-1h-2v-1h-1v1h-1v2h-1v2h-1v1h-2v-1h-1v-5h1v-3h1v-4h1v-2h1v-2h1v-1h1v-3h-1v-2h-1v-4h1v-1h1zM19 11h-1v3h1zM24 11h-1v3h1z"/></svg>`
const GOOGLE = `<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>`
function signInScreen() {
  if (document.getElementById("signin")) return
  const back = location.href
  const go = "display:flex;align-items:center;justify-content:center;gap:10px;width:100%;padding:11px 16px;border-radius:10px;background:var(--brand-fill,#141416);color:var(--on-brand,#fff);text-decoration:none;font:500 14px var(--sans)"
  const head = "font:600 22px/1.2 var(--sans);margin:0 0 6px"
  const sub = "margin:0;color:var(--ink-3,#75747b);font-size:14px"
  document.body.insertAdjacentHTML("beforeend", `<div id="signin" style="position:fixed;inset:0;z-index:2000;display:grid;place-items:center;background:var(--page,#f9f7f3)">
    <style>
      #signin [role=tablist]{display:inline-flex;gap:2px;padding:3px;border-radius:999px;background:rgba(20,20,22,.06)}
      #signin [role=tab]{all:unset;cursor:pointer;padding:6px 16px;border-radius:999px;font:500 13px/1.2 var(--sans);color:var(--ink-3,#75747b);transition:color .15s,background-color .15s}
      #signin [role=tab]:hover{color:var(--ink,#141416)}
      #signin [role=tab][aria-selected=true]{background:var(--card,#fff);color:var(--ink,#141416);box-shadow:0 1px 2px rgba(20,20,22,.14)}
      #signin [role=tab]:focus-visible{outline:2px solid var(--brand,#141416);outline-offset:2px}
      #signin [role=tabpanel]{display:flex;flex-direction:column;gap:18px;align-items:center;width:100%}
      #signin [role=tabpanel][hidden]{display:none}
      #signin a.go:hover{background:color-mix(in srgb,var(--brand-fill,#141416) 88%,#fff)!important}
      #signin .note{margin:0;color:var(--ink-3,#75747b);font-size:13px;line-height:1.5}
      #signin .note a{color:var(--ink,#141416);text-decoration:underline;text-underline-offset:3px}
    </style>
    <div style="width:min(360px,calc(100vw - 32px));text-align:center;display:flex;flex-direction:column;gap:22px;align-items:center">
      <div style="display:inline-flex;align-items:center;gap:9px;color:var(--ink,#141416);font:560 22px/1 var(--sans);letter-spacing:-0.02em" aria-label="raea cloud">${CAT(28)}<span>raea</span><span style="font-weight:400;color:var(--ink-3,#75747b);margin-left:-3px">cloud</span></div>
      <div role="tablist" aria-label="Sign in to">
        <button type="button" role="tab" id="signin-tab-desktop" aria-selected="false" aria-controls="signin-desktop" tabindex="-1">Desktop</button>
        <button type="button" role="tab" id="signin-tab-cloud" aria-selected="true" aria-controls="signin-cloud">Cloud</button>
      </div>
      <div role="tabpanel" id="signin-cloud" aria-labelledby="signin-tab-cloud">
        <div><h1 style="${head}">Sign in to raea cloud</h1><p style="${sub}">Your company's workflows, agents and reviews, with your work Google account.</p></div>
        <a class="go" href="${esc(`${BASE}/auth/login?via=google&return_to=${encodeURIComponent(back)}`)}" style="${go}">${GOOGLE}Continue with Google</a>
        <p class="note">raea cloud is open to Enterprise customers. Not one yet? <a href="https://raea.cloud/#talk">Talk to us</a></p>
      </div>
      <div role="tabpanel" id="signin-desktop" aria-labelledby="signin-tab-desktop" hidden>
        <div><h1 style="${head}">Sign in to raea</h1><p style="${sub}">The desktop app, your plan and your computers sign in on raea.io.</p></div>
        <a class="go" href="https://raea.io/account/" style="${go}">${CAT(18)}Continue to raea.io</a>
      </div>
    </div></div>`)
  const root = document.getElementById("signin")
  const tabs = [...root.querySelectorAll("[role=tab]")]
  const pick = (t) => tabs.forEach((x) => {
    const on = x === t
    x.setAttribute("aria-selected", String(on))
    x.tabIndex = on ? 0 : -1
    root.querySelector(`#${x.getAttribute("aria-controls")}`).hidden = !on
  })
  tabs.forEach((t) => t.addEventListener("click", () => pick(t)))
  // the arrow keys move between the two, as tabs do
  root.querySelector("[role=tablist]").addEventListener("keydown", (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return
    const t = tabs[(tabs.indexOf(document.activeElement) + 1) % tabs.length]
    pick(t)
    t.focus()
  })
}

/** signing out: the API ends the session (and WorkOS's, when it says where) */
export async function signOut() {
  if (LOCAL) return toast("The dev server signs in with the staff key")
  if (KEY) { localStorage.removeItem("raea.key"); return location.reload() }
  // raea.app: forget this workspace's session (its keychain); on to another one it's signed in to, or a new sign-in
  if (DESKTOP) return Promise.resolve(DESKTOP.signOut?.(state.ws)).then((id) => id && switchTo(id))
  const r = await fetch(`${BASE}/auth/logout`, { method: "POST", credentials: "include", headers: { "x-requested-with": "raea-studio" } }).catch(() => null)
  const j = await r?.json().catch(() => null)
  if (j?.logout_url) location.href = j.logout_url
  else location.reload()
}

/* ---------- shared actions ---------- */

/** a new project, from anywhere (the rail's +, N): newproject.js asks which workflow, its questions and its brief */
export async function newProject(prefill = "") {
  const p = await startProject({ prefill })
  if (!p) return
  ST.forget("projects"); ST.forget("inbox"); ST.forget("home")
  visit(`#/projects/${p.id}`)
}

/** the one document the agent follows here (the workspace's skill) */
export async function editWorkflow() {
  const skill = ((await api("/v1/skills")).data || [])[0]
  if (!skill) return toast("This workspace has no workflow yet")
  const text = await ask({ title: "Workflow", body: "What the agent follows on every project here: where briefs come from, the look, the stops, where files go.", input: "tall", value: skill.instructions || "", ok: "Save" })
  if (text === null || text === skill.instructions) return
  try { await api(`/v1/skills/${skill.id}`, { method: "PATCH", body: JSON.stringify({ instructions: text }) }); toast("Workflow saved") } catch (e) { toast(`Couldn't save: ${e.message}`) }
}

/* ---------- the panel ---------- */

let panelOwner = null
export const panel = {
  /** what it shows: { id, key?, title, sub, body, act?, wire?(root) }; the same id and key draw nothing new */
  show(o) {
    const el = $("#panel")
    const same = panelOwner?.id === o.id && o.key !== undefined && panelOwner.key === o.key
    panelOwner = { id: o.id, key: o.key, onClose: o.onClose }
    el.classList.add("open"); $("#scrim").classList.add("open"); el.setAttribute("aria-hidden", "false")
    if (same) return
    $("#p-title").textContent = o.title
    $("#p-sub").innerHTML = o.sub ?? ""
    $("#p-body").innerHTML = o.body ?? ""
    $("#p-act").hidden = !o.act
    $("#p-act").innerHTML = o.act ?? ""
    o.wire?.(el)
  },
  get id() { return panelOwner?.id ?? null },
  close() {
    if (!panelOwner) return
    const was = panelOwner
    panelOwner = null
    $("#panel").classList.remove("open"); $("#scrim").classList.remove("open"); $("#panel").setAttribute("aria-hidden", "true")
    was.onClose?.()
  },
}
$("#p-close").onclick = () => panel.close()
$("#scrim").onclick = () => panel.close()
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && panel.id && !document.querySelector("dialog[open], .ui-menu")) panel.close() })

/* ---------- pages ---------- */

// forms: the old address of Triggers, kept so links to it still open
// connections is Plugins (#/plugins, plugins.js); raea.app puts its own in its place (desktop.js)
const PAGES = { inbox, projects, agents, workflows, triggers: forms, forms, libraries, publish, fingerprints, chats, admin, settings, link: linkapp, swipe, connections: plugins }
let current = null, currentName = ""

/** where you are, in the rail */
function mark() {
  // how a workflow starts (#/triggers/<id>) is part of Workflows
  // Agents and Chats are one place (11-24): a chat, and an agent's own page, are both Agents in the rail
  // and fingerprints are a category of Libraries (11-24): one of their pages is Libraries in the rail
  // a project is open over the page you were on (route): it's the Inbox's when it came from there, else Projects'
  const railName = currentName === "triggers" ? "workflows" : /[?&]from=inbox/.test(location.hash) ? "inbox" : /^#\/projects\/./.test(location.hash) ? "projects" : currentName === "agents" ? "workflows" : currentName === "fingerprints" || currentName === "swipe" ? "libraries" : currentName
  document.querySelectorAll("[data-view]").forEach((a) => (a.dataset.view === railName ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")))
  // Chat is a key under the +, not a rail item: it lights while a chat is open
  const chatKey = document.getElementById("r-chat")
  if (chatKey) currentName === "chats" ? chatKey.setAttribute("aria-current", "page") : chatKey.removeAttribute("aria-current")
  // Settings and Admin live in the avatar's menu: on either, the avatar is where you are. On the desktop Settings is the
  // rail's own item, so only Admin marks the avatar there
  railName === "admin" || (railName === "settings" && !DESKTOP) ? $("#me-btn").setAttribute("aria-current", "page") : $("#me-btn").removeAttribute("aria-current")
}

const OLD_WORD = { publish: "share", connections: "plugins" }
/** a page's address, in the rail's words */
export const hrefOf = (name) => `#/${OLD_WORD[name] ?? name}`
const BRAND = document.title || "raea"
/** the tab's name: the page, or what's open over it (a project's own name) */
export function setDocTitle(name) { document.title = `${name || current?.title || "raea"} · ${BRAND}` }

/* ---------- where you've been ----------
   Each entry of this tab's history is numbered as it's made (history.state.i). A project opens over the page you're on
   and closing it steps back to that page, when there is one under it in this tab; opened from a link or a reload there
   isn't, and its parent page takes its place instead. Before (11-30): closing a project opened from the Inbox added a
   new Inbox entry, so the browser's Back went into the project again, and every open and close added two entries. */
let navI = history.state?.i ?? 1
const stampNow = (i) => { try { history.replaceState({ ...(history.state ?? {}), i }, "") } catch {} }
if (history.state?.i == null) stampNow(navI)
function stamp() { if (history.state?.i == null) stampNow(++navI); else navI = history.state.i }
/** whether Back from here stays in the app */
export const canGoBack = () => (history.state?.i ?? 1) > 1
/** go to an address as a new entry, drawn now (a card opened: no wait for the browser's own event) */
export function visit(hash) {
  // `under`: the address this one was opened over, so closing it knows there is that page to step back to
  if (location.hash !== hash) { try { history.pushState({ i: ++navI, under: location.hash || "#/inbox" }, "", hash) } catch { location.hash = hash; return } }
  moved()
}
/** the address was set without the browser's own event: everyone who listens for it (the router, the board's feed,
 *  raea.app's rail) hears it now */
const moved = () => { try { dispatchEvent(new HashChangeEvent("hashchange")) } catch { route() } }
/** close what's open over a page: back to the entry under it, or `parent` in its place when there's none */
export function leave(parent) {
  const was = location.hash
  const swap = () => { try { history.replaceState({ i: navI }, "", parent) } catch { location.hash = parent; return } moved() }
  // only an entry this app opened over a page steps back to it: one reached by a link, a typed address or a reload has
  // whatever the tab held before under it
  if (!canGoBack() || !history.state?.under) return swap()
  history.back()
  // a window whose history doesn't step back (raea.app's has had such) still leaves the address it closed
  setTimeout(() => { if (location.hash === was) swap() }, 400)
}

/** an old address moved to its new one, in the same entry (no extra step for Back) */
function redirect(hash) {
  try { history.replaceState({ i: navI }, "", hash) } catch { location.replace(hash); return }
  moved()
}
function route() {
  stamp()
  const [, said = "inbox", arg] = /^#\/([a-z]+)\/?([^/]*)/.exec(location.hash) ?? []
  // the address says what the rail says (11-28): Share is #/share, Plugins #/plugins, Agents #/agents. The old words
  // (#/publish, #/connections, #/chats) still open, and move the address to the new one
  if (OLD_WORD[said]) return redirect(location.hash.replace(`#/${said}`, `#/${OLD_WORD[said]}`))
  // Chat is its own page and agents are kept in Workflows (12-02, Shane: "agents really are a function of workflows
  // mainly and then chat is just a generalized agent"): #/agents is Workflows' Agents tab, an agent's page stays
  // #/agents/<id>, and a session stays #/chats/<bot>~<id>
  if (said === "chats" && !arg) return redirect("#/chat")
  if (said === "agents" && !arg) return redirect("#/workflows/agents")
  const name = said === "share" ? "publish" : said === "plugins" ? "connections" : said === "chat" ? "chats" : said
  // triggers are part of building a workflow now (11-23, Shane): their old page and links go to the workflow's page
  if (name === "triggers" || name === "forms") return redirect(`#/workflows${arg ? `/${arg}` : ""}`)
  // Agents is where you chat with them (11-24): the list is the chat's sidebar, an agent's own page stays #/agents/<id>
  // fingerprints are a category of Libraries (11-24): the old cards page is Libraries now (11-26), one fingerprint keeps
  // its own page
  if (name === "fingerprints" && !arg) return redirect("#/libraries")
  // Plugins: raea cloud's own page (plugins.js), raea.app's in its window (desktop.js)
  if (name === "connections" && !PAGES.connections) return redirect("#/settings")
  // an address that names no page says so (11-28: it showed the Inbox under the wrong address, with no word)
  if (!PAGES[name]) { toast(`There's no page at #/${said}. This is your Inbox.`); return redirect("#/inbox") }
  // A project opens over the page you're on (11-30). Its review covers the app beside the rail, so the page under it
  // stays as it is: before, opening one from the Inbox took the Inbox down, built the whole board under the review, and
  // closing it built the Inbox again from nothing (six requests, every picture loaded again, the scroll back at the top).
  // Opened cold (a link, a reload) the page under it is the one it names: the Inbox for ?from=inbox, else the board.
  if (name === "projects" && arg) {
    const a = decodeURIComponent(arg)
    if (!current) { const under = /[?&]from=inbox/.test(a) ? "inbox" : "projects"; if (under === "inbox") show("inbox", null); else return show("projects", a) }
    mark()
    if (current === projects) current.open(a)
    else projects.over(a)
    return
  }
  // the address moved off a project that was open over another page (Back, the rail): it closes with it
  if (current !== projects) projects.closeOver()
  // a swipe graph is a Libraries page (12-02, Shane: "make sure swipe graph view is within the libraries layout"): its
  // address stays #/swipe/<id>, the links agents give out
  const [pageName, pageArg] = name === "swipe" ? ["libraries", `swipe:${arg ? decodeURIComponent(arg) : ""}`] : [name, arg ? decodeURIComponent(arg) : null]
  const page = PAGES[pageName]
  if (page === current) { mark(); setDocTitle(); current.open?.(pageArg); return }
  show(pageName, pageArg)
}
/** one page takes the place of another */
function show(name, arg) {
  const page = PAGES[name]
  current?.unmount?.()
  panel.close()
  clearSearch(true)
  current = page
  currentName = name === "forms" ? "triggers" : name in PAGES ? name : "inbox"
  mark()
  $("#title").innerHTML = esc(page.title)
  $("#title").__html = null
  // the tab, the history and a screen reader's announcement name the page (11-28: every page was "raea cloud")
  setDocTitle()
  $("#q").placeholder = page.placeholder ?? "Search"
  $("#q").setAttribute("aria-label", page.placeholder ?? "Search")
  // two searches: this box is the page's, the rail's glass is the whole workspace's
  $("#q").title = `Searches this page. ${mac ? "⌘⇧K" : "Ctrl Shift K"} searches the whole workspace`
  $("#search").hidden = !page.search
  // a page that names itself in its own column has no bar over it (Chat: its title tops its sidebar, Shane 12-02)
  $(".app > header").hidden = page.head === false
  drawActions()
  drawFilter()
  // a fresh #view for each page: pages listen on the element they're given, and those listeners must leave with them
  // (11-23: Admin's [data-new] listener outlived it, so "New fingerprint" also opened "Add a client")
  const old = $("#view")
  const view = old.cloneNode(false)
  old.replaceWith(view)
  page.mount(view, arg)
}
export function drawActions() {
  const box = $("#actions")
  box.innerHTML = ""
  for (const a of current?.actions?.() ?? []) {
    if (a.menu) continue // in the page's menu only: the page has its own button for it (Chat's +)
    const b = document.createElement("button")
    b.className = a.primary ? "primary" : "ghost"
    b.textContent = a.label
    b.onclick = a.onClick
    box.append(b)
  }
}
/** the page's filter beside the search (11-23, Shane): shown when the page has `filter()` (its menu's items); a dot
 *  when `filtered()` says it shows less than everything */
export function drawFilter() {
  const b = $("#q-filter")
  if (!b) return
  b.hidden = !current?.filter
  b.classList.toggle("on", !!current?.filtered?.())
  b.title = current?.filterLabel?.() ?? "Filter"
}
dropdown($("#q-filter"), () => current?.filter?.() ?? [])
export function setTitleCount(n) { const t = $("#title"), html = `${esc(current.title)}${n ? ` <small>${n}</small>` : ""}`; if (t.__html !== html) { t.innerHTML = html; t.__html = html } }
addEventListener("hashchange", route)

/* ---------- the search: one bar, searching the page you're on ---------- */

let timer
export function meta(text, busy = false) { const el = $("#q-meta"); el.textContent = text; el.classList.toggle("busy", busy) }
export function runSearch(q) { $("#q").value = q; $("#q").dispatchEvent(new Event("input")); $("#q").focus() }
function clearSearch(quiet) { clearTimeout(timer); $("#q").value = ""; $("#search").classList.remove("has"); meta(""); if (!quiet) current?.search?.("", meta) }
$("#q").addEventListener("input", () => {
  const q = $("#q").value.trim()
  $("#search").classList.toggle("has", !!q)
  if (!q) return clearSearch()
  current?.search?.(q, meta)
})
$("#q").addEventListener("keydown", (e) => {
  if (e.key === "Escape") { e.preventDefault(); clearSearch(); $("#q").blur() }
  if (e.key === "Enter") { const top = $("#view .top") || $("#view [data-id]"); top?.click() }
  if (e.key === "ArrowDown") { e.preventDefault(); ($("#view .top") || $("#view [data-id]"))?.focus() }
})
$("#q-clear").onclick = () => { clearSearch(); $("#q").focus() }
$("#q-kbd").textContent = mac ? "⌘K" : "Ctrl K"
// the rail's keys all take ⌘ (Ctrl) and Shift: a bare letter reached them from a box that wasn't an input (11-26, Shane:
// "sometimes im typing 'i' and it actually calls the ideation shortcut"), so none is a plain letter any more
document.addEventListener("keydown", (e) => {
  if (document.querySelector(".ui-menu, dialog[open]")) return
  const mod = (e.metaKey || e.ctrlKey) && !e.altKey, key = e.key.toLowerCase()
  if (mod && !e.shiftKey && key === "k") { e.preventDefault(); if (!$("#search").hidden) { $("#q").focus(); $("#q").select() } }
  // ⌘⇧N: New (the rail's +), ⌘⇧I: Ideate (the rail's spark, console.js); ⌘⇧K is the console's
  else if (mod && e.shiftKey && key === "n") { e.preventDefault(); currentName === "projects" ? newOnBoard() : plus() }
  else if (mod && e.shiftKey && key === "i") { e.preventDefault(); ideate() }
})

/* ---------- the rail ---------- */

/** Ideate: an ideation session (newproject.js ideate), and the project it starts */
async function ideate() {
  const p = await import("/newproject.js").then((m) => m.ideate())
  if (!p) return
  ST.forget("projects"); ST.forget("inbox"); ST.forget("home")
  visit(`#/projects/${p.id}`)
}
addEventListener("raea:ideate", () => ideate())
/** the rail's +: pick a board, fill in its form, see it there */
const plus = () => newProject()
/** a thing made on its own page: the page opens (and has loaded what it shows), then its own flow asks what it needs */
async function makeOn(name, fn) {
  if (currentName !== name || /^#\/projects\/./.test(location.hash)) visit(`#/${name}`)
  await current?.ready?.()
  return fn()
}
/** the rail's + (and its right-click): everything that can be made, each with the pickers it needs */
export const makeItems = () => [
  // an ideation session: an idea talked through with a voice agent into a brief, which starts a project (voicebox.js)
  { label: "Ideate…", icon: "ideate", onSelect: ideate },
  // talk to the agent as yourself, outside any project (chats.js)
  { label: "New chat…", icon: "chat", onSelect: newChat },
  "-",
  { label: "New project…", icon: "board", kbd: mac ? "⌘⇧N" : "Ctrl Shift N", onSelect: plus },
  { label: "New workflow…", icon: "workflow", onSelect: () => makeOn("workflows", B.newBoard) },
  "-",
  { label: "New agent…", icon: "bot", onSelect: async () => { if (!/^#\/workflows\/agents/.test(location.hash)) visit("#/workflows/agents"); await current?.ready?.(); return newAgent() } },
  { label: "New fingerprint…", icon: "fingerprint", onSelect: () => makeOn("fingerprints", newFingerprint) },
  "-",
  { label: "New library…", icon: "layers", onSelect: () => makeOn("libraries", newLibrary) },
  { label: "Add a sync…", icon: "refresh", hidden: !composioHere(), onSelect: () => makeOn("libraries", () => addSync({ pick: true })) },
  "-",
  // an agency's (11-26): offered once the workspace has a client, or on a cloud workspace
  { label: "Add a client…", icon: "briefcase", hidden: !isAdmin() || !(state.clients?.length || composioHere()), onSelect: () => makeOn("settings", addClient) },
  { label: "Connect an app…", icon: "plug", hidden: !isAdmin() || !composioHere(), onSelect: () => makeOn("settings", connectApp) },
]
const isAdmin = () => state.staff || state.settings?.you?.role === "admin" || state.settings?.you?.role === "owner"
// the rail's + is a sheet of everything that can be made (makeItems): picking one steps into its flow on the same sheet
// a hint only where the word alone doesn't say it
const NEW_HINTS = { "New chat…": "Ask the agent for anything", "Ideate…": "Talk or type: a brief, a deck, or something done", "New workflow…": "How a kind of work gets made", "New fingerprint…": "A brand's look, or a format", "Add a sync…": "A folder kept in step", "Add a client…": "Who the work is for" }
export function newSheet() {
  return flow(async () => {
    // what makes work leads, what sets the workspace up follows (11-28: ten unlike things in the menu's order)
    const ORDER = ["New project…", "Ideate…", "New chat…", "New workflow…", "New agent…", "New library…", "New fingerprint…", "Add a sync…", "Add a client…", "Connect an app…"]
    const items = makeItems().filter((x) => x !== "-" && !x.hidden).sort((a, b) => ORDER.indexOf(a.label) - ORDER.indexOf(b.label))
    const n = await choose({ title: "New", grid: true, options: items.map((x, i) => ({ value: i, label: x.label.replace(/…$/, "").replace(/^New (\w)/, (_, c) => c.toUpperCase()), icon: icon(x.icon, 18), hint: NEW_HINTS[x.label], kbd: x.kbd })) })
    if (n != null) await items[n].onSelect()
  })
}
$("#plus").setAttribute("aria-haspopup", "dialog")
$("#plus").addEventListener("click", newSheet)
/* ---------- logos (11-23): a workspace's (uploaded or found from its site, GET /v1/workspaces/:id/logo, read with the
   key or session and shown as a blob) and a client's (its brand's icon, or its site's: GET /v1/clients' logo) ---------- */
const wsLogos = new Map() // workspace -> object URL, or null when it has none
const reading = new Map() // workspace -> its read, while it's on the way (a second ask waits for the same one)
/** read the logos of these workspaces, once each */
export async function loadWsLogos(ids) {
  await Promise.all([...new Set(ids)].filter((id) => id && !wsLogos.has(id)).map((id) => {
    if (!reading.has(id)) reading.set(id, (async () => {
      const res = await fetch(`${BASE}/v1/workspaces/${encodeURIComponent(id)}/logo`, { credentials: LOCAL ? "same-origin" : "include", headers: { "x-raea-workspace": id, ...(LOCAL ? {} : { "x-requested-with": "raea-studio" }), ...(authHeader() ? { authorization: authHeader() } : {}) } }).catch(() => null)
      wsLogos.set(id, res?.status === 200 ? URL.createObjectURL(await res.blob()) : null)
      reading.delete(id)
    })())
    return reading.get(id)
  }))
}
/** a workspace's logo changed: read it again next time */
export function forgetWsLogo(id) {
  const u = wsLogos.get(id); if (u) URL.revokeObjectURL(u); wsLogos.delete(id)
  // the brand follows a new logo
  if (id === state.ws) loadWsLogos([id]).then(brand)
}
/** the workspace's colour across the app (sheet.js): its brand accent, else its logo's, else ink */
const brand = () => applyBrand({ accent: state.settings?.brand?.accent, logo: wsLogo(state.ws) })
export const wsLogo = (id) => wsLogos.get(id) ?? null
const wsMark = (name, id, size = 18) => wsLogos.get(id)
  ? `<img src="${wsLogos.get(id)}" alt="" width="${size}" height="${size}" style="border-radius:${Math.round(size * 0.28)}px;object-fit:cover;box-shadow:0 0 0 1px var(--line);flex:none">`
  : `<span style="display:inline-grid;place-items:center;width:${size}px;height:${size}px;border-radius:${Math.round(size * 0.28)}px;border:1px solid var(--line);font-size:${Math.round(size * 0.58)}px;font-weight:600;color:var(--ink);flex:none">${esc((name || "·")[0].toUpperCase())}</span>`
/** a client's logo, or its letter when it has none or it won't load */
export function clientMark(c, size = 20) {
  const letter = `<span class="ui-logo ui-logo-l" style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.55)}px">${esc((c?.name || "·")[0].toUpperCase())}</span>`
  if (!c?.logo) return letter
  const src = c.logo.startsWith("/") ? BASE + c.logo : c.logo
  return `<img class="ui-logo" src="${esc(src)}" alt="" width="${size}" height="${size}" loading="lazy" style="border-radius:${Math.round(size * 0.25)}px;object-fit:contain" onerror="this.outerHTML='${letter.replace(/"/g, "&quot;").replace(/'/g, "&#39;")}'">`
}
const wsItems = () => state.workspaces.map((w) => ({ label: w.name, icon: wsMark(w.name, w.id), checked: w.id === state.ws, onSelect: () => switchTo(w.id) }))
// on the desktop, this computer's own workspace is signed in as raea's account on it (its Sign out ends that one)
let deskWho = null
const deskAccount = () => DESKTOP?.account?.().then((u) => (deskWho = u), () => null)
deskAccount()
$("#me-btn").addEventListener("pointerdown", deskAccount)
const whoLabel = () => {
  if (DESKTOP?.onThisComputer?.()) return deskWho?.email ? `Signed in as ${deskWho.email}` : "Not signed in to raea"
  return state.settings?.you?.email ? `Signed in as ${state.settings.you.email}` : "Signed in with the staff key"
}
dropdown($("#me-btn"), () => [
  // the workspace is the rail's first button (wsrail.js): this menu is the person's
  // on the desktop, who is signed in opens Settings › Account and plan, and Settings and Agents are the rail's (11-26)
  { label: whoLabel(), icon: "user", disabled: !DESKTOP, onSelect: () => (location.hash = "#/settings/account") },
  "-",
  { label: "Settings", icon: "gear", hidden: !!DESKTOP, onSelect: () => (location.hash = "#/settings") },
  { label: "Admin", icon: "key", hidden: !state.staff, onSelect: () => (location.hash = "#/admin") },
  { label: "Chat", icon: "chat", hidden: !!DESKTOP, onSelect: () => (location.hash = "#/chat") },
  // light, dark or the system's (scheme.js); raea.app's is its own Settings → General → Theme
  { label: "Appearance", icon: "palette", hidden: DESKTOP, items: SCHEMES.map(([v, label]) => ({ label, checked: scheme() === v, onSelect: () => setScheme(v) })) },
  "-",
  { label: DESKTOP ? "Sign out of raea" : "Sign out", icon: "logout", onSelect: signOut },
])
export async function switchTo(id) {
  if (id === state.ws) return
  state.ws = id
  localStorage.setItem("board-ws", id)
  drawWs()
  const name = currentName
  projects.closeOver()
  current?.unmount?.()
  current = null
  visit(`#/${name}`)
  loadSettings()
}
/** the rail's staff-only Admin, and the page title's workspace (the switcher itself is at the top of Settings) */
function drawWs() {
  // Admin is the avatar's menu (11-23), shown to staff there
}
export { wsItems, wsMark }
async function loadSettings() {
  ;[state.settings, state.clients] = await Promise.all([api("/v1/settings").catch(() => null), ST.load("clients", { maxAge: 30_000 }).then((j) => j.data ?? [], () => []), loadWsLogos([state.ws])])
  brand()
  const email = state.settings?.you?.email
  drawMe(email)
  return state.settings
}

/** the rail's avatar (11-23, Shane): your photo (uploaded, else your sign-in's, else your initial) in front of the
 *  workspace's logo (else its initial), overlapping */
let mePhoto = null // the uploaded photo as an object URL, read once a page load
async function drawMe(email) {
  const me = await api("/v1/me").catch(() => null)
  let url = me?.picture && me.picture !== "uploaded" ? me.picture : null
  if (me?.picture === "uploaded") {
    if (!mePhoto) {
      const r = await fetch(`${BASE}/v1/me/picture`, { credentials: LOCAL ? "same-origin" : "include", headers: { ...(state.ws ? { "x-raea-workspace": state.ws } : {}), ...(LOCAL ? {} : { "x-requested-with": "raea-studio" }), ...(authHeader() ? { authorization: authHeader() } : {}) } }).catch(() => null)
      mePhoto = r?.status === 200 ? URL.createObjectURL(await r.blob()) : ""
    }
    url = mePhoto || null
  }
  const who = me?.name || me?.email || email || ""
  const wsName = state.workspaces.find((w) => w.id === state.ws)?.name ?? state.ws ?? ""
  const face = url ? `<img src="${esc(url)}" alt="" referrerpolicy="no-referrer">` : who ? esc(who[0].toUpperCase()) : `<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="8" cy="5.5" r="2.8"/><path d="M2.8 14c.6-2.8 2.7-4.3 5.2-4.3s4.6 1.5 5.2 4.3"/></svg>`
  const logo = wsLogo(state.ws) ? `<img src="${wsLogo(state.ws)}" alt="">` : esc((wsName || "·")[0].toUpperCase())
  $("#me-mark").innerHTML = `<span class="me-ws">${logo}</span><span class="me-face">${face}</span>`
  $("#me-btn").title = [who, wsName].filter(Boolean).join(" · ") || "You"
}

/* ---------- right-click: the rail, the panel, the page, and a page's empty space ---------- */

const RAIL = { inbox: "Inbox", projects: "Projects", chat: "Chat", workflows: "Workflows", libraries: "Libraries", publish: "Share", connections: "Plugins", fingerprints: "Fingerprints", admin: "Admin", settings: "Settings" }
const RAIL_ICON = { connections: "plug", inbox: "inbox", projects: "board", agents: "bot", chat: "chat", workflows: "workflow", triggers: "webhook", libraries: "layers", publish: "share", fingerprints: "fingerprint", chats: "chat", admin: "key", settings: "gear" }
// a picture's or a video's own rows first, on every right-click over one (media.js): Show in Finder, Share…, Export…
menuFirst((t, e) => mediaItems(mediaAt(t, e), { x: e?.clientX ?? 0, y: e?.clientY ?? 0 }))
contextMenu(document.body, (t, e) => {
  // a page's own menu (the Inbox's on a card) was opened on the way up: this one would draw over it
  if (e?.defaultPrevented || t.closest(".ui-menu, dialog, .search")) return null
  const r = t.closest("[data-view]")
  if (r) return [{ label: `Open ${RAIL[r.dataset.view]}`, icon: RAIL_ICON[r.dataset.view], onSelect: () => (location.hash = hrefOf(r.dataset.view)) }, { label: "Open in a new tab", hidden: !!DESKTOP, onSelect: () => window.open(hrefOf(r.dataset.view), "_blank") }]
  if (t.closest("#plus")) return makeItems()
  if (t.closest("#panel")) return current?.panelMenu?.(t) ?? null
  const own = current?.menu?.(t)
  if (own) return own
  return [
    { label: "New project…", kbd: mac ? "⌘⇧N" : "Ctrl Shift N", hidden: currentName === "projects", onSelect: plus },
    ...(current?.actions?.() ?? []).map((a) => ({ label: `${a.label}…`, onSelect: a.onClick })),
    { label: "Search", kbd: mac ? "⌘K" : "Ctrl K", hidden: !current?.search, onSelect: () => $("#q").focus() },
    "-",
    { label: "Go to", items: Object.entries(RAIL).filter(([k]) => k !== "fingerprints" && (k !== "admin" || state.staff) && (k !== "connections" || PAGES.connections)).map(([k, v]) => ({ label: v, icon: RAIL_ICON[k], checked: k === (currentName === "chats" ? "chat" : currentName === "agents" ? "workflows" : currentName), onSelect: () => (location.hash = hrefOf(k)) })) },
    { label: "Workspace", items: wsItems() },
    "-",
    { label: "Refresh", hidden: !current?.refresh, onSelect: () => Promise.resolve(current.refresh()).then(() => toast("Up to date")) },
  ]
})

/* ---------- start ---------- */

async function start() {
  // who's signed in, unless a key signs the requests: the cookie's, or raea.app's session (its Authorization header)
  if (!LOCAL && !/^Bearer /.test(authHeader())) {
    const s = await fetch(`${BASE}/auth/session`, { credentials: "include", headers: authHeader() ? { authorization: authHeader() } : {} }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
    // raea.app's session for this workspace no longer works (left it, expired): forgotten, and on to another or its sign-in
    if (!s?.email && DESKTOP?.signOut) return DESKTOP.signOut(state.ws).then((id) => { state.ws = id || ""; if (id) localStorage.setItem("board-ws", id); return start() })
    if (!s?.email) return signInScreen()
    state.me = s
    if (!state.ws) state.ws = s.workspace?.id ?? ""
  }
  // back from connecting an app (Composio, harness/composio.ts): say how it went, then tidy the address
  const back = new URLSearchParams(location.search)
  const named = (slug) => ({ googledrive: "Google Drive" })[slug] ?? (slug ? slug[0].toUpperCase() + slug.slice(1) : "The app")
  if (back.has("connected") || back.has("connect_failed") || back.has("connect")) {
    toast(back.has("connected") ? `${named(back.get("connected"))} is connected` : back.has("connect_failed") ? `${named(back.get("connect_failed"))} wasn't connected: try again, or sign in with another account` : "That connect link was already used")
    history.replaceState(null, "", location.pathname + location.hash)
  }
  const j = await api("/v1/workspaces")
  state.staff = !!(j.staff || state.me?.staff)
  state.workspaces = j.data || []
  if (!state.ws) state.ws = j.current || state.workspaces[0]?.id
  loadWsLogos(state.workspaces.map((w) => w.id))
  drawWs()
  const settled = loadSettings()
  route()
  if (current !== inbox) inboxBadge()
  settled.then(welcome)
}

/** just joined (auth.ts /auth/accept lands here with ?welcome=1): where they are, as what, and what to do first; an
 *  admin is offered the invite straight away */
async function welcome() {
  const q = new URLSearchParams(location.search)
  if (!q.has("welcome")) return
  q.delete("welcome")
  history.replaceState(null, "", location.pathname + (q.size ? `?${q}` : "") + location.hash)
  const s = state.settings
  const ws = s?.workspace?.name || state.workspaces.find((w) => w.id === state.ws)?.name || "your workspace"
  const admin = (s?.you?.role ?? state.me?.role) === "admin"
  const ok = await ask({
    title: `Welcome to ${ws}`,
    body: admin
      ? "You're an admin here. Inbox is what needs you; Projects and Libraries hold each client's work; Workflows are how work starts. Invite your team next: each gets an email and signs in with Google."
      : "You're in. Inbox is what needs you; Projects and Libraries hold each client's work.",
    ok: admin ? "Invite your team" : "Start",
    cancel: admin ? "Look around first" : "Close",
  })
  if (ok && admin) location.hash = "#/settings/invite"
}
// raea.app's own places in the rail (the workspace dropdown, Publishing, Connections, Settings): only in its window
if (DESKTOP) import("/desktop.js").then((m) => m.install({ state, switchTo, wsMark, dropdown, pages: PAGES, route })).catch((e) => toast(e.message))
// raea cloud: the workspace above +, as raea.app has it (the desktop's adds its Mac's workspaces: desktop.js)
else {
  railWorkspace({ state, switchTo, wsMark, dropdown })
  installScheme()
  // Plugins above the avatar, where raea.app has it (12-02, Shane): the workspace's apps and ad and social accounts
  $("#me-btn").insertAdjacentHTML("beforebegin", `<a class="r-item" href="#/plugins" data-view="connections" data-testid="rail-plugins"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 7V3M15 7V3M7 7h10v4a5 5 0 0 1-10 0V7zM12 16v5"/></svg>Plugins</a>`)
}
start().catch((e) => toast(e.message))
// No timed refresh (Shane 11-28: "stop the cloud pages from being on a timed refresh, it gets really annoying"): it
// redrew the page under you every 8 s. A page is fetched again when you come back to it after a while away, or from
// Refresh in its menu; what is running keeps itself live (a working project, a chat's turn). The Inbox's number in the
// rail is the only thing kept current on a clock, and it redraws nothing but itself.
let away = 0
const quiet = () => !document.hidden && !document.querySelector(".ui-menu, dialog[open]")
/** the page, and a project open over it, read again; each draws only what's different (store.js, keyed.js) */
const again = (o) => { current?.refresh?.(o); if (current !== projects && projects.reviewOpen()) projects.refresh(o) }
const back = () => { if (document.hidden) return void (away = Date.now()); if (away && Date.now() - away > 60_000 && quiet()) again(); away = 0 }
document.addEventListener("visibilitychange", back)
// (not on the Inbox itself: the badge swaps its entries without drawing them, so a click would open the wrong card)
setInterval(() => { if (!document.hidden && current !== inbox) inboxBadge() }, 30_000)
// What is running keeps itself live: while an agent is at work on something in view (a card on the board, a row of the
// Inbox, the project that's open), its state is read again every 20 s, and a read that changed nothing draws nothing.
// Without it (11-28 to 11-30) a project that reached its stop went on saying Working until you left the page and came
// back, when everything moved at once. A page with nothing running is never read on a clock.
setInterval(() => { if (quiet() && (current?.busy?.() || projects.busy())) again({ light: true }) }, 20_000)
