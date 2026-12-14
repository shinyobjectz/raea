// A feed's card, the same in the Inbox and a board's feed (Shane 11-23: "more consistent to how it looks on the desktop
// app, preview scrub thumbnails, tags info, less text"). It's the raea app's feed card (apps/app src/feed/cards.tsx,
// WatchMedia.tsx): a slim head (what it is, its version, how long ago), the picture big on a dark stage at its own
// shape, never cropped, and a foot of small tags (who made it, whose, what shape, how long). A video scrubs from its
// first frame to its last as the pointer moves across it, with a line along the bottom saying how far, and plays
// nothing on its own. A card with several files shows the first big and the rest in a strip under it. Text is one
// line at most: the file says the rest.
//
// What a project made comes from the library (GET /v1/library: every item carries its project and a signed `src`),
// fetched once per workspace and kept 30 s, so a feed costs one request, not one per project.
import { esc, api, state } from "/app.js"
import * as ST from "/store.js"
import { thumbable, thumbOf, thumbImg, keepThumb } from "/thumbs.js"
import { headIcon } from "/boards.js"
import { posterIcon } from "/faceicon.js"
import { icon } from "/ui.js"
import { BASE } from "/base.js"

/* ---------- what each project made ---------- */
let grouped = { of: null, by: new Map() } // the library's answer last grouped, and its groups
/** every item a project made, newest first, by project id. Read through store.js (one read for every page that asks,
 *  kept 30 s); `redraw` runs only when a read brought something different (11-30: it ran after every read, and each
 *  read re-signed every link, so every card with a picture was drawn again every 30 s) */
export function outputs(redraw) {
  if (ST.age("library") > 30000) {
    const v = ST.version("library")
    ST.load("library").then(() => { if (ST.version("library") !== v) redraw?.() }, () => {})
  }
  return known()
}
/** the same, from what's known already: never asks */
export function known() {
  const j = ST.cached("library")
  if (grouped.of === j) return grouped.by
  const by = new Map()
  for (const i of (j?.data ?? []).filter((i) => i.project && (i.type === "video" || i.type === "image") && (i.src || i.url))) { if (!by.has(i.project)) by.set(i.project, []); by.get(i.project).push(i) }
  for (const l of by.values()) l.sort((a, b) => (b.created_at ?? 0) - (a.created_at ?? 0))
  grouped = { of: j, by }
  return by
}
export const loaded = () => ST.cached("library") !== undefined

const FILE = /[\w.-]+\.(?:mp4|mov|webm|m4v|png|jpe?g|gif|webp)\b/gi
/** the files a line of text names (an agent's note: "out/deliver/cb-d-upgrade-9x16.mp4 (20.2 s)") */
export const named = (text) => [...new Set((String(text ?? "").match(FILE) ?? []).map((n) => n.toLowerCase()))]
/** a project's items the text names, in the order it names them */
export function pickNamed(text, items) {
  const by = new Map((items ?? []).map((i) => [String(i.name).toLowerCase(), i]))
  return named(text).map((n) => by.get(n)).filter(Boolean)
}
/** a library item, or an inbox entry's shown file, as a picture: { url, type, name } */
export const pic = (x) => ({ url: x.src || x.url, type: x.type === "video" || /\.(mp4|mov|webm|m4v)(\?|$)/i.test(x.url ?? x.name ?? "") ? "video" : "image", name: x.name ?? "" })
/** a picture as the ReUI pages draw it (ai/src/pages/parts.tsx Pic): a video scrubs, an image is its thumbnail markup */
export function picModel(p) {
  if (p.type === "video") return { kind: "video", name: p.name ?? "", src: small(p.url, "light"), ...(hasSmall(p.url) || thumbable(p.url) ? { poster: small(p.url, "thumb") } : {}), ...(thumbable(p.url) ? { thumbFor: p.url } : {}) }
  return { kind: "image", name: p.name ?? "", src: p.url, html: thumbable(p.url) ? thumbImg(p.url, "image", `alt="${esc(p.name ?? "")}"`) : `<img src="${esc(small(p.url, "thumb"))}" alt="${esc(p.name ?? "")}" loading="lazy">` }
}
/** a client as its mark: its logo's full address, its name */
export const clientModel = (co) => (co ? { name: co.name ?? "", logo: co.logo ? (co.logo.startsWith("/") ? BASE + co.logo : co.logo) : null } : null)

