// Libraries: the workspace's files in one searchable place. Syncs bring a tool's folder in (Drive, Dropbox, Box, Frame.io,
// Slack) or file deliveries out to it; everything delivered lands here too, and an item can be sent to an out sync now
// (its menu's Send to). Searched by meaning, like the board. Air and S3 syncs don't run yet: they can't be added, and
// one kept from before says so instead of a status.
import { ask, choose, form, flow, toast, copy, logo, icon } from "/ui.js"
import { empty } from "/empty.js"
import { $, esc, ago, api, panel, clientMark, BASE, state } from "/app.js"
import { details, pill, copyRow, wireCopies, wireName, copyMenu } from "/details.js"
import { glyph } from "/glyphs.js"
import { small, still } from "/feedcard.js"
import { addSyncDialog, placeLabel } from "/syncadd.js"
import { connections, statusIn } from "/sources.js"
import * as Mac from "/macfp.js"
import { thisMachine, composioHere, DESKTOP } from "/base.js"
import { effectsSide, effectsPage, wireEffects, effectsSearch } from "/effects.js"

let root = null
let loading = null // mount's load(), which the rail's + waits for
let libraries = []
let items = []
let titles = new Map()
let lib = null // the library shown (only picked when there's more than one)
let matches = null
let seq = 0, timer
let conns = [] // the workspace's connected apps (sources.js), so a sync waiting on its tool says which it is
let folders = [] // every library's folders
let at = null // the folder browsed (null: the whole library)
let only = "" // a type the grid is narrowed to ("" all)
let matched = new Map() // a related library's id -> its items with what its relationships bring
let clientsList = [], brandsList = [] // for saying and editing relationships
let arrangements = [] // raea's proposals to sort messy folders (the API's arrange.ts, IG11)
let swipeList = [] // and its Swipe graphs, below Fingerprints (11-30): other people's work mapped, kept per client (swipegraph.js)
let fx = false // Libraries › Effects open (effects.js): raea's effects library, in every workspace
let sg = null // a swipe graph open (its id; "" for the list of them): #/swipe/<id> is a Libraries page (12-02)
const sgOf = (arg) => (typeof arg === "string" && arg.startsWith("swipe:") ? arg.slice(6) : null)
let fingerprintsList = [] // the panel's Fingerprints, below Syncs (11-24, Shane: fingerprints are a category of Libraries)

/* one kind of library (11-23, Shane: "a library has relationships, that's it. they are composable within one another"):
   its own files and folders, plus everything its related clients, brands and libraries hold (theirs in turn) */
const TYPES = [["video", "Video"], ["image", "Images"], ["audio", "Sound"], ["doc", "Docs"], ["link", "Links"], ["deck", "Decks"]]
const relCount = (r) => (r ? r.clients.length + r.brands.length + r.libraries.length : 0)
/* logos (11-23, Shane: "associations, if they have a logo or icon, are featured in the row item of the library") */
const srcOf = (u) => (u && u.startsWith("/") ? BASE + u : u)
const img = (u, size) => `<img class="lr-mark" src="${esc(srcOf(u))}" alt="" width="${size}" height="${size}" loading="lazy" onerror="this.remove()">`
const brandLogo = (b) => b?.brand?.icon || b?.brand?.logo || ""
const clientById = (id) => clientsList.find((x) => x.id === id)
const brandById = (id) => brandsList.find((x) => x.id === id)
/** a library's mark: its client's logo, else a folder */
const libMark = (l, size = 15) => (clientById(l?.client)?.logo ? img(clientById(l.client).logo, size) : icon(l?.id === "lb-main" ? "layers" : "folder", size))
/** the logos of what a library belongs to and is related to, only those that have one */
function assocLogos(l) {
  const r = l.related ?? { clients: [], brands: [], libraries: [] }
  const urls = [clientById(l.client)?.logo, ...r.clients.map((id) => clientById(id)?.logo), ...r.brands.map((id) => brandLogo(brandById(id))), ...r.libraries.map((id) => clientById(libraries.find((x) => x.id === id)?.client)?.logo)]
  return [...new Set(urls.filter(Boolean))].slice(0, 3)
}
/** raea's proposal to sort a messy folder of this library (IG11): a line saying so, reviewed on a sheet */
function sortLine(L) {
  const a = L && arrangements.find((x) => x.library === L.id && x.state === "proposed" && (!at || x.folder === at))
  if (!a) return ""
  const f = folders.find((x) => x.id === a.folder)
  return `<div class="lib-sort">${icon("folder", 14)}<span>raea can sort ${a.placements.length} files in <b>${esc(f?.name ?? "this folder")}</b> into ${a.folders.length} folders: ${a.folders.slice(0, 4).map((x) => esc(x.path.join(" › "))).join(", ")}${a.folders.length > 4 ? "…" : ""}</span><button type="button" class="lib-arr-edit" data-sort="${a.folder}">Review</button><button type="button" class="lib-arr-edit" data-sort-no="${a.folder}">Not now</button></div>`
}
/** the proposal looked over: every file ticked, with where it goes and why; the ticked ones are moved */
function reviewSort(folder) {
  const a = arrangements.find((x) => x.folder === folder)
  if (!a) return
  return flow(() => form({
    title: "Sort this folder", kicker: folders.find((x) => x.id === folder)?.name ?? "", ok: "Sort them",
    body: "raea read each file and proposes where it goes. Untick any to leave them where they are; nothing moves until you sort.",
    fields: [{ key: "items", label: "Files", type: "multi", value: a.placements.map((x) => x.item), options: a.placements.map((x) => ({ value: x.item, label: `${x.name} → ${x.path.join(" › ")}`, hint: x.why })) }],
    submit: async (v) => {
      const r = await api(`/v1/folders/${folder}/arrangement/accept`, { method: "POST", body: JSON.stringify({ items: v.items ?? [] }) })
      toast("Sorted")
      await load()
      render()
      return r
    },
  }))
}
/** its relationships as chips, each with why raea made it (on hover) and an x that undoes it (relate.ts) */
function whyChips(L) {
  const why = new Map((L.reasons ?? []).filter((x) => x.state === "on").map((x) => [`${x.kind}:${x.target}`, x.reason]))
  const chip = (kind, id, mark, name, open = "") => {
    const w = why.get(`${kind}:${id}`)
    return `<span class="lr-chip lr-why"${w ? ` title="${esc(w)}"` : ""}>${open ? `<button type="button" class="lr-open"${open}>${mark}${esc(name)}</button>` : `${mark}${esc(name)}`}<button type="button" class="lr-x" data-unrelate="${kind}:${id}" title="Undo: stop showing ${esc(name)}'s files here" aria-label="Undo">×</button></span>`
  }
  const r = L.related
  return [
    ...r.clients.map((id) => chip("clients", id, clientById(id)?.logo ? img(clientById(id).logo, 14) : icon("briefcase", 13), clientById(id)?.name ?? id)),
    ...r.brands.map((id) => chip("brands", id, brandLogo(brandById(id)) ? img(brandLogo(brandById(id)), 14) : icon("fingerprint", 13), brandById(id)?.name ?? id)),
    ...r.libraries.map((id) => { const x = libraries.find((y) => y.id === id); return chip("libraries", id, libMark(x, 14), x?.name ?? id, ` data-lib="${id}"`) }),
  ].join("")
}
/** its relationships as chips: a library's opens it */
function relChips(r) {
  if (!relCount(r)) return ""
  const chip = (mark, name, attr = "") => `<${attr ? "button type=\"button\"" : "span"} class="lr-chip"${attr}>${mark}${esc(name)}</${attr ? "button" : "span"}>`
  return [
    ...r.clients.map((id) => chip(clientById(id)?.logo ? img(clientById(id).logo, 14) : icon("briefcase", 13), clientById(id)?.name ?? id)),
    ...r.brands.map((id) => chip(brandLogo(brandById(id)) ? img(brandLogo(brandById(id)), 14) : icon("fingerprint", 13), brandById(id)?.name ?? id)),
    ...r.libraries.map((id) => { const x = libraries.find((y) => y.id === id); return chip(libMark(x, 14), x?.name ?? id, ` data-lib="${id}"`) }),
  ].join("")
}
/* simpler folder names (11-23, Shane: "for the library folders come up with simpler folder names"): a synced folder
   keeps its tool's name ("#driftquarrel-sunny-skin", a Slack channel); it's shown plainly ("Sunny Skin"), the stored name
   untouched. A name with spaces or capitals already reads fine and is left alone */
/** a name that's an id (a Drive folder added by its id, 1_pu1nbQ…): one long word with a digit in it. raea names it
 *  for the folder on its next run (sync-run.ts); till then it reads as what it is */
