// Inbox: the homepage. One stream, newest first, on a time rail, as the raea app's feed is (apps/app src/feed: a
// centred column of cards, a rail down the left with a dot for each card and each day's name where it starts). The rail
// and the cards are ReUI's Timeline and its primitives (12-04, Shane), drawn by vendor/ai-pages/timeline.js
// (ai/src/pages/timeline.tsx) from the model this page builds; this page keeps what's read and what a click does. From
// GET /v1/inbox (src/harness/inbox.ts). What needs you, and what was delivered, is the feed's card (feedcard.js, the
// app's card: Shane 11-23 "preview scrub thumbnails, tags info, less text"): the stop it's at, the files it showed or
// its project made, scrubbed under the pointer, and tags; a click opens its review page. What's working or done is
// one line. That's all of it:
// a card is clicked to open, J and K move, Enter opens, right-click has the rest.
import { contextMenu, openMenu, toast, copy, icon, claudeLogo, geminiLogo } from "/ui.js"
import * as OS from "/outside.js"
import { empty } from "/empty.js"
import { esc, api, setTitleCount, meta as searchMeta, drawFilter, state, visit } from "/app.js"
import * as ST from "/store.js"
import { setHtml } from "/keyed.js"
import { STATUS, BASE } from "/base.js"
import * as B from "/boards.js"
import * as FC from "/feedcard.js"
import { skeleton, thumbable, thumbImg } from "/thumbs.js"
import * as SL from "/sharelink.js"
import { style as tokenLook } from "/tokens.js"

let root = null
let loading = null // mount's load(), which the rail's + waits for
let entries = [], agents = [], clients = [], counts = { waiting: 0 }, hiddenN = 0
// the homepage's bands (apps/dashboard/docs/home.feature HM4, bands.ts): each entry carries its band (waiting, working, feed) and each
// project is one card. pages: the feed's cards read past the first page (Load more), kept across reads; next its cursor
let pages = [], next = null, moreBusy = false
const opened = new Set() // cards whose earlier rounds are open in place
let showHidden = false // what's been removed from the Inbox, shown again (faded) until it's turned off
let clientOn = null // one client's entries only ("none": no client's); null: every client's
// what it shows is picked from the filter beside the search (app.js drawFilter; Shane, 11-23: not a switch on the page)
let q = "", sel = -1, sig = ""
let scrollAt = 0, scrollWs = "" // where the page was scrolled to when it was left, to come back to
// the connected sessions (outside.js): the ones running now as thin rows at the top, the ones that stopped in the
// timeline where they stopped (Shane 11-28: "show up in feed at the top if they are currently active as thin rows ...
// and only if they are ACTUALLY running ... or where they stopped in the timeline"); never one whose project the
// timeline already shows (11-30)
let sessions = [], sessionsAt = 0, sessionsSig = "", pastSig = ""
// the filter is kept per workspace on this device (Shane 11-28: "it defaults to the same filter settings every time. It
// doesn't save whatever I had last"); only a workspace never filtered here starts on what needs you, if anything does
const FKEY = () => `ib-filter:${state.ws}`
let kept = false
function keep() { kept = true; try { localStorage.setItem(FKEY(), JSON.stringify({ client: clientOn })) } catch {} }
function recall() {
  try { const v = JSON.parse(localStorage.getItem(FKEY()) || "null"); if (v) { clientOn = v.client ?? null; kept = true; return } } catch {}
  clientOn = null; kept = false
}

// what you've seen (apps/dashboard/docs/home.feature HM6): kept on the server for you, each card at its time, so the app and the browser
// agree and a stop that comes again (another version: its time moves) is new again. A card drawn in the Inbox while
// the window is in front is seen; the number on the rail is what waits on you, and what's unseen only makes it stand out
const sawHere = new Map() // id -> at, sent and not yet read back
const isSeen = (e) => !!e.seen || sawHere.get(e.id) === e.at
const unseen = (list) => list.filter((e) => e.band === "waiting" && !e.hidden && !isSeen(e)).length
function see(list) {
  if (document.hidden) return
  const fresh = list.filter((e) => !isSeen(e))
  if (!fresh.length) return
  for (const e of fresh) sawHere.set(e.id, e.at)
  api("/v1/inbox/seen", { method: "POST", body: JSON.stringify({ ids: fresh.slice(0, 500).map((e) => [e.id, e.at]) }) }).catch(() => { for (const e of fresh) sawHere.delete(e.id) })
  drawBadge()
}

const CSS = `
.ib { max-width: 760px; margin: 0 auto; padding: 4px 24px 64px; }
.ib-e.going { opacity: .45; pointer-events: none; transition: opacity .2s; }
.ib-pill { position: sticky; top: 12px; z-index: 5; display: flex; align-items: center; gap: 6px; margin: 0 auto -32px; height: 32px; padding: 0 14px; border: 0; border-radius: 999px; background: var(--brand-fill, #141416); color: var(--on-brand, #fff); font: 600 12.5px/1 inherit; cursor: pointer; box-shadow: 0 4px 14px rgb(0 0 0 / .16); }
.ib-pill[hidden] { display: none; }
.ib-start { max-width: 560px; margin: 12vh auto 0; display: grid; gap: 14px; }
.ib-setup:empty { display: none; }
.ib-setup { margin-top: 18px; }
.ib-keys { border: 0; border-radius: 14px; padding: 18px 22px; background: var(--card, #fff); color: var(--ink); box-shadow: 0 18px 48px rgb(0 0 0 / .22); }
.ib-keys::backdrop { background: rgb(0 0 0 / .18); }
.ib-keys dl { display: grid; grid-template-columns: auto 1fr; gap: 10px 16px; margin: 0; align-items: center; }
.ib-keys dt { margin: 0; text-align: right; }
.ib-keys dd { margin: 0; font-size: 13.5px; }
.ib-keys kbd { display: inline-block; min-width: 22px; padding: 3px 7px; border-radius: 6px; background: color-mix(in srgb, var(--ink) 7%, transparent); font: 600 12px/1.2 ui-monospace, monospace; text-align: center; }
.ib-sk { max-width: 760px; margin: 24px auto; padding: 0 20px; }
.ib-empty { margin: 48px auto; max-width: 420px; text-align: center; color: var(--ink-3); line-height: 1.55; }
.ib-empty b { display: block; color: var(--ink); font-size: 15px; margin-bottom: 4px; }
[data-band="feed"] .ib-e { content-visibility: auto; contain-intrinsic-size: auto 96px; }
@media (max-width: 720px) { .ib { padding: 4px 12px 48px; } }`
let styled = false
const style = () => {
  if (styled) return
  styled = true
  const s = document.createElement("style"); s.textContent = CSS; document.head.append(s)
  if (!document.querySelector('link[href="/vendor/ai/ai.css"]')) document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/vendor/ai/ai.css" }))
}
/* the timeline (vendor/ai-pages/timeline.js): loaded at the first visit, shared by every draw after */
let TL = null, tlLoad = null
const view = () => (tlLoad ??= import("/vendor/ai-pages/timeline.js").then((m) => (TL = m)))
const bandsEl = () => root?.querySelector(":scope > .ib > .ib-bands")
/** the timeline let go of before what holds it is written over (a failed read's message, another page) */
function dropView() { const el = bandsEl(); if (el && TL) TL.unmount(el) }

