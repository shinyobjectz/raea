// The workspace console (11-23, Shane: "a search button in the rail, a gooey light fill button attached to the bottom of
// the + button, and it opens up a console search across the workspace"). One box over the page: what's typed is
// matched at once against the pages, boards, workflows, agents, clients, brands and projects the dashboard already
// knows, then by meaning across projects, library items and references (GET /v1/search, search.ts). Arrows move, Enter
// opens, Esc closes. Opened from the rail's search (under the +), or ⌘⇧K (⌘K stays the page's own search).
import { api, has, runSearch, mac } from "/app.js"
import { icon } from "/ui.js"
import * as B from "/boards.js"
import * as V from "/views.js"

const SEARCH_SVG = `<svg width="17" height="17" viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.75" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M10.5 10.5L14 14" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`
const FP = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4"/><path d="M14 13.12c0 2.38 0 6.38-1 8.88"/><path d="M17.29 21.02c.12-.6.43-2.3.5-3.02"/><path d="M2 12a10 10 0 0 1 18-6"/><path d="M2 16h.01"/><path d="M21.8 16c.2-2 .131-5.354 0-6"/><path d="M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2"/><path d="M8.65 22c.21-.66.45-1.32.57-2"/><path d="M9 6.8a6 6 0 0 1 9 5.2v2"/></svg>`
const PAGES = [
  ["Inbox", "#/inbox", "inbox"], ["Projects", "#/projects", "board"], ["Chat", "#/chat", "chat"], ["Workflows", "#/workflows", "workflow"], ["Agents", "#/workflows/agents", "bot"],
  ["Libraries", "#/libraries", "layers"], ["Share", "#/share", "share"], ["Settings", "#/settings", "gear"],
]
const GROUP = { page: "Go to", action: "Do", board: "Boards", workflow: "Workflows", project: "Projects", agent: "Agents", client: "Clients", brand: "Brands", item: "Library", reference: "References" }
const ORDER = Object.keys(GROUP)

let box = null, input = null, list = null
let local = [], remote = [], rows = [], sel = 0, seq = 0, timer = null, lastFocus = null

const norm = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
/** how well a title answers the words: every word must start a word of it (or appear in it); earlier and closer is better */
function score(text, q) {
  const t = norm(text), words = norm(q).split(/\s+/).filter(Boolean)
  if (!words.length) return 0
  let s = 0
  for (const w of words) {
    const at = t.indexOf(w)
    if (at < 0) return -1
    s += (at === 0 ? 3 : /\W/.test(t[at - 1] ?? " ") ? 2 : 1) - Math.min(at, 40) / 80
  }
  return s + (t === norm(q) ? 4 : 0)
}

/** after the hash moves, put words in the page's own search */
function go(hash, words) {
  const fill = () => words && setTimeout(() => runSearch(words), 60)
  if (location.hash === hash) { if (hash === "#/projects") dispatchEvent(new HashChangeEvent("hashchange")); fill(); return }
  addEventListener("hashchange", fill, { once: true })
  location.hash = hash
}

async function gather() {
  const [b, v, ps] = await Promise.all([B.load().catch(() => ({ boards: [], agents: [] })), V.load().catch(() => ({ views: [], clients: [], brands: [] })), api("/v1/projects?limit=100").then((j) => j.data ?? []).catch(() => [])])
  const on = (id) => () => { B.setCurrent(id); go("#/projects") }
  local = [
    ...PAGES.map(([t, h, ic]) => ({ kind: "page", id: h, title: t, icon: ic.startsWith("<") ? ic : icon(ic, 15), run: () => go(h) })),
    { kind: "action", id: "new-project", title: "New project", sub: "Start one on a workflow", icon: icon("plus", 15), run: () => document.getElementById("plus")?.click() },
    { kind: "action", id: "new-chat", title: "New chat", sub: "Ask the agent anything", icon: icon("chat", 15), run: () => go("#/chat") },
    ...v.views.map((x) => ({ kind: "board", id: x.id, title: x.name, sub: V.tagWords(x, b) || "Every project", icon: V.boardIconHtml(x, b, 15), run: on(x.id) })),
    ...b.boards.map((x) => ({ kind: "workflow", id: x.id, title: x.name, sub: "Workflow", icon: B.boardIcon(x, 15), run: () => go(`#/workflows/${encodeURIComponent(x.id)}`) })),
    ...ps.map((p) => ({ kind: "project", id: p.id, title: String(p.title).replace(/^Game:\s*/i, ""), sub: p.status?.replace(/_/g, " "), icon: icon("board", 15), run: () => go(`#/projects/${encodeURIComponent(p.id)}`) })),
    ...b.agents.map((a) => ({ kind: "agent", id: a.id, title: a.name, sub: a.job || "Agent", icon: B.headIcon(a.look, 14), run: () => { location.hash = `#/chats/@${encodeURIComponent(a.id)}` } })),
    ...v.clients.map((c) => ({ kind: "client", id: c.id, title: c.name, sub: "Client", icon: icon("building", 15), run: () => go("#/settings") })),
    ...v.brands.map((f) => ({ kind: "brand", id: f.id, title: f.name.replace(/:\s*what works$/i, ""), sub: "Brand fingerprint", icon: FP, run: () => go(`#/fingerprints/${encodeURIComponent(f.id)}`) })),
  ]
  draw()
}