const idLike = (n) => /^[A-Za-z0-9_-]{16,}$/.test(n) && /\d/.test(n)
function simpleName(raw, app) {
  const n = String(raw ?? "").trim()
  if (idLike(n)) return `${APPS[app] ?? "Synced"} folder`
  if (!/^#?[a-z0-9]+(?:[-_.][a-z0-9]+)*$/.test(n) || !/[#\-_]/.test(n)) return n
  let words = n.replace(/^#/, "").split(/[-_.]+/).filter(Boolean)
  // the workspace's own name in front says nothing inside it ("driftquarrel-")
  const ws = String(state.ws ?? "").toLowerCase()
  if (words.length > 1 && ws && words[0] === ws) words = words.slice(1)
  return words.map((w) => (/^\d+x\d+$/.test(w) ? w : /\d/.test(w) && w.length <= 4 ? w.toUpperCase() : /\d/.test(w) ? w : w[0].toUpperCase() + w.slice(1))).join(" ")
}
/** a folder and every folder under it */
function under(id) {
  const out = new Set([id])
  for (let grew = true; grew; ) { grew = false; for (const f of folders) if (f.parent && out.has(f.parent) && !out.has(f.id)) { out.add(f.id); grew = true } }
  return out
}
const folderPath = (id) => { const out = []; for (let f = folders.find((x) => x.id === id); f; f = folders.find((x) => x.id === f.parent)) out.unshift(f); return out }

const APPS = { drive: "Google Drive", dropbox: "Dropbox", box: "Box", frameio: "Frame.io", s3: "Amazon S3", air: "Air", slack: "Slack" }
/** the tools a sync runs for (sync-run.ts): Air and S3 are named above only so an old sync of theirs reads right */
const NOT_RUN = new Set(["air", "s3"])
const SYNCABLE = Object.fromEntries(Object.entries(APPS).filter(([a]) => !NOT_RUN.has(a)))
const notRun = (s) => `${s.app === "air" ? "Air" : "S3"} syncs don't run yet`
const DIR = { in: "Brings files in", out: "Sends deliveries out", both: "Both ways" }
const ARROW = { in: "←", out: "→", both: "⇄" }
const TYPE_ICON = {
  doc: `<svg width="26" height="26" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M5 2.8h6.5L15 6.3v10.9H5z"/><path d="M11.5 2.8v3.5H15M7.5 10h5M7.5 13h5"/></svg>`,
  link: `<svg width="26" height="26" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M8.5 11.5a3 3 0 004.2 0l2.6-2.6a3 3 0 00-4.2-4.2l-.9.9"/><path d="M11.5 8.5a3 3 0 00-4.2 0l-2.6 2.6a3 3 0 004.2 4.2l.9-.9"/></svg>`,
  audio: `<svg width="26" height="26" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M4 8v4M7 5v10M10 7v6M13 4v12M16 8v4"/></svg>`,
}

const src = (i) => i.src || i.url || ""
const itemById = (id) => items.find((x) => x.id === id) ?? [...matched.values()].flat().find((x) => x.id === id)
const HOST_APP = { "Google Drive": "drive", Trello: "trello", Dropbox: "dropbox", "Frame.io": "frameio" }
const hostChip = (h) => (h ? `<span class="host">${HOST_APP[h] ? logo(HOST_APP[h], 12) : ""}${esc(h)}</span>` : "")
// a file served on this computer has no source to name (11-26: sound cards in Libraries read "127.0.0.1")
const host = (u) => { try { const h = new URL(u).hostname; if (/^(127\.0\.0\.1|localhost|\[::1\])$/.test(h)) return ""; return h.includes("drive.google") ? "Google Drive" : h.includes("trello") ? "Trello" : h.includes("dropbox") ? "Dropbox" : h.includes("frame.io") ? "Frame.io" : h.replace(/^www\./, "") } catch { return "" } }
const project = (i) => String(titles.get(i.project) ?? "").replace(/^Game:\s*/i, "")
/** an item's name: its own, unless a link only gave it "view" or an id */
function nameOf(i) {
  if (i.type !== "link" || !/^(view|edit|[A-Za-z0-9_-]{6,12})$/.test(i.name)) return i.name
  const h = host(src(i))
  if (h === "Trello") return project(i) ? `${project(i)} · card` : "Trello card"
  if (!project(i)) return h || i.name
  // a project's several delivered links, told apart by their order
  const same = items.filter((x) => x.project === i.project && x.type === "link" && host(src(x)) === h).sort((a, b) => a.created_at - b.created_at)
  return same.length > 1 ? `${project(i)} · ${same.indexOf(i) + 1} of ${same.length}` : `${project(i)} · delivered`
}
/** a Drive file's own thumbnail (shown when the browser is signed in to an account that can see it) */
const driveThumb = (u) => { const m = /drive\.google\.com\/file\/d\/([\w-]+)/.exec(u); return m ? `https://drive.google.com/thumbnail?id=${m[1]}&sz=w480` : null }
/** a synced file's item holds its page in the tool (a Drive file's /view), not the file: it plays from the link the
 *  API gets to the file itself (GET /v1/library/:id/play), asked for when it's opened and kept while it lasts */
const synced = (i) => !!(i.source && i.ref && !i.file && !i.proxy_src)
const plays = new Map()
function playUrl(i) {
  const have = plays.get(i.id)
  if (have && Date.now() - have.at < 30 * 60_000) return have.got
  const got = api(`/v1/library/${i.id}/play`).then((r) => r.url)
  plays.set(i.id, { at: Date.now(), got })
  got.catch(() => plays.delete(i.id))
  return got
}
/** an item's picture, video or sound, large: a synced one waits on its file (its picture meanwhile), then plays */
function mediaHtml(i, video = "controls playsinline autoplay") {
  const u = src(i)
  if (!["video", "image", "audio"].includes(i.type) || !u) return ""
  if (synced(i)) return `<div class="lx-wait" data-play="${esc(i.id)}" data-video="${esc(video)}">${i.thumb_src ? `<img src="${esc(i.thumb_src)}" alt="">` : ""}<span class="lx-waitmsg" role="status">Getting it from ${esc(host(u) || "its tool")}…</span></div>`
  // a video plays from its 540p proxy once it has one (made when it's indexed), its original otherwise
  return i.type === "video" ? `<video src="${esc(i.proxy_src || u)}" ${video}></video>` : i.type === "audio" ? `<audio src="${esc(u)}" controls></audio>` : `<img src="${esc(u)}" alt="">`
}
/** fills what mediaHtml left waiting under `root`; after(el) runs once each is in (the viewer fits it) */
function fillMedia(root, after = () => {}) {
  root.querySelectorAll(".lx-wait[data-play]").forEach((w) => {
    const i = itemById(w.dataset.play)
    if (!i) return
    playUrl(i).then((url) => {
      if (!w.isConnected) return
      const el = document.createElement(i.type === "video" ? "video" : i.type === "audio" ? "audio" : "img")
      if (i.type === "image") el.alt = ""
      else { el.controls = true; for (const a of (w.dataset.video ?? "").split(/\s+/)) if (a && a !== "controls") el.setAttribute(a, ""); if (el.hasAttribute("muted")) el.muted = true; if (i.thumb_src) el.poster = i.thumb_src }
      // a file the browser can't play (a codec it hasn't): said, with the way to it
      el.addEventListener("error", () => { if (el.isConnected) { const m = document.createElement("div"); m.className = "lx-wait"; m.innerHTML = `${i.thumb_src ? `<img src="${esc(i.thumb_src)}" alt="">` : ""}<span class="lx-waitmsg">This browser can't play it. <a href="${esc(url)}" download>Download</a> or <a href="${esc(src(i))}" target="_blank" rel="noopener">open it in ${esc(host(src(i)) || "its tool")}</a>.</span>`; el.replaceWith(m) } }, { once: true })
      el.src = url
      w.replaceWith(el)
      after(el)
    }).catch((e) => {
      if (!w.isConnected) return
      w.removeAttribute("data-play")
      w.querySelector(".lx-waitmsg").innerHTML = `${esc(String(e?.message ?? "It couldn't be fetched").replace(/^this can't be played here: /, ""))}. <a href="${esc(src(i))}" target="_blank" rel="noopener">Open it in ${esc(host(src(i)) || "its tool")}</a>.`
    })
  })
}
function preview(i) {
  const u = src(i)
  // a synced file's picture, kept by raea at sync (sync-run.ts keepThumbs): seen by anyone who can see the library
  if (i.thumb_src) return `<img src="${esc(i.thumb_src)}" alt="" loading="lazy">${i.type === "video" ? `<span class="lr-play" aria-hidden="true">${icon("play", 14)}</span>` : ""}${i.source ? hostChip(host(u)) : ""}`
  // a tool's page (a Drive file's /view) isn't the file: never put it in a <video>
  const page = /drive\.google\.com\/file\/d\//.test(u)
  if (i.type === "video" && u && !page) return still(i.proxy_src || u, 1.5)
  if (i.type === "image" && u && !page) return `<img src="${esc(small(u, "thumb"))}" alt="" loading="lazy">`
  const t = driveThumb(u)
  if (t) return `${TYPE_ICON.link}<img src="${esc(t)}" alt="" loading="lazy" referrerpolicy="no-referrer" style="position:absolute;inset:0" onerror="this.remove()">${hostChip("Google Drive")}`
  return `${TYPE_ICON[i.type] ?? TYPE_ICON.link}${hostChip(host(u))}`
}

/** a sync card's one line: how its last sync went (an error in full shows on hover, and in its panel) */
const cardState = (s) => NOT_RUN.has(s.app) ? notRun(s) : s.status === "synced" ? `Synced ${ago(s.synced_at)} · ${s.files} file${s.files === 1 ? "" : "s"}` : s.status === "not_connected" ? waiting(s) : s.status === "error" ? s.error || "Failed" : s.status[0].toUpperCase() + s.status.slice(1)
/** a sync not run yet: its tool missing, expired, or connected (the alarm runs it within 10 minutes, or Sync now) */
function waiting(s) {
  const st = statusIn(conns, s.app), name = APPS[s.app] ?? s.app
  return st === "active" ? "Connected · not synced yet" : st === "expired" ? `Reconnect ${name} to sync` : `Connect ${name} to sync`
}

/* the sidebar (11-23, Shane: "i dont want a dropdown for libraries id rather have an expand collapse sidebar on the left
   for specific libraries and syncs and then i can search semantically if i want something"): every library, then the
   open one's syncs; open unless closed with the toggle beside the title (kept per browser). A phone keeps the picker */
const SIDE = "libraries.side"
const sideOn = () => localStorage.getItem(SIDE) !== "0"
const arrIcon = (l) => icon(l.id === "lb-main" ? "layers" : "folder", 15)
const rowLogos = (l) => { const u = assocLogos(l); return u.length ? `<span class="lx-logos">${u.map((x) => img(x, 15)).join("")}</span>` : "" }
const libCount = (l) => (matched.get(l.id) ?? items.filter((i) => i.library === l.id)).length
/** a sync bringing files in now (11-24, Shane: "clearer from the left panel if a sync is currently syncing, with an
 *  animation"): a turning ring in place of its dot, and on its library's row */
const isSyncing = (s) => !NOT_RUN.has(s.app) && s.status === "syncing"
const SPIN = `<i class="lx-spin" aria-hidden="true"></i>`
// what raea read in a file (the API's tagger.ts, Enterprise): its role and first tags, the line on what it is on hover
const ROLE = { raw: "Raw", "b-roll": "B-roll", final: "Final", draft: "Draft", brief: "Brief", script: "Script", "brand-asset": "Brand asset", inspiration: "Inspiration", avoid: "Avoid", reference: "Reference" }
const readOf = (i) => {
  const tags = (i.tags ?? []).slice(0, 3).map((t) => `<span title="${esc(t.why ?? "")}">${esc(t.tag)}</span>`)
  if (ROLE[i.role]) tags.unshift(`<span class="lx-role">${ROLE[i.role]}</span>`)
  if (!tags.length) return i.index?.state === "running" ? `<div class="lx-tags" title="Reading this file">${SPIN}</div>` : ""
  return `<div class="lx-tags" title="${esc(i.description ?? "")}">${tags.join("")}</div>`
}
const dotOf = (s) => (NOT_RUN.has(s.app) ? "" : s.status === "synced" ? "ok" : s.status === "error" ? "bad" : s.status === "syncing" || s.status === "waiting" ? "wait" : "")
function sideHtml(L) {
  const rows = libraries.map((l) => `<div class="lx-rw"><button type="button" class="lx-r" data-lib="${l.id}"${l.id === L?.id ? ' aria-current="true"' : ""}><span class="lx-ic">${arrIcon(l)}</span><span class="lx-name">${esc(l.name)}</span>${rowLogos(l)}${l.sources?.some(isSyncing) ? `<span class="lx-busy" title="Syncing">${SPIN}<span class="sr-only">Syncing</span></span>` : `<span class="lx-n">${libCount(l) || ""}</span>`}</button><button type="button" class="lx-more" data-lib-more="${l.id}" title="More" aria-label="More">${icon("more", 14)}</button></div>`).join("")
  // syncs are Composio's: raea cloud's workspaces only (base.js composioHere)
  const syncs = L && composioHere()
    ? `<div class="lx-h"><span>Syncs</span><button type="button" class="lx-new" data-add title="Add a sync to ${esc(L.name)}" aria-label="Add a sync">${icon("plus", 13)}</button></div>` +
      (L.sources?.length ? L.sources.map((x) => `<button type="button" class="lx-r lx-sync" data-side-src="${x.id}" title="${esc(`${x.path} · ${cardState(x)}`)}"><span class="lx-ic">${logo(x.app, 15)}</span><span class="lx-name">${esc(simpleName(x.path.split("/").filter(Boolean).at(-1) || APPS[x.app] || x.app, x.app))}</span>${isSyncing(x) ? `<span class="lx-busy">${SPIN}<span class="lx-busy-t">Syncing</span></span>` : `<i class="dot ${dotOf(x)}"></i>`}</button>`).join("") : `<button type="button" class="lx-r lx-hint" data-add><span class="lx-ic">${icon("plus", 14)}</span><span class="lx-name">Add a sync</span></button>`)
    : ""
  // fingerprints (11-24): the good and bad work raea holds projects to, each a page of its own; nested ones under theirs
  const depth = (b) => { let n = 0; for (let p = b.parent; p && n < 4; p = fingerprintsList.find((x) => x.id === p)?.parent) n++; return n }
  // a swipe graph is a component of a fingerprint (12-04, docs/fingerprints.md): listed under the one it's on
  const sgRow = (g, pad) => `<a class="lx-r" href="#/swipe/${encodeURIComponent(g.id)}"${sg === g.id ? ' aria-current="page"' : ""} style="padding-left:${pad}px" title="${esc(`Swipe graph: ${g.posts} ${g.kind === "ads" ? "ads" : "posts"} from ${g.accounts} accounts${g.stage ? ` · ${g.stage}` : ""}${g.watch ? ` · kept up ${g.watch.every === "day" ? "daily" : "weekly"}` : ""}`)}"><span class="lx-ic">${icon("layers", 13)}</span><span class="lx-name">${esc(g.title)}</span>${g.watch ? `<span class="lx-n" aria-label="kept up">${icon("refresh", 12)}</span>` : ""}</a>`
  const fps = `<div class="lx-h"><span>Fingerprints</span><button type="button" class="lx-new" data-newfp title="New fingerprint" aria-label="New fingerprint">${icon("plus", 13)}</button></div>` +
    fingerprintsList.map((b) => `<a class="lx-r" href="#/fingerprints/${encodeURIComponent(b.id)}" style="padding-left:${8 + depth(b) * 14}px"><span class="lx-ic">${brandLogo(b) ? img(brandLogo(b), 15) : icon("fingerprint", 14)}</span><span class="lx-name">${esc(b.name)}</span></a>` + swipeList.filter((g) => g.fingerprint === b.id).map((g) => sgRow(g, 22 + depth(b) * 14)).join("")).join("")
  // graphs on no fingerprint (made before 12-04, or for a client with no brand fingerprint): one can be put on one
  const loose = swipeList.filter((g) => !g.fingerprint || !fingerprintsList.some((b) => b.id === g.fingerprint))
  const swipes = loose.length ? `<div class="lx-h"><a href="#/swipe" class="lx-hl"${sg === "" ? ' aria-current="page"' : ""} title="Swipe graphs on no fingerprint yet: open one to put it on one">Swipe graphs, on no fingerprint</a></div>` + loose.map((g) => sgRow(g, 8)).join("") : ""
  // and the ones this computer learned (raea.app: macfp.js), each its own page
  const mine = Mac.macList() ?? []
  const macFps = mine.map((f) => `<a class="lx-r" href="#/fingerprints/mac~${encodeURIComponent(f.name)}" title="Learned on this computer from your renders and notes"><span class="lx-ic">${icon("fingerprint", 14)}</span><span class="lx-name">${esc(f.name)}</span><span class="lx-mac">${f.default ? "Default · " : ""}${thisMachine[0].toUpperCase() + thisMachine.slice(1)}</span></a>`).join("")
  return `<div class="lx-h"><span>Libraries</span><button type="button" class="lx-new" data-newlib title="New library" aria-label="New library">${icon("plus", 13)}</button></div>${rows}${effectsSide(fx)}${syncs}${fps}${macFps}${swipes}`
}
/** the page inside the frame with its sidebar; the title gets the toggle */
function frame(L, page, count) {
  const on = sideOn()
  const t = $("#title")
  if (t) t.innerHTML = `<button type="button" class="lx-tog" id="lx-tog" aria-expanded="${on}" title="${on ? "Hide" : "Show"} libraries" aria-label="${on ? "Hide" : "Show"} libraries">${icon("panel", 15)}</button>Libraries${count ? ` <small>${count}</small>` : ""}`
  t?.querySelector("#lx-tog")?.addEventListener("click", () => { localStorage.setItem(SIDE, sideOn() ? "0" : "1"); render() })
  return `<div class="lx${on ? " lx-on" : ""}"><nav class="lx-side" aria-label="Libraries">${sideHtml(L)}</nav>${page}</div>`
}
function libMenu(l) {
  return [
    { label: "Open", hidden: l.id === (lib ?? libraries[0])?.id, onSelect: () => { lib = l; at = null; only = ""; render() } },
    { label: "Rename…", icon: "rename", onSelect: () => renameLibrary(l) },
    { label: "What it is…", icon: "edit", onSelect: () => relate(l) },
  ]
}
/** a library's name (Shane 11-23: "make sure I can rename libraries"); its id, files and relationships stay */
async function renameLibrary(l) {
  const name = (await ask({ title: "Rename library", input: "line", value: l.name, ok: "Rename" }))?.replace(/\s+/g, " ").trim()
  if (!name || name === l.name) return
  try { Object.assign(l, await api(`/v1/libraries/${l.id}`, { method: "PATCH", body: JSON.stringify({ name }) })); toast("Renamed"); render() } catch (e) { toast(`Couldn't: ${e.message}`) }
}

function render() {
  if (!root) return
  if (sg !== null) {
    root.innerHTML = frame(null, `<div class="lx-sg"><div class="sg"><p class="sg-none">Loading…</p></div></div>`)
    wireBrowse(null)
    drawGraph()
    return
  }
  if (fx) {
    root.innerHTML = frame(null, effectsPage())
    wireEffects(root, render)
    wireBrowse(null)
    return
  }
  const L = lib ?? libraries[0]
  const sources = L?.sources ?? []
  if (at && !folders.some((f) => f.id === at && f.library === L?.id)) at = null
  const inLib = (L && matched.get(L.id)) ?? items.filter((i) => !L || i.library === L.id)
  if (only && !inLib.some((i) => i.type === only)) only = ""
  const scope = at ? under(at) : null
  const all = inLib.filter((i) => (!scope || (i.folder && scope.has(i.folder))) && (!only || i.type === only))
  // a search looks through every library, by meaning (the header's search), not only the open one
  const everything = [...items, ...[...matched.values()].flat()].filter((i, n, a) => a.findIndex((x) => x.id === i.id) === n)
  const shown = matches ? everything.filter((i) => matches.has(i.id)).sort((a, b) => matches.get(b.id) - matches.get(a.id)) : all
  // the library picker, which also makes a new one (11-23: no "New library" in the header)
  const picker = L ? `<button class="pick-btn lib-pick-phone" id="lib-pick" style="margin-left:auto">${esc(L.name)} <svg width="10" height="6"><path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.5"/></svg></button>` : ""
  // what it's related to, said under the name, with its folders to go into and the types to narrow to
  const libFolders = L ? folders.filter((f) => f.library === L.id) : []
  const kids = libFolders.filter((f) => (f.parent ?? null) === at)
  const count = (f) => inLib.filter((i) => i.folder && under(f.id).has(i.folder)).length
  const crumbs = at ? `<button class="lf-crumb" data-folder="">All files</button>${folderPath(at).map((f, n, a) => `<span class="lf-sep">›</span>${n === a.length - 1 ? `<b>${esc(f.name)}</b>` : `<button class="lf-crumb" data-folder="${f.id}">${esc(f.name)}</button>`}`).join("")}` : ""
  const typesHere = TYPES.filter(([t]) => inLib.some((i) => i.type === t))
  const arrLine = L ? `<div class="lib-arr">${L.about ? `<span class="lib-about">${esc(L.about)}</span>` : ""}${relCount(L.related) ? `<span>Also shows</span>${whyChips(L)}` : ""}<button class="lib-arr-edit" data-arrange>${L.about ? "Edit" : `${icon("edit", 13)}Say what it is`}</button></div>` : ""
  const browse = L ? `<div class="lib-browse">
      <div class="lf-row">${crumbs}${kids.map((f) => `<button class="lf" data-folder="${f.id}">${icon("folder", 15)}<span>${esc(f.name)}</span><small>${count(f)}</small></button>`).join("")}<button class="lf add" data-newfolder>${icon("plus", 14)}<span>Folder</span></button></div>
      ${typesHere.length > 1 ? `<div class="lt-row"><button class="lt${only ? "" : " on"}" data-type="">All</button>${typesHere.map(([t, n]) => `<button class="lt${only === t ? " on" : ""}" data-type="${t}">${n}</button>`).join("")}</div>` : ""}
    </div>` : ""
  if (!sources.length && !inLib.length && !libFolders.length && !matches) {
    root.innerHTML = frame(L, `<div class="page">${L ? `<div class="sec-head">${esc(L.name)}${picker}</div>${arrLine}` : ""}${composioHere() ? empty({ art: "sync", title: "Bring your files in", line: "Sync a Drive, Dropbox or Frame.io folder, or a Slack channel. Everything in it becomes searchable, and deliveries land here too.", action: { label: "Add a sync", attr: "data-add" } }) : empty({ art: "sync", title: "Nothing here yet", line: "Deliveries land here as projects finish." })}</div>`, 0)
    root.querySelectorAll("[data-add]").forEach((b) => (b.onclick = () => addSync()))
    wirePicker(L); wireBrowse(L)
    return
  }
  // an item a relationship brought says where it lives
  const from = (i) => (L && i.library !== L.id ? libraries.find((l) => l.id === i.library)?.name ?? "" : "")
  root.innerHTML = frame(L, `<div class="page">
    <section><div class="sec-head">${matches ? "Found in every library" : esc([L?.name, at ? folderPath(at).at(-1)?.name : ""].filter(Boolean).join(" › "))} <small>${shown.length}</small>${picker}</div>${matches ? "" : arrLine + sortLine(L) + browse}
    ${shown.length ? `<div class="grid">${shown.map((i, n) => `
      <div class="item${matches && n === 0 ? " top" : ""}" data-id="${i.id}" tabindex="0" aria-selected="${panel.id === i.id}">
        <div class="prev">${preview(i)}</div><h4 title="${esc(nameOf(i))}">${esc(nameOf(i))}</h4>
        <p>${esc([matches ? libraries.find((l) => l.id === i.library)?.name ?? "" : from(i), !at && !matches && i.folder ? folders.find((f) => f.id === i.folder)?.name ?? "" : "", project(i) && nameOf(i) !== project(i) && !nameOf(i).startsWith(project(i)) ? project(i) : "", i.status === "draft" ? "Draft" : "", ago(i.created_at)].filter(Boolean).join(" · "))}</p>${readOf(i)}</div>`).join("")}</div>`
      : matches ? `<div class="empty">No matches</div>` : empty({ art: "drop", size: "small", line: "Deliveries land here, and so does everything a sync brings in" })}</section></div>`, all.length)
  root.querySelectorAll("[data-add]").forEach((b) => (b.onclick = () => addSync()))
  wirePicker(L); wireBrowse(L)
}
/** the open swipe graph (or the list of them) in the frame's page, fetched once a visit */
let sgShown = null
async function drawGraph() {
  const host = root?.querySelector(".lx-sg")
  if (!host) return
  const want = sg
  const { showGraph, drawList } = await import("/swipegraph.js")
  try {
    if (want) {
      // the graph as it was drawn, kept across a redraw of the frame (a sidebar toggle): fetched again when it's another
      // (and one still loading is the one shown, not fetched twice: Libraries draws again when its lists arrive)
      if (sgShown?.id === want) { host.replaceWith(sgShown.el); return }
      sgShown = { id: want, el: host }
      await showGraph(host, want, api)
    } else {
      const clients = await api("/v1/clients").then((j) => j.data ?? []).catch(() => [])
      drawList(host, swipeList, clients)
    }
  } catch (e) {
    if (sg === want) host.innerHTML = `<div class="sg"><p class="sg-none">${esc(e.status === 404 ? "There's no swipe graph at this address." : `This didn't load: ${e.message}`)} <a href="#/swipe">All swipe graphs</a></p></div>`
  }
}
function wireBrowse(L) {
  root.querySelectorAll("[data-lib]").forEach((b) => (b.onclick = () => { lib = libraries.find((x) => x.id === b.dataset.lib) ?? lib; at = null; only = ""; if (fx || sg !== null) { fx = false; sg = null; history.replaceState(null, "", "#/libraries") } render() }))
  root.querySelectorAll("[data-fx-lib]").forEach((b) => (b.onclick = () => { if (!fx) location.hash = "#/libraries/effects" }))
  root.querySelectorAll("[data-lib-more]").forEach((b) => (b.onclick = (e) => { e.stopPropagation(); const l = libraries.find((x) => x.id === b.dataset.libMore); if (l) import("/ui.js").then(({ openMenu }) => { const r = b.getBoundingClientRect(); openMenu(libMenu(l), { x: r.right, y: r.bottom + 4 }, { align: "end" }) }) }))
  root.querySelectorAll("[data-newlib]").forEach((b) => (b.onclick = () => newLibrary()))
  root.querySelectorAll("[data-newfp]").forEach((b) => (b.onclick = () => import("/fingerprints.js").then((m) => m.newFingerprint())))
  root.querySelectorAll("[data-side-src]").forEach((b) => (b.onclick = () => { const x = L?.sources.find((s) => s.id === b.dataset.sideSrc); if (x) showSync(x) }))
  root.querySelectorAll("[data-folder]").forEach((b) => (b.onclick = () => { at = b.dataset.folder || null; render() }))
  root.querySelectorAll("[data-type]").forEach((b) => (b.onclick = () => { only = b.dataset.type; render() }))
  root.querySelector("[data-newfolder]")?.addEventListener("click", () => newFolder(L))
  root.querySelector("[data-arrange]")?.addEventListener("click", () => relate(L))
  root.querySelectorAll("[data-sort]").forEach((b) => (b.onclick = () => reviewSort(b.dataset.sort)))
  root.querySelectorAll("[data-sort-no]").forEach((b) => (b.onclick = async () => {
    try { await api(`/v1/folders/${b.dataset.sortNo}/arrangement/dismiss`, { method: "POST" }); toast("Left as it is"); await load(); render() } catch (e) { toast(`Couldn't: ${e.message}`) }
  }))
  // a relationship undone: it stops showing here, and raea won't make it again
  root.querySelectorAll("[data-unrelate]").forEach((b) => (b.onclick = async (e) => {
    e.stopPropagation()
    const [kind, id] = b.dataset.unrelate.split(":")
    try {
      await api(`/v1/libraries/${L.id}/related/${kind}/${id}`, { method: "DELETE" })
      toast("Undone")
      await load()
      render()
    } catch (err) { toast(`Couldn't: ${err.message}`) }
  }))
}
function wirePicker(L) {
  if (root.querySelector("#lib-pick")) import("/ui.js").then(({ dropdown }) => dropdown(root.querySelector("#lib-pick"), () => [...libraries.map((x) => ({ label: x.name, checked: x.id === L.id, onSelect: () => { lib = x; at = null; only = ""; render() } })), "-", { label: "Rename…", onSelect: () => renameLibrary(L) }, { label: "Related to…", onSelect: () => relate(L) }, { label: "New library…", icon: "plus", onSelect: newLibrary }]))
}

async function load() {
  const [l, i, p, c, f, cl, fp, sg] = await Promise.all([api("/v1/libraries"), api("/v1/library?limit=500"), api("/v1/projects?limit=100"), connections().catch(() => []), api("/v1/folders").catch(() => ({ data: [] })), api("/v1/clients").catch(() => ({ data: [] })), api("/v1/references/boards").catch(() => ({ data: [] })), api("/v1/swipe").catch(() => ({ data: [] }))])
  conns = c
  libraries = l.data || []
  const appOf = new Map(libraries.flatMap((x) => (x.sources ?? []).map((s) => [s.id, s.app])))
  folders = (f.data || []).map((x) => ({ ...x, name: simpleName(x.name, appOf.get(x.source)), stored_name: x.name }))
  clientsList = cl.data || []
  brandsList = (fp.data || []).filter((b) => b.kind === "brand")
  fingerprintsList = fp.data || []
  swipeList = sg.data || []
  Mac.allow(fp.fingerprint_models)
  // this computer's own fingerprints, drawn in the sidebar once they're read (they come from the host, not the API)
  if (Mac.onMac() && !Mac.macList()) Mac.load(() => root && render())
  arrangements = (await Promise.all(libraries.map((x) => api(`/v1/libraries/${x.id}/arrangements`).then((j) => j.data ?? []).catch(() => [])))).flat()
  // a related library: its items with what its relationships bring, asked of the API (it knows which client a brand is)
  matched = new Map(await Promise.all(libraries.filter((x) => relCount(x.related)).map(async (x) => [x.id, ((await api(`/v1/library?library=${x.id}&limit=500`).catch(() => ({ data: [] }))).data || []).sort((a, b) => b.created_at - a.created_at)])))
  if (lib) lib = libraries.find((x) => x.id === lib.id) ?? null
  items = (i.data || []).sort((a, b) => b.created_at - a.created_at)
  titles = new Map((p.data || []).map((x) => [x.id, x.title]))
  render()
  watchSyncs()
}

/** while a sync runs, its state is asked again every few seconds (the libraries alone); when one finishes, everything
 *  is loaded again for the files it brought in */
let syncWatch = null
function watchSyncs() {
  clearTimeout(syncWatch)
  if (!root || !libraries.some((l) => l.sources?.some(isSyncing))) return
  syncWatch = setTimeout(async () => {
    if (!root) return
    const was = new Set(libraries.flatMap((l) => (l.sources ?? []).filter(isSyncing).map((s) => s.id)))
    const l = await api("/v1/libraries").catch(() => null)
    if (!root || !l) return watchSyncs()
    const now = l.data || []
    if ([...was].some((id) => !now.some((x) => x.sources?.some((s) => s.id === id && isSyncing(s))))) return load()
    libraries = now
    if (lib) lib = libraries.find((x) => x.id === lib.id) ?? null
    render()
    watchSyncs()
  }, document.hidden ? 15000 : 4000)
}

/* ---------- actions ---------- */

/** a new library: a name, and the client it's for (or the whole workspace's) */
export function newLibrary() {
  return flow(makeLibrary)
}
async function makeLibrary() {
  if (!clientsList.length) clientsList = await api("/v1/clients").then((j) => j.data ?? []).catch(() => [])
  // made on the sheet: a refusal keeps the form open with why
  // a name and what it is (11-24, Shane: "purely relational or taggable ... i prompt what a library is rather than
  // define it"): raea relates it to clients, brands and libraries from this and from its files, and says why
  return form({ title: "New library", ok: "Make it", fields: [
    { key: "name", label: "Name", type: "line", placeholder: "Spring campaign", required: true },
    { key: "about", label: "What it is", type: "text", required: false, placeholder: "Mewlington's pet-care spots, the street interviews we cut them from, and the ads we want to beat" },
  ], submit: async (v) => {
    const made = await api("/v1/libraries", { method: "POST", body: JSON.stringify({ name: v.name, about: v.about ?? "" }) })
    toast(`Made ${made.name}`)
    await load()
    lib = libraries.find((x) => x.id === made.id) ?? lib
    render()
    return made
  } })
}
/** what the library is, said again: raea relates it from this (and its files) on its next pass */
function relate(L) {
  return flow(() => form({
    title: L.name, kicker: "What it is", ok: "Save",
    body: "Say what's in it and who it's for. raea relates it to clients, brands and other libraries from this and from its files, and shows why; undo any with its ×.",
    fields: [{ key: "about", label: "What it is", type: "text", required: false, value: L.about ?? "" }],
    submit: async (v) => {
      const r = await api(`/v1/libraries/${L.id}`, { method: "PATCH", body: JSON.stringify({ about: v.about ?? "" }) })
      toast("Saved")
      await load()
      return r
    },
  }))
}
/** a folder made where you are in the library shown */
async function newFolder(L) {
  const name = await ask({ title: at ? `New folder in ${folderPath(at).at(-1)?.name}` : `New folder in ${L.name}`, input: "line", placeholder: "Footage", ok: "Make it" })
  if (!name) return
  try {
    const f = await api("/v1/folders", { method: "POST", body: JSON.stringify(at ? { parent: at, name } : { library: L.id, name }) })
    folders.push({ ...f, files: 0 })
    render()
  } catch (e) { toast(`Couldn't: ${e.message}`) }
}
/** an item put in a folder of its own library, or at its top */
async function moveTo(i) {
  const here = folders.filter((f) => f.library === i.library)
  const v = await choose({ title: `Move ${nameOf(i)}`, options: [{ value: "", label: "The library's top", icon: icon("layers", 18) }, ...here.map((f) => ({ value: f.id, label: folderPath(f.id).map((x) => x.name).join(" › "), icon: icon("folder", 18) }))] })
  if (v === null || v === undefined) return
  patchItem(i, { folder: v || null }, v ? `Moved to ${here.find((f) => f.id === v)?.name}` : "Moved to the top")
}

/** a sync into the library shown; from the rail's + (pick), which library is asked when there's more than one */
export function addSync(o = {}) {
  return flow(() => makeSync(o))
}
async function makeSync({ pick = false } = {}) {
  let L = lib ?? libraries[0]
  if (pick && libraries.length > 1) {
    const id = await choose({ title: "Into which library?", options: libraries.map((x) => ({ value: x.id, label: x.name, icon: icon("layers", 20), hint: `${x.sources?.length ? `${x.sources.length} sync${x.sources.length === 1 ? "" : "s"}` : "No syncs yet"}` })) })
    if (!id) return
    L = libraries.find((x) => x.id === id)
    lib = L
    render()
  }
  if (!L) return toast("Make a library first")
  // the place is picked from the tool's own list (syncadd.js), or typed for a tool raea can't list
  const v = await addSyncDialog({ apps: SYNCABLE, directions: DIR })
  if (!v) return
  try { await api(`/v1/libraries/${L.id}/sources`, { method: "POST", body: JSON.stringify(v) }); toast("Sync added"); load() } catch (e) { toast(`Couldn't add it: ${e.message}`) }
}
// the sync run at once (POST /v1/libraries/:id/syncs/:sync/run); it answers with the sync as it is after
async function syncNow(s) {
  const L = lib ?? libraries[0]
  // the run happens in the request: shown turning from the click, not only once another look finds it
  const mine = L.sources?.find((x) => x.id === s.id)
  if (mine) { mine.status = "syncing"; render() }
  try {
    const r = await api(`/v1/libraries/${L.id}/syncs/${s.id}/run`, { method: "POST" })
    toast(r.status === "synced" ? `Synced · ${r.files} file${r.files === 1 ? "" : "s"}` : r.status === "error" ? r.error || "It didn't sync" : r.status === "not_connected" ? waiting(r) : "Syncing")
    load()
  } catch (e) { toast(`Couldn't sync: ${e.message}`); load() }
}
async function removeSync(s) {
  const L = lib ?? libraries[0]
  if (!(await ask({ title: `Stop syncing “${s.path}”?`, body: "Files it already brought in stay.", ok: "Stop syncing", danger: true }))) return
  try { await api(`/v1/libraries/${L.id}/sources/${s.id}`, { method: "DELETE" }); toast("Sync removed"); load() } catch (e) { toast(`Couldn't: ${e.message}`) }
}
async function removeItem(i) {
  if (!(await ask({ title: `Remove “${nameOf(i)}”?`, body: "It leaves the library. The file in Drive or the tool it came from stays.", ok: "Remove", danger: true }))) return
  try { await api(`/v1/library/${i.id}`, { method: "DELETE" }); toast("Removed"); if (panel.id === i.id) panel.close(); load() } catch (e) { toast(`Couldn't: ${e.message}`) }
}

/** an item sent to one of its library's out syncs now (POST /v1/libraries/:id/syncs/:sync/send), as a delivery is */
async function sendTo(i, s) {
  try {
    const r = await api(`/v1/libraries/${i.library}/syncs/${s.id}/send`, { method: "POST", body: JSON.stringify({ item: i.id }) })
    toast(r.sent_now?.ok ? `Sent to ${r.sent_now.where ?? `${APPS[s.app] ?? s.app} › ${s.path}`}` : r.sent_now?.error || "It didn't send")
    load()
  } catch (e) { toast(`Couldn't send it: ${e.message}`) }
}
/** the Send to rows of an item's menu: one per out (or both ways) sync of its library that runs; a "Send to" submenu
 *  once there are two or more, as Copy does */
function sendMenu(i) {
  const L = libraries.find((x) => x.id === i.library)
  const rows = (L?.sources ?? []).filter((s) => s.direction !== "in" && !NOT_RUN.has(s.app)).map((s) => ({ label: `${APPS[s.app] ?? s.app} › ${s.path}`, icon: "send", onSelect: () => sendTo(i, s) }))
  if (rows.length < 2) return rows.map((r) => ({ ...r, label: `Send to ${r.label}` }))
  return [{ label: "Send to", icon: "send", items: rows }]
}

async function patchItem(i, body, said) {
  try { Object.assign(i, await api(`/v1/library/${i.id}`, { method: "PATCH", body: JSON.stringify(body) })); toast(said); render(); show(i) } catch (e) { toast(`Couldn't: ${e.message}`) }
}

/* ---------- a sync's details ---------- */

const syncState = (s) => NOT_RUN.has(s.app) ? notRun(s) : s.status === "synced" ? `Synced ${ago(s.synced_at)}` : s.status === "not_connected" ? waiting(s) : s.status === "error" ? s.error || "Failed" : s.status[0].toUpperCase() + s.status.slice(1)
// the same dot as its card: grey while it waits for its tool to be connected
const syncDot = (s) => `<i class="dot ${NOT_RUN.has(s.app) ? "" : s.status === "synced" ? "ok" : s.status === "error" ? "bad" : s.status === "syncing" || s.status === "waiting" ? "wait" : ""}"></i>`

function showSync(s) {
  const toolOn = statusIn(conns, s.app) === "active"
  const d = details({
    kind: "Sync",
    icon: logo(s.app, 24),
    name: s.path,
    status: `${syncDot(s)}<span>${esc(syncState(s))}</span>`,
    facts: [
      ["Tool", `${logo(s.app, 14)}<span>${esc(APPS[s.app] ?? s.app)}</span>`],
      [placeLabel(s.app), `<span>${esc(s.path)}</span>`, { label: "Copy", icon: "copy", attr: "data-copy-path" }],
      s.status === "error" && s.synced_at ? ["Last synced", ago(s.synced_at)] : null,
      ["Which way", `${ARROW[s.direction] ?? ""} ${esc(DIR[s.direction] ?? s.direction)}`],
      ["Files", `${s.files ?? 0}`],
    ],
    sections: [NOT_RUN.has(s.app) ? { title: "Not running", html: `<p class="fe-note">raea can't read from or send to ${esc(APPS[s.app])} yet, so this sync does nothing for now. Its files aren't brought in and deliveries aren't sent to it.</p>` } : s.status !== "not_connected" ? null : toolOn ? { title: "Not synced yet", html: `<p class="fe-note">${esc(APPS[s.app] ?? s.app)} is connected. raea syncs this ${esc(placeLabel(s.app).toLowerCase())} every 10 minutes and hasn't run it yet. Sync now, in its menu, runs it at once.</p>` } : { title: "To start it", html: `<p class="fe-note">${statusIn(conns, s.app) === "expired" ? `The ${esc(APPS[s.app] ?? s.app)} connection has expired. Reconnect it` : `Connect ${esc(APPS[s.app] ?? s.app)}`} in Settings, under the apps the workspace is connected to.</p>` }],
    foot: { danger: { label: "Stop syncing", attr: "data-stop" }, buttons: [{ label: "Settings", icon: "gear", attr: "data-settings", hidden: NOT_RUN.has(s.app) || s.status !== "not_connected" || toolOn }].filter((b) => !b.hidden) },
  })
  panel.show({
    id: `sync:${s.id}`, key: `${s.status}|${s.files}|${s.synced_at}`,
    ...d,
    wire: (el) => {
      el.querySelector("[data-stop]").onclick = () => removeSync(s).then(() => panel.close())
      el.querySelector("[data-copy-path]").onclick = () => copy(s.path, "Copied")
      el.querySelector("[data-settings]")?.addEventListener("click", () => (location.hash = "#/settings"))
    },
  })
}
function syncMenu(s) {
  return [
    { label: "Open", hidden: panel.id === `sync:${s.id}`, onSelect: () => showSync(s) },
    { label: "Sync now", hidden: s.direction === "out" || NOT_RUN.has(s.app), onSelect: () => syncNow(s) },
    "-",
    ...copyMenu([{ label: placeLabel(s.app) === "Folder" ? "Folder path" : placeLabel(s.app), icon: "folder", onSelect: () => copy(s.path, "Copied") }]),
    "-",
    { label: "Stop syncing…", danger: true, onSelect: () => removeSync(s) },
  ]
}

/* ---------- an item's details ---------- */

const KIND_WORD = { delivery: "Delivered", upload: "Uploaded", link: "Link" }
const TYPE_IC = { video: "video", image: "image", doc: "file", audio: "file", link: "link" }
function show(i) {
  const u = src(i), h = host(u)
  const media = mediaHtml(i, "controls playsinline autoplay muted loop")
  const top = media ? `<div class="dt-media">${media}</div>` : ""
  const d = details({
    kind: `Item · ${KIND_WORD[i.kind] ?? "Link"}`,
    icon: HOST_APP[h] ? logo(HOST_APP[h], 24) : glyph(TYPE_IC[i.type] ?? "file", 22),
    name: nameOf(i),
    edit: true,
    status: `${pill(i.status === "draft" ? "Draft" : "Approved", i.status === "draft" ? "wait" : "ok")}<span>${esc([i.type[0].toUpperCase() + i.type.slice(1), i.bytes ? `${(i.bytes / 1e6).toFixed(1)} MB` : "", h && h !== "api.raea.cloud" ? h : ""].filter(Boolean).join(" · "))}</span>`,
    top,
    facts: [
      ["Status", `<div class="seg"><button data-status="draft" aria-pressed="${i.status === "draft"}">Draft</button><button data-status="approved" aria-pressed="${i.status !== "draft"}">Approved</button></div>`],
      i.project ? ["From", `<a class="linkish" href="#/projects/${i.project}">${esc(project(i) || i.project)}</a>`] : null,
      ["Added", new Date(i.created_at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })],
    ],
    sections: [u ? { title: "Its link", html: copyRow(u, true) } : null],
    foot: { danger: { label: "Remove", attr: "data-del" }, buttons: [u ? { label: "Open", icon: "external", attr: "data-open", primary: true } : null] },
  })
  panel.show({
    id: i.id, key: `${i.status}|${i.name}`,
    ...d,
    onClose: render,
    wire: (el) => {
      wireCopies(el)
      fillMedia(el)
      el.querySelector(".dt-media")?.addEventListener("click", (e) => { if (e.target.closest("a, audio")) return; if (!e.target.closest("video") || e.offsetY < e.target.clientHeight - 48) { e.preventDefault(); viewer(i) } })
      wireName(el, nameOf(i), (name) => patchItem(i, { name }, "Renamed"))
      el.querySelector("[data-del]").onclick = () => removeItem(i)
      el.querySelector("[data-open]")?.addEventListener("click", () => window.open(u, "_blank", "noopener"))
      el.querySelectorAll("[data-status]").forEach((b) => (b.onclick = () => b.dataset.status !== (i.status === "draft" ? "draft" : "approved") && patchItem(i, { status: b.dataset.status }, b.dataset.status === "draft" ? "Marked draft" : "Approved")))
    },
  })
  render()
}

/** a file big over the page, fitted to its height and width whatever its shape (11-23, Shane: "all previews or media
 *  files when we show them to the user that overlay ... fitting to page height and width"); the arrows step through the
 *  pictures and videos shown, Esc closes */
function viewer(first) {
  const list = [...root.querySelectorAll(".item[data-id]")].map((c) => itemById(c.dataset.id)).filter((x) => x && (x.type === "video" || x.type === "image" || x.type === "audio") && src(x))
  if (!list.some((x) => x.id === first.id)) list.unshift(first)
  let n = list.findIndex((x) => x.id === first.id)
  const box = document.createElement("div")
  box.className = "lx-lb"
  const draw = () => {
    const i = list[n], u = src(i)
    box.innerHTML = `<div class="lx-lbin" role="dialog" aria-modal="true" aria-label="${esc(nameOf(i))}">
      <div class="lx-lbtop"><b>${esc(nameOf(i))}</b><small>${list.length > 1 ? `${n + 1} of ${list.length}` : ""}</small><span style="flex:1"></span><a class="lx-lbbtn" href="${esc(u)}" target="_blank" rel="noopener">Open</a><button class="lx-lbbtn icon" data-x aria-label="Close (Esc)">${icon("x", 16)}</button></div>
      <div class="lx-lbmedia">${mediaHtml(i, "controls autoplay playsinline")}</div>
      ${list.length > 1 ? `<button class="lx-lbnav prev" data-step="-1" aria-label="Previous">${icon("arrow", 18)}</button><button class="lx-lbnav next" data-step="1" aria-label="Next">${icon("arrow", 18)}</button>` : ""}</div>`
  }
  // fitted both ways: scaled up or down to the largest size that fits the space under the bar, its shape kept
  const fit = () => {
    const m = box.querySelector(".lx-lbmedia > img, .lx-lbmedia > video"), r = box.querySelector(".lx-lbmedia")?.getBoundingClientRect()
    const w = m?.naturalWidth || m?.videoWidth, h = m?.naturalHeight || m?.videoHeight
    if (!m || !r || !w || !h) return
    const k = Math.min(r.width / w, r.height / h)
    m.style.width = `${Math.floor(w * k)}px`
    m.style.height = `${Math.floor(h * k)}px`
  }
  const close = () => { box.remove(); removeEventListener("keydown", key, true); removeEventListener("resize", fit) }
  const step = (d) => { n = (n + d + list.length) % list.length; draw(); wireFit() }
  const wireFit = () => { fillMedia(box, wireFit); const m = box.querySelector(".lx-lbmedia > img, .lx-lbmedia > video"); m?.addEventListener(m.tagName === "IMG" ? "load" : "loadedmetadata", fit, { once: true }); if (m?.complete) fit() }
  const key = (e) => { if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); close() } else if (e.key === "ArrowLeft") step(-1); else if (e.key === "ArrowRight") step(1) }
  box.addEventListener("click", (e) => { if (e.target === box || e.target.closest("[data-x]")) close(); else { const s = e.target.closest("[data-step]"); if (s) step(Number(s.dataset.step)) } })
  addEventListener("keydown", key, true)
  addEventListener("resize", fit)
  draw()
  document.body.append(box)
  wireFit()
}