/* ---------- time ---------- */
const ago = (ms) => { const s = (Date.now() - ms) / 1000; return s < 60 ? "now" : s < 3600 ? `${Math.round(s / 60)}m` : s < 86400 ? `${Math.round(s / 3600)}h` : `${Math.round(s / 86400)}d` }
function dayName(ms) {
  const d = new Date(ms), t = new Date(), y = new Date(Date.now() - 86400_000)
  const same = (a, b) => a.toDateString() === b.toDateString()
  if (same(d, t)) return "Today"
  if (same(d, y)) return "Yesterday"
  if (Date.now() - ms < 6 * 86400_000) return d.toLocaleDateString(undefined, { weekday: "long" })
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" })
}

/* ---------- one entry ---------- */
const agentOf = (e) => agents.find((a) => a.id === e.agent)
const clientOf = (e) => clients.find((c) => c.id === e.client)?.name
const clientFor = (e) => clients.find((c) => c.id === e.client) ?? null
const BIG = new Set(["check", "drafts", "failed", "stopped", "comments", "alert"])
// notes sent (11-28): the card stays, quiet, until the next version or Remove
const isBig = (e) => (e.open && BIG.has(e.kind)) || e.kind === "delivered" || e.kind === "sent" || e.kind === "round"
const WORD = { check: ["you", null], drafts: ["you", "Approve the files"], comments: ["you", "New comments"], alert: ["you", "Look at this"], failed: ["bad", STATUS.failed], stopped: ["bad", STATUS.stopped], delivered: ["ok", "Delivered"], sent: ["run", "Notes sent"] }