/** by meaning, across projects, the library and references */
function ask(q) {
  clearTimeout(timer)
  const n = ++seq
  // search by meaning is a capability (zoo/routes.json): hidden where the workspace's base has no route for it
  if (norm(q).length < 2 || !has("search")) { remote = []; return }
  timer = setTimeout(async () => {
    try {
      const j = await api(`/v1/search?scope=all&q=${encodeURIComponent(q)}`)
      if (n !== seq) return
      const brands = V.load().then((x) => x.brands).catch(() => [])
      const bs = await brands
      remote = (j.data ?? []).filter((x) => x.match || x.score > 0.6).slice(0, 18).map((x) => {
        if (x.kind === "project") return { kind: "project", id: x.id, title: x.title, sub: x.sub, icon: icon("board", 15), run: () => go(`#/projects/${encodeURIComponent(x.id)}`), meaning: true }
        if (x.kind === "item") return { kind: "item", id: x.id, title: x.title, sub: x.sub, icon: icon("file", 15), run: () => go("#/libraries", x.title), meaning: true }
        // a reference's fingerprint is named in its line ("Reference · Grüns: what works")
        const fp = bs.find((f) => String(x.sub ?? "").includes(f.name))
        return { kind: "reference", id: x.id, title: x.title, sub: x.sub, icon: FP, run: () => go(fp ? `#/fingerprints/${encodeURIComponent(fp.id)}` : "#/fingerprints"), meaning: true }
      })
      draw()
    } catch { if (n === seq) { remote = []; draw() } }
  }, 180)
}

function draw() {
  if (!box) return
  const q = input.value.trim()
  let hits
  if (!q) hits = local.filter((r) => r.kind === "page" || r.kind === "action" || r.kind === "board")
  else {
    const scored = local.map((r) => ({ r, s: Math.max(score(r.title, q), score(`${r.title} ${r.sub ?? ""}`, q) - 1) })).filter((x) => x.s >= 0).sort((a, b) => b.s - a.s).map((x) => x.r)
    const seen = new Set(scored.map((r) => `${r.kind}:${r.id}`))
    hits = [...scored, ...remote.filter((r) => !seen.has(`${r.kind}:${r.id}`))]
  }
  // grouped, a few of each, in a fixed order
  const groups = ORDER.map((k) => [k, hits.filter((r) => r.kind === k).slice(0, q ? (k === "project" || k === "item" || k === "reference" ? 6 : 4) : 8)]).filter(([, l]) => l.length)
  rows = groups.flatMap(([, l]) => l)
  sel = Math.min(sel, Math.max(0, rows.length - 1))
  let i = 0
  list.innerHTML = groups.length
    ? groups.map(([k, l]) => `<div class="con-g">${GROUP[k]}</div>${l.map((r) => `<button type="button" class="con-r" data-i="${i}" aria-selected="${i++ === sel}"><span class="con-ic">${r.icon}</span><span class="con-t">${esc(r.title)}</span>${r.sub ? `<span class="con-s">${esc(r.sub)}</span>` : ""}${r.meaning ? `<span class="con-m" title="Matched by meaning">≈</span>` : ""}<span class="con-go">↵</span></button>`).join("")}`).join("")
    : `<p class="con-none">${seq && timer ? "Searching…" : `Nothing matches “${esc(q)}”`}</p>`
}
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c])