async function rename(i) {
  const name = await ask({ title: "Rename", input: "line", value: nameOf(i), ok: "Rename" })
  if (name && name !== nameOf(i)) patchItem(i, { name }, "Renamed")
}
/** an item's items, in ui.js's order: open; approve or draft; rename; copy; go to; remove */
function itemMenu(i) {
  const u = src(i)
  return [
    { label: "Open", kbd: "↵", hidden: panel.id === i.id, onSelect: () => show(i) },
    { label: "Open file in a new tab", hidden: !u || !!DESKTOP, onSelect: () => window.open(u, "_blank", "noopener") },
    "-",
    { label: i.status === "draft" ? "Mark approved" : "Mark draft", onSelect: () => patchItem(i, { status: i.status === "draft" ? "approved" : "draft" }, i.status === "draft" ? "Approved" : "Marked draft") },
    { label: "Rename…", onSelect: () => rename(i) },
    { label: "Move to folder…", hidden: !folders.some((f) => f.library === i.library), onSelect: () => moveTo(i) },
    "-",
    ...copyMenu([
      { label: "Link", icon: "link", hidden: !u, onSelect: () => copy(u, "Link copied") },
      { label: "Name", icon: "rename", onSelect: () => copy(nameOf(i), "Name copied") },
    ]),
    ...sendMenu(i),
    { label: "Go to its project", hidden: !i.project, onSelect: () => (location.hash = `#/projects/${i.project}`) },
    "-",
    { label: "Remove…", danger: true, onSelect: () => removeItem(i) },
  ]
}