/* ---------- tags read from a file's name ---------- */
export function shapeOf(name) {
  const m = String(name ?? "").match(/(\d{1,2})x(\d{1,2})(?!\d)/i)
  return m ? `${m[1]}:${m[2]}` : null
}
export function versionOf(name) {
  const m = String(name ?? "").match(/[-_ ]v(\d+)(?=[-_. ]|$)/i)
  return m ? Number(m[1]) : null
}

/* ---------- drawing ---------- */
const ago = (ms) => { const s = (Date.now() - ms) / 1000; return s < 60 ? "now" : s < 3600 ? `${Math.round(s / 60)}m` : s < 86400 ? `${Math.round(s / 3600)}h` : `${Math.round(s / 86400)}d` }
const tc = (s) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}` : "")

/* ---------- small copies ---------- */
// A file on this computer (raea.app's own raea cloud: its links are this host's /f/...) comes in two small copies the
// host makes once (apps/app host/local-cloud/files.ts): ?thumb=1, a picture 480 px wide (of a picture, or of a frame
// near a video's start), and ?light=1, a video's light copy. A card shows the thumbnail and loads the light copy only
// under the pointer: a feed of originals (43 videos and 81 full-size pictures in one real inbox) took the app past
// 10 GB (11-25). Anywhere else the link is left as it is, and a video loads as it comes near the screen, as before.
const HERE = /^https?:\/\/127\.0\.0\.1(:\d+)?\/f\//
/** whether a link is one of this computer's files, which have small copies */
export const hasSmall = (url) => HERE.test(url ?? "")
/** the link of a file's small copy ("thumb" or "light") where it has one, else the link */
export const small = (url, want) => (hasSmall(url) && !/[?&](thumb|light)=/.test(url) ? `${url}${url.includes("?") ? "&" : "?"}${want}=1` : want === "thumb" ? thumbOf(url) : url)
/** a video in a grid or on a card, as markup: its thumbnail alone where it has one (no file is opened until it's
 *  played), else a frame of it near `at` seconds */
export const still = (url, at = 1.2, attrs = "") => (thumbable(url) ? thumbImg(url, "video", attrs) : hasSmall(url) ? `<video data-src="${esc(small(url, "light"))}" poster="${esc(small(url, "thumb"))}" muted preload="none" playsinline ${attrs}></video>` : `<video src="${esc(url)}#t=${at}" muted preload="metadata" playsinline ${attrs}></video>`)

function tile(p, big) {
  if (p.type === "video") return `<div class="fc-pic${big ? " big" : ""}" data-scrub><video data-src="${esc(small(p.url, "light"))}"${hasSmall(p.url) || thumbable(p.url) ? ` data-poster="${esc(small(p.url, "thumb"))}"` : ""}${thumbable(p.url) ? ` data-thumb-for="${esc(p.url)}" class="sk"` : ""} muted playsinline preload="none" aria-label="${esc(p.name)}"></video><span class="fc-tc"></span><span class="fc-line"><i></i></span></div>`
  return `<div class="fc-pic${big ? " big" : ""}">${thumbable(p.url) ? thumbImg(p.url, "image", `alt="${esc(p.name)}"`) : `<img src="${esc(small(p.url, "thumb"))}" alt="${esc(p.name)}" loading="lazy">`}</div>`
}
/** the pictures: a video first and big, the rest (up to 4, then +N) in a strip; stills alone (a stop that showed contact
 *  sheets or frames) as one even row, never one still blown up on a dark stage (11-30, Shane on the Inbox: "so boring
 *  and weird") */
export function media(list) {
  const ps = (list ?? []).map((x) => (x.url && x.type ? x : pic(x))).filter((p) => p.url)
  if (!ps.length) return ""
  ps.sort((a, b) => (a.type === "video" ? 0 : 1) - (b.type === "video" ? 0 : 1))
  if (ps[0].type !== "video") {
    const four = ps.slice(0, 4), more = ps.length - four.length
    const tiles = four.map((p, j) => (j === four.length - 1 && more > 0 ? tile(p, false).replace(/<\/div>$/, `<span class="fc-over">+${more}</span></div>`) : tile(p, false)))
    return `<div class="fc-media"><div class="fc-stills">${tiles.join("")}</div></div>`
  }
  const rest = ps.slice(1, 5), more = ps.length - 1 - rest.length
  return `<div class="fc-media">${tile(ps[0], true)}${rest.length ? `<div class="fc-strip">${rest.map((p) => tile(p, false)).join("")}${more > 0 ? `<span class="fc-more">+${more}</span>` : ""}</div>` : ""}</div>`
}
/** a tag: plain words, or { text, title } */
const tag = (t) => (typeof t === "string" ? `<span class="fc-tag">${esc(t)}</span>` : t?.html ? t.html : t?.text ? `<span class="fc-tag" title="${esc(t.title ?? "")}">${esc(t.text)}</span>` : "")
/** who made it: their head and name */
/** the tag of a project shown from outside: the tool it came from ("Claude Code"), by its mark */
export const from = (poster) => (poster ? { html: `<span class="fc-who">${posterIcon(poster, 13)}<span class="fc-wn">${esc(poster)}</span></span>` } : null)
export const who = (look, name) => (name ? { html: `<span class="fc-who">${look !== undefined ? headIcon(look, 13) : ""}<span class="fc-wn">${esc(name)}</span></span>` } : null)

/** the client's logo on a card or row (11-30, Shane: "client logos featured on cards, bigger than avatars: they show us
 *  more in a board or feed"): about twice an agent's head, on a white tile so a dark or see-through mark reads on the
 *  dark scheme too; its name is the tooltip; with no logo (or one that won't load) its initial in the same tile */
export function logo(client, size = 28) {
  if (!client?.name && !client?.logo) return ""
  const r = Math.round(size * 0.26), pad = Math.max(2, Math.round(size * 0.12))
  const letter = `<span class="fc-logo l" title="${esc(client.name ?? "")}" style="width:${size}px;height:${size}px;border-radius:${r}px;font-size:${Math.round(size * 0.5)}px">${esc((client.name || "·")[0].toUpperCase())}</span>`
  if (!client.logo) return letter
  const src = client.logo.startsWith("/") ? BASE + client.logo : client.logo
  return `<img class="fc-logo" src="${esc(src)}" alt="${esc(client.name ?? "")}" title="${esc(client.name ?? "")}" width="${size}" height="${size}" loading="lazy" decoding="async" draggable="false" style="width:${size}px;height:${size}px;border-radius:${r}px;padding:${pad}px" onerror="this.outerHTML='${letter.replace(/"/g, "&quot;").replace(/'/g, "&#39;")}'">`
}