function move(d) {
  if (!rows.length) return
  sel = (sel + d + rows.length) % rows.length
  list.querySelectorAll(".con-r").forEach((b) => b.setAttribute("aria-selected", String(Number(b.dataset.i) === sel)))
  list.querySelector(`.con-r[data-i="${sel}"]`)?.scrollIntoView({ block: "nearest" })
}
function pick(i, alt = false) {
  const r = rows[i]
  if (!r) return
  close()
  ;(alt && r.alt ? r.alt : r.run)()
}

export function openConsole() {
  if (box) { input.focus(); input.select(); return }
  lastFocus = document.activeElement
  box = document.createElement("div")
  box.className = "con-scrim"
  box.innerHTML = `<div class="con" role="dialog" aria-modal="true" aria-label="Search the workspace">
    <div class="con-in">${SEARCH_SVG}<input type="text" placeholder="Search the workspace" autocomplete="off" spellcheck="false" aria-label="Search the workspace"><kbd>esc</kbd></div>
    <div class="con-list" role="listbox"></div>
    <div class="con-foot"><span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>↵</kbd> open</span><span class="grow"></span><span>≈ by meaning</span></div></div>`
  document.body.append(box)
  input = box.querySelector("input")
  list = box.querySelector(".con-list")
  sel = 0; remote = []
  input.addEventListener("input", () => { sel = 0; draw(); ask(input.value.trim()) })
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); move(1) }
    else if (e.key === "ArrowUp") { e.preventDefault(); move(-1) }
    else if (e.key === "Enter") { e.preventDefault(); pick(sel, e.altKey) }
    else if (e.key === "Escape") { e.preventDefault(); close() }
  })
  box.addEventListener("pointerdown", (e) => { if (e.target === box) close() })
  list.addEventListener("click", (e) => { const r = e.target.closest(".con-r"); if (r) pick(Number(r.dataset.i), e.altKey) })
  list.addEventListener("pointermove", (e) => { const r = e.target.closest(".con-r"); if (r && Number(r.dataset.i) !== sel) { sel = Number(r.dataset.i); list.querySelectorAll(".con-r").forEach((b) => b.setAttribute("aria-selected", String(b === r))) } })
  local = local.length ? local : PAGES.map(([t, h, ic]) => ({ kind: "page", id: h, title: t, icon: ic.startsWith("<") ? ic : icon(ic, 15), run: () => go(h) }))
  draw()
  gather()
  requestAnimationFrame(() => { box?.classList.add("in"); input.focus() })
}
function close() {
  if (!box) return
  clearTimeout(timer); seq++
  box.remove(); box = null
  lastFocus?.focus?.()
}

/* the rail's Ideate and search, hanging from the + (Shane 11-24: "add ideate icon shortcut above the search and make
   sure search and ideate have shortcuts and tooltips when we hover") */
const chord = (k) => (mac ? ["⌘", "⇧", k] : ["Ctrl", "Shift", k])
const KEYS = { new: chord("N"), chat: chord("J"), ideate: chord("I"), search: chord("K") }
function wire() {
  const plus = document.getElementById("plus")
  if (!plus || document.getElementById("r-search")) return
  const goo = document.createElement("div")
  goo.className = "plus-goo"
  plus.before(goo)
  const skirt = (id, cls, label, svg, keys, onclick) => {
    const b = document.createElement("button")
    b.type = "button"
    b.className = `r-skirt ${cls}`
    b.id = id
    b.setAttribute("aria-label", label)
    b.setAttribute("aria-keyshortcuts", keys.join("+").replace("⌘", "Meta").replace("⇧", "Shift"))
    b.dataset.tip = label
    b.dataset.keys = keys.join(" ")
    b.innerHTML = svg
    b.onclick = onclick
    return b
  }
  // the + keeps its title for no one: the tip says it, with its key
  plus.removeAttribute("title")
  plus.dataset.tip = "New"
  plus.dataset.keys = KEYS.new.join(" ")
  // Chat first under the +, above Ideate (12-02): the general agent, for anything in the workspace
  const chat = skirt("r-chat", "r-chat", "Chat", icon("chat", 16), KEYS.chat, () => (location.hash = "#/chat"))
  const ideate = skirt("r-ideate", "r-ideate", "Ideate", icon("ideate", 16), KEYS.ideate, () => dispatchEvent(new CustomEvent("raea:ideate")))
  const search = skirt("r-search", "r-search", "Search the workspace", SEARCH_SVG, KEYS.search, openConsole)
  goo.append(plus, chat, ideate, search)
  tips(goo)
}
addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "k") { e.preventDefault(); openConsole() }
  if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "j") { e.preventDefault(); location.hash = "#/chat" }
})