const CSS = `
.lx { display: flex; min-height: 100%; }
.lx > .page { flex: 1; min-width: 0; }
.lx-side { display: none; flex: none; width: 224px; padding: 2px 0 24px 24px; flex-direction: column; gap: 2px; position: sticky; top: 0; align-self: flex-start; max-height: calc(100vh - 80px); overflow-y: auto; }
.lx.lx-on .lx-side { display: flex; }
.lx-sg { flex: 1; min-width: 0; }
.lx-sg .sg { height: auto; min-height: calc(100vh - 64px); }
.lx-sg .sg-main { overflow: visible; padding-top: 4px; }
.lx-sg .sg-side { position: sticky; top: 0; align-self: flex-start; height: calc(100vh - 64px); overflow-y: auto; }
.lx-hl { color: inherit; }
.lx-hl:hover, .lx-hl[aria-current] { color: var(--ink); }
.lx-h { display: flex; align-items: center; justify-content: space-between; margin: 14px 0 2px; padding: 0 6px 0 10px; height: 24px; font-size: 11px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase; color: var(--ink-3); }
.lx-h:first-child { margin-top: 0; }
.lx-new { width: 24px; height: 24px; border: 0; border-radius: 6px; background: none; color: var(--ink-3); display: grid; place-items: center; cursor: pointer; }
.lx-new:hover { background: rgba(20,20,22,.06); color: var(--ink); }
.lx-rw { position: relative; }
.lx-r { display: flex; align-items: center; gap: 9px; width: 100%; border: 0; background: none; padding: 7px 10px; border-radius: 8px; font: inherit; font-size: 13.5px; color: var(--ink-2, var(--ink)); text-align: left; cursor: pointer; }
.lx-r:hover { background: rgba(20,20,22,.05); }
.lx-r[aria-current] { background: var(--card); box-shadow: var(--shadow); color: var(--ink); font-weight: 500; }
.lx-ic { display: inline-flex; color: var(--ink-3); flex: none; }
.lx-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lx-n { flex: none; font-size: 12px; color: var(--ink-3); font-variant-numeric: tabular-nums; }
.lx-more { position: absolute; right: 4px; top: 50%; transform: translateY(-50%); width: 24px; height: 24px; border: 0; border-radius: 6px; background: none; color: var(--ink-3); display: grid; place-items: center; opacity: 0; cursor: pointer; }
.lx-rw:hover .lx-more, .lx-more:focus-visible { opacity: 1; } .lx-rw:hover .lx-n, .lx-rw:hover .lx-busy { visibility: hidden; }
.lx-more:hover { background: rgba(20,20,22,.08); color: var(--ink); }
.lx-sync .dot { flex: none; }
.lr-play { position: absolute; left: 8px; bottom: 8px; display: grid; place-items: center; width: 26px; height: 26px; border-radius: 50%; background: rgba(20,20,22,.55); color: #fff; }
.lx-busy { display: inline-flex; align-items: center; gap: 6px; flex: none; margin-left: auto; color: var(--ink-3, #75747b); font-size: 12px; }
.lx-spin { width: 11px; height: 11px; box-sizing: border-box; border-radius: 50%; border: 1.5px solid var(--line, #e6e5e1); border-top-color: var(--ink-2, #44434a); animation: lx-turn .8s linear infinite; }
@keyframes lx-turn { to { transform: rotate(360deg); } }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
@media (prefers-reduced-motion: reduce) { .lx-spin { animation-duration: 2.4s; } }
.lx-tags { display: flex; gap: 4px; flex-wrap: wrap; margin-top: 5px; min-height: 0; }
.lx-tags span { font-size: 11px; line-height: 16px; padding: 0 6px; border-radius: 4px; background: var(--wash, rgba(127,127,127,.12)); color: var(--ink-2, #666); white-space: nowrap; max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
.lx-tags .lx-role { color: var(--ink, inherit); }
.lx-hint .lx-name { color: var(--ink-3); }
.lx-tog { display: inline-grid; place-items: center; width: 30px; height: 30px; margin: 0 4px 0 -8px; border: 0; border-radius: 8px; background: none; color: var(--ink-3); vertical-align: middle; cursor: pointer; }
.lx-tog:hover { background: rgba(20,20,22,.05); color: var(--ink); } .lx-tog[aria-expanded="true"] { color: var(--ink); }
.lib-pick-phone { display: none; }
.dt-media { cursor: zoom-in; }
.lx-wait { position: relative; width: 100%; height: 100%; min-height: 120px; display: grid; place-items: center; color: #fff; }
.lx-lbmedia > .lx-wait { position: absolute; inset: 0; }
.lx-wait > img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; opacity: .45; border-radius: 0; background: none; }
.lx-waitmsg { position: relative; max-width: 80%; padding: 8px 14px; border-radius: 99px; background: rgba(12,12,14,.7); font-size: 13px; text-align: center; }
.lx-wait[data-play] .lx-waitmsg { animation: lx-wait 1.6s ease-in-out infinite; } @keyframes lx-wait { 50% { opacity: .55; } }
.lx-waitmsg a { color: inherit; text-decoration: underline; text-underline-offset: 2px; }
.dt-media audio, .lx-lbmedia > audio { align-self: center; width: min(520px, 90%); } .lx-lbmedia > audio { position: absolute; inset: 0; margin: auto; }
@media (prefers-reduced-motion: reduce) { .lx-wait[data-play] .lx-waitmsg { animation: none; } }
.lx-lb { position: fixed; inset: 0; z-index: 1500; background: rgba(12,12,14,.86); display: grid; padding: 16px 20px 20px; animation: lx-lb-in .18s ease-out; }
@keyframes lx-lb-in { from { opacity: 0; } }
.lx-lbin { position: relative; width: 100%; height: 100%; min-height: 0; display: flex; flex-direction: column; gap: 12px; color: #f4f3ef; }
.lx-lbtop { display: flex; align-items: center; gap: 10px; min-width: 0; }
.lx-lbtop b { font-weight: 500; font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .lx-lbtop small { flex: none; color: rgba(244,243,239,.55); font-size: 12px; }
.lx-lbbtn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 34px; padding: 0 12px; border: 0; border-radius: 9px; background: rgba(255,255,255,.1); color: #f4f3ef; font: inherit; font-size: 13px; text-decoration: none; cursor: pointer; }
.lx-lbbtn:hover { background: rgba(255,255,255,.18); } .lx-lbbtn.icon { width: 34px; padding: 0; }
/* fitted: centred in what's left under the bar and never larger than it, whatever its shape */
.lx-lbmedia { flex: 1; min-height: 0; position: relative; }
.lx-lbmedia video, .lx-lbmedia img { position: absolute; inset: 0; margin: auto; width: auto; height: auto; max-width: 100%; max-height: 100%; border-radius: 10px; background: #000; }
.lx-lbnav { position: absolute; top: 50%; width: 44px; height: 44px; margin-top: -22px; border: 0; border-radius: 50%; background: rgba(255,255,255,.1); color: #fff; display: grid; place-items: center; cursor: pointer; }
.lx-lbnav:hover { background: rgba(255,255,255,.2); } .lx-lbnav.prev { left: 4px; } .lx-lbnav.prev .ui-ico { transform: rotate(180deg); } .lx-lbnav.next { right: 4px; }
@media (max-width: 760px) { .lx-side, .lx-tog { display: none !important; } .lib-pick-phone { display: inline-flex; } }
.lib-arr { display: flex; align-items: center; gap: 8px; margin: -4px 0 12px; color: var(--ink-2); font-size: 13px; }
.lib-arr .ui-ico { color: var(--ink-3); } .lib-arr b { color: var(--ink); font-weight: 550; }
.lib-arr-edit { border: 0; background: none; color: var(--ink-3); font: inherit; font-size: 12.5px; cursor: pointer; padding: 2px 6px; border-radius: 6px; }
.lib-arr-edit:hover { color: var(--ink); background: rgba(20,20,22,.05); }
.lib-arr { flex-wrap: wrap; } .lib-arr-edit { display: inline-flex; align-items: center; gap: 5px; }
.lr-chip { display: inline-flex; align-items: center; gap: 5px; height: 24px; padding: 0 9px; border-radius: 999px; background: var(--col); color: var(--ink); font: inherit; font-size: 12.5px; border: 0; }
button.lr-chip { cursor: pointer; }
.lr-why { padding-right: 3px; } .lr-open { all: unset; display: inline-flex; align-items: center; gap: 5px; cursor: pointer; }
.lr-x { all: unset; width: 18px; height: 18px; border-radius: 999px; text-align: center; line-height: 18px; color: var(--ink-2); cursor: pointer; }
.lr-x:hover { background: var(--line, rgba(0,0,0,.08)); color: var(--ink); }
.lib-about { flex-basis: 100%; color: var(--ink-2); line-height: 1.45; }
.lib-sort { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 0 0 12px; padding: 8px 10px; border-radius: 10px; background: var(--col); color: var(--ink-2); font-size: 13px; }
.lib-sort span { flex: 1; min-width: 200px; } .lib-sort b { color: var(--ink); font-weight: 600; }
.lr-mark { border-radius: 4px; object-fit: contain; flex: none; }
.lx-logos { display: inline-flex; flex: none; margin-left: auto; }
.lx-logos .lr-mark { margin-left: -4px; box-shadow: 0 0 0 1.5px var(--page); background: var(--card); }
.lx-logos + .lx-n { margin-left: 6px; } button.lr-chip:hover { background: var(--line); }
.lib-browse { display: flex; flex-direction: column; gap: 10px; margin-bottom: 14px; }
.lf-row, .lt-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.lf { display: inline-flex; align-items: center; gap: 7px; height: 34px; padding: 0 12px 0 10px; border: 1px solid var(--line); border-radius: 10px; background: var(--card, #fff); color: var(--ink); font: inherit; font-size: 13px; cursor: pointer; }
.lf .ui-ico { color: var(--ink-3); } .lf small { color: var(--ink-3); font-size: 12px; } .lf:hover { border-color: var(--ink-3); }
.lf.add { border-style: dashed; color: var(--ink-2); background: none; }
.lf-crumb { border: 0; background: none; font: inherit; font-size: 13px; color: var(--ink-2); cursor: pointer; padding: 4px 2px; } .lf-crumb:hover { color: var(--ink); text-decoration: underline; }
.lf-row > b { font-size: 13px; padding: 4px 2px; margin-right: 8px; } .lf-sep { color: var(--ink-3); font-size: 12px; }
.lt { height: 28px; padding: 0 11px; border-radius: 99px; border: 1px solid transparent; background: none; color: var(--ink-2); font: inherit; font-size: 12.5px; cursor: pointer; }
.lt:hover { color: var(--ink); background: rgba(20,20,22,.05); } .lt.on { background: var(--ink); color: var(--card); }
`
if (!document.getElementById("lib-css")) document.head.insertAdjacentHTML("beforeend", `<style id="lib-css">${CSS}</style>`)