/** what each kind of card offers (apps/dashboard/docs/home.feature HM5a): one thing to do, said in a word, and at most two others, as
 *  icons; the rest are under More. A stop offers Approve only when it's simple (nothing left to answer, its files on
 *  the card): the page decides that and passes approve. A choice's options are its action */
export const CARD = {
  check: { primary: "review", others: ["approve", "chat"] },
  fyi: { primary: "ack", others: ["chat"] },
  choose: { primary: null, others: ["chat"] },
  drafts: { primary: "review", others: [] },
  failed: { primary: "again", others: ["fork"] },
  stopped: { primary: "again", others: ["fork"] },
  delivered: { primary: "open", others: ["share"] },
  alert: { primary: "ack", others: [] },
  comments: { primary: "open", others: [] },
}
export const ACT = {
  review: { label: "Review" },
  approve: { label: "Approve", icon: "check" },
  chat: { label: "Open in chat", icon: "chat" },
  ack: { label: "Got it" },
  again: { label: "Start it again" },
  fork: { label: "Fork with changes", icon: "copy" },
  open: { label: "Open" },
  share: { label: "Copy review link", icon: "link" },
}
/** a card's actions from the table: its one primary in words, its others as icons (each said in its label), then More.
 *  `can(act)` leaves out what this card can't do */