/** a tip beside a rail button on hover or keyboard focus: what it is and its keys */
function tips(root) {
  const tip = document.createElement("div")
  tip.className = "r-tip"
  tip.setAttribute("role", "tooltip")
  tip.id = "r-tip"
  document.body.append(tip)
  let t = 0
  const show = (el) => {
    clearTimeout(t)
    t = setTimeout(() => {
      tip.innerHTML = `<span>${el.dataset.tip}</span>${(el.dataset.keys ?? "").split(" ").filter(Boolean).map((k) => `<kbd>${k}</kbd>`).join("")}`
      const r = el.getBoundingClientRect()
      const narrow = innerWidth <= 760
      tip.style.left = `${narrow ? r.left + r.width / 2 : r.right + 10}px`
      tip.style.top = `${narrow ? r.top - 8 : r.top + r.height / 2}px`
      tip.classList.toggle("up", narrow)
      tip.classList.add("on")
      el.setAttribute("aria-describedby", "r-tip")
    }, tip.classList.contains("on") ? 0 : 280)
  }
  const hide = () => { clearTimeout(t); tip.classList.remove("on") }
  root.addEventListener("pointerover", (e) => { const el = e.target.closest("[data-tip]"); if (el) show(el) })
  root.addEventListener("pointerleave", hide)
  root.addEventListener("focusin", (e) => { const el = e.target.closest("[data-tip]"); if (el?.matches(":focus-visible")) show(el) })
  root.addEventListener("focusout", hide)
  root.addEventListener("click", hide)
}