export default {
  title: "Libraries",
  placeholder: "Search libraries",
  // nothing in the header (11-23): a sync is added from the Syncs row's own card, a library made from the picker
  actions: () => [],
  mount(el, arg) {
    root = el
    matches = null
    fx = arg === "effects"
    sg = sgOf(arg)
    sgShown = null
    el.addEventListener("click", (e) => {
      const c = e.target.closest(".item")
      if (c) return show(itemById(c.dataset.id))
      const sc = e.target.closest(".sync[data-src]")
      const so = sc && (lib ?? libraries[0])?.sources.find((x) => x.id === sc.dataset.src)
      if (so) showSync(so)
    })
    el.addEventListener("keydown", (e) => { const c = e.target.closest(".item"); if (c && e.key === "Enter") show(itemById(c.dataset.id)) })
    loading = load()
  },
  ready: () => loading,
  // #/libraries/effects while Libraries is open (the side row's link)
  open(arg) { fx = arg === "effects"; const was = sg; sg = sgOf(arg); if (sg !== was) sgShown = null; render() },
  unmount() { root = null; clearTimeout(syncWatch) },
  refresh: () => { if (!document.activeElement?.closest?.("#panel input, #panel textarea")) return load() },
  search(q, meta) {
    clearTimeout(timer)
    if (fx) { effectsSearch(q); meta(q ? "In Effects" : "", false); render(); return }
    if (!q) { seq++; matches = null; render(); return }
    const w = q.toLowerCase().split(/\s+/)
    matches = new Map([...items, ...[...matched.values()].flat()].filter((i) => w.every((x) => [nameOf(i), i.type, project(i), host(src(i))].join(" ").toLowerCase().includes(x))).map((i) => [i.id, 1]))
    meta("Searching", true)
    render()
    const mine = ++seq
    timer = setTimeout(async () => {
      try {
        const r = await api(`/search?scope=library&q=${encodeURIComponent(q)}`)
        if (mine !== seq) return
        const m = new Map([...matches].map(([k]) => [k, 1]))
        for (const h of r.data) if (h.match) m.set(h.id, Math.max(m.get(h.id) ?? 0, h.score))
        matches = m
        meta(m.size ? `${m.size} found` : "Nothing found")
        render()
      } catch { if (mine === seq) meta(matches.size ? `${matches.size} by words` : "Nothing found") }
    }, 220)
  },
  menu(t) {
    const lr = t.closest(".lx-rw [data-lib]")
    if (lr) { const l = libraries.find((x) => x.id === lr.dataset.lib); return l && libMenu(l) }
    const ss = t.closest("[data-side-src]")
    if (ss) { const x = (lib ?? libraries[0])?.sources.find((s) => s.id === ss.dataset.sideSrc); return x && syncMenu(x) }
    const c = t.closest(".item")
    if (c) { const i = itemById(c.dataset.id); return i && itemMenu(i) }
    const s = t.closest(".sync[data-src]")
    if (s) {
      const src = (lib ?? libraries[0])?.sources.find((x) => x.id === s.dataset.src)
      return src && syncMenu(src)
    }
    return null
  },
  panelMenu() {
    const i = itemById(panel.id)
    if (i) return itemMenu(i)
    const s = String(panel.id).startsWith("sync:") && (lib ?? libraries[0])?.sources.find((x) => `sync:${x.id}` === panel.id)
    return s ? syncMenu(s) : null
  },
}
