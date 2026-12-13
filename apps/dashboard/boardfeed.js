// The open board's feed (11-23, Shane: "for each board when open, a feed sidebar on the right that can expand out for
// that board"; later: "in the layout header ... with a notification badge when something is done"; then "it's supposed
// to be like in the feed on the desktop app", not "a bunch of random notifications"). A button in the header (Projects
// only) opens a full-height sidebar beside the page: the board's work, newest first, as the Inbox draws it (12-04,
// Shane: ReUI across both pages and their components): ReUI's Timeline (vendor/ai-pages/timeline.js), a day at a time,
// each entry a Frame or one line. Each file an agent's step named is a card of it, titled by what the step said
// before the path ("D: upgrade draft"), scrubbed under the pointer; each project's newest stop (needs you, delivered,
// stopped) is a card of its files, or one line when it has none. A step that made nothing isn't shown. A card opens
// its project. The button's badge counts stops since the feed was last open on that board (localStorage
// feed.seen:<workspace>:<board>). Open or not is kept per browser (projects.feed); on a phone it opens over the page.
import { skeleton } from "/thumbs.js"
import { icon } from "/ui.js"
import { esc, api, state } from "/app.js"
import * as FC from "/feedcard.js"
import * as ST from "/store.js"
import { visit } from "/app.js"

const KEY = "projects.feed"
const shown = () => localStorage.getItem(KEY) === "1"
let last = null

// the button is the sidebar's own toggle (11-23, Shane: "not a notification bell, it should be an expand/collapse
// icon"): a right-hand panel, its chevron pointing the way it will go
const PANE = (open) => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2.5"/><path d="M15 3v18"/><path d="${open ? "m8 9 3 3-3 3" : "m11 9-3 3 3 3"}"/></svg>`
// its width, dragged by the handle on its left edge, kept per browser
const WKEY = "projects.feed.w", WMIN = 280, WMAX = 720, WDEF = 360
const widthOf = () => Math.min(WMAX, Math.max(WMIN, Number(localStorage.getItem(WKEY)) || WDEF))
let btn = null, aside = null, here = null // here: the board drawn last ({ id, title })