export function actsFor(kind, can = () => true) {
  const c = CARD[kind]
  if (!c) return [{ act: "more", label: "More", icon: "more", aria: "More" }]
  const main = c.primary && can(c.primary) ? [{ act: c.primary, label: ACT[c.primary].label, main: true }] : []
  const others = c.others.filter(can).slice(0, 2).map((a) => ({ act: a, label: ACT[a].label, icon: ACT[a].icon, aria: ACT[a].label }))
  return [...main, ...others, { act: "more", label: "More", icon: "more", aria: "More" }]
}
/** a choice's options (apps/dashboard/docs/home.feature HM5b): each its first picture and its label, the agent's pick marked, none chosen */
export function options(opts = []) {
  return `<span class="fc-opts" role="group" aria-label="Choose one">${opts.map((o, i) => `<span class="fc-opt" role="button" tabindex="0" data-act="choose" data-i="${i}" aria-label="${esc(`Choose ${o.label}${o.recommended ? " (its pick)" : ""}`)}">${o.media?.[0] ? `<span class="fc-opt-pic">${o.media[0].type === "image" ? `<img src="${esc(small(o.media[0].url, "thumb"))}" alt="" loading="lazy">` : still(o.media[0].url, 1.2)}</span>` : ""}<span class="fc-opt-l">${esc(o.label)}${o.recommended ? `<em>Its pick</em>` : ""}</span></span>`).join("")}</span>`
}

/**
 * One card. `tone` colours only its dot and word: "you" (needs you), "bad" (stopped or failed), "ok" (delivered),
 * "run" (working), "" (plain). `word` is the short status said before the title ("Needs you"); `line` one line under it.
 */
export function card({ title, word = "", tone = "", at, version, round, line = "", ask = [], pics = [], tags = [], attrs = "", open = false, acts = [], client = null, choose = null }) {
  // small actions at the card's foot (a look-only stop's Got it): spans, since the card is itself a button; the page
  // listens for [data-act]
  const foot = acts.map((a) => `<span class="fc-act${a.icon ? " ic" : ""}${a.main ? " main" : ""}" role="button" tabindex="0" data-act="${esc(a.act)}"${a.aria ? ` aria-label="${esc(a.aria)}"` : ""} title="${esc(a.title ?? a.label)}">${a.icon ? icon(a.icon, 16) : esc(a.label)}</span>`).join("")
  // what it asks of you, one line of parts ("Approve the plan · 4 of 10 cuts · 4 to answer"); a part with a tone is coloured
  const asked = ask.filter((x) => x && (x.text ?? x)).map((x) => (typeof x === "string" ? `<span>${esc(x)}</span>` : `<span class="${esc(x.tone ?? "")}">${esc(x.text)}</span>`)).join("")
  // (11-30, Shane: "the stroke/fill/aesthetic and layout of info looks broken"): the project leads, what it asks of you
  // under it, then one quiet line of who and where; the stop's own name ("Client sign-off") sits in that line when
  // the ask already says what to do, and leads the second line when there's only a message
  const meta = tags.filter(Boolean)
  if (asked && word) meta.splice(meta.length ? 1 : 0, 0, word)
  const second = asked ? `<span class="fc-ask">${asked}</span>` : word || line ? `<span class="fc-line1">${word ? `<b>${esc(word)}</b>` : ""}${line ? `<span>${esc(line)}</span>` : ""}</span>` : ""
  return `<button type="button" class="fc t-${tone || "plain"}${open ? " open" : ""}" ${attrs}>
    <span class="fc-head">${tone ? `<i class="fc-dot"></i>` : ""}${logo(client, 28)}<span class="fc-title">${esc(title ?? "")}</span><span class="fc-when">${round >= 1 ? `<span class="fc-rd">Round ${round}</span>` : version > 1 ? `<span>v${version}</span>` : ""}${at ? `<time class="fc-age">${ago(at)}</time>` : ""}</span></span>
    ${second}
    ${choose ? options(choose) : media(pics)}
    ${meta.length || foot ? `<span class="fc-tags">${meta.map(tag).join("")}${foot ? `<span class="fc-acts">${foot}</span>` : ""}</span>` : ""}
  </button>`
}
/** a thin row for what needs no look (working, answered, done): one line, as the app's "You edited" rows */
export function row({ title, word = "", chip = "", tone = "", at, attrs = "", look, name, poster, client = null }) {
  // the client's logo leads (bigger), and who's on it stands small beside its state; with no client, who leads
  const who = poster ? posterIcon(poster, 13) : look !== undefined ? headIcon(look, 13) : ""
  const lead = client ? logo(client, 20) : who
  return `<button type="button" class="fc-row t-${tone || "plain"}${client ? " has-logo" : ""}" ${attrs}>${lead}<span class="fc-title">${esc(title ?? "")}</span>${client && who ? `<span class="fc-rw">${who}</span>` : ""}<span class="fc-st">${esc(word)}</span>${chip ? `<span class="fc-chip">${esc(chip)}</span>` : ""}${at ? `<time class="fc-age">${ago(at)}</time>` : ""}</button>`
}