/** what an entry shows (feedcard.js): the files it names, else what its project made last; an entry's own shown files first */
function picsOf(e, made) {
  const own = (e.media?.length ? e.media : (e.files ?? []).filter((f) => f.url)).filter((m) => m.type === "video" || m.type === "image" || /\.(mp4|mov|webm|png|jpe?g|webp|gif)(\?|$)/i.test(m.url ?? "")).map(FC.pic)
  const items = e.project ? made.get(e.project) ?? [] : []
  const said = FC.pickNamed(`${e.summary ?? ""} ${e.step ?? ""} ${e.text ?? ""}`, items)
  const theirs = (said.length ? said : items.filter((i) => i.type === "video").slice(0, 12)).map(FC.pic)
  // one file's links differ by their signatures (its own link and its library item's)
  const seen = new Set(), file = (x) => x.url.split("?")[0]
  return [...own, ...theirs].filter((x) => x.url && !seen.has(file(x)) && seen.add(file(x)))
}
/** a picture as the timeline draws it (parts.tsx Pic): a video's light copy to scrub, its thumbnail; a picture's markup */
// a picture and a client as the ReUI pages draw them (feedcard.js, shared with the board's Inbox panel)
const { picModel, clientModel } = FC
/** who made it, small: the tool that showed it, else its agent's head */
const whoHtml = (look, poster) => (poster ? B.posterIcon(poster, 13) : look !== undefined ? B.headIcon(look, 13) : "")
function cardModel(e, made) {
  const a = agentOf(e), co = clientFor(e), cl = co?.logo ? "" : co?.name, n = e.comments?.count ?? 0
  const [tone, w] = WORD[e.kind] ?? ["", ""]
  const fyi = e.kind === "check" && e.intent === "fyi"
  const word = fyi ? "To look at" : e.kind === "check" || e.kind === "round" ? e.stage?.name || String(e.step || "").split(":")[0] || "Needs you" : w
  const pics = picsOf(e, made)
  // one line, only when there's nothing to look at
  // notes sent: the notes, in a line, always (what it's working on)
  const line = e.kind === "round" ? outcome(e) : e.kind === "sent" ? (e.summary ? `Your notes: ${e.summary.split("\n")[0].slice(0, 160)}` : "Working on your notes") : pics.length ? "" : String(e.text || e.step || "").split("\n")[0].replace(/[*_`#>]+/g, "").trim()
  const shape = FC.shapeOf(pics[0]?.name)
  // a stop says what it asks of you, once (11-30: its step said again under its stage, "Strategist review: Approve the
  // plan" under "Strategist review"), and the brief's open count: "Approve the plan · 4 of 10 cuts · 4 to answer"
  const ask = e.kind === "check" && !fyi ? askLine(e) : []
  return { title: e.title, word, tone, at: e.at, client: clientModel(co), ...(e.kind === "check" || e.kind === "round" ? { round: e.version } : { version: e.version }), line: ask.length ? "" : line, ask, pics: pics.map(picModel), open: e.open && tone === "you",
    // what it offers, from the card table (feedcard.js CARD, apps/dashboard/docs/home.feature HM5a): one thing to do and at most two
    // others. Approve is offered only on a simple stop: nothing to answer, nothing short, its files on the card
    acts: FC.actsFor(cardKind(e), (act) => canDo(e, act, pics)),
    choose: e.intent === "choose" ? (e.options ?? []).map((o) => ({ label: o.label, recommended: !!o.recommended, pic: o.media?.[0] ? picModel(FC.pic(o.media[0])) : null })) : null,
    tags: [e.poster ? FC.from(e.poster) : a && FC.who(a.look, a.name), cl, shape, pics.length > 1 ? `${pics.length} files` : "", n ? `${n} comment${n === 1 ? "" : "s"}` : ""].filter(Boolean) }
}
/** which row of the card table a card is (feedcard.js CARD) */
const cardKind = (e) => (e.kind === "check" && e.intent === "fyi" ? "fyi" : e.kind === "check" && e.intent === "choose" ? "choose" : e.kind)
function canDo(e, act, pics = []) {
  if (act === "approve") return e.kind === "check" && !e.intent && !e.ask?.open && !e.ask?.countShort && !e.ask?.short && pics.length > 0
  if (act === "ack") return e.kind === "check" ? e.intent === "fyi" : canGotIt(e)
  if (act === "again" || act === "fork") return !!e.project && e.open
  if (act === "chat" || act === "share") return !!e.project
  return true
}
/** a decision sent after 6 s, with Undo (apps/dashboard/docs/home.feature HM5a): the card fades meanwhile and comes back if undone */
const going = new Map() // entry id -> its timer
function decideLater(e, said, body) {
  if (going.has(e.id)) return
  const el = () => root?.querySelector(`.ib-e[data-id="${globalThis.CSS.escape(e.id)}"]`)
  el()?.classList.add("going")
  const t = setTimeout(async () => {
    going.delete(e.id)
    try { await api(`/v1/projects/${encodeURIComponent(e.project)}/decide`, { method: "POST", body: JSON.stringify(body) }); sig = ""; await load() } catch (err) { el()?.classList.remove("going"); toast(`Couldn't: ${err.message}`) }
  }, 6000)
  going.set(e.id, t)
  toast(said, () => { clearTimeout(t); going.delete(e.id); el()?.classList.remove("going") })
}
/** what was said at a round already answered (an Inbox round card) */
function outcome(e) {
  const who = (e.by ?? []).map((b) => String(b).split("@")[0]).filter(Boolean).join(", ")
  const note = String(e.note ?? "").split("\n").map((x) => x.replace(/[*_`#>]+/g, "").trim()).find(Boolean) ?? ""
  if (e.answer === "approved") return `Approved${who ? ` by ${who}` : ""}`
  if (e.answer === "seen") return "Seen"
  return note ? `Sent back: ${note.slice(0, 160)}` : `Sent back${who ? ` by ${who}` : ""}`
}
/** a stop's ask as parts: its step's own words (past "Stage:"), then what the brief still needs (inbox.ts askOf) */
function askLine(e) {
  const step = String(e.step || "").replace(/^[^:]{1,60}:\s*/, "").trim()
  const k = e.ask
  // what to do, and one badge for the brief's questions waiting on an answer (11-30, Shane: "7 of 18 cuts · 1 to
  // answer doesn't make any sense, it should just be a badge that says how many questions can be answered"); a cut
  // count short of the brief is itself one of those questions (Accept N / Hold to M on the plan page)
  const parts = [step || "Your sign-off"]
  if (k?.open) parts.push({ text: `${k.open} question${k.open === 1 ? "" : "s"}`, tone: "badge" })
  return parts
}
function rowModel(e) {
  // a stop an agent is reviewing (apps/dashboard/docs/home.feature HM2b) is at work: the reviewer's face, and that it's reviewing
  if (e.kind === "check" && e.open && e.on?.via === "agent") {
    const r = agents.find((x) => x.id === e.on.id)
    return { title: e.title, chip: "Reviewing", word: `${r?.name ?? e.on.name ?? "An agent"} · ${e.step ?? ""}`, tone: "run", at: e.at, who: whoHtml(r?.look ?? null), client: clientModel(clientFor(e)) }
  }
  const a = agentOf(e)
  // its state is a chip at the row's end, one colour a state (12-01, Shane: "so hard to delineate at a glance"); the words beside it only add to it
  const [chip, tone, st] = e.kind === "working" ? ["Working", "run", e.step || ""] : e.kind === "round" ? [`Round ${e.version ?? 1}`, "past", [e.stage?.name, outcome(e)].filter(Boolean).join(" · ")] : e.kind === "check" ? ["Answered", "past", ""] : ["", "", e.text || "Done"]
  return { title: e.title, chip, word: st, tone, at: e.at, who: whoHtml(a?.look, e.poster), client: clientModel(clientFor(e)) }
}
/** how old an entry is, for the timeline: fresh (under 18 h), then fainter, then faintest past three days */
const ageClass = (at) => { const h = (Date.now() - (at || 0)) / 3_600_000; return h < 18 ? "" : h < 72 ? " aged" : " old" }
const kindClass = (e) => (e.kind === "round" ? "done" : e.kind === "delivered" ? "ok" : e.kind === "sent" ? "live" : isBig(e) ? "you" : e.kind === "working" ? "live" : "done")

/* ---------- the page ---------- */
const shown = () => { return entries.filter((e) => (!clientOn || (clientOn === "none" ? !e.client : e.client === clientOn)) && (!q || `${e.title} ${e.step ?? ""} ${e.summary ?? ""} ${clientOf(e) ?? ""}`.toLowerCase().includes(q))) }

/** what the timeline's dot and line say an entry is (timeline.tsx MARK) */
function markOf(e) {
  if (e.band === "working") return "live"
  if (e.kind === "failed" || e.kind === "stopped") return "bad"
  const k = kindClass(e)
  return k === "you" ? (isSeen(e) ? "seen" : "you") : k
}
/** one entry as the timeline takes it: Working now is one line a project; the other bands a card when there's
 *  something to look at. Where it is in the list (data-i) and whether it's picked are the page's (move, keys) */
function entryModel(e, made, at) {
  const card = e.band !== "working" && isBig(e) && (e.kind !== "round" || picsOf(e, made).length)
  return { key: `e:${e.id}`, id: e.id, i: at.get(e.id), selected: at.get(e.id) === sel, mark: markOf(e), age: ageClass(e.at).trim(), hidden: !!e.hidden, ...(card ? { card: cardModel(e, made) } : { row: rowModel(e) }), fold: foldModel(e) }
}
/** one thing a card folds, in a line: what it was and when, not the project's name again */
function earlierModel(x) {
  const what = x.kind === "round" ? [`Round ${x.version ?? 1}`, outcome(x)] : x.kind === "comments" ? [`${x.comments?.count ?? 0} comment${x.comments?.count === 1 ? "" : "s"}`] : x.kind === "sent" ? ["Notes sent", x.summary] : [WORD[x.kind]?.[1] ?? x.kind, x.text]
  return { text: what.filter(Boolean).join(" · "), at: x.at }
}
/** what a card folds (bands.ts fold): "3 earlier rounds · 2 comments", opened in place */
function foldModel(e) {
  const es = e.earlier ?? []
  if (!es.length) return null
  const rounds = es.filter((x) => x.kind === "round" || x.kind === "sent").length
  const comments = es.reduce((n, x) => n + (x.kind === "comments" ? x.comments?.count ?? 0 : 0), 0)
  const label = [rounds && `${rounds} earlier round${rounds === 1 ? "" : "s"}`, comments && `${comments} comment${comments === 1 ? "" : "s"}`].filter(Boolean).join(" · ") || `${es.length} earlier`
  return { label, open: opened.has(e.id), earlier: opened.has(e.id) ? es.map(earlierModel) : [] }
}
const BANDS = [["waiting", "Waiting on you"], ["working", "Working now"], ["feed", "Since you looked"]]
function render() {
  if (!root) return
  if (!TL) { view().then(() => render(), (err) => { if (root && !bandsEl()) root.innerHTML = empty({ art: "inbox", title: "Couldn't load the inbox", line: err.message }) }); return }
  const list = shown()
  const made = FC.outputs(() => root && render())
  setTitleCount(counts.waiting || 0)
  drawBadge()
  // The page's frame is made once, and the timeline draws only what reads differently (React, by each entry's key):
  // a card that reads as it did keeps its pictures and its place under the pointer (11-30: "it keeps loading unloading")
  // what's read now, kept where it is when the draw puts something above it (hold)
  held = root.scrollTop > HOLD_PX ? anchorOf() : null
  let box = root.querySelector(":scope > .ib")
  if (!box) {
    root.innerHTML = `<div class="ib" aria-busy="false"><div class="ib-bands"></div><div class="ib-none"></div></div>`
    box = root.firstElementChild
    box.addEventListener("click", (ev) => {
      if (ev.target.closest("[data-more]")) loadMore()
    })
  }
  const of = (k) => list.filter((e) => e.band === k)
  const all = !list.length && !sessions.some((s) => s.state === "working") && !pastSessions().length
  const at = new Map(list.map((e, n) => [e.id, n]))
  // Since you looked: by day, a stopped session in before the first card older than it
  const rows = of("feed").map((e) => ({ e }))
  for (const x of pastSessions()) { const k = rows.findIndex((r) => (r.e?.at ?? r.s.at) < x.at); rows.splice(k < 0 ? rows.length : k, 0, { s: x }) }
  const days = []
  for (const r of rows) { const d = dayName(r.e?.at ?? r.s.at); if (days.at(-1)?.name !== d) days.push({ name: d, items: [] }); days.at(-1).items.push(r.s ? sessionModel(r.s) : entryModel(r.e, made, at)) }
  const waiting = of("waiting"), working = of("working")
  const live = sessions.filter((s) => s.state === "working" && !inFeed(s) && sessionShown(s)).map(sessionModel)
  TL.draw(box.querySelector(".ib-bands"), { bands: [
    { key: "waiting", name: "Waiting on you", hidden: all, items: waiting.map((e) => entryModel(e, made, at)), end: waiting.length ? "You're caught up" : q || clientOn ? "Nothing waits on you here" : "Nothing waits on you" },
    { key: "working", name: "Working now", hidden: all || (!working.length && !live.length), live, items: working.map((e) => entryModel(e, made, at)) },
    { key: "feed", name: "Since you looked", hidden: all || !rows.length, days, more: next ? { busy: moreBusy } : null, end: rows.length ? "That's the last 30 days" : "" },
  ] })
  // its place in its band for screen readers
  for (const [k] of BANDS) {
    const arts = [...box.querySelectorAll(`[data-band="${k}"] .ib-e`)]
    arts.forEach((x, i) => { x.setAttribute("aria-posinset", String(i + 1)); x.setAttribute("aria-setsize", String(k === "feed" && next ? -1 : arts.length)) })
  }
  // nothing at all: a clean inbox, and the few setup steps a new workspace has left (12-10, Shane: the empty inbox has
  // no composer; a project starts from the board or a workflow). With a filter or a search on, it says so
  const start = all && !q && !clientOn && !showHidden
  if (start !== !!box.querySelector(".ib-start")) setHtml(box.querySelector(".ib-none"), start ? startHtml() : "")
  if (start) drawSetup()
  if (!start) setHtml(box.querySelector(".ib-none"), all ? empty({ art: "board", title: "Nothing here", line: "" }) : "")
  drawFilter()
  // videos scrub under the pointer; nothing plays on its own (feedcard.js)
  FC.wire(root)
  // the cards are on screen: what they show is seen (its dot stays as it was until the next draw)
  see(list)
  hold(list)
}
/** a workspace with nothing in it: what to make, said or pasted, and its workflows to start one on */
function startHtml() {
  return `<div class="ib-start">${empty({ art: "inbox", title: "Your inbox is clear", line: "Stops that wait on you, and what's delivered, come here" })}<div class="ib-setup"></div></div>`
}
/* the few steps a new workspace has left (the AI component library's checklist, vendor/ai-home), each ticked by
   the workspace itself: someone invited, a coding agent signed in over its MCP server (apps/dashboard/docs/home.feature HM8) */
let setupGone = false
async function drawSetup() {
  const el = root?.querySelector(".ib-setup")
  if (!el || setupGone || el.dataset.drawn) return
  el.dataset.drawn = "1"
  try { if (localStorage.getItem(`ib-setup-gone:${state.ws}`)) return void (setupGone = true) } catch {}
  if (!document.querySelector('link[href="/vendor/ai/ai.css"]')) document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/vendor/ai/ai.css" }))
  const [L, people, agents] = await Promise.all([import("/vendor/ai-home/home.js").catch(() => null), api("/v1/settings/people").then((j) => j.data ?? []).catch(() => []), api("/v1/mcp/parties").then((j) => j.data ?? []).catch(() => [])])
  if (!L || !el.isConnected) return
  const mcp = `claude mcp add --transport http raea ${window.RAEA_API || location.origin}/v1/mcp`
  L.checklist(el, {
    title: "Get set up",
    steps: [
      { id: "workspace", title: "Make your workspace", status: "done" },
      { id: "team", title: "Invite your team", status: people.length > 1 ? "done" : "todo", description: "Stops can wait on them, and they can be in the loop.", action: "Invite" },
      { id: "agent", title: "Connect your coding agent", status: agents.length ? "done" : "todo", description: "Claude Code or Codex works here as you: it sees what waits on it and answers.", action: "Copy the command" },
    ],
    onAction: async (st) => {
      if (st.id === "team") location.hash = "#/settings/invite"
      if (st.id === "agent") { await navigator.clipboard.writeText(mcp); toast("Copied: run it in your terminal") }
    },
    onDismiss: () => { setupGone = true; try { localStorage.setItem(`ib-setup-gone:${state.ws}`, "1") } catch {} },
  })
}
/* the page holds still (apps/dashboard/docs/home.feature HM7): scrolled down, what arrives above doesn't move what's being read; a pill
   says how many came, and takes you up to them */
let drawn = null, newN = 0, held = null
const HOLD_PX = 200
function anchorOf() {
  const top = root.getBoundingClientRect().top
  const el = [...root.querySelectorAll(".ib-bands .ib-e")].find((x) => x.getBoundingClientRect().bottom > top)
  return el ? { el, y: el.getBoundingClientRect().top } : null
}
function hold(list) {
  if (held?.el.isConnected) root.scrollTop += held.el.getBoundingClientRect().top - held.y
  held = null
  const ids = list.map((e) => e.id)
  if (drawn && root.scrollTop > HOLD_PX) newN += ids.filter((id) => !drawn.has(id)).length
  drawn = new Set(ids)
  drawPill()
}
function drawPill() {
  let pill = root.querySelector(":scope > .ib-pill")
  if (!pill) {
    pill = Object.assign(document.createElement("button"), { type: "button", className: "ib-pill" })
    pill.onclick = () => { newN = 0; drawPill(); root.scrollTo({ top: 0, behavior: "smooth" }) }
    root.prepend(pill)
  }
  pill.hidden = !newN
  pill.innerHTML = `${icon("arrow-up", 13)}${newN} new`
}

/* keys (apps/dashboard/docs/home.feature HM7): ? shows them */
const KEYS = [["J", "Next card"], ["K", "Last card"], ["Enter", "Open it"], ["A", "Approve it, when it can be"], ["E", "Got it, or take it off"], ["?", "These keys"]]
function keyHelp() {
  let d = document.querySelector(".ib-keys")
  if (!d) {
    d = Object.assign(document.createElement("dialog"), { className: "ib-keys" })
    d.setAttribute("aria-label", "Keys")
    d.innerHTML = `<dl>${KEYS.map(([k, w]) => `<dt><kbd>${esc(k)}</kbd></dt><dd>${esc(w)}</dd>`).join("")}</dl>`
    d.addEventListener("click", (ev) => { if (ev.target === d) d.close() })
    d.addEventListener("keydown", (ev) => { if (ev.key === "?") { ev.preventDefault(); d.close() } })
    document.body.append(d)
  }
  d.showModal()
}
/** the feed's next page (bands.ts cursor): what came in since is above, so nothing is skipped or shown twice */
async function loadMore() {
  if (!next || moreBusy) return
  moreBusy = true
  render()
  try {
    const r = await api(`/v1/inbox?for=me&cursor=${encodeURIComponent(next)}${showHidden ? "&hidden=1" : ""}`)
    const have = new Set(entries.map((e) => e.project ?? e.id))
    pages.push(...r.feed.filter((e) => !have.has(e.project ?? e.id)).map((e) => ({ ...e, band: "feed" })))
    entries.push(...pages.filter((e) => !entries.includes(e)))
    next = r.next
  } catch (err) { toast(`Couldn't load more: ${err.message}`) }
  moreBusy = false
  sig = ""
  render()
}
/** the connected sessions' row (outside.js connected): each opens as a chat */
function sessionIcon(s) {
  if (s.where === "outside") return s.harness === "claude" ? claudeLogo(16) : s.harness === "gemini" ? geminiLogo(16) : icon("terminal", 15)
  return B.headIcon(agentOf({ agent: s.agent })?.look ?? null, 16)
}
/** a session as a thin row: running ones say what they're doing; stopped ones when they stopped, and whether they wait on you */
function sessionModel(s) {
  const live = s.state === "working"
  const word = live ? "Working" : s.state === "you" ? "Needs you" : "Stopped"
  const said = (s.said ?? "").replace(/\s+/g, " ").trim().slice(0, 200)
  // a team project's session is titled "A project from your team: <its name>": the name is what tells them apart
  const title = String(s.title ?? "").replace(/^A project from your team:\s*/i, "")
  return { key: `sx:${s.key}`, sx: s.key, mark: live ? "live" : s.state === "you" ? "session-you" : "session", age: ageClass(s.at).trim(), session: { title, href: s.href, icon: sessionIcon(s), said, word, ...(live ? {} : { at: s.at }), hint: `${s.name}${s.folder ? ` in ${s.folder}` : ""}: ${title}` } }
}
/** a session the timeline already shows by its project's own entries (Shane 11-30: "we duplicate agent cards we only
 *  need the ones in the timeline"): its row is left out, running or stopped */
function inFeed(s) {
  if (s.fromFeed) return true
  return !!s.project && entries.some((e) => e.project === s.project)
}
const sessionShown = (s) => !clientOn && (!q || `${s.title} ${s.name} ${s.folder ?? ""} ${s.said ?? ""}`.toLowerCase().includes(q))
/** the stopped sessions that go in the timeline: not one the feed already shows by its project's entries (raea cloud's
 *  outside sessions are only known by what they posted) */
function pastSessions() {
  return sessions.filter((s) => s.state !== "working" && !inFeed(s) && sessionShown(s))
}
/** live: only the running rows at the top are drawn again (the page's clock, below); the timeline waits for a refresh */
async function loadSessions(force = false, live = false) {
  if (!force && Date.now() - sessionsAt < 15e3) return
  sessionsAt = Date.now()
  const list = await OS.connected(entries).catch(() => sessions)
  const next = JSON.stringify(list)
  if (next === sessionsSig) return
  sessions = list, sessionsSig = next
  // the timeline is drawn again only when a session stopped, started or moved in it; a running one's line changes in place
  const past = JSON.stringify(pastSessions().map((x) => [x.key, x.state, x.at]))
  if (past !== pastSig && !live) pastSig = past
  render()
}
// what's running stays live with no timed refresh of the page (Shane 11-28: the 8 s refresh redrew everything): only
// the running sessions' rows, in place
let liveTick = 0
let offStore = null
function setClient(v) { clientOn = v; sel = -1; keep(); render() }
/** the filter's menu: whose (apps/dashboard/docs/home.feature HM4a: the bands say what's whose, so there's no Needs you / Everything) */
function filterItems() {
  const has = new Set(entries.map((e) => e.client ?? "none"))
  const cs = clients.filter((c) => has.has(c.id))
  return [
    ...feedItems(),
    ...(cs.length ? ["-", { label: "Every client", icon: "users", checked: !clientOn, onSelect: () => setClient(null) },
      ...cs.map((c) => ({ label: c.name, icon: "building", checked: clientOn === c.id, onSelect: () => setClient(c.id) })),
      ...(has.has("none") ? [{ label: "No client", icon: "dot", checked: clientOn === "none", onSelect: () => setClient("none") }] : [])] : []),
  ]
}
function drawBadge() {
  const r = document.querySelector('[data-view="inbox"]')
  if (!r) return
  let b = r.querySelector(".r-n")
  if (!b) { b = document.createElement("b"); b.className = "r-n"; r.append(b) }
  // the number is what waits on you (apps/dashboard/docs/home.feature HM6): the Waiting on you band's count, as the server counts it, the
  // same on every device. What's new here since you last looked only makes it stand out
  const n = counts.waiting ?? entries.filter((e) => e.band === "waiting" && !e.hidden).length
  b.textContent = n > 99 ? "99+" : String(n || "")
  b.hidden = !n
  b.classList.toggle("new", unseen(entries) > 0)
  r.setAttribute("aria-label", n ? `Inbox, ${n} waiting on you` : "Inbox")
}

function openEntry(e) {
  if (!e) return
  if (e.project) visit(`#/projects/${encodeURIComponent(e.project)}?from=inbox${e.kind === "round" && e.report != null ? `&report=${e.report}` : ""}`)
  else if (/^source:/.test(e.id)) location.hash = "#/libraries"
  else toast(e.text || e.title)
}
/** hidden from the feed until it moves on (a new version, a new stop); its project stays as it is (Shane 11-28: "it
 *  just clears what I'm looking at"). `all`: everything that doesn't need you */
async function hide(ids, { all = false, everything = false, undo = false } = {}) {
  await api("/v1/inbox/hide", { method: "POST", body: JSON.stringify(everything ? { all: true, everything, undo } : all ? { all, undo } : { ids, undo }) })
  sig = ""
  await load()
}
async function hideEntries(list) {
  const ids = list.map((e) => e.id)
  try { await hide(ids); toast(ids.length === 1 ? "Removed: it comes back when there's something new on it" : `${ids.length} removed`, () => hide(ids, { undo: true }).catch(() => {})) } catch (err) { toast(`Couldn't: ${err.message}`) }
}
/** a clean slate (12-10, Shane): every card off the Inbox, what waits on you too; each comes back when something new
 *  happens on it, and the board keeps every project as it is */
async function clearInbox() {
  try { await hide([], { everything: true }); toast("Inbox cleared: anything new comes back", () => hide([], { everything: true, undo: true }).catch(() => {})) } catch (err) { toast(`Couldn't: ${err.message}`) }
}
async function clearFeed() {
  try { await hide([], { all: true }); toast("Removed: what still needs you stays", () => hide([], { all: true, undo: true }).catch(() => {})) } catch (err) { toast(`Couldn't: ${err.message}`) }
}
/** Got it on a look-only card: seen, its poster told, gone from what needs you */
async function ackEntry(e) {
  try { await api(`/v1/projects/${e.project}/decide`, { method: "POST", body: JSON.stringify({ ack: true }) }); toast(`Got it: ${e.poster || agentOf(e)?.name || "the agent"} is told you've seen it`); sig = ""; await load() } catch (err) { toast(`Couldn't: ${err.message}`) }
}
/** the conversation behind a card: the outside session that showed it, else its project's own agent's session */
async function openChatFor(e) {
  if (e.poster) { location.hash = `#/chats/outside~${encodeURIComponent(e.project)}`; return }
  const s = await api("/v1/chats").then((j) => (j.data ?? []).find((x) => x.project?.id === e.project)).catch(() => null)
  location.hash = s ? `#/chats/${s.bot}~${s.id}` : `#/chats/@${encodeURIComponent(e.agent ?? "")}`
}
/** Got it: a card to look at (its poster is told), or one that says something happened (failed, stopped, new comments,
 *  an alert): it no longer needs you. Not a stop that wants a decision */
// Got it is for what only tells you something (an FYI, a comment, an alert). A project that failed or stopped by itself
// still needs you: it leaves when it is started again, or by Remove, so the Inbox and the board keep the same count
const canGotIt = (e) => e.open && !e.hidden && (e.kind !== "check" || e.intent === "fyi") && !["drafts", "failed", "stopped"].includes(e.kind)
const gotIt = (e) => (e.kind === "check" ? ackEntry(e) : clearEntry(e))
async function clearEntry(e) {
  try { await api("/v1/inbox/clear", { method: "POST", body: JSON.stringify({ id: e.id }) }); toast("Got it"); sig = ""; load() } catch (err) { toast(`Couldn't: ${err.message}`) }
}
function menuFor(e) {
  const p = { id: e.project ?? e.id, title: e.title, review_url: e.review_url }
  return [
    { label: e.kind === "check" ? (e.intent === "fyi" ? "Look at it" : "Review it") : "Open", icon: "panel", onSelect: () => openEntry(e) },
    // two verbs take a card away (11-28): Got it (done with this: it no longer needs you) and Remove (off the Inbox,
    // with Undo). A stop that wants a decision has neither Got it: it's reviewed
    { label: "Got it", icon: "check", hidden: !canGotIt(e), onSelect: () => gotIt(e) },
    { label: "Open in chat", icon: "chat", hidden: !e.project, onSelect: () => openChatFor(e) },
    "-",
    e.hidden
      ? { label: "Put back", icon: "undo", onSelect: () => hide([e.id], { undo: true }).catch((err) => toast(`Couldn't: ${err.message}`)) }
      // (Shane 11-28: notes never take a card off the Inbox; the person does, here)
      : { label: "Remove", icon: "x", onSelect: () => hideEntries([e]) },
    "-",
    // Share (Shane 11-28: "right click on any feed item and be able to share it, like create a review link for it")
    { label: "Share", icon: "link", hidden: !e.project, items: [
      { label: "Copy review link", icon: "copy", onSelect: () => SL.copyLink(p) },
      { label: "Open review link", icon: "external", hidden: !!globalThis.raeaDesktop, onSelect: () => SL.openLink(p) },
      { label: "Publish…", icon: "send", onSelect: () => (location.hash = `#/projects/${encodeURIComponent(e.project)}?from=inbox&share=1`) },
    ] },
  ]
}
/** the feed's own: read, cleared, hidden shown, refreshed (the filter's menu and a right-click on the page) */
function feedItems() {
  const doneShown = shown().filter((e) => !e.open && !e.hidden), anyShown = shown().filter((e) => !e.hidden)
  return [
    { label: anyShown.length ? `Clear the whole inbox (${anyShown.length})` : "Clear the whole inbox", icon: "archive", disabled: !anyShown.length, onSelect: clearInbox },
    { label: doneShown.length ? `Remove what doesn't need you (${doneShown.length})` : "Remove what doesn't need you", icon: "x", disabled: !doneShown.length, onSelect: clearFeed },
    { label: hiddenN ? `Show removed (${hiddenN})` : "Show removed", icon: "eye", checked: showHidden, disabled: !hiddenN && !showHidden, onSelect: () => { showHidden = !showHidden; sig = ""; load().catch(() => {}) } },
    { label: "Refresh", icon: "refresh", onSelect: () => { sig = ""; load().then(() => toast("Up to date")).catch((err) => toast(`Couldn't: ${err.message}`)) } },
  ]
}

/** a visit's first read. One that fails says so, with a way to ask again, and asks again by itself a few times, further
 *  apart each time (11-30: a failed read left "Couldn't load the inbox" until you went to another page and back) */
let tries = 0, retry = 0
function first() {
  clearTimeout(retry)
  const here = root
  return load({ fresh: ST.age(feedKey()) > 3000 }).then(() => { tries = 0 }, (err) => {
    if (root !== here) return
    if (!entries.length) {
      dropView()
      root.innerHTML = empty({ art: "inbox", title: "Couldn't load the inbox", line: err.message, action: { label: "Try again", attr: "data-again", icon: "refresh" } })
      root.querySelector("[data-again]").onclick = () => { tries = 0; root.innerHTML = `<div class="ib-sk">${skeleton(5, 84)}</div>`; sig = ""; loading = first() }
    }
    if (++tries <= 4) retry = setTimeout(() => { if (root === here && !document.hidden) { sig = ""; loading = first() } }, Math.min(60_000, 4000 * 2 ** tries))
  })
}
/** the read's path: the Inbox as everyone reads it (store.js "inbox"), or with what was removed shown again */
const feedKey = () => (showHidden ? "/v1/inbox?for=me&hidden=1" : "home")
let loadN = 0
async function load({ fresh = true, light = false } = {}) {
  const mine = ++loadN, ws = state.ws
  root?.querySelector(":scope > .ib")?.setAttribute("aria-busy", "true")
  const [ib, a, c] = await Promise.all([ST.load(feedKey(), { force: fresh, maxAge: 3000 }), (light && B.known()?.agents) || B.load().then((x) => x.agents).catch(() => agents), ST.load("clients", { maxAge: light ? 300_000 : 30_000 }).then((j) => j.data ?? []).catch(() => clients)])
  // a newer read is on its way, or the workspace changed under this one
  if (mine !== loadN || ws !== state.ws) return
  take(ib, a, c)
  root?.querySelector(":scope > .ib")?.setAttribute("aria-busy", "false")
}
/** what a read brought (its bands), drawn when it reads differently from what's shown */
function take(ib, a = agents, c = clients) {
  if (!ib?.waiting) return
  const first = [...ib.waiting.map((e) => ({ ...e, band: "waiting" })), ...ib.working.map((e) => ({ ...e, band: "working" })), ...ib.feed.map((e) => ({ ...e, band: "feed" }))]
  // pages read past the first stay, less any project the first now holds (it moved on, so it's in again above)
  const here = new Set(first.map((e) => e.project ?? e.id))
  pages = pages.filter((e) => !here.has(e.project ?? e.id))
  const list = [...first, ...pages]
  const sigNext = JSON.stringify([list.map((e) => [e.id, e.band, e.at, e.open, !!e.hidden, e.kind, e.step ?? "", e.comments?.count ?? 0, e.earlier?.length ?? 0]), a.map((x) => [x.id, x.name]), c.map((x) => [x.id, x.name])])
  entries = list
  counts = ib.counts ?? { waiting: ib.waiting.length }
  if (!pages.length) next = ib.next
  hiddenN = ib.hidden ?? 0
  agents = a, clients = c
  // a kept client that has nothing here any more shows everything
  if (clientOn && clientOn !== "none" && !clients.some((x) => x.id === clientOn)) clientOn = null
  // (cards drawn while the window was behind others are seen once it's in front: coming back to it refreshes)
  if (root) loadSessions().catch(() => {})
  if (sigNext === sig) return root ? see(shown()) || drawBadge() : drawBadge()
  sig = sigNext
  render()
  // back where it was (a page come back to)
  if (root && scrollAt && scrollWs === state.ws) { root.scrollTop = scrollAt; scrollAt = 0 }
}
function move(d) {
  const n = shown().length
  if (!n) return
  sel = Math.max(0, Math.min(n - 1, sel + d))
  root.querySelectorAll(".ib-e").forEach((x) => x.setAttribute("aria-selected", String(Number(x.dataset.i) === sel)))
  root.querySelector(`.ib-e[data-i="${sel}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" })
}
/** a failed or stopped project started again from its card (POST /again: picked up where it was when it can) */
async function startAgain(e) {
  try {
    const p = await api(`/v1/projects/${e.project}/again`, { method: "POST", body: "{}" })
    toast(p.status === "working" ? "Picked up where it was" : "Started again")
    await load().catch(() => {})
  } catch (err) { toast(`Couldn't: ${err.message}`) }
}
/** a new project from a failed one, with what should be different (the board's own Fork form, projects.js) */
async function forkFrom(e) {
  try {
    const [P, p] = await Promise.all([import("/projects.js"), api(`/v1/projects/${e.project}`)])
    if (await P.forkProject(p)) await load().catch(() => {})
  } catch (err) { toast(`Couldn't: ${err.message}`) }
}
function onKey(e) {
  if (!root || e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.("input, textarea, select, [contenteditable]:not([contenteditable=false])") || document.querySelector("dialog[open], .ui-menu, .rv")) return
  // a card's small actions (Got it, More) are spans in a button: Enter and Space press them
  const act = e.target.closest?.("[data-act]")
  if (act && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); act.click(); return }
  const at = sel >= 0 ? shown()[sel] : null
  if (e.key === "j") move(1)
  else if (e.key === "k") move(-1)
  else if (e.key === "Enter" && at) openEntry(at)
  else if (e.key === "?") { e.preventDefault(); keyHelp() }
  else if (e.key === "a" && at && canDo(at, "approve", at.media ?? [])) decideLater(at, `Approving “${at.title}”`, { approve: true, note: "" })
  else if (e.key === "e" && at) canGotIt(at) ? gotIt(at) : hideEntries([at])
}

export default {
  title: "Inbox",
  placeholder: "Search the inbox",
  mount(el) {
    style()
    view().catch(() => {})
    root = el
    q = ""; sel = -1; sig = ""; sessionsAt = 0; sessionsSig = ""; pastSig = ""; pages = []; next = null
    recall()
    drawn = null; newN = 0; held = null; tokenLook()
    el.addEventListener("scroll", () => { if (newN && el.scrollTop < HOLD_PX) { newN = 0; drawPill() } }, { passive: true })
    el.addEventListener("click", (ev) => {
      const x = ev.target.closest(".ib-e")
      if (!x) return
      const e = shown()[Number(x.dataset.i)]
      const act = ev.target.closest("[data-act]")?.dataset.act
      if (act === "more") { ev.stopPropagation(); const r = ev.target.closest("[data-act]").getBoundingClientRect(); return void openMenu(menuFor(e), { x: r.left, y: r.bottom + 4 }) }
      if (act === "again") { ev.stopPropagation(); return void startAgain(e) }
      if (act === "fork") { ev.stopPropagation(); return void forkFrom(e) }
      if (act === "open" || act === "review") { ev.stopPropagation(); return void openEntry(e) }
      if (act === "approve") { ev.stopPropagation(); return void decideLater(e, `Approving “${e.title}”`, { approve: true, note: "" }) }
      if (act === "choose") { ev.stopPropagation(); const i = Number(ev.target.closest("[data-act]").dataset.i); return void decideLater(e, `Chose “${e.options?.[i]?.label ?? ""}”`, { choice: i }) }
      if (act === "share") { ev.stopPropagation(); return void SL.copyLink({ id: e.project, title: e.title, review_url: e.review_url }) }
      if (act === "fold") { ev.stopPropagation(); opened.has(e.id) ? opened.delete(e.id) : opened.add(e.id); sig = ""; return void render() }
      if (act) { ev.stopPropagation(); return void (act === "ack" ? gotIt(e) : openChatFor(e)) }
      if (ev.target.closest(".ib-open")) openEntry(e)
    })
    contextMenu(el, (t) => { const x = t.closest(".ib-e"); return x ? menuFor(shown()[Number(x.dataset.i)]) : feedItems() })
    document.addEventListener("keydown", onKey)
    clearInterval(liveTick)
    liveTick = setInterval(() => { if (root && !document.hidden) loadSessions(true, true).catch(() => {}) }, 15e3)
    // what's known is on screen at once (a page come back to shows as it was), then it's read again and mended
    const have = ST.cached(feedKey())
    if (have) take(have, B.known()?.agents ?? agents, ST.cached("clients")?.data ?? clients)
    // nothing known yet: the feed's shape, shimmering, till its first read lands (the first draw replaces it)
    else if (!root.querySelector(":scope > .ib")) root.innerHTML = `<div class="ib-sk">${skeleton(5, 84)}</div>`
    // another read of the Inbox (a decision made in a project open over this page, the rail's count) is drawn here too
    offStore?.()
    // the old list read anywhere (a decision made in a project open over this page) reads the homepage again
    const offs = [ST.on("home", (ib) => { if (root && !showHidden) take(ib) }), ST.on("inbox", () => { if (root && !showHidden) load({ light: true }).catch(() => {}) })]
    offStore = () => offs.forEach((f) => f?.())
    loading = first()
  },
  ready: () => loading,
  filter: filterItems,
  filtered: () => !!clientOn,
  filterLabel: () => (clientOn ? (clients.find((c) => c.id === clientOn)?.name ?? "No client") : ""),
  unmount() { clearTimeout(retry); tries = 0; scrollAt = root?.scrollTop ?? 0; scrollWs = state.ws; dropView(); root = null; loadN++; offStore?.(); offStore = null; clearInterval(liveTick); document.removeEventListener("keydown", onKey) },
  refresh: (o) => load(o).catch(() => {}),
  /** an agent is at work on something shown here (app.js reads it again while one is) */
  busy: () => entries.some((e) => e.band === "working") || sessions.some((s) => s.state === "working"),
  search(text, m) { q = text.toLowerCase(); sel = -1; render(); if (text) (m ?? searchMeta)(`${shown().length} found`) },
}
/** the rail's number, kept current from anywhere (app.js calls it on start and every refresh) */
export async function badge() {
  try { const ib = await ST.load("home", { maxAge: 10_000 }); if (ib?.waiting) { counts = ib.counts ?? counts; if (!root) entries = ib.waiting.map((e) => ({ ...e, band: "waiting" })) } drawBadge() } catch {}
}