/** the header's button and the page's sidebar, made once */
function parts() {
  if (!btn) {
    btn = document.createElement("button")
    btn.type = "button"
    btn.className = "bf-btn"
    btn.setAttribute("aria-label", "This board's Inbox")
    btn.innerHTML = `<span class="bf-ico">${PANE(false)}</span><b class="bf-badge" hidden></b>`
    btn.onclick = () => setOpen(!shown())
  }
  if (!aside) {
    aside = document.createElement("div") // not an <aside>: the page's details panel styles those
    aside.className = "bf"
    aside.setAttribute("role", "complementary")
    aside.setAttribute("aria-label", "This board's Inbox")
    aside.innerHTML = `<div class="bf-head"><b>Inbox</b><span class="bf-on"></span><button type="button" class="bf-x-btn" title="Hide this board's Inbox" aria-label="Hide this board's Inbox">${PANE(true)}</button></div><div class="bf-list"></div>`
    aside.querySelector(".bf-x-btn").onclick = () => setOpen(false)
    aside.style.width = `${widthOf()}px`
    aside.prepend(handle())
    // a card of a round opens the project at that round (11-30, Shane), any other at its current one
    aside.addEventListener("click", (ev) => { const r = ev.target.closest("[data-p]"); if (r) visit(`#/projects/${r.dataset.p}${r.dataset.r ? `?report=${r.dataset.r}` : ""}`) })
    document.querySelector(".app")?.after(aside)
  }
}
function setOpen(on) {
  localStorage.setItem(KEY, on ? "1" : "0")
  place()
  if (on && last) draw(last)
}
/** shown on Projects only; the button sits in the header's right */
function place() {
  parts()
  const on = /^#\/projects/.test(location.hash) && !!last
  const box = document.getElementById("actions")
  if (on && box && btn.parentElement !== box) box.prepend(btn)
  btn.hidden = !on
  btn.setAttribute("aria-expanded", String(on && shown()))
  btn.title = shown() ? "Hide this board's Inbox" : "Show this board's Inbox"
  btn.setAttribute("aria-label", btn.title)
  btn.querySelector(".bf-ico").innerHTML = PANE(on && shown())
  aside.classList.toggle("on", on && shown())
}
addEventListener("hashchange", () => { if (!/^#\/projects/.test(location.hash)) last = null; place() })

/** the sidebar's left edge: drag to resize (double-click: back to its default), or focus it and use the arrow keys */
function handle() {
  const h = document.createElement("div")
  h.className = "bf-grip"
  h.tabIndex = 0
  h.setAttribute("role", "separator")
  h.setAttribute("aria-orientation", "vertical")
  h.setAttribute("aria-label", "Resize the feed")
  h.setAttribute("aria-valuemin", String(WMIN))
  h.setAttribute("aria-valuemax", String(WMAX))
  h.title = "Drag to resize · double-click to reset"
  const set = (w, keep = true) => {
    w = Math.round(Math.min(WMAX, Math.max(WMIN, w, 0)))
    aside.style.width = `${w}px`
    h.setAttribute("aria-valuenow", String(w))
    if (keep) localStorage.setItem(WKEY, String(w))
  }
  set(widthOf(), false)
  h.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return
    e.preventDefault()
    h.setPointerCapture(e.pointerId)
    const x0 = e.clientX, w0 = aside.getBoundingClientRect().width
    document.body.classList.add("bf-dragging")
    const move = (ev) => set(w0 + (x0 - ev.clientX), false)
    const up = (ev) => {
      set(w0 + (x0 - ev.clientX))
      document.body.classList.remove("bf-dragging")
      h.removeEventListener("pointermove", move)
      h.removeEventListener("pointerup", up)
      h.removeEventListener("pointercancel", up)
    }
    h.addEventListener("pointermove", move)
    h.addEventListener("pointerup", up)
    h.addEventListener("pointercancel", up)
  })
  h.addEventListener("dblclick", () => set(WDEF))
  h.addEventListener("keydown", (e) => {
    const step = e.shiftKey ? 64 : 16
    if (e.key === "ArrowLeft") set(aside.getBoundingClientRect().width + step)
    else if (e.key === "ArrowRight") set(aside.getBoundingClientRect().width - step)
    else if (e.key === "Home") set(WDEF)
    else return
    e.preventDefault()
  })
  return h
}

const seenKey = (id) => `feed.seen:${state.ws}:${id}`

/** the Inbox and the clients (their logos lead the cards), as every page reads them (store.js): asked again when
 *  they're older than 15 s, drawn again only when one reads differently. (Before: their own reads on every draw of the
 *  board, beside the rail's and the Inbox's own, and one that failed was asked again at once, without end.) */
function fetchInbox(redraw) {
  for (const [key, maxAge] of [["inbox", 15000], ["clients", 60000]]) {
    if (ST.age(key) <= maxAge) continue
    const v = ST.version(key)
    ST.load(key).then(() => { if (ST.version(key) !== v) redraw() }, () => {})
  }
}

const dayOf = (ms) => { const d = new Date(ms), t = new Date(); const k = (x) => x.toDateString(); if (k(d) === k(t)) return "Today"; t.setDate(t.getDate() - 1); if (k(d) === k(t)) return "Yesterday"; return d.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" }) }
/** a line as words: no markdown marks, no table rows */
const plain = (t) => String(t ?? "").split("\n").filter((l) => !/^\s*\|/.test(l)).join(" ").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/[*_`#>]+/g, "").replace(/\s+/g, " ").trim()
// a stop's look: its tone and word
const STOP = { check: ["you", "Waiting"], drafts: ["you", "Drafts to approve"], comments: ["you", "New comments"], alert: ["you", "Needs you"], failed: ["bad", "Failed"], stopped: ["bad", "Stopped"], delivered: ["ok", "Delivered"] }
// a step an agent writes is shown only when it made something: the feed is the work, not the log (Shane 11-23: "just a
// bunch of random notifications")
/** a note's label: what it says before the file's path ("D: upgrade draft (FE36 candy levels): out/deliver/…mp4"),
 *  else the file's name */
const labelOf = (text, file) => {
  const t = plain(text), i = t.search(/[\w./-]*\.(?:mp4|mov|webm|m4v|png|jpe?g|gif|webp)\b/i)
  const l = (i > 0 ? t.slice(0, i) : "").replace(/[\s:;,–—-]+$/, "").trim()
  return l ? (l.length > 90 ? `${l.slice(0, 88)}…` : l) : file.replace(/\.[a-z0-9]+$/i, "")
}
const secsOf = (text) => { const m = String(text ?? "").match(/\((\d+(?:\.\d+)?)\s*s\)/); return m ? `${Math.round(Number(m[1]))} s` : "" }

/** an entry as the Inbox's ReUI timeline draws it (ai/src/pages/timeline.tsx): a stop or what was made, with its
 *  pictures, is a Frame; what has nothing to look at is one line */
const cardOf = (o) => ({ card: { title: o.title, word: o.word ?? "", tone: o.tone ?? "", at: o.at, version: o.version, open: !!o.open, pics: (o.pics ?? []).map((x) => FC.picModel(FC.pic(x))), client: FC.clientModel(o.client), tags: (o.tags ?? []).filter(Boolean), acts: [] } })
const rowOf = (o) => ({ row: { title: o.title, chip: o.chip, word: o.word, tone: o.tone ?? "", at: o.at, client: FC.clientModel(o.client), who: o.who ?? "" } })
/** an entry's indicator, by its tone (timeline.tsx MARK) */
const MARK = { you: "you", ok: "ok", bad: "bad", run: "live" }

/** the board's feed as the app's: what its projects made, as cards; each stop as a card with its files */
function rowsOf(projects, made) {
  const rows = []
  const entries = ST.cached("inbox")?.data ?? []
  const clients = ST.cached("clients")?.data ?? state.clients ?? []
  for (const p of projects) {
    const items = made.get(p.id) ?? []
    const name = String(p.title).replace(/^Game:\s*/i, "")
    const agent = p.poster ? FC.from(p.poster) : FC.who(p.agent_look, p.agent_name)
    // its client's logo leads each of its cards and rows (feedcard.js logo)
    const client = clients.find((c) => c.id === p.client) ?? null
    const shown = new Set()
    // the same moment twice within ten minutes (an approval said by the agent and by the person) shows once
    const said = new Set()
    const once = (kind, t) => { const k = `${kind === "check" || kind === "checkpoint" ? "you" : kind === "delivered" ? "delivered" : kind}|${Math.floor(t / 600000)}`; if (said.has(k)) return false; said.add(k); return true }
    // its stops, from the inbox: the files they name, else what was delivered, else its latest
    // only where it is now: its newest stop (an older one was answered or passed)
    for (const e of entries.filter((x) => x.project === p.id && STOP[x.kind]).sort((a, b) => b.at - a.at).slice(0, 1)) {
      const [tone, word] = STOP[e.kind]
      const own = (e.media?.length ? e.media : (e.files ?? []).filter((f) => f.url)).filter((m) => m.type === "video" || m.type === "image").map(FC.pic)
      const said = FC.pickNamed(`${e.summary ?? ""} ${e.step ?? ""} ${e.text ?? ""}`, items)
      const lib = said.length ? said : items.filter((i) => i.kind === "delivery").length ? items.filter((i) => i.kind === "delivery") : items.filter((i) => i.type === "video").slice(0, 8)
      const pics = [...own, ...lib.map(FC.pic)]
      // nothing to look at: one line, as the app's thin rows
      const it = pics.length
        ? cardOf({ title: name, word, tone, at: e.at, open: e.open && tone === "you", pics, client, tags: [agent, FC.shapeOf(pics[0]?.name), pics.length > 1 ? `${pics.length} files` : ""] })
        : rowOf({ title: name, chip: word, word: plain(e.step || e.text), tone, at: e.at, client, who: agent?.html })
      if (once(e.kind, e.at)) rows.push({ at: e.at, news: true, tone, p: p.id, ...it })
    }
    const stopped = new Set(entries.filter((x) => x.project === p.id).map((x) => x.kind))
    for (const v of (p.events ?? []).slice().sort((a, b) => b.at - a.at)) {
      const files = FC.pickNamed(v.text, items).filter((i) => !shown.has(i.id))
      if (files.length) {
        files.forEach((i) => shown.add(i.id))
        const v1 = FC.versionOf(files[0].name)
        // the round these files were shown in: the first stop at or after them
        const ri = (p.reports ?? []).findIndex((r) => (r.at ?? 0) >= v.at - 60_000)
        rows.push({ at: v.at, tone: "", p: p.id, ...(ri >= 0 && ri < (p.reports?.length ?? 0) - 1 ? { r: String(ri) } : {}), ...cardOf({ title: labelOf(v.text, files[0].name), at: v.at, version: v1, pics: files, client, tags: [agent, name, FC.shapeOf(files[0].name), secsOf(v.text)] }) })
      } else if (v.kind === "delivered" && !stopped.size && once("delivered", v.at)) {
        const pics = items.filter((i) => i.kind === "delivery")
        rows.push({ at: v.at, news: true, tone: "ok", p: p.id, ...(pics.length
          ? cardOf({ title: name, word: "Delivered", tone: "ok", at: v.at, pics, client, tags: [agent, pics.length > 1 ? `${pics.length} files` : ""] })
          : rowOf({ title: name, chip: "Delivered", tone: "ok", at: v.at, client, who: agent?.html })) })
      }
    }
    // what it made that no step named: one card of its latest
    const rest = items.filter((i) => !shown.has(i.id) && i.kind !== "delivery")
    if (rest.length && !rows.some((r) => r.p === p.id)) rows.push({ at: rest[0].created_at ?? p.updated_at, tone: "", p: p.id, ...cardOf({ title: name, word: "Made", at: rest[0].created_at ?? p.updated_at, pics: rest, client, tags: [agent, `${rest.length} file${rest.length === 1 ? "" : "s"}`] }) })
  }
  return rows.sort((a, b) => b.at - a.at).slice(0, 80)
}

/** the feed for the board that's open: `id` ("all", a board's or a workflow's), its `title`, the `projects` it shows */
export function draw({ id, title, projects }) {
  last = { id, title, projects }
  place()
  const redraw = () => last && draw(last)
  const open = shown()
  // closed, it reads nothing of its own: its badge counts from what the rail's number already read
  if (open) fetchInbox(redraw)
  const made = open ? FC.outputs(redraw) : FC.known()
  const rows = rowsOf(projects, made)
  // the badge: what finished, stopped or came to need you since the feed was last open on this board
  const newest = rows.find((r) => r.news)?.at ?? 0
  let seen = Number(localStorage.getItem(seenKey(id)) || 0)
  if (!seen && newest) { seen = newest; localStorage.setItem(seenKey(id), String(seen)) }
  if (open && newest > seen) { seen = newest; localStorage.setItem(seenKey(id), String(seen)) }
  const news = rows.filter((r) => r.news && r.at > seen).length
  const badge = btn.querySelector(".bf-badge")
  badge.hidden = !news
  badge.textContent = news > 99 ? "99+" : String(news)
  btn.classList.toggle("has", !!news)
  btn.setAttribute("aria-label", news ? `This board's Inbox: ${news} new` : "This board's Inbox")
  aside.querySelector(".bf-on").textContent = title
  const list = aside.querySelector(".bf-list")
  // drawn while it's shown: nothing yet is a line (or the skeleton while it reads), the rest the Inbox's timeline
  if (!open) return
  if (!rows.length) {
    const html = ST.cached("inbox") === undefined || !FC.loaded() ? skeleton(4, 64) : `<p class="bf-none">${`Nothing here yet. What ${id === "all" ? "your" : "this board's"} projects make shows up here as they make it.`}</p>`
    if (list.dataset.html !== html) { dropView(list); list.innerHTML = html; list.dataset.html = html }
    return
  }
  if (!TL) { view().then(redraw, () => {}); return }
  let box = list.querySelector(":scope > .bf-tl")
  if (!box) { list.innerHTML = `<div class="bf-tl"></div>`; delete list.dataset.html; box = list.firstElementChild }
  const days = [], keys = new Set()
  for (const r of rows) {
    let key = `${r.p}:${r.at}:${r.card ? "c" : "r"}`
    while (keys.has(key)) key += "'"
    keys.add(key)
    const entry = { key, mark: MARK[r.tone] ?? "done", p: r.p, r: r.r, card: r.card, row: r.row }
    const d = dayOf(r.at), at = days.at(-1)
    if (at?.name === d) at.items.push(entry)
    else days.push({ name: d, items: [entry] })
  }
  const top = list.scrollTop
  TL.draw(box, { bands: [{ key: "board", name: "", hidden: false, days }] })
  list.scrollTop = top
  FC.wire(list)
}

/* the timeline (vendor/ai-pages/timeline.js, the Inbox's): loaded when the feed first opens */
let TL = null, tlLoad = null
const view = () => (tlLoad ??= import("/vendor/ai-pages/timeline.js").then((m) => (TL = m)))
function dropView(list) { const box = list.querySelector(":scope > .bf-tl"); if (box && TL) TL.unmount(box) }

if (!document.getElementById("bf-css")) {
  const s = document.createElement("style")
  s.id = "bf-css"
  s.textContent = `
.bf { --ink-4: #a3a2a8; position: relative; display: none; flex: none; width: 360px; max-width: 70vw; height: 100%; flex-direction: column; min-height: 0; border-left: 1px solid var(--line); background: var(--page, #f9f7f3); }
.bf.on { display: flex; animation: bf-in .2s var(--ease, ease-out); }
.bf-grip { position: absolute; z-index: 5; left: -4px; top: 0; bottom: 0; width: 8px; cursor: col-resize; touch-action: none; outline: none; }
.bf-grip::after { content: ""; position: absolute; left: 3px; top: 0; bottom: 0; width: 2px; background: transparent; transition: background .15s; }
.bf-grip:hover::after, .bf-grip:focus-visible::after, .bf-dragging .bf-grip::after { background: var(--ink-3, #75747b); }
.bf-grip::before { content: ""; position: absolute; left: 2px; top: 50%; width: 4px; height: 32px; margin-top: -16px; border-radius: 2px; background: var(--line-2, #d6d4ce); opacity: 0; transition: opacity .15s; }
.bf:hover .bf-grip::before { opacity: 1; }
.bf-dragging .bf-grip::before { opacity: 0; }
.bf-dragging, .bf-dragging * { cursor: col-resize !important; user-select: none !important; }
.bf-dragging iframe, .bf-dragging video { pointer-events: none; }
.bf-ico { display: grid; place-items: center; }
/* a wide feed squeezes the header: the board's name keeps its one line, and the search gives way */
#title { flex-shrink: 0; max-width: 40vw; }
.board-pick { max-width: 100%; }
.board-pick > span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
@keyframes bf-in { from { opacity: 0; transform: translateX(8px); } }
.bf-btn { position: relative; width: 40px; height: 40px; border: 0; border-radius: 12px; background: rgba(20,20,22,.045); color: var(--ink-3); display: grid; place-items: center; transition: background .2s, color .2s; }
.bf-btn[hidden] { display: none; }
.bf-btn:hover, .bf-btn[aria-expanded="true"] { background: rgba(20,20,22,.08); color: var(--ink); }
.bf-btn.has { color: var(--ink); }
.bf-btn .bf-badge { position: absolute; top: -4px; right: -4px; box-shadow: 0 0 0 2px var(--page, #f9f7f3); }
.bf-x-btn { width: 32px; height: 32px; border: 0; border-radius: 9px; background: none; color: var(--ink-3); display: grid; place-items: center; }
.bf-x-btn:hover { background: rgba(20,20,22,.06); color: var(--ink); }
.bf-badge { min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px; background: var(--ink, #141416); color: #fff; font-size: 10.5px; font-weight: 700; line-height: 18px; text-align: center; font-variant-numeric: tabular-nums; }
.bf-head { display: flex; align-items: center; gap: 8px; height: 70px; flex: none; padding: 0 12px 0 18px; font-size: 13px; }
.bf-head b { font-weight: 600; }
.bf-on { flex: 1; min-width: 0; color: var(--ink-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.bf-list { flex: 1; overflow-y: auto; padding: 0 14px 14px 14px; position: relative; }
.bf { --fc-h: 300px; }
.bf-none { margin: 10px 0; font-size: 12.5px; color: var(--ink-3); line-height: 1.5; }
/* an entry opens its project; the Inbox's More menu isn't offered here */
.bf .ib-more { display: none; }
.bf-tl { padding-top: 4px; }
@media (max-width: 760px) { .bf.on { position: fixed; inset: 0; width: auto !important; max-width: none; z-index: 60; border: 0; } .bf-grip { display: none; } }
`
  document.head.append(s)
}