/* ---------- scrubbing ---------- */
// a video loads only when it comes near the screen (a feed holds dozens), shows a frame near its start, and follows
// the pointer while it's over it
// (one with a thumbnail shows that near the screen, and opens its file only under the pointer)
// a raea cloud file's thumbnail may not be made yet (thumbs.js): then its file shows a frame, and that frame becomes it
const show = (v) => {
  if (!v.dataset.poster) return start(v)
  if (!v.dataset.thumbFor) return void (v.poster = v.dataset.poster)
  const probe = new Image()
  probe.onload = () => { v.poster = v.dataset.poster; v.classList.add("ld") }
  probe.onerror = () => {
    v.crossOrigin = "anonymous"
    v.addEventListener("loadeddata", () => (v.requestVideoFrameCallback ? v.requestVideoFrameCallback(() => keepThumb(v, v.dataset.thumbFor)) : setTimeout(() => keepThumb(v, v.dataset.thumbFor), 300)), { once: true })
    start(v)
  }
  probe.src = v.dataset.poster
}
const near = typeof IntersectionObserver === "function" ? new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { show(e.target); near.unobserve(e.target) } }), { rootMargin: "300px" }) : null
function start(v) {
  if (v.src || !v.dataset.src) return
  v.preload = "metadata"
  v.src = `${v.dataset.src}${v.dataset.src.includes("#") ? "" : "#t=0.5"}`
  v.addEventListener("loadedmetadata", () => {
    const box = v.closest(".fc-pic")
    const t = box?.querySelector(".fc-tc")
    if (t && !box.classList.contains("at")) t.textContent = tc(v.duration)
    if (v.videoWidth && v.videoHeight) box?.style.setProperty("--ar", `${v.videoWidth} / ${v.videoHeight}`)
  }, { once: true })
}
/** make every video in `root` load near the screen and scrub under the pointer (call after each draw) */
export function wire(root) {
  root.querySelectorAll(".fc-pic[data-scrub]").forEach((box) => {
    if (box.dataset.wired) return
    box.dataset.wired = "1"
    const v = box.querySelector("video"), t = box.querySelector(".fc-tc"), bar = box.querySelector(".fc-line i")
    if (near) near.observe(v); else show(v)
    box.addEventListener("pointermove", (e) => {
      start(v)
      if (!Number.isFinite(v.duration) || !v.duration) return
      const r = box.getBoundingClientRect(), x = Math.min(1, Math.max(0, (e.clientX - r.left) / Math.max(1, r.width)))
      box.classList.add("at")
      if (!v.seeking) v.currentTime = x * v.duration
      bar.style.width = `${x * 100}%`
      t.textContent = tc(x * v.duration)
    })
    box.addEventListener("pointerleave", () => {
      box.classList.remove("at")
      if (Number.isFinite(v.duration)) { v.currentTime = Math.min(0.5, v.duration / 2); t.textContent = tc(v.duration) }
    })
  })
}