if (!document.getElementById("con-css")) {
  const s = document.createElement("style")
  s.id = "con-css"
  s.textContent = `
.plus-goo { position: relative; display: flex; flex-direction: column; align-items: center; margin-bottom: 14px; }
.plus-goo .plus { position: relative; z-index: 1; margin: 0; }
/* a dock hanging from the +: one tray as wide as it, tucked under its rounded bottom so the two read as one shape, with
   Ideate and the search each a key of their own in it (a tile that lights under the pointer), not two slivers */
.plus-goo { isolation: isolate; }
.r-skirt { position: relative; width: 40px; height: 40px; padding: 0; border: 0; color: var(--ink-2); display: grid; place-items: center; cursor: pointer;
  background: color-mix(in srgb, var(--brand-fill, #141416) 9%, var(--rail, #f3f1ec)); transition: color .15s; }
.r-skirt::before { content: ""; position: absolute; left: 4px; right: 4px; bottom: 4px; height: 32px; border-radius: 10px; background: transparent; transition: background .15s, box-shadow .15s; }
.r-skirt svg { position: relative; width: 18px; height: 18px; }
.r-chat { z-index: 0; height: 56px; margin-top: -14px; padding-top: 16px; box-sizing: border-box; }
.r-chat::before { bottom: 2px; }
.r-chat[aria-current="page"] { color: var(--ink); }
.r-chat[aria-current="page"]::before { background: var(--card, #fff); box-shadow: 0 1px 2px rgba(20,20,22,.10), 0 0 0 1px color-mix(in srgb, var(--ink, #141416) 8%, transparent); }
.r-ideate { z-index: 0; height: 40px; }
.r-search { z-index: 0; height: 40px; border-radius: 0 0 14px 14px; }
.r-skirt:hover { color: var(--ink); }
.r-skirt:hover::before { background: var(--card, #fff); box-shadow: 0 1px 2px rgba(20,20,22,.10), 0 0 0 1px color-mix(in srgb, var(--ink, #141416) 8%, transparent); }
.r-skirt:active svg { transform: scale(.9); }
.r-skirt svg { transition: transform .2s; }
.r-skirt:focus-visible { outline: 2px solid var(--accent, #f0612e); outline-offset: 2px; }
.r-tip { position: fixed; z-index: 90; transform: translate(0, -50%) scale(.96); transform-origin: left center; display: flex; align-items: center; gap: 4px;
  padding: 5px 6px 5px 10px; border-radius: 9px; background: #1b1b1e; color: #f3f2ef; font-size: 12.5px; white-space: nowrap;
  box-shadow: 0 6px 24px rgba(0,0,0,.18); opacity: 0; pointer-events: none; transition: opacity .12s, transform .12s; /* dark already */ }
.r-tip.on { opacity: 1; transform: translate(0, -50%) scale(1); }
.r-tip.up { transform: translate(-50%, -100%) scale(.96); transform-origin: bottom center; } .r-tip.up.on { transform: translate(-50%, -100%) scale(1); }
.r-tip span { margin-right: 6px; }
.r-tip kbd { min-width: 18px; height: 18px; padding: 0 4px; border-radius: 5px; background: rgba(255,255,255,.12); color: #f3f2ef; font: 500 11px/18px var(--font, system-ui); text-align: center; /* dark already */ }
.plus-goo:hover .plus { transform: none; }
@media (max-width: 760px) { .plus-goo { flex-direction: row; margin: 0; } .r-skirt { display: none; } }
.con-scrim { /* dark already */ position: fixed; inset: 0; z-index: 80; background: rgba(20,20,22,.18); backdrop-filter: blur(3px); -webkit-backdrop-filter: blur(3px); display: flex; justify-content: center; align-items: flex-start; padding: 13vh 16px 16px; opacity: 0; transition: opacity .15s; }
@media (prefers-color-scheme: dark) { .con-scrim { /* dark already */ background: rgba(0,0,0,.5); } }
.con-scrim.in { opacity: 1; }
.con { width: min(640px, 100%); max-height: 70vh; display: flex; flex-direction: column; background: var(--card, #fff); border-radius: 16px; box-shadow: 0 24px 64px -16px rgba(20,20,22,.35), 0 0 0 1px rgba(20,20,22,.06); overflow: hidden; transform: translateY(-6px) scale(.985); transition: transform .2s cubic-bezier(.34, 1.56, .64, 1); }
.con-scrim.in .con { transform: none; }
.con-in { display: flex; align-items: center; gap: 12px; height: 58px; padding: 0 16px 0 18px; border-bottom: 1px solid var(--line); color: var(--ink-3); }
.con-in input { flex: 1; min-width: 0; height: 100%; border: 0; outline: none; background: none; font: inherit; font-size: 16px; color: var(--ink); }
.con kbd { font: 500 11px/1 var(--sans); color: var(--ink-3); background: var(--card); border: 1px solid var(--line); border-radius: 5px; padding: 3px 5px; }
.con-list { overflow-y: auto; padding: 6px 8px 8px; }
.con-g { padding: 10px 10px 4px; font-size: 11px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase; color: var(--ink-3); }
.con-r { display: flex; align-items: center; gap: 10px; width: 100%; height: 38px; padding: 0 10px; border: 0; border-radius: 9px; background: none; font: inherit; color: var(--ink); text-align: left; }
.con-r[aria-selected="true"] { background: rgba(20,20,22,.055); }
.con-ic { flex: none; width: 22px; height: 22px; display: grid; place-items: center; color: var(--ink-3); }
.con-t { flex: none; max-width: 55%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 14px; }
.con-s { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12.5px; color: var(--ink-3); }
.con-m { flex: none; font-size: 12px; color: var(--ink-3); }
.con-go { flex: none; font-size: 12px; color: var(--ink-3); opacity: 0; }
.con-r[aria-selected="true"] .con-go { opacity: 1; }
.con-none { margin: 18px 12px; color: var(--ink-3); font-size: 13.5px; }
.con-foot { display: flex; gap: 14px; align-items: center; padding: 9px 16px; border-top: 1px solid var(--line); font-size: 11.5px; color: var(--ink-3); }
.con-foot .grow { flex: 1; }
.con-foot kbd { margin-right: 3px; }
@media (max-width: 760px) { .con-scrim { padding-top: 8vh; } .con-foot { display: none; } }
@media (prefers-reduced-motion: reduce) { .r-search, .con, .con-scrim { transition: none; } }
`
  document.head.append(s)
}
wire()
