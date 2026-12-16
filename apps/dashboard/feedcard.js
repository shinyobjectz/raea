import { previewable } from "/project-groups.js"
// Shared models, actions and pointer scrubbing for the ReUI timeline.
// What a project made comes from the library (GET /v1/library: every item carries its project and a signed `src`),
// fetched once per workspace and kept 30 s, so a feed costs one request, not one per project.
import { esc } from "/app.js"
import * as ST from "/store.js"
import { thumbable, thumbOf, thumbImg, keepThumb } from "/thumbs.js"
import { headIcon } from "/boards.js"
import { posterIcon } from "/faceicon.js"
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
export function distinct(pics) {
  const seen = new Set()
  return pics.filter(p => {
    const key = p.url?.split("?")[0]
    return previewable(p.url) && !seen.has(key) && seen.add(key)
  })
}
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

export function dayName(ms) {
  const d = new Date(ms), t = new Date(), y = new Date(Date.now() - 86400_000)
  const same = (a, b) => a.toDateString() === b.toDateString()
  if (same(d, t)) return "Today"
  if (same(d, y)) return "Yesterday"
  if (Date.now() - ms < 6 * 86400_000) return d.toLocaleDateString(undefined, { weekday: "long" })
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" })
}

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

/** who made it: their head and name */
/** the tag of a project shown from outside: the tool it came from ("Claude Code"), by its mark */
export const from = (poster) => (poster ? { html: `<span class="fc-who">${posterIcon(poster, 13)}<span class="fc-wn">${esc(poster)}</span></span>` } : null)
export const who = (look, name) => (name ? { html: `<span class="fc-who">${look !== undefined ? headIcon(look, 13) : ""}<span class="fc-wn">${esc(name)}</span></span>` } : null)

/** what each kind of card offers (apps/dashboard/docs/home.feature HM5a): one thing to do, said in a word, and at most two others, as
 *  icons; the rest are under More. A stop offers Approve only when it's simple (nothing left to answer, its files on
 *  the card): the page decides that and passes approve. A choice's options are its action */
export const CARD = {
  check: { primary: "review", others: ["approve", "chat"] },
  fyi: { primary: "open", others: ["ack", "chat"] },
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
  again: { label: "Try again" },
  fork: { label: "Fork with changes", icon: "copy" },
  open: { label: "Open" },
  share: { label: "Copy review link", icon: "link" },
}
/** a card's actions from the table: its one primary in words, its others as icons (each said in its label), then More.
 *  `can(act)` leaves out what this card can't do */
export function actsFor(kind, can = () => true, action) {
  const c = CARD[kind]
  if (!c) return [{ act: "more", label: "More", icon: "more", aria: "More" }]
  const main = c.primary && can(c.primary) ? [{ act: c.primary, label: action || ACT[c.primary].label, main: true }] : []
  const others = c.others.filter(can).slice(0, 2).map((a) => ({ act: a, label: ACT[a].label, icon: ACT[a].icon, aria: ACT[a].label }))
  return [...main, ...others, { act: "more", label: "More", icon: "more", aria: "More" }]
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
  probe.onload = () => {
    if (probe.naturalHeight) v.closest(".fc-pic")?.style.setProperty("--ar", probe.naturalWidth + " / " + probe.naturalHeight)
    v.poster = v.dataset.poster; v.classList.add("ld")
  }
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