if (!document.getElementById("fc-css")) {
  const s = document.createElement("style")
  s.id = "fc-css"
  s.textContent = `
.fc { display: flex; flex-direction: column; gap: 0; width: 100%; text-align: left; cursor: pointer; border: 0; border-radius: 14px; background: var(--card, #fff); padding: 14px 0 0; font: inherit; color: var(--ink); box-shadow: 0 1px 2px rgba(20,20,22,.05), 0 0 0 1px rgba(20,20,22,.035); transition: box-shadow .18s var(--ease, ease), background .18s; min-width: 0; }
.fc:hover { box-shadow: 0 1px 2px rgba(20,20,22,.05), 0 6px 18px -8px rgba(20,20,22,.16), 0 0 0 1px rgba(20,20,22,.05); }
.fc-head { position: relative; display: flex; align-items: center; gap: 8px; padding: 0 16px 0 18px; min-width: 0; }
/* the state's dot hangs in the gutter, so every line starts on one edge */
.fc-dot { position: absolute; left: 6px; top: 50%; margin-top: -3.5px; width: 7px; height: 7px; border-radius: 50%; background: var(--ink-4, #a3a2a8); }
.t-you .fc-dot { background: var(--accent, #f0612e); } .t-bad .fc-dot { background: var(--bad, #b42318); } .t-ok .fc-dot { background: var(--ok, #16784a); }
.t-run .fc-dot { animation: fc-pulse 1.6s ease-in-out infinite; }
@keyframes fc-pulse { 50% { opacity: .35; } }
.fc-title { min-width: 0; flex: 1; font-size: 14.5px; font-weight: 600; letter-spacing: -0.005em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.fc-when { flex: none; display: inline-flex; gap: 8px; margin-left: auto; font-size: 12px; color: var(--ink-3); font-variant-numeric: tabular-nums; }
.fc-age { color: var(--ink-4, #a3a2a8); }
/* a client's mark is drawn for a light ground (a site icon: a dark mark, often see-through), so its tile stays light in
   both schemes (dark.js would turn this white into the dark surface): the mark always has the ground it was made for */
.fc-logo { flex: none; display: inline-block; box-sizing: border-box; object-fit: contain; background: #fff; box-shadow: 0 0 0 1px rgba(20,20,22,.1); vertical-align: middle; /* dark already */ }
.fc-logo.l { display: inline-grid; place-items: center; padding: 0; font-weight: 650; color: #3a3940; line-height: 1; /* dark already */ }
.fc-head .fc-logo { margin: -4px 2px -4px 0; }
.fc-row.has-logo { padding-top: 6px; padding-bottom: 6px; }
.fc-rw { flex: none; display: inline-flex; align-items: center; margin-right: -4px; opacity: .9; }
/* the round: a badge you read at a glance, so stacked rounds of one project tell apart */
.fc-when { align-items: center; }
.fc-rd { padding: 0 9px; border-radius: 999px; background: color-mix(in srgb, var(--ink) 9%, transparent); color: var(--ink); font-size: 12.5px; font-weight: 600; line-height: 22px; }
.fc-ask, .fc-line1 { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 0; margin: 5px 16px 0 18px; font-size: 13.5px; line-height: 1.45; color: var(--ink-2); min-width: 0; }
.fc-ask > span + span::before, .fc-line1 > b + span::before { content: "·"; margin: 0 7px; color: var(--ink-4, #a3a2a8); font-weight: 400; }
.fc-ask > span:first-child, .fc-line1 > b { color: var(--ink); font-weight: 500; }
.fc-ask .you { color: var(--accent-ink, #b8431a); font-weight: 500; }
/* a count to act on, as a badge beside the ask (no dot before it) */
.fc-ask > span.badge { align-self: center; margin-left: 10px; padding: 0 8px; border-radius: 999px; background: color-mix(in srgb, var(--accent, #f0612e) 14%, transparent); color: var(--accent-ink, #b8431a); font-size: 12px; font-weight: 500; line-height: 20px; font-variant-numeric: tabular-nums; }
.fc-ask > span.badge::before { content: none; }
.fc-line1 { flex-wrap: nowrap; }
.fc-line1 > b { flex: none; }
.fc-line1 > span { min-width: 0; color: var(--ink-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.fc-media { display: flex; flex-direction: column; gap: 4px; margin: 12px 12px 0; }
.fc-pic { position: relative; overflow: hidden; border-radius: 9px; background: #141416; display: flex; justify-content: center; }
.fc-pic.big { height: var(--fc-h, 380px); }
.fc-pic.big video, .fc-pic.big img { height: 100%; width: auto; max-width: 100%; aspect-ratio: var(--ar, auto); object-fit: contain; display: block; }
.fc-strip { display: grid; grid-template-columns: repeat(5, 1fr); gap: 4px; }
.fc-strip .fc-pic { height: 64px; border-radius: 7px; }
.fc-strip video, .fc-strip img { width: 100%; height: 100%; object-fit: cover; display: block; }
.fc-stills { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; }
.fc-stills .fc-pic { height: 132px; border-radius: 9px; background: var(--col, #f1efea); }
.fc-stills .fc-pic::after { content: ""; position: absolute; inset: 0; border-radius: inherit; box-shadow: inset 0 0 0 1px rgba(20,20,22,.06); pointer-events: none; }
.fc-stills img { width: 100%; height: 100%; object-fit: cover; object-position: left top; display: block; }
.fc-over { position: absolute; right: 7px; bottom: 7px; padding: 0 8px; border-radius: 999px; background: rgba(20,20,22,.74); color: #fff; font: 600 11.5px/22px var(--sans, system-ui); font-variant-numeric: tabular-nums; }
.fc-more { display: grid; place-items: center; height: 64px; border-radius: 7px; background: var(--col, #f1efea); font: 500 12px var(--mono, ui-monospace, monospace); color: var(--ink-3); }
.fc-tc { position: absolute; right: 7px; bottom: 7px; padding: 0 5px; border-radius: 4px; background: rgba(20,20,22,.7); color: #e8e7e3; font: 500 10.5px/18px var(--mono, ui-monospace, monospace); font-variant-numeric: tabular-nums; }
.fc-tc:empty { display: none; }
.fc-strip .fc-tc { right: 3px; bottom: 3px; font-size: 9.5px; line-height: 15px; padding: 0 3px; }
.fc-line { position: absolute; left: 0; right: 0; bottom: 0; height: 2px; background: rgba(255,255,255,.15); opacity: 0; }
.fc-line i { display: block; height: 100%; width: 0; background: rgba(255,255,255,.92); }
.fc-pic.at .fc-line { opacity: 1; }
.fc-acts { flex: none; margin-left: auto; padding-left: 8px; display: inline-flex; align-items: center; gap: 4px; }
.fc-act { display: inline-flex; align-items: center; height: 28px; padding: 0 12px; border: 0; border-radius: 8px; background: color-mix(in srgb, var(--ink) 6%, transparent); color: var(--ink); font-size: 12.5px; font-weight: 500; cursor: pointer; }
.fc-act:hover, .fc-act:focus-visible { background: color-mix(in srgb, var(--ink) 11%, transparent); outline: none; }
.fc-act.main { background: var(--brand-fill, #141416); color: var(--on-brand, #fff); }
.fc-act.main:hover, .fc-act.main:focus-visible { background: color-mix(in srgb, var(--brand-fill, #141416) 85%, #fff); }
.fc-opts { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
.fc-opt { display: flex; flex-direction: column; gap: 6px; width: 112px; padding: 6px; border-radius: 10px; border: 1px solid var(--line, #e6e5e1); background: var(--card, #fff); cursor: pointer; text-align: left; }
.fc-opt:hover, .fc-opt:focus-visible { border-color: var(--ink-3); outline: none; }
.fc-opt-pic { display: block; aspect-ratio: 9 / 16; border-radius: 6px; overflow: hidden; background: #000; }
.fc-opt-pic img, .fc-opt-pic video { width: 100%; height: 100%; object-fit: cover; display: block; }
.fc-opt-l { font-size: 13px; font-weight: 550; color: var(--ink); display: flex; align-items: center; gap: 6px; }
.fc-opt-l em { font-style: normal; font-size: 11px; font-weight: 600; padding: 1px 6px; border-radius: 999px; background: color-mix(in srgb, var(--accent, #f0612e) 16%, transparent); color: var(--accent, #f0612e); }
.fc-act.ic { width: 28px; padding: 0; justify-content: center; background: none; color: var(--ink-3); }
.fc-act.ic:hover, .fc-act.ic:focus-visible { background: color-mix(in srgb, var(--ink) 7%, transparent); color: var(--ink); }
.fc-tags { display: flex; flex-wrap: nowrap; align-items: center; gap: 0; margin-top: 10px; padding: 0 10px 10px 18px; min-width: 0; min-height: 28px; }
.fc-tag { display: inline-block; flex: none; min-width: 0; font-size: 12px; color: var(--ink-3); white-space: nowrap; max-width: 220px; overflow: hidden; text-overflow: ellipsis; }
.fc-tag::before { content: "·"; margin: 0 7px; color: var(--ink-4, #a3a2a8); }
.fc-tags > .fc-tag:first-child::before { content: none; }
.fc-who + .fc-tag { flex: 0 1 auto; }
.fc-who > svg, .fc-who > img, .fc-who > span:not(.fc-wn) { flex: none; }
.fc-wn { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
/* short of room, the agent's name gives way first, then the stop's name; the short facts stay whole */
.fc-who { flex: 0 100 auto; min-width: 22px; overflow: hidden; text-overflow: ellipsis; display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--ink-2); white-space: nowrap; }
.fc-row { display: flex; width: 100%; align-items: center; gap: 10px; text-align: left; cursor: pointer; border: 0; border-radius: 10px; background: none; padding: 7px 12px 7px 18px; font: inherit; font-size: 13px; color: var(--ink-2); min-width: 0; transition: border-color .15s; }
.fc-row:hover { background: color-mix(in srgb, var(--ink) 4.5%, transparent); }
.fc-row .fc-title { flex: 0 1 auto; color: var(--ink); font-size: 13.5px; font-weight: 500; }
/* telling entries apart at a glance (12-01): what waits on you is the only filled, outlined card and its ask is a
   solid chip; a card that's been answered or sent is a quiet outline; a row ends in its state's chip */
.fc.open.t-you { background: color-mix(in srgb, var(--accent, #f0612e) 8%, var(--card, #fff)); box-shadow: 0 0 0 1.5px color-mix(in srgb, var(--accent, #f0612e) 60%, transparent); }
.fc.open.t-you .fc-ask > span:first-child, .fc.open.t-you .fc-line1 > b { padding: 1px 10px; border-radius: 999px; background: var(--accent, #f0612e); color: #fff; font-size: 12.5px; font-weight: 600; line-height: 20px; /* dark already */ }
.fc:not(.open) { background: none; box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ink) 11%, transparent); }
.fc:not(.open):hover { background: color-mix(in srgb, var(--ink) 3%, transparent); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ink) 18%, transparent); }
.fc-chip { flex: none; display: inline-flex; align-items: center; gap: 6px; height: 20px; padding: 0 9px; border-radius: 999px; background: color-mix(in srgb, var(--ink) 8%, transparent); color: var(--ink-2); font-size: 11.5px; font-weight: 600; white-space: nowrap; }
.t-run .fc-chip { background: color-mix(in srgb, var(--run, #3d7bfd) 16%, transparent); color: color-mix(in srgb, var(--run, #3d7bfd) 62%, var(--ink)); }
.t-run .fc-chip::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: var(--run, #3d7bfd); animation: fc-pulse 1.6s ease-in-out infinite; }
.t-bad .fc-chip { background: color-mix(in srgb, var(--bad, #b42318) 14%, transparent); color: color-mix(in srgb, var(--bad, #b42318) 70%, var(--ink)); }
.fc-row.t-past .fc-title { color: var(--ink-2); font-weight: 450; }
@media (prefers-reduced-motion: reduce) { .t-run .fc-chip::before, .t-run .fc-dot { animation: none; } }
.fc-st { min-width: 0; flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--ink-3); }
`
  document.head.append(s)
}
