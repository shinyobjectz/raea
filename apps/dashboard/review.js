import { briefQuestion, questionLink } from "./brief-questions.js"
// A project's review: the page a card opens into. The picture fills it, with a toolbar on it to comment and mark up
// (markup.js: pin a comment where you click, draw a line, an arrow or a box on the frame); beside it, one thread: what
// the agent says at this stop, then your comments, each at its moment and place on the picture. Two decisions at the
// foot: send the comments back to the agent, or approve. Working, waiting-for-a-brief and delivered projects open the
// same page with what fits them (the live line, what's missing, the delivered files). It covers the app beside the
// rail; Esc or the back arrow folds it back into its card.
//   openReview(ctx)   ctx = { p, demo, from (the card), board, agent, live, back, items() -> its menu, act: { decide(approve,
//                     note, answers) -> Promise<bool>, again(), signOff(at), loop(at) }, onClose(decided), host?, open? }
//                     host: an element to dock it in (a chat's side panel) instead of over the app; open: one of the
//                     stop's links, shown large on the canvas when it opens
// A stop at a workflow step shows the checks raea ran (one line, opened on a click) and the step's questions
// (stepform.js); Approve needs the required ones answered, and the answers go with the decision. A comment with a
// drawing goes to the agent with a snapshot of its frame and the drawing (uploaded to /v1/files), so it sees the mark.
//   updateReview(p, live)   fresh data from the board's refresh; closeReview(); reviewing() -> the open project's id
// A client's review link is this same page (guest.js, in the API's shell: review-shell.ts), opened with ctx.guest: no
// way back, the sender's brand where the back button is (ctx.head), and the comments the link's own, kept on the
// server for every reviewer to see, with their names, threads and resolve (ctx.store(key): remotenotes.js). What only
// the team may do (tag people, start it again, change who signs off) isn't offered there.
//   notesChanged()   the comments came again (a guest's page polls the link): the thread is drawn again
import { toast, dropdown, copy, logo, icon, openMenu } from "/ui.js"
import { fullOf, mediaItems } from "/media.js"
import { esc, md, api, mac, DESKTOP, STATUS, fetchUrl, BASE } from "/base.js"
import * as ST from "/store.js"
import { headIcon, boardIcon, posterIcon } from "/faceicon.js"
const agentFace = (a, size) => (a?.poster ? posterIcon(a.name, size) : a?.look ? headIcon(a.look, size) : glyph("bot", size > 16 ? size - 4 : size)) // the face beside what the agent said: a tool outside raea (raea show) by its mark, an agent by its head
import { costFacts } from "/modelcost.js"
import { glyph } from "/glyphs.js"
import { createPlayer, fmt } from "/player.js"
import { noteStore, fileKey, ordered, compose, commentsShown, showComments, commentsButton } from "/notes.js"
import { checkRows, questionsBlock, wireQuestions } from "/stepform.js"
import { createMarkup, COLORS } from "/markup.js"
import { mountWorking } from "/working.js"
import { plainEvent } from "/plain.js"
import { requestedCut, galleryFirst, reviewSections, dockStyles } from "/review-entry.js"
import { openCompare } from "/compare.js"
import * as PUB from "/publishcard.js"
import { kindByName, reviewCopies, cutHistory, cutMeta, feedbackCount, canBrowseCanvas, informationalOnly, exportDecision, showPrivateStop, videoSet, deliveryOf } from "/deliver.js"
import { openCanvas } from "/canvas.js"
import { kindBadge, startCover, thumbImg } from "/thumbs.js"
import * as SH from "/share.js"
import { noteWhere, placeWords } from "/canvasnote.js"
import * as LINK from "/linknotes.js"
import { briefPage } from "/briefcheck.js"
import { reviewChat } from "/reviewchat.js"

const reduce = matchMedia("(prefers-reduced-motion: reduce)")
const EASE = "cubic-bezier(.2,.9,.25,1)" // quick out, soft landing: a spring without the wobble
const clean = (t) => String(t).replace(/^Game:\s*/i, "")
const isVideo = (u) => /\/f\/|\.(mp4|mov|webm)(\?|$)/i.test(u)
const fileId = (u) => /\/(file-[\w]+)/.exec(u)?.[1]
const done = (p) => p.status === "done" || p.status === "delivered"
/** where the review takes comments: a stop, and a delivered project the team can send notes on (11-30, Shane: "keep even
 *  when finished the same editing and navigation ui ... if we start leaving comments, edits or notes then a send button
 *  appears"); its Send opens it again with them */
const editable = (p, ctx = S?.ctx) => p.status === "needs_you" || (done(p) && !ctx?.guest && !!ctx?.act?.reopen && !ctx?.demo)
/* The chat beside a stop's files (reviewchat.js; 12-03, Shane: "for non media files ready for review, lets make it so its
   not a comment sidebar on the right, instead its a chat ui ... for media, we can have it be a chat and comment tabbed
   right sidebar"). A document or a playable is iterated on with the General agent; media keeps its comments first. */
/** a stop's documents and playables, as they came: what its chat edits */
const chatDocs = () => (S.docs ?? []).filter((d) => (d.kind === "text" || d.kind === "playable") && typeof d.text === "string" && d.text)
/** a cut, a still or a sound in view: commented on as before (Frame.io's way), the chat a tab beside the comments */
const hasMedia = () => !!S.files?.length || (S.docs ?? []).some((d) => d.kind === "image" || d.kind === "audio")
/** a stop the team decides, with what it showed loaded: never a client's link, a look-only stop or the demo */
const chatAt = () => !!S && !S.ctx.workspaceReview && !S.ctx.guest && !S.demo && S.p.status === "needs_you" && S.p.waiting?.decides !== "ack" && !ownView() && S.files !== null && Array.isArray(S.docs)
/** only a document or a playable in view: the side panel is the chat, with the decision at its foot */
const chatOnly = () => chatAt() && !hasMedia() && chatDocs().length > 0
/** media in view: Comments and Chat, as tabs */
const chatTabs = () => chatAt() && hasMedia()
/** the chat's version of a document, when it has one and it's the one shown (From chat); else undefined */
const chatVersion = (d) => (S.chat?.versions.has(d.name) && S.chat.view.get(d.name) !== "orig" ? S.chat.versions.get(d.name) : undefined)
/** Original / From chat, above a document the chat changed */
function verSwitch(d) {
  if (!S.chat?.versions.has(d.name)) return ""
  const mine = chatVersion(d) !== undefined
  return `<div class="rv-vsw" role="group" aria-label="Which version of ${esc(d.name)}"><span class="rv-vname">${esc(d.name)}</span><button type="button" data-ver="orig" data-doc="${esc(d.name)}" aria-pressed="${!mine}">Original</button><button type="button" data-ver="chat" data-doc="${esc(d.name)}" aria-pressed="${mine}">${glyph("chat", 13)}<span>From chat</span></button></div>`
}
/** a stop's document as it's shown: the chat's version when that's picked */
function docArticle(d) {
  const v = chatVersion(d)
  const text = v ?? d.text
  return `${verSwitch(d)}<article class="rv-doc${v !== undefined ? " rv-fromchat" : ""}">${text ? md(text) : `<p><a href="${esc(d.url)}" target="_blank" rel="noopener">Open the file</a></p>`}</article>`
}
/** a stop's playable, playing in a phone: the chat's version from its own text, the original from its host */
function playableAt(d) {
  const v = chatVersion(d)
  return `${verSwitch(d)}<div class="rv-playat"><div class="rv-phone">${startCover(`<iframe ${v !== undefined ? `srcdoc="${esc(v)}"` : `src="${esc(playSrc(d.url))}"`} sandbox="allow-scripts" title="${esc(d.name)}" allow="autoplay"></iframe>`, d.url, d.name)}</div></div>`
}

/* A stop with two or more playables shows them one at a time (12-04, Shane: "each on screen one at a time … click into
   them … not make them all playable at once hella tiny"): first every game as a card with its name, then one opened
   large, ‹ › and the arrow keys stepping through, All going back. Only the playable: a video, when one is delivered, is
   a deliverable of its own, never shown beside it (12-04, Shane: "we dont want a side by side"). S.gameAt is the one
   open, null for all of them. */
const gamesAt = () => (S.docs ?? []).filter((d) => d.kind === "playable")
const gameName = (d) => d.name.replace(/(-preview)?\.html?$/i, "")
/** a game's card: its name on a tile (never a page playing: ten pages at once is ten games, each too small to play) */
const gameTile = (name) => `<span class="rv-gtile"><i>${glyph("playFill", 13)}Playable</i><b>${esc(name)}</b></span>`
/** a game's phone: the chat's version from its own text, the original from its host */
function gamePhone(d) {
  const v = chatVersion(d)
  return `<div class="rv-phone">${startCover(`<iframe ${v !== undefined ? `srcdoc="${esc(v)}"` : `src="${esc(playSrc(d.url))}"`} sandbox="allow-scripts" title="${esc(d.name)}" allow="autoplay"></iframe>`, d.url, d.name)}</div>`
}
function gamesStage() {
  const gs = gamesAt(), at = S.gameAt
  const rest = (S.docs ?? []).filter((d) => d.kind !== "playable").map((d) => (d.kind === "image" ? `<figure class="rv-still"><img src="${esc(d.url)}" alt=""></figure>` : d.kind === "audio" ? `<audio class="rv-sound" src="${esc(d.url)}" controls></audio>` : docArticle(d))).join("")
  if (at == null || !gs[at]) return `<div class="rv-docs rv-games">
      <div class="rv-ghead"><b>${gs.length} playables</b><small>Open one to play it.</small></div>
      <div class="rv-ggrid">${gs.map((d, i) => `<button type="button" class="rv-gcard" data-game="${i}" title="Play ${esc(gameName(d))}"><span class="rv-gpic">${gameTile(gameName(d))}${thumbImg(d.url, "playable")}</span><span class="rv-gname">${kindBadge("playable")}${esc(gameName(d))}</span></button>`).join("")}</div>${rest}</div>`
  const d = gs[at]
  const bar = `<div class="rv-gbar"><button type="button" class="rv-gall" data-game="all">${glyph("left", 14)}<span>All playables</span></button><span class="rv-grow"></span>
      <button type="button" class="rv-gstep" data-game="prev" aria-label="Previous playable (←)">${glyph("left", 16)}</button><span class="rv-gat"><b>${esc(gameName(d))}</b><small>${at + 1} of ${gs.length}</small></span><button type="button" class="rv-gstep" data-game="next" aria-label="Next playable (→)">${glyph("right", 16)}</button></div>`
  return `<div class="rv-docs rv-games one">${bar}${verSwitch(d)}<div class="rv-playat">${gamePhone(d)}</div></div>`
}

// the words are base.js STATUS (one word a status, on every screen); this is only each one's tone
const TONE = { needs_you: "you", working: "work", queued: "", needs_info: "you", failed: "bad", stopped: "", done: "ok", delivered: "ok" }
const STATE = Object.fromEntries(Object.entries(TONE).map(([k, tone]) => [k, [STATUS[k], tone]]))

let S = null // the open review

// (a review docked beside a chat that's since been left is no longer open)
export const reviewing = () => (S?.el?.isConnected ? S.p.id : null)
/** the open stop's key: its notes and answers wait in this browser under it */
export const reviewKey = (p,demo) => `${p.id}:${p.waiting?.call_id ?? p.passed}${demo ? ":demo" : ""}`
const stopKey = () => reviewKey(S.p,S.demo)
export function stageRevision(p,text) {
  const store=noteStore(reviewKey(p))
  store.general=[store.general.trim(),text.trim()].filter(Boolean).join("\n\n")
  if(!noteStore(reviewKey(p)).general.endsWith(text.trim()))throw Error("Browser storage full. Save this note before leaving.")
}
/** the open stop's comments: kept in this browser until they're sent (the app), or the link's own (a guest's page) */
const storeFor = (ctx, key) => (ctx.store ? ctx.store(key) : noteStore(key))

/* ---------- its files ---------- */

/** the newest stop's files (a working project's latest render) */
const lastLinks = (p) => ([...(p.reports || [])].reverse().find((r) => (r.links || []).some(isVideo))?.links || []).filter(isVideo)
function filesFor(p, items) {
  const byFile = new Map(items.filter((i) => i.file).map((i) => [i.file, i]))
  // a link the library has no item for is named by its address when that ends in a file's name (cut-9x16-v2.mp4), so
  // its versions are still told apart; a bare /f/ id is File n
  const tail = (u) => { const t = decodeURIComponent(fileKey(u).split("/").pop() || ""); return /\.[a-z0-9]{2,4}$/i.test(t) ? t : "" }
  const mk = (u, n) => { const it = byFile.get(fileId(u)); return { src: u, key: fileKey(u), name: it?.name || tail(u) || `File ${n + 1}`, bytes: it?.bytes || 0 } }
  const delivered = () => items.filter((i) => i.kind === "delivery" && i.type === "video" && i.src).map((i) => ({ src: i.src, key: fileKey(i.src), name: i.name, bytes: i.bytes || 0 }))
  if (p.status === "needs_you") {
    // reopened for edits (11-23, Shane: "show the videos again when reopened"): what it delivered is what's commented
    // on, from its library (signed afresh), when the stop itself links none
    const at = (p.waiting?.links || []).filter(isVideo).map(mk)
    return at.length || p.waiting?.step !== "Reopened for edits" ? at : delivered()
  }
  if (done(p)) {
    const vids = delivered()
    if (vids.length) return vids
    const inResult = String(p.result || "").match(/https?:\/\/\S+\/f\/[^\s)]+/g) || []
    return (inResult.length ? inResult : lastLinks(p)).map(mk)
  }
  return lastLinks(p).map(mk)
}
/** where a delivered project's files went: Drive and other links, its Trello card, its review link */
function placesFor(p, items) {
  const out = []
  const seen = new Set()
  const add = (url, app, label) => { if (!url || seen.has(url)) return; seen.add(url); out.push({ url, app, label }) }
  for (const i of items.filter((x) => x.type === "link" && x.src && !/\/f\//.test(x.src) && !x.file)) add(i.src, /drive\.google/.test(i.src) ? "drive" : null, /drive\.google/.test(i.src) ? "Open in Google Drive" : i.name)
  for (const u of String(p.result || "").match(/https:\/\/drive\.google\.com\/\S+/g) || []) add(u.replace(/[).,]+$/, ""), "drive", "Open in Google Drive")
  const t = (p.links || []).find((x) => x.startsWith("trello:"))
  if (t) add(`https://trello.com/c/${t.slice(7)}`, "trello", "Open its Trello card")
  // a link on this computer opens nowhere else, so it isn't offered as somewhere the files went (the Client link row makes a real one)
  if (p.review_url && !/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(p.review_url)) add(p.review_url, null, "Open the client review link")
  return out
}
/** what was asked, without the tool's raw fields and attachment list */
function briefOf(p) {
  const t = String(p.input || "")
  const cut = Math.min(...["\nIts fields:", "\nAttached:"].map((m) => (t.indexOf(m) < 0 ? t.length : t.indexOf(m))))
  return t.slice(0, cut).trim()
}
const missingOf = (p) => (p.events || []).filter((e) => /^Needs info:/i.test(e.text)).map((e) => e.text.replace(/^Needs info:\s*/i, ""))


/* ---------- a delivered project: its deliverables in a grid (11-23, Shane: "if delivered and done, the review page
   should be a grid of the final deliverables with the ability to download them all") ---------- */
const DL_SVG = (n = 15) => `<svg width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/></svg>`
/** a playable's network packages (`raea playable`: NAME-applovin.html, NAME-google.zip …) go under it, not beside it */
const NET = /^(.*)-(applovin|unity|google|meta|moloco|mintegral|tiktok|liftoff)\.(html?|zip)$/i
/** what every network takes at most (raea integrations/playable's cap) */
const PLAY_CAP = 5 * 1024 * 1024
/** a game's video ad beside its playable (raea's integrations/playable/specs/playables.feature PA17): NAME_9x16.mp4 (a playable goal's video,
 *  core/brief playable.rs) and NAME-preview.html are one game, shown as one: the video plays beside the phone */
function withPackages(ds) {
  const stem = (n) => n.replace(/(-preview)?\.html?$/i, "")
  const plays = ds.filter((d) => d.kind === "playable" && !NET.test(d.name))
  if (!plays.length) return ds
  return ds.filter((d) => {
    const m = NET.exec(d.name)
    const to = m && plays.find((p) => stem(p.name) === m[1])
    if (to) (to.packages ??= []).push({ ...d, network: m[2].toLowerCase() })
    return !to
  })
}
/** a playable ad's page plays from its own host (cloud harness/play.ts): the file's signed link, sent there by /play/ */
const playSrc = (src) => src.replace("/f/", "/play/")
const sizeOf = (b) => (!b ? "" : b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`)
/** the files its last hand-over links to, its own (/f/), in its order */
const resultFiles = (p) => [...new Set(String(p.result ?? "").match(/https?:\/\/[^\s)\]>"'`]+/g) ?? [])].filter((u) => /\/f\/[\w-]+\/file-/.test(u))
/** what it delivered: the files its last hand-over links to (11-28: a reopened project's edits are in its result, even
 *  when the library still files the first delivery: Spirequell showed its 11-23 cuts after its edits were made),
 *  named by their delivery items or as they were made; with none, the delivery items (a file the import typed "link"
 *  is told by its name), else its cuts */
function deliverablesFor(p, items) {
  const own = (u) => /\/f\//.test(u ?? "")
  const last = resultFiles(p)
  if (last.length) {
    const byFile = new Map(items.filter((i) => i.file).map((i) => [i.file, i]))
    return withPackages(last.map((u) => {
      const i = byFile.get(fileId(u))
      const name = i?.name || nameNow(u) || tailName(u)
      const k = kindNow(u)
      return { src: i?.src || u, name, bytes: i?.bytes || 0, kind: k === "video" || k === "image" ? k : i?.type === "video" || i?.type === "image" ? i.type : kindByName(name) }
    }))
  }
  // a file delivered again (a reopened project's edits, named as before) shows once, its newest
  const newest = new Map()
  for (const i of items.filter((i) => i.kind === "delivery" && i.src && (i.type !== "link" || own(i.src) || i.file))) {
    const k = (i.name || i.src).toLowerCase(), had = newest.get(k)
    if (!had || (i.created_at ?? 0) >= (had.created_at ?? 0)) newest.set(k, i)
  }
  const ds = [...newest.values()]
  if (ds.length) return withPackages(ds.map((i) => ({ src: i.src, name: i.name, bytes: i.bytes || 0, kind: i.type === "video" || i.type === "image" ? i.type : kindByName(i.name) })))
  return filesFor(p, items).map((f) => ({ src: f.src, name: f.name, bytes: f.bytes, kind: "video" }))
}
import { reviewGroups } from "/review-groups.js"
const groupsOf = ds => reviewGroups(ds,S)
/** the ad a file is in (any of its versions, its master too), and the version */
const groupAt = (i) => S.groups?.find((g) => g.versions.some((x) => x.items.includes(i) || Object.values(x.master).includes(i)))
const versionAt = (g, i) => g.versions.find((x) => x.items.includes(i) || Object.values(x.master).includes(i))
/** whether raea.app (the desktop) can open a file in its editors: a video, a picture or a sound, on the desktop only */

/** a video tile's picture: WebKit leaves a preload="metadata" video black until it's asked for a frame */
function poster(v, at = 1.2) {
  // it fades in once it has a frame; until then its tile shimmers (a big file takes seconds)
  const on = () => v.classList.add("on")
  if (v.readyState >= 2) on()
  else { v.addEventListener("loadeddata", on, { once: true }); v.addEventListener("seeked", on, { once: true }) }
  const go = () => { if (v.readyState < 2 || v.currentTime === 0) { try { v.currentTime = Math.min(at, (v.duration || at * 2) / 2) } catch {} } }
  if (v.readyState >= 1) go()
  else v.addEventListener("loadedmetadata", go, { once: true })
}

function gridHtml(ds = S.deliverables) {
  const notes = S.view === "grid" && S.store ? S.store.notes : []
  const gs = groupsOf(ds), batch = videoSet(S)
  S.fanned ??= new Set()
  const count = (keys) => notes.filter((n) => keys.includes(n.file)).length
  const media = (d, c) => d.kind === "video"
    ? `${thumbImg(d.src, "video", "loop playsinline")}<i class="rv-cplay">${glyph("playFill", 15)}</i>${c ? `<b class="rv-cnotes" title="Comments on it">${glyph("comment", 11)}${c}</b>` : ""}`
    : d.kind === "image" ? `<img src="${esc(d.src)}" alt="" loading="lazy">`
    // a playable's card is its name, opened to play: every card a page playing was every game running at once, each
    // too small to play (12-04, Shane)
    : d.kind === "playable" ? `<span class="rv-cplive">${gameTile(d.name.replace(/(-preview)?\.html?$/i, ""))}${thumbImg(d.src, "playable")}</span>${c ? `<b class="rv-cnotes" title="Comments on it">${glyph("comment", 11)}${c}</b>` : ""}`
    : `<span class="rv-cfile">${icon("file", 26)}<b>${esc((d.name.split(".").pop() || "file").toUpperCase())}</b></span>`
  const verTag = (g) => (g.versions.length > 1 ? `<span class="rv-cver" title="${g.versions.length} versions: ${g.cur === g.latest ? "the latest" : "an older one"}; the others are in its version menu">v${g.cur.v}${g.cur === g.latest ? "" : " · older"}</span>` : "")
  // every card has a key (data-k) so a change can move each from where it was (flip)
  const card = (g, i, k = 0, from = "") => {
    const d = ds[i], size = g.label(i)
    return `<figure class="rv-card${from ? " fan" : ""}" data-i="${i}" data-k="f${i}"${from ? ` data-from="${esc(from)}"` : ""} style="--k:${k}">
      <button class="rv-cmedia" data-open="${i}" title="Open ${esc(d.name)}" style="--ar:${d.kind === "video" || d.kind === "playable" ? "9/16" : "1/1"}">${media(d, count([d.key]))}${k === 0 ? verTag(g) : ""}${size ? `<span class="rv-csize">${esc(size)}</span>` : ""}${from && k === 0 ? `<span class="rv-fold" data-fold="${esc(g.key)}" role="button" title="Stack them again">${glyph("x", 11)}</span>` : ""}</button>
      <figcaption><span class="rv-cname" title="${esc(d.name)}">${batch ? "" : kindBadge(d.kind, d.name)}${esc(g.name)}${size && from ? ` <small>${esc(size)}</small>` : ""}</span>${batch ? "" : `<small>${sizeOf(d.bytes)}</small>`}
        ${S.p.downloads === false ? "" : `<button class="rv-cdl" data-dl="${g.cur.master[i] ?? i}" title="Download ${esc(ds[g.cur.master[i] ?? i].name)}${g.cur.master[i] != null ? " (the master)" : ""}" aria-label="Download">${DL_SVG(15)}</button>`}</figcaption></figure>`
  }
  const stack = (g) => {
    if (g.items.length < 2) return card(g, g.items[0])
    if (S.fanned.has(g.key)) return g.items.map((i, k) => card(g, i, k, g.key)).join("")
    const top = ds[g.items[0]]
    return `<figure class="rv-card rv-stack" data-stack="${esc(g.key)}" data-k="s${esc(g.key)}" style="--n:${Math.min(g.items.length, 3)}">
      <button class="rv-cmedia" data-fan="${esc(g.key)}" title="${g.items.length} sizes of ${esc(g.name)}: open them" style="--ar:${top.kind === "video" || top.kind === "playable" ? "9/16" : "1/1"}">${media(top, count(g.items.map((i) => ds[i].key)))}${verTag(g)}<span class="rv-ccount">${glyph("layers", 12)}${g.items.length} sizes</span></button>
      <figcaption><span class="rv-cname">${esc(g.name)}</span><small>${esc(g.items.map((i) => g.label(i)).join(", "))}</small></figcaption></figure>`
  }
  if (!S.ctx.guest) return `<div class="rv-grid-wrap"><div class="rv-grid">${gs.map(stack).join("")}</div></div>`
  const groups = reviewSections(S.p.reports?.at(-1),ds,gs,fileKey)
  const noun = ds.every(d=>d.kind==="video") ? "cut" : "file"
  const heading = gs.length===1 ? "Review this "+noun : gs.length+" "+noun+"s"
  const search = gs.length>5 ? `<input data-find-cut type="search" aria-label="Find a ${noun}" placeholder="Find a ${noun}" value="${esc(S.findCut||"")}">` : ""
  const grid = groups.map(section=>`<section class="rg-group">${section.title?`<h3>${esc(section.title)}</h3>`:""}
    <div class="rg-cards">${section.files.map(n=>stack(gs[n])).join("")}</div></section>`).join("")
  return `<div class="rv-grid-wrap"><div class="rg-head"><h2>${heading}</h2>${search}</div>
    <div class="rv-grid">${grid}<p hidden class="rg-empty">No matches</p></div></div>`
}
/** a file saved to the computer (files answer CORS, so it's fetched and handed over as a blob, with its own name) */
async function saveAs(blob, name) {
  const a = document.createElement("a")
  a.href = URL.createObjectURL(blob)
  a.download = name
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
async function downloadOne(d) {
  try { const r = await fetchUrl(d.src); if (!r.ok) throw new Error(r.status); await saveAs(await r.blob(), d.name) } catch { window.open(d.src, "_blank", "noopener") }
}
/* a zip of them all, stored (video doesn't compress), made in the page */
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0 } return t })()
const crc32 = (u8) => { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
function zipOf(files) {
  const enc = new TextEncoder(), parts = [], dir = []
  const now = new Date(), time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1), date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()
  let off = 0
  const used = new Set()
  for (const f of files) {
    let name = f.name, n = 2
    while (used.has(name)) name = f.name.replace(/(\.[^.]+)?$/, ` (${n++})$1`)
    used.add(name)
    const nm = enc.encode(name), crc = crc32(f.data), size = f.data.length
    const h = new DataView(new ArrayBuffer(30))
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true)
    h.setUint16(10, time, true); h.setUint16(12, date, true); h.setUint32(14, crc, true); h.setUint32(18, size, true); h.setUint32(22, size, true)
    h.setUint16(26, nm.length, true); h.setUint16(28, 0, true)
    parts.push(h.buffer, nm, f.data)
    const c = new DataView(new ArrayBuffer(46))
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true)
    c.setUint16(12, time, true); c.setUint16(14, date, true); c.setUint32(16, crc, true); c.setUint32(20, size, true); c.setUint32(24, size, true)
    c.setUint16(28, nm.length, true); c.setUint32(42, off, true)
    dir.push(c.buffer, nm)
    off += 30 + nm.length + size
  }
  const dirSize = dir.reduce((a, b) => a + b.byteLength, 0)
  const e = new DataView(new ArrayBuffer(22))
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, dirSize, true); e.setUint32(16, off, true)
  return new Blob([...parts, ...dir, e.buffer], { type: "application/zip" })
}
const ZIP_LIMIT = 1.5e9 // past this, one at a time: a zip is made in memory, and a zip without ZIP64 stops at 4 GB
async function downloadAll() {
  const ds = (S?.deliverables ?? [])
  const btn = S?.el.querySelector("#rv-dlall")
  if (!ds.length || !btn || btn.disabled) return
  const total = ds.reduce((a, d) => a + (d.bytes || 0), 0)
  const label = btn.querySelector("span")
  btn.disabled = true
  try {
    if (total > ZIP_LIMIT || ds.length === 1) {
      for (const [i, d] of ds.entries()) { label.textContent = `Downloading ${i + 1} of ${ds.length}`; await downloadOne(d) }
    } else {
      const files = []
      for (const [i, d] of ds.entries()) {
        label.textContent = `Getting ${i + 1} of ${ds.length}`
        const r = await fetchUrl(d.src)
        if (!r.ok) throw new Error(`${d.name}: ${r.status}`)
        files.push({ name: d.name, data: new Uint8Array(await r.arrayBuffer()) })
      }
      label.textContent = "Zipping"
      await saveAs(zipOf(files), `${clean(S.p.title).replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim() || "deliverables"}.zip`)
    }
    toast(ds.length === 1 ? "Downloaded" : `Downloaded ${ds.length} files`)
  } catch (e) { toast(`Couldn't download them all: ${e.message}`) }
  if (btn.isConnected) { btn.disabled = false; label.textContent = "" }
}
/* one deliverable, big, over the page: arrows step through them */
function lightbox(i) {
  const ds = S.deliverables, allowDownload = S.p.downloads !== false
  let at = i
  // a playable plays in a phone, either way up; what it tells the page (end, install) shows under it
  let land = false, events = []
  const box = document.createElement("div")
  box.className = "rv-lb"
  const draw = () => {
    const d = ds[at]
    box.innerHTML = `<div class="rv-lbin" role="dialog" aria-modal="true" aria-label="${esc(d.name)}">
      <div class="rv-lbtop"><b>${esc(d.name)}</b><small>${at + 1} of ${ds.length}${d.bytes ? ` · ${sizeOf(d.bytes)}` : ""}</small><span class="rv-grow"></span>
        ${allowDownload ? `<button class="rv-lbbtn" data-lb="dl">${DL_SVG(15)}<span>Download</span></button>` : ""}<button class="rv-lbbtn icon" data-lb="x" aria-label="Close (Esc)">${glyph("x", 16)}</button></div>
      <div class="rv-lbmedia">${d.kind === "playable" ? playable(d) : d.kind === "video" ? `<video src="${esc(d.src)}" controls autoplay playsinline ${allowDownload?"":`controlslist="nodownload"`}></video>` : d.kind === "image" ? `<img src="${esc(d.src)}" alt="">` : `<span class="rv-cfile big">${icon("file", 40)}<b>${esc(d.name)}</b></span>`}</div>
      ${ds.length > 1 ? `<button class="rv-lbnav prev" data-lb="prev" aria-label="Previous">${glyph("left", 20)}</button><button class="rv-lbnav next" data-lb="next" aria-label="Next">${glyph("right", 20)}</button>` : ""}</div>`
  }
  // what the page's preview build tells the review (raea integrations/playable/sdk/src/host/main.tsx), in the words shown
  const SAID = { ready: "ready", viewable: "viewable", hidden: "hidden", touch: "first touch", end: "end card", install: "store opened" }
  const said = () => (events.length ? events.map((e) => `<span class="rv-pev-${esc(e)}">${esc(SAID[e] ?? e)}</span>`).join("") : "<span>Nothing from the ad yet</span>")
  const pkgs = (d) => (allowDownload && d.packages?.length ? `<div class="rv-ppk">${d.packages.map((p, i) => `<button class="rv-pkg${p.bytes > PLAY_CAP ? " over" : ""}" data-pkg="${i}" title="Download the ${esc(p.network)} package${p.bytes > PLAY_CAP ? ": over the networks' 5 MB" : ""}">${DL_SVG(12)}<span>${esc(p.network)}</span>${p.bytes ? `<small>${sizeOf(p.bytes)}</small>` : ""}</button>`).join("")}</div>` : "")
  // the playable alone: a video delivered with it is its own deliverable (12-04, Shane: no side by side)
  const playable = (d) => `${phone(d)}${bar(d)}`
  const phone = (d) => `<div class="rv-phone${land ? " land" : ""}">${startCover(`<iframe src="${esc(playSrc(d.src))}" sandbox="allow-scripts" title="${esc(d.name)}" allow="autoplay"></iframe>`, d.src, d.name)}</div>`
  function bar(d) {
    return `<div class="rv-pbar"><button class="rv-lbbtn" data-lb="again">${glyph("playFill", 13)}<span>Restart</span></button><button class="rv-lbbtn" data-lb="turn"><span>${land ? "Portrait" : "Landscape"}</span></button><span class="rv-pev" aria-live="polite">${said()}</span></div>${pkgs(d)}`
  }

  const told = (e) => {
    const f = box.querySelector(".rv-phone iframe")
    if (!f || e.source !== f.contentWindow || typeof e.data?.raeaPlayable !== "string") return
    events = [...events, e.data.raeaPlayable].slice(-8)
    const bar = box.querySelector(".rv-pev")
    if (bar) bar.innerHTML = said()
  }
  addEventListener("message", told)
  const close = () => { box.remove(); removeEventListener("keydown", key, true); removeEventListener("message", told) }
  const step = (d) => { at = (at + d + ds.length) % ds.length; events = []; draw() }
  const key = (e) => { if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); close() } else if (e.key === "ArrowLeft") step(-1); else if (e.key === "ArrowRight") step(1) }
  box.addEventListener("click", (e) => {
    const pk = e.target.closest("[data-pkg]")
    if (allowDownload && pk) return downloadOne(ds[at].packages[Number(pk.dataset.pkg)])
    const b = e.target.closest("[data-lb]")?.dataset.lb
    if (b === "x" || e.target === box) close()
    else if (allowDownload && b === "dl") downloadOne(ds[at])
    else if (b === "again") { events = []; draw() }
    else if (b === "turn") { land = !land; events = []; draw() }
    else if (b === "prev") step(-1)
    else if (b === "next") step(1)
  })
  addEventListener("keydown", key, true)
  draw()
  document.body.append(box)
}
function wireGrid() {
  const g = S.el.querySelector(".rv-grid")
  if (!g) return
  const search = g.parentElement.querySelector("[data-find-cut]")
  if (search) {
    search.oninput=()=>{
      S.findCut=search.value
      const term=search.value.trim().toLowerCase()
      for (const section of g.querySelectorAll(".rg-group")) {
        const group=section.querySelector("h3")?.textContent||""
        for (const card of section.querySelectorAll(".rv-card")) {
          const file=card.querySelector("[data-open]")?.dataset.open
          const label=card.querySelector(".rv-cname")
          card.hidden=![group,label.textContent,label.title,file!=null?gridList()[file]?.name:""].join(" ").toLowerCase().includes(term)
        }
        section.hidden=!section.querySelector(".rv-card:not([hidden])")
      }
      g.querySelector(".rg-empty").hidden=!!g.querySelector(".rg-group:not([hidden])")
    }
    search.oninput()
  }
  g.querySelectorAll(".rv-card video").forEach((v) => {
    const card = v.closest(".rv-card")
    poster(v)
    v.addEventListener("loadedmetadata", () => { if (v.videoWidth && v.videoHeight) v.parentElement.style.setProperty("--ar", `${v.videoWidth}/${v.videoHeight}`) }, { once: true })
    card.addEventListener("mouseenter", () => v.play().catch(() => {}))
    card.addEventListener("mouseleave", () => { v.pause(); v.currentTime = 1.2 })
  })
  g.addEventListener("click", (e) => {
    const dl = e.target.closest("[data-dl]")
    if (dl) return downloadOne(gridList()[Number(dl.dataset.dl)])
    const fan = e.target.closest("[data-fan]"), fold = e.target.closest("[data-fold]")
    if (fan || fold) {
      e.stopPropagation()
      return regrid(() => (fan ? S.fanned.add(fan.dataset.fan) : S.fanned.delete(fold.dataset.fold)), fan?.dataset.fan, fold?.dataset.fold)
    }
    const o = e.target.closest("[data-open]")
    // the review's grid opens that file in the review; a delivered project's opens it large
    if (o) S.view === "grid" ? setView("one", Number(o.dataset.open)) : lightbox(Number(o.dataset.open))
  })
}

/** the grid drawn again after `change`, in the same place in the page's flow (a stack opens where it is: 11-23, Shane:
 *  "open up a stack in line, don't create a whole new row"), every card moving from where it was to where it is
 *  ("animate between states"): cards that stay slide, a stack's sizes deal out of it, and on closing they gather back
 *  into it before it's drawn again */
function regrid(change, opened, closed) {
  const wrap = S.el.querySelector(".rv-grid-wrap"), top = wrap.scrollTop
  const before = new Map([...wrap.querySelectorAll("[data-k]")].map((el) => [el.dataset.k, el.getBoundingClientRect()]))
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches
  const draw = () => {
    change()
    wrap.outerHTML = gridHtml(gridList())
    const w = S.el.querySelector(".rv-grid-wrap")
    w.scrollTop = top
    wireGrid()
    if (still) return
    const stackAt = opened && before.get(`s${opened}`)
    w.querySelectorAll("[data-k]").forEach((el) => {
      const now = el.getBoundingClientRect()
      const was = before.get(el.dataset.k) ?? (el.dataset.from === opened ? stackAt : null) ?? (closed && el.dataset.k === `s${closed}` ? before.get(`f${groupsOf(gridList()).find((g) => g.key === closed)?.items[0]}`) : null)
      if (!was) return el.animate([{ opacity: 0, transform: "scale(.96)" }, { opacity: 1, transform: "none" }], { duration: 260, easing: "cubic-bezier(.2,.8,.2,1)" })
      const dx = was.left - now.left, dy = was.top - now.top, sx = was.width / (now.width || 1)
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(sx - 1) < 0.01) return
      const k = Number(el.style.getPropertyValue("--k")) || 0
      el.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${sx})`, transformOrigin: "top left" }, { transform: "none", transformOrigin: "top left" }], { duration: 380, delay: el.dataset.from ? k * 35 : 0, easing: "cubic-bezier(.2,.9,.25,1)", fill: "backwards" })
    })
  }
  // closing: the sizes gather into the first one, then the stack takes its place
  if (closed && !still) {
    const cards = [...wrap.querySelectorAll(`[data-from="${CSS.escape(closed)}"]`)]
    const first = cards[0]?.getBoundingClientRect()
    if (first && cards.length > 1) {
      const runs = cards.slice(1).map((el) => { const r = el.getBoundingClientRect(); return el.animate([{ transform: "none", opacity: 1 }, { transform: `translate(${first.left - r.left}px, ${first.top - r.top}px) scale(.94)`, opacity: 0 }], { duration: 240, easing: "cubic-bezier(.4,0,.6,1)", fill: "forwards" }).finished })
      Promise.all(runs).then(draw, draw)
      return
    }
  }
  draw()
}

/* ---------- the page ---------- */

function stepDots(p) {
  const names = [...(p.steps || []), "Delivered"]
  const now = p.status === "needs_you" ? p.passed : -1
  return `<span class="rv-dots">${names.map((n, i) => `<i class="${done(p) || i < p.passed ? "on" : i === now ? "now" : ""}" title="${esc(n)}"></i>`).join("")}</span>`
}
function stepLine(p) {
  const n = (p.steps?.length ?? 0) + 1
  if (done(p)) return `${stepDots(p)}<span>All ${n} steps done</span>`
  return `${stepDots(p)}<span>Step ${Math.min(p.passed + 1, n)} of ${n}</span>`
}

function frame() {
  const batch = videoSet(S)
  const { p, ctx } = S
  const [st, tone] = p.status === "needs_you" && p.waiting?.decides === "ack" ? ["To look at", "you"] : STATE[p.status] ?? [p.status, ""]
  return `<section class="rv" data-state="${esc(p.status)}" aria-label="Review: ${esc(clean(p.title))}" tabindex="-1">
    <header class="rv-top">
      ${ctx.guest ? `<div class="rv-from">${ctx.head ?? ""}</div>` : `<button class="rv-back" id="rv-back" title="Back (Esc)" aria-label="Back">${glyph("back", 17)}</button>`}
      <div class="rv-title">${ctx.guest || ctx.workspaceReview ? "" : `<button type="button" class="rv-crumb" id="rv-crumb-from">${esc(ctx.back || "Projects")}</button><i class="rv-sep" aria-hidden="true">/</i>`}<h1><button type="button" class="rv-crumb rv-crumb-p" id="rv-crumb-p" aria-current="page">${esc(clean(p.title))}</button></h1><span class="rv-pill ${tone}">${p.status === "working" ? `<i class="pulse"></i>` : ""}${esc(st)}</span>${S.demo ? `<span class="rv-pill demo" title="Nothing you do here is sent">Demo</span>` : ""}<span class="rv-crumb-ad" id="rv-crumb-ad" hidden><i class="rv-sep" aria-hidden="true">/</i><span class="rv-crumb now" id="rv-crumb-adname" aria-current="page"></span></span></div>
      ${SH.canShare(p, ctx) && !S.demo ? SH.buttonHtml(p) : ""}
      ${batch?.privateZip && ctx.act?.archive && !ctx.guest ? `<button class="rv-dlall" id="rv-private-zip">${glyph("download", 16)}Export all<span> (${batch.count})</span></button>` : ""}
      ${batch?.zip ? `<a class="rv-dlall" href="${esc(batch.zip)}" title="Download all ${batch.count} current videos in one ZIP">${glyph("download", 16)}Export all<span> (${batch.count})</span></a>` : p.downloads !== false && done(p) && S.deliverables?.length ? `<button class="rv-icon rv-dl" id="rv-dlall" aria-label="Download all" title="Download ${S.deliverables.length > 1 ? `all ${S.deliverables.length}, in one zip` : "it"}">${glyph("download", 18)}<span></span></button>` : ""}
      <button class="rv-icon" id="rv-info" aria-label="About this project" title="About this project" aria-expanded="false">${glyph("info", 18)}</button>
      <button class="rv-icon" id="rv-more" aria-label="More" title="More">${glyph("more", 18)}</button>
      <div class="rv-pop" id="rv-pop" hidden>${about(p)}</div>
    </header>
    <div class="rv-main">
      <div class="rv-stage" id="rv-stage">${stage()}</div>
      <div class="rv-side">${side()}</div>
    </div>
  </section>`
}

/** what was shown has a view of its own here (the desktop's), and this review hasn't. A video, a picture, a sound and
 *  a composition's cut are drawn by this review's own player, the one view of them in raea (11-26, Shane: get rid of
 *  "the timeline and old video viewer experience for just the new one", and no "Open in raea"); the desktop's view is
 *  for what the player can't draw (a scene, a game, a page) */
const ownView = () => !!S.item && !!globalThis.raeaDesktop?.showIn && !PLAYER_DRAWS.has(S.item.type)
/** the feed's item types this review's player draws: a video (watch), a picture (look), a sound (listen), and a
 *  composition, whose cut it plays */
const PLAYER_DRAWS = new Set(["watch", "look", "listen", "composition"])

/* One way to comment (11-26, Shane: "we still have two completely different ways of leaving comments"): a pin dropped
   on the stage's own view keeps its dot there, and is written in this composer (the feed's detail/blocks/handoff.tsx
   sends it here and hears raea:review-pin-done when it's written or cleared) */
addEventListener("raea:review-pin", (e) => {
  // only while it's waiting on you (its composer is open); else the pin keeps its own box
  if (!S?.el?.isConnected || !ownView() || e.detail?.item !== S.item?.id || !S.store || !S.el.querySelector("#rv-text")) return
  e.detail.taken = true
  S.stagePin = e.detail.pin
  S.quote = null
  drawDraft()
  S.el.querySelector("#rv-text")?.focus()
})
function dropStagePin() {
  if (!S?.stagePin) return
  S.stagePin = null
  dispatchEvent(new CustomEvent("raea:review-pin-done"))
}

/** the shown item's view, mounted in the stage (unmounted with it) */
function wireItem() {
  S.offItem?.()
  S.offItem = null
  const el = S.el.querySelector("#rv-item")
  if (el) S.offItem = globalThis.raeaDesktop.showIn(S.item, el)
}

function stage() {
  const { p, files } = S
  if (files === null) return `<div class="rv-empty"><div class="rv-spin"></div></div>`
  // the brief, opened from its card on the canvas; the switcher goes back
  if (S.showBrief && stopBrief(p)) return `${switchBar()}<div class="rv-docs">${briefPage(stopBrief(p), briefAnswers())}</div>`
  // a stop with a brief waits for what it showed before choosing what to draw (11-30, Shane: opening a project showed the
  // brief to approve, then jumped to the canvas)
  if (p.status === "needs_you" && stopBrief(p) && !files.length && !Array.isArray(S.docs)) return `<div class="rv-empty"><div class="rv-spin"></div></div>`
  // the view switch is above every stage (Shane 11-28: "if each is a view why can't I see them"): a delivered project's
  // grid and the desktop's own view had none, so One, Grid and Canvas vanished on a finished project
  if (ownView()) return `${switchBar()}<div class="rv-item" id="rv-item"></div>`
  if (done(p) && S.deliverables?.length && !files.length) return `${switchBar()}${gridHtml()}`
  // at work, the live view comes first, over the last round's cuts (11-30, Shane); an ad opened from the canvas plays
  // in its place until Working is picked again
  if (atWork() && !S.adOpen && !(S.ctx.workspaceReview && files.length) && !(S.ctx.guest && !S.ctx.work)) return `${switchBar()}<div class="wk-host" id="wk-host"></div>`
  // 11-23, Shane: which ad or version is picked sits above the picture, a grid of them is one click away (a card opens
  // it here), and the markup tools sit under the timeline
  if (files.length && S.view === "grid") return `${filesBar()}${gridHtml(gridList())}`
  if (files.length) return `${filesBar()}
    <div class="rv-player" id="rv-player"></div>
    <div class="rv-under">
      <span class="rv-uleft">${p.status === "working" ? `<span class="rv-tag">Latest render</span>` : ""}<button type="button" class="rv-cmpbtn" id="rv-cmp" hidden title="Compare it with another version, side by side or with a wipe">${glyph("compare", 15)}<span>Compare</span></button></span>
      ${editable(p) ? toolbar() : "<span></span>"}
      <span class="rv-keys"><kbd>Space</kbd> play · <kbd>J</kbd><kbd>L</kbd> 2 s · <kbd>←</kbd><kbd>→</kbd> frame · <kbd>F</kbd> full${S.ctx.guest || S.ctx.workspaceReview ? "" : " · <kbd>G</kbd> all ads"}</span>
    </div>`
  // the agent at work, live, with a box for notes and files and a way to stop it (working.js, mounted by redraw)
  // a client's link shows the work only when the team has turned that on for it (guest.js ctx.work); else where it'll stop
  if ((p.status === "working" || p.status === "queued") && S.ctx.guest && !S.ctx.work) return `<div class="rv-empty"><div class="rv-glyph">${glyph("bot", 30)}</div><p>${p.status === "queued" ? "It starts soon" : "It's at work"}</p><small>${p.steps?.[p.passed] ? `It stops for you at ${esc(p.steps[p.passed])}. This page shows it then, by itself.` : "This page shows what it makes as it comes, by itself."}</small></div>`
  if (p.status === "working" || p.status === "queued") return `${switchBar()}<div class="wk-host" id="wk-host"></div>`
  // a stop at the plan, before anything is cut: the plan as raea holds the work to it (briefcheck.js), then any document
  // the agent showed with it
  if (briefInMain(p)) return `<div class="rv-docs">${briefPage(stopBrief(p), briefAnswers())}${(S.docs ?? []).map((d) => d.kind === "playable" ? playableAt(d) : `<details class="rv-doc bp-more"${S.chat?.versions.has(d.name) ? " open" : ""}><summary>The agent's write-up${chatVersion(d) !== undefined ? ", as the chat changed it" : ""}</summary>${verSwitch(d)}${(chatVersion(d) ?? d.text) ? md(chatVersion(d) ?? d.text) : `<p><a href="${esc(d.url)}" target="_blank" rel="noopener">Open the file</a></p>`}</details>`).join("")}</div>`
  // two or more playables: one at a time, from a page of their stills
  if (p.status === "needs_you" && gamesAt().length > 1) return gamesStage()
  // a stop that showed a document (a plan): read it here
  if (p.status === "needs_you" && S.docs?.length) return `<div class="rv-docs">${S.docs.map((d) => d.kind === "image" ? `<figure class="rv-still"><img src="${esc(d.url)}" alt=""></figure>` : d.kind === "audio" ? `<audio class="rv-sound" src="${esc(d.url)}" controls></audio>` : d.kind === "playable" ? playableAt(d) : docArticle(d)).join("")}</div>`
  // a stop with nothing to watch (a step that only asks questions, say): its answers are on the right
  if (p.status === "needs_you") return `<div class="rv-empty"><div class="rv-glyph">${glyph("hand", 30)}</div><p>Nothing to watch at this stop</p><small>${p.waiting?.decides === "ack" ? "Read what it says on the right." : p.waiting?.questions?.length ? "Answer its questions on the right, then approve." : "Read what the agent says, then approve or send edits."}</small></div>`
  if (p.status === "needs_info") return `<div class="rv-empty">
      <div class="rv-glyph">${glyph("hand", 30)}</div><p>It needs more before it can start</p>
      <small>${esc(missingOf(p).join(" · ") || "Its brief is missing")}</small></div>`
  return `<div class="rv-empty"><div class="rv-glyph">${glyph(done(p) ? "check" : "stop", 30)}</div><p>${done(p) ? "Delivered" : "Stopped"}</p><small>${done(p) ? "No video files came with it." : esc(p.error || "Start it again from the menu.")}</small></div>`
}

/** at work: the agent's live view is the project's first view, the canvas second (11-30, Shane: "when an agent is
 *  working, i want to see the working preview of what its working on as the primary view then if i want to see the
 *  canvas thats secondary") */
const atWork = () => S?.p?.status === "working" || S?.p?.status === "queued"
/** Shared video boards get the canvas control without team actions. */
const vbtn = (cls, on, icon, word, title) => `<button class="rv-view ${cls}" aria-pressed="${on}" title="${title}">${glyph(icon, 15)}<span>${word}</span></button>`
function viewSwitch() {
  if (S.ctx.guest && S.fromCards && !canBrowseCanvas(S)) return S.view==="grid"?"":'<button type="button" class="rg-back">Overview</button>'
  if (!canBrowseCanvas(S)) return ""
  const cards = videoSet(S) ? vbtn("rv-cards", !S.layer && (S.view === "grid" || done(S.p)), "grid", "Cards", "Current videos as cards") : ""
  const canvas = vbtn("rv-cvtog", S.layer === "canvas", "canvas", "Canvas", "Canvas (G): every ad it's delivering, by concept, latest first")
  if (S.ctx.guest) return `<div class="rv-views" role="group" aria-label="View">${vbtn("rv-cards",!S.layer && (S.view==="grid" || done(S.p)),"grid","Overview","Back to the overview")}${canvas}</div>`
  const work = atWork() ? vbtn("rv-wktog", !S.layer && !S.adOpen, "activity", "Working", "Working: what the agent is doing now, live") : ""
  return `<div class="rv-views" role="group" aria-label="View">${work}${canvas}${cards}${vbtn("rv-exptog", S.layer === "exports", "download", "Exports", "Exports: what it delivered, to download")}</div>`
}
/** each switcher's pressed button, after the view or the canvas changed */
function syncViews() {
  if (!S?.el) return
  syncBack()
  S.el.querySelectorAll(".rv-views").forEach((g) => {
    g.querySelector(".rv-wktog")?.setAttribute("aria-pressed", String(!S.layer && !S.adOpen))
    g.querySelector(".rv-cvtog")?.setAttribute("aria-pressed", String(S.layer === "canvas"))
    g.querySelector(".rv-cards")?.setAttribute("aria-pressed", String(!S.layer && (S.view === "grid" || done(S.p))))
    g.querySelector(".rv-exptog")?.setAttribute("aria-pressed", String(S.layer === "exports"))
  })
}
/** the switch alone, where a stage has no files bar of its own */
function switchBar() {
  const v = viewSwitch()
  return v ? `<div class="rv-files"><div class="rv-fleft">${v}</div><span></span><span></span></div>` : ""
}
/** the files above the picture: one or all of them, which is showing, and the strip to pick another */
function filesBar() {
  const { files } = S
  const grid = S.view === "grid"
  if (grid && S.ctx.guest) return switchBar()
  const views = viewSwitch()
  return `<div class="rv-files">
      <div class="rv-fleft">${views}</div>
      <div class="rv-fmid"><span class="rv-fname" id="rv-fname">${grid ? `<b>${(() => { const n = groupsOf(files).length; return n === files.length ? `All ${n}` : `${n} ads` })()}</b><small>Pick one to review it</small>` : ""}</span>${files.length > 1 && !grid ? `<div class="rv-strip" role="tablist" aria-label="Its versions and sizes" id="rv-strip">${stripHtml()}</div>` : ""}</div>
      <span class="rv-fright">${grid ? "" : fileBtn()}${editable(S.p) && !informationalOnly(S.p,S.ctx) ? generalBtn() : ""}</span>
    </div>`
}
/** the file on show's own doors (media.js): Export…, Share…, Show in Finder on raea.app; Download, Share… in a browser.
 *  The same rows as a right-click on the picture (11-29, Shane: no share or export for a video once it's open) */
const fileBtn = () => S.p.downloads === false ? "" : `<button class="rv-gen rv-fileact" id="rv-fileact" aria-haspopup="menu" title="Export or share this file">${glyph("download", 15)}<span>Export</span></button>`
function fileMenu(b) {
  if (S.p.downloads === false) return
  const f = S.files?.[S.idx]
  if (!f) return
  const url = fullOf(new URL(f.src, location.href).href)
  const r = b.getBoundingClientRect()
  const hit = { url, name: f.name, file: decodeURIComponent(new URL(url).pathname.split("/").pop() || f.name), video: !/\.(png|jpe?g|webp|gif|avif)(\?|$)/i.test(url) }
  openMenu(mediaItems(hit, { x: r.left + r.width / 2, y: r.bottom }), { x: r.left, y: r.bottom + 6 })
}
/** the notes for the whole project: a button at the stage's top right, a plain page to write them on */
const everyName = () => {
  const n=S.ctx.workspaceReview?S.groups?.length:S.files?.length
  return n>1?`all ${n} files`:"the whole project"
}
function generalBtn() {
  const has = !!S.store?.general.trim()
  return `<button class="rv-gen${has ? " has" : ""}" id="rv-gen" title="Edits for ${everyName()}: they go with every file, and count as edits">${glyph("note", 15)}<span>Edits for all</span>${has ? "<i></i>" : ""}</button>`
}
function openGeneral() {
  if (!S?.store || S.el.querySelector(".rv-genpad")) return
  S.player?.pause()
  // over all its ads when they're on show, else over the player
  const st = (atAll() && S.el.querySelector(".rv-canvas")) || S.el.querySelector("#rv-stage")
  const pad = document.createElement("div")
  pad.className = "rv-genpad"
  pad.innerHTML = `<div class="rv-genpage" role="dialog" aria-label="Edits for ${esc(everyName())}">
      <header><div><b>Edits for ${esc(everyName())}</b><small>Anything that applies everywhere: tone, pacing, logo, music, what to avoid. They count as edits: they go first, with your comments, when you send them back.</small></div>
        <button class="rv-gendone" type="button">Done</button></header>
      <textarea spellcheck="true" placeholder="Write your notes here…"></textarea>
      <footer><span class="rv-gensaved">Saved as you type</span><span class="rv-gencount"></span></footer></div>`
  const ta = pad.querySelector("textarea"), count = pad.querySelector(".rv-gencount")
  ta.value = S.store.general
  const words = () => { const n = ta.value.trim() ? ta.value.trim().split(/\s+/).length : 0; count.textContent = n ? `${n} word${n === 1 ? "" : "s"}` : "" }
  words()
  ta.oninput = () => { S.store.general = ta.value; words() }
  const close = () => { pad.remove(); st.classList.remove("genning"); refreshGeneral() }
  pad.querySelector(".rv-gendone").onclick = close
  pad.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close() } })
  pad.addEventListener("pointerdown", (e) => { if (e.target === pad) close() })
  st.append(pad)
  st.classList.add("genning")
  ta.focus()
  ta.setSelectionRange(ta.value.length, ta.value.length)
}
/** the button's dot and the thread's card, after the notes changed */
function refreshGeneral() {
  const b = S?.el.querySelector("#rv-gen")
  if (b) { b.outerHTML = generalBtn(); S.el.querySelector("#rv-gen").onclick = openGeneral }
  S?.el.querySelector("#rv-allgen")?.classList.toggle("has", !!S.store?.general.trim())
  const c = S?.el.querySelector("#rv-gencard")
  if (c) c.outerHTML = generalCard()
  wireGeneralCard()
  drawHint()
}
/** in the thread, above the comments: what the notes for every file say */
function generalCard() {
  const g = S.store?.general.trim()
  if (!g) return `<div id="rv-gencard" hidden></div>`
  return `<div class="rv-gencard" id="rv-gencard"><div class="rv-gchead">${glyph("note", 13)}<b>Edits for ${esc(everyName())}</b><button type="button" class="rv-gcedit">Edit</button></div><p>${esc(g)}</p></div>`
}
function wireGeneralCard() {
  const e = S?.el.querySelector(".rv-gcedit")
  if (e) e.onclick = openGeneral
}

/** the review's files as grid cards */
/** the versions and sizes of the ad on screen (only those: 11-23, Shane: "the top row inside the reviewer is explicitly
 *  for if it has grouped versions inside of it") */
function stripHtml() {
  const g = groupAt(S.idx)
  const ver = g && versionAt(g, S.idx)
  if (!ver || ver.items.length < 2) return ""
  return ver.items.map((i) => { const f = S.files[i]; return `<button class="rv-thumb" role="tab" data-i="${i}" title="${esc(f.name)}"><video src="${esc(f.src)}#t=1.2" muted preload="metadata" playsinline></video><span>${esc(g.label(i))}</span><b hidden></b></button>` }).join("")
}
function wireStrip() {
  S.el.querySelectorAll(".rv-thumb").forEach((b) => { b.onclick = () => pick(Number(b.dataset.i)); poster(b.querySelector("video")) })
}

function gridList() {
  if (S.view !== "grid") return S.deliverables
  return S.files.map((f) => ({ src: f.src, key: f.key, name: f.name, bytes: f.bytes || 0, kind: "video" }))
}
/** one file large, or all of them in a grid (the side and its draft stay as they are) */
function setView(v, i) {
  if (!S?.files?.length || (S.files.length < 2 && !S.ctx.guest)) return
  if (v === "grid") { S.showBrief = false; S.fromCards = true }
  if (S.view === "grid" && v === "one") S.gridTop = S.el.querySelector(".rv-grid-wrap")?.scrollTop
  S.view = v
  if (i != null) { S.idx = i; S.opened = true }
  const st = S.el.querySelector("#rv-stage")
  st.innerHTML = stage()
  st.classList.toggle("grid", v === "grid")
  wireStage()
  wireGrid()
  if (S.ctx.guest) {
    const main=S.el.querySelector(".rv-main")
    if (main && v === "one") { S.galleryTop=main.scrollTop; main.scrollTop=0 }
    else if (main && v === "grid") main.scrollTop=S.galleryTop||0
  }
  if (v === "grid" && S.gridTop) st.querySelector(".rv-grid-wrap")?.scrollTo(0, S.gridTop)
  syncLevel()
}

const TOOLS = [["comment", "comment", "Comment", "C", "Click the picture to comment there"], ["pen", "pen", "Pen", "P", "Draw on the frame"], ["arrow", "arrowUpRight", "Arrow", "A", "Point at something"], ["box", "box", "Box", "B", "Frame an area"]]
function toolbar() {
  return `<div class="rv-tools" id="rv-tools" role="toolbar" aria-label="Markup">
    ${TOOLS.map(([id, g, name, key, hint]) => `<button class="rv-tool" data-tool="${id}" aria-pressed="${id === "comment"}" title="${name} (${key}): ${hint}">${glyph(g, 17)}</button>`).join("")}
    <i class="rv-tsep"></i>
    ${COLORS.map((c, i) => `<button class="rv-color" data-color="${c}" aria-pressed="${i === 0}" title="Colour" style="--c:${c}"></button>`).join("")}
    <i class="rv-tsep"></i>
    <button class="rv-tool" id="rv-undo" title="Undo the last mark (${mac ? "⌘Z" : "Ctrl+Z"})">${glyph("undo", 17)}</button>
    <i class="rv-tsep"></i>
    ${commentsButton(glyph, "rv-tool rv-cmtvis")}
  </div>`
}

/** a message from the agent in the thread: who, where it is, and what it says */
function agentMsg(head, body) {
  const { p, ctx } = S
  if (ctx.guest || ctx.workspaceReview) return `<article class="rv-msg"><div class="rv-who"><b>${esc(head)}</b></div><div class="rv-body">${body}</div></article>`
  return `<article class="rv-msg"><div class="rv-who">${agentFace(ctx.agent, 22)}<b>${esc(ctx.agent?.name ?? "The agent")}</b><span>${esc(head)}</span>${stepDots(p)}</div><div class="rv-body">${body}</div></article>`
}
/** what raea checked: one line, its rows on a click */
function checksLine(p) {
  const cs = p.reports?.at(-1)?.checks
  if (!cs?.length) return ""
  const ok = cs.filter((c) => c.passed === true).length, bad = cs.some((c) => c.passed === false)
  return `<details class="rv-ck${bad ? " bad" : ""}"><summary>${glyph(bad ? "x" : "check", 13)}<span>${ok} of ${cs.length} checks passed</span>${glyph("chevron", 13)}</summary><div class="rv-checks">${checkRows(cs)}</div></details>`
}
function side() {
  const { p, ctx } = S
  const name = ctx.agent?.name ?? "the agent"
  let h = `<div class="rv-scroll" id="rv-scroll">`
  // a document or a playable in view: the chat, with the stop's questions and Approve at its foot
  if (chatOnly()) return chatSide()
  if (p.status === "needs_you") {
    // (11-30, Shane: "remove all the cruft in the right side panel, nobody is going to read all that"): the brief and
    // what raea checked against it are the brief's own page (a card on the canvas), never repeated here
    const brief = !!stopBrief(p)
    if (!briefQuestion(p) && ctx.workspaceReview && hasMedia()) h += questionsBlock(p, stopKey())
    else if (!briefQuestion(p)) h += agentMsg(p.waiting?.step || "Your turn", `${p.waiting?.summary ? summaryBlock(p.waiting.summary, brief) : ""}${brief ? "" : checksLine(p)}${questionsBlock(p, stopKey())}`)
    if (!informationalOnly(p, ctx)) h += `${generalCard()}<ol class="rv-cmts" id="rv-list"></ol>`
  } else if (p.status === "working" || p.status === "queued") {
    const next = p.steps?.[p.passed]
    const from = S.files?.length ? [...(p.reports || [])].reverse().find((r) => (r.links || []).some(isVideo))?.step : null
    h += agentMsg(p.status === "queued" ? "Waiting to start" : "At work", `${p.status === "working" ? `<div class="rv-live"><i class="pulse"></i><span id="rv-live">${esc(ctx.live || (ctx.guest ? "At work on it" : "Working…"))}</span></div>` : ""}${next ? `<p class="rv-quiet">It stops for you next at <b>${esc(next)}</b>.</p>` : ""}${from && S.adOpen ? `<p class="rv-quiet">The player shows its latest render, from ${esc(from)}.</p>` : ""}`)
    h += eventsBlock(p)
  } else if (p.status === "needs_info") {
    const miss = missingOf(p)
    h += agentMsg("It needs a brief", `<div class="rv-missing">${miss.length ? `<ul>${miss.map((m) => `<li>${glyph("info", 15)}<span>${esc(m)}</span></li>`).join("")}</ul>` : `<p>It can't start without its brief.</p>`}</div><p class="rv-quiet">Add what's missing where the project came from${(p.links || []).some((x) => x.startsWith("trello:")) ? " (its Trello card)" : ""}, then start it again.</p>`)
    h += eventsBlock(p)
  } else if (done(p)) {
    // only the thread: the files are the grid, where they went is in the header's (i)
    const said = proseOf(p.result)
    const n = S.deliverables?.length ?? 0
    h += PUB.doneHtml(p)
    if (!ctx.workspaceReview || !hasMedia()) h += agentMsg("Delivered", `${said ? summaryBlock(said) : ""}${n ? `<p class="rv-quiet">${n} file${n === 1 ? "" : "s"} delivered${S.places?.length ? ". Where they went is under ⓘ" : ""}.</p>` : ""}`)
    h += linkBlock()
    // the comments written on it, as at a stop: Send opens it again with them
    if (editable(p)) h += `${generalCard()}<ol class="rv-cmts" id="rv-list"></ol>`
  } else {
    h += agentMsg(STATUS[p.status] ?? "Stopped", `<p class="rv-quiet">${esc(p.error || "It stopped before it finished. Start it again and it picks up from its last stop.")}</p>`)
    h += eventsBlock(p)
  }
  h += `</div>`
  // shown only to be looked at (Shane 11-28: "some things I'm not approving, I'm just acknowledging"): a small Got it,
  // and the chat for anything to say back; no Approve, no notes
  if (informationalOnly(p, S.ctx) && ctx.workspaceReview) h += `<footer class="rv-foot rv-fyi"><button class="rv-got" id="rv-got">${glyph("check",14)}<span>Got it</span></button></footer>`
  else if (informationalOnly(p, S.ctx)) h += `<footer class="rv-foot rv-fyi"><p class="rv-quiet">${esc(name)} shared this for you to look at. Nothing to approve.</p><div class="rv-fyirow">${S.ctx.act?.openChat ? `<button class="rv-chatlink" id="rv-chat" title="Talk it over with ${esc(name)}">${glyph("chat", 14)}<span>Open in chat</span></button>` : ""}<span class="rv-grow"></span><button class="rv-got" id="rv-got" title="Tell ${esc(name)} you've seen it">${glyph("check", 14)}<span>Got it</span></button></div></footer>`
  else if (editable(p)) h += `<footer class="rv-foot${done(p) ? " rv-afterfoot" : ""}">
      ${PUB.atPublish(p) ? PUB.panelHtml(p) : ""}
      <div class="rv-allrow"><button type="button" class="rv-gen" id="rv-allgen" title="Edits that go with every ad">${glyph("note", 15)}<span>Edits for all</span></button></div>
      <div class="rv-compose" id="rv-compose">
        <button type="button" class="rv-cx" id="rv-cx" aria-label="Discard this comment" title="Discard" hidden>${glyph("x", 13)}</button>
        <div class="rv-draft" id="rv-draft" hidden></div>
        <ul class="rv-ment" id="rv-ment" role="listbox" hidden></ul>
        <textarea id="rv-text" rows="2" placeholder="${S.files === null || S.files.length ? "Comment on this frame" : "What should change?"}" aria-label="A comment"></textarea>
        <div class="rv-crow">
          <button class="rv-at" id="rv-at" title="Click to comment on the whole video instead" hidden>${glyph("pin", 12)}<span>0:00.0</span></button>
          <div class="rv-kind" role="group" aria-label="Is it an edit or a note?">
            <button type="button" data-kind="edit" aria-pressed="true" title="An edit: it has to be done before it's approved">Edit</button>
            <button type="button" data-kind="note" aria-pressed="false" title="A note: just saying, nothing has to change">Note</button>
          </div>
          ${S.ctx.guest ? "" : `<button type="button" class="rv-tag-at" id="rv-tag-at" title="Tag someone (@)" aria-label="Tag someone">@</button>`}
          <span class="rv-grow"></span>
          <button class="rv-add" id="rv-add" disabled title="Add it (Enter)" aria-label="Add the comment">${glyph("send", 15)}</button>
        </div>
      </div>
      <div class="rv-btns" id="rv-btns"></div>
      <p class="rv-dhint" id="rv-dhint" hidden></p></footer>`
  else if (["needs_info", "failed", "stopped"].includes(p.status) && !S.ctx.guest) h += `<footer class="rv-foot"><div class="rv-btns"><button class="rv-approve" id="rv-again" title="Start it again from its brief">${glyph("again", 16)}<span>Restart</span></button></div></footer>`
  // delivered, and edits wanted: opened again, notes go back to its agent (11-23, Shane)
  // a client's link: the delivery approved there, or changes asked for (a new round starts: review-routes.ts)
  else if (done(p) && S.ctx.guest && S.ctx.delivery) h += deliveryFoot(S.ctx.delivery)
  // delivered: the same review as a stop (the footer above); Publish and Fork are in Share, and notes reopen it with Send
  // media at a stop: the comments as they were, and the chat a tab beside them
  if (chatTabs()) {
    const tab = S.sideTab === "chat" ? "chat" : "comments"
    return `<div class="rv-tabs" role="tablist" aria-label="Comments or chat">${[["comments", "comment", "Comments"], ["chat", "chat", "Chat"]].map(([k, g, w]) => `<button type="button" role="tab" class="rv-tab" data-tab="${k}" aria-selected="${tab === k}">${glyph(g, 14)}<span>${w}</span></button>`).join("")}</div>
      <div class="rv-pane" data-pane="comments"${tab === "comments" ? "" : " hidden"}>${h}</div>
      <div class="rv-pane rv-chatpane" data-pane="chat"${tab === "chat" ? "" : " hidden"}><div class="rv-chatslot" id="rv-chatslot"></div></div>`
  }
  return h
}

/** the side panel at a stop with a document or a playable in view: what the agent said, the chat, and the decision */
function chatSide() {
  const { p } = S
  const brief = !!stopBrief(p)
  if (briefQuestion(p)) return `<div class="rv-chatslot" id="rv-chatslot"></div><footer class="rv-foot rv-chatfoot"><div class="rv-btns" id="rv-btns"></div><p class="rv-dhint" id="rv-dhint" hidden></p></footer>`
  return `<div class="rv-chathead">${agentMsg(p.waiting?.step || "Your turn", `${p.waiting?.summary ? summaryBlock(p.waiting.summary, brief) : ""}${brief ? "" : checksLine(p)}`)}</div>
    <div class="rv-chatslot" id="rv-chatslot"></div>
    <footer class="rv-foot rv-chatfoot">${questionsBlock(p, stopKey())}<div class="rv-btns" id="rv-btns"></div><p class="rv-dhint" id="rv-dhint" hidden></p></footer>`
}
/** the stop's chat, made once for it and put back in the side panel each time that's drawn */
function mountChat() {
  const slot = S.el.querySelector("#rv-chatslot")
  if (!slot) return
  const key = stopKey()
  if (S.chat?.key !== key) {
    S.chat?.close()
    const docs = chatOnly() ? chatDocs().map((d) => ({ name: d.name, url: d.url, kind: d.kind, text: d.text })) : []
    const media = chatTabs() ? [...(S.files ?? []).map((f) => ({ name: f.name, url: f.src, kind: "video" })), ...(S.docs ?? []).filter((d) => d.kind === "image" || d.kind === "audio").map((d) => ({ name: d.name, url: d.url, kind: d.kind }))] : []
    S.chat = Object.assign(reviewChat({ key, project: S.p, step: S.p.waiting?.step, files: [...docs, ...media], onVersions: () => restage() }), { key, view: new Map() })
  }
  S.chat.mount(slot)
}
/** the decision at the chat's foot: Approve, with the chat's versions when they're what's shown */
function exportAction(buttons, hint) {
  if (showPrivateStop(S.p,buttons,hint)) return true
  const state=exportDecision(S.p)
  if (!["scope","questions","missing"].includes(state)) return false
  buttons.textContent=""
  hint.hidden=false
  hint.textContent=state==="missing"?S.p.waiting.summary:"Final approval comes after the project questions are answered."
  if(state!=="missing"){
    buttons.append(questionLink(S.p))
  }
  return true
}
function drawChatFoot() {
  const btns = S?.el.querySelector(".rv-chatfoot #rv-btns"), hint = S?.el.querySelector(".rv-chatfoot #rv-dhint")
  if (!btns || btns.classList.contains("sent")) return
  if (exportAction(btns, hint)) return
  const picked = chatDocs().filter((d) => chatVersion(d) !== undefined)
  btns.innerHTML = `<button class="rv-approve" id="rv-approve" title="${picked.length ? `It goes on with the chat's version of ${esc(picked.map((d) => d.name).join(", "))}` : "It goes on to the next step"}">${glyph("check", 17)}<span>${picked.length ? "Approve the chat's version" : "Approve"}</span></button>`
  hint.hidden = !picked.length
  hint.textContent = picked.length ? `The agent goes on from the version in view${picked.length > 1 ? "s" : ""}. Pick Original above to approve it as it came.` : ""
  wireDecision(btns)
}
/** the stage drawn again where only what it shows changed (the chat made a version, Original or From chat picked):
 *  the chat beside it stays as it is, and a cut playing isn't drawn again under the person */
/** one game open (its index), the one before or after, or all of them again */
function stepGame(to) {
  const n = gamesAt().length
  if (!n) return
  S.gameAt = to === "all" ? null : to === "prev" ? ((S.gameAt ?? 0) - 1 + n) % n : to === "next" ? ((S.gameAt ?? -1) + 1) % n : Number(to)
  restage()
  S.el.querySelector(".rv-docs")?.scrollTo({ top: 0 })
}
function restage() {
  if (!S?.el?.isConnected) return
  const st = S.el.querySelector("#rv-stage")
  if (st && !S.files?.length && !S.offCanvas) { st.innerHTML = stage(); wireStage() }
  drawChatFoot()
}

/** a delivery on a client's link: who approved it, or the two answers */
function deliveryFoot(d) {
  if (d.approved) return `<footer class="rv-foot"><p class="rv-done">${glyph("check", 15)}<span>Approved by ${esc(d.approved.name)}</span></p><div class="rv-btns"><button class="rv-edits" id="rv-dchanges">${glyph("pen", 16)}<span>Ask for changes</span></button></div></footer>`
  return `<footer class="rv-foot"><p class="rv-quiet" style="margin:0 0 10px">${d.drafts ? `${d.drafts} file${d.drafts === 1 ? "" : "s"} wait${d.drafts === 1 ? "s" : ""} for your yes.` : "Happy with it? Say so, or say what to change: a new round starts with your notes."}</p><div class="rv-btns"><button class="rv-approve" id="rv-dapprove">${glyph("check", 17)}<span>Approve</span></button><button class="rv-edits" id="rv-dchanges">${glyph("pen", 16)}<span>Ask for changes</span></button></div></footer>`
}
/** a delivery answered on a client's link: approved, or a note for a new round (asked for in a dialog) */
async function deliveryAnswer(approve, btn) {
  if (!S?.ctx.act.delivery || S.busy) return
  S.busy = true
  btn.disabled = true
  const ok = await S.ctx.act.delivery(approve).catch(() => false)
  if (S) S.busy = false
  if (!ok && btn.isConnected) btn.disabled = false
}

/** what the agent said, without a bare list of file names (the grid shows the files) */
/** a file's signed address in the agent's words (raea's own /f/ links, or any with exp= and sig=): the files are the
 *  grid beside it, so "…finished: <link>" reads "…finished." and a link mid-sentence reads "the file" */
const SIGNED = /<?https?:\/\/[^\s<>()]+(?:\/f\/[^\s<>()]+|[?&]sig=[0-9a-f]+)[^\s<>()]*>?/gi
export const unsign = (text) => String(text || "").replace(new RegExp(`[ \\t]*:[ \\t]*${SIGNED.source}[ \\t]*$`, "gim"), ".").replace(SIGNED, "the file")
function proseOf(text) {
  const lines = unsign(text).split("\n").filter((l) => !/^\s*(?:[-*\u2022]|\d+[.)])\s+\S+\.[a-z0-9]{2,5}\s*$/i.test(l))
  const out = lines.join("\n").replace(/^\s*(?:delivered|files|here (?:they|it) (?:are|is))\s*:?\s*$/gim, "").replace(/\n{3,}/g, "\n\n").trim()
  return out
}
/** a click on one of the brief's rules (the side's list, the plan's page): a comment that quotes it, ready to write */
/* the brief's open questions answered in place on the plan page (briefcheck.js askRow): kept on this device per stop
   until they're sent with Approve or Send edits, as answers["brief:open:N"] (account.ts decide, brief-card.ts) */
const briefKey = () => (S?.p ? `rv-bq:${S.p.id}:${(S.p.reports?.length ?? 1) - 1}` : "")
function briefAnswers() {
  try { return JSON.parse(localStorage.getItem(briefKey()) || "{}") || {} } catch { return {} }
}
function setBriefAnswer(key, value) {
  const all = briefAnswers()
  if (value) all[key] = value
  else delete all[key]
  try { localStorage.setItem(briefKey(), JSON.stringify(all)) } catch {}
  // the question shows it at once: the choice pressed, the box cleared or kept, the mark turned
  const li = S.el.querySelector(`[data-bq="${CSS.escape(key)}"]`)
  if (!li) return
  li.classList.toggle("done", !!value)
  li.querySelectorAll("[data-bq-opt]").forEach((o) => o.setAttribute("aria-checked", String(o.dataset.bqOpt === value)))
  const own = li.querySelector("[data-bq-own]")
  if (own && [...li.querySelectorAll("[data-bq-opt]")].some((o) => o.dataset.bqOpt === value)) own.value = ""
  li.querySelector(".bp-other")?.classList.toggle("on", !!value && ![...li.querySelectorAll("[data-bq-opt]")].some((o) => o.dataset.bqOpt === value))
}
const clearBriefAnswers = () => { try { localStorage.removeItem(briefKey()) } catch {} }
function wireBriefRows(el) {
  if (!el || el.dataset.briefRows) return
  el.dataset.briefRows = "1"
  el.addEventListener("input", (e) => {
    const own = e.target.closest?.("[data-bq-own]")
    if (!own || !S) return
    setBriefAnswer(own.closest("[data-bq]").dataset.bq, own.value.trim())
  })
  el.addEventListener("click", (e) => {
    const opt = e.target.closest?.("[data-bq-opt]")
    if (opt && S) {
      const key = opt.closest("[data-bq]").dataset.bq
      return setBriefAnswer(key, briefAnswers()[key] === opt.dataset.bqOpt ? "" : opt.dataset.bqOpt)
    }
    const b = e.target.closest?.("[data-brief]")
    if (!b || !S || S.p.status !== "needs_you" || S.ctx.guest) return
    const text = S.el.querySelector("#rv-text")
    if (!text) return
    S.quote = b.dataset.brief
    drawDraft()
    text.focus()
  })
}
/** the stop's brief as a checklist (brief-card.ts), when its report has one */
const stopBrief = (p) => (p.status === "needs_you" ? p.reports?.at(-1)?.brief ?? null : null)
/** the brief is the main page (a plan stop: nothing to look at but documents); the panel then keeps to the agent's
 *  words and the comments, never the same brief again (11-30, Shane) */
const briefInMain = (p) => p.status === "needs_you" && !!stopBrief(p) && Array.isArray(S.docs) && !S.files?.length && !S.docs.some((d) => d.kind === "image" || d.kind === "audio")
function summaryBlock(text, under = false) {
  // under the brief's checklist the agent's words fold to a few lines: the list says what was asked and what was met
  const long = text.length > (under ? 160 : 280)
  return `<div class="rv-sum${long ? " clamp" : ""}" id="rv-sum"><div class="summary">${md(text)}</div>${long ? `<button class="rv-toggle" id="rv-toggle">Show all</button>` : ""}</div>`
}
function eventsBlock(p) {
  const ev = (p.events || []).slice(-5).reverse()
  return ev.length ? `<ul class="rv-log">${ev.map((e) => `<li><time>${new Date(e.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</time><span>${esc(plainEvent(e.text, S.ctx.agent?.name))}</span></li>`).join("")}</ul>` : ""
}
function about(p) {
  const { board, agent } = S.ctx
  const name = (a) => a.name || a.id
  const who = p.assignee ? name(p.assignee) : "Whoever started it"
  const loop = (p.loop ?? []).map(name).join(", ")
  const brief = briefOf(p)
  return `<div class="facts">
    ${S.ctx.guest ? (S.ctx.from ? `<div><b>From</b><span>${esc(S.ctx.from)}</span></div>` : "") : `<div><b>Workflow</b><span>${board ? `${boardIcon(board, 14)} ${esc(board.name)}` : p.from === "api" ? "Started from the API" : "Started by hand"}</span></div>`}
    ${agent ? `<div><b>${agent.poster ? "Shown from" : "Agent"}</b><span>${agentFace(agent, 13)} ${esc(agent.name)}</span></div>` : ""}
    ${S.ctx.guest ? (p.assignee?.name ? `<div><b>Signs off</b><span>${esc(p.assignee.name)}</span></div>` : "") : `<div><b>Signs off</b><span>${esc(who)} <button class="linkish quiet" id="rv-signoff">Change</button></span></div><div><b>In the loop</b><span>${loop ? `${esc(loop)} ` : ""}<button class="linkish quiet" id="rv-loop">${loop ? "Change" : "Add"}</button></span></div>`}
    ${p.spent_usd && !S.ctx.guest ? `<div><b>Spent</b><span>$${p.spent_usd.toFixed(2)}</span></div>` : ""}${S.ctx.guest ? "" : costFacts(p.model_cost)}
    ${(S.places || []).filter((x) => x.url !== p.review_url).map((x) => `<div><b>${x.app === "drive" ? "Drive" : x.app === "trello" ? "Trello" : "Link"}</b><span><a class="linkish" href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.label)} ${glyph("external", 13)}</a></span></div>`).join("")}
    ${p.review_url && !S.ctx.guest && !SH.canShare(p, S.ctx) ? `<div><b>Client link</b><span>${S.ctx.act.linkHere?.()
      // on this computer the project's own link opens only here: the client gets one of raea's review links instead (sharelink.js)
      ? `<button type="button" class="linkish" id="rv-copylink" title="Put it on a raea review link anyone can open, and copy the link (Pro and Studio)">Copy review link</button>`
      : `<a class="linkish" href="${esc(p.review_url)}" target="_blank" rel="noopener">Review link ${glyph("external", 13)}</a>`}${S.ctx.act.linkSettings ? ` <button class="linkish quiet" id="rv-linkset">Password, expiry</button>` : ""}</span></div>` : ""}
  </div>${brief ? `<div class="rv-brief"><div class="rv-h">What it was asked</div><div class="brief-text">${esc(brief)}</div></div>` : ""}`
}

/* ---------- wiring ---------- */

function wire() {
  const el = S.el, q = (s) => el.querySelector(s)
  if (q("#rv-back")) q("#rv-back").onclick = () => (!S.ctx.workspaceReview && inOneOfMany() ? backToSet() : closeReview())
  if (q("#rv-crumb-from")) q("#rv-crumb-from").onclick = () => closeReview()
  if (q("#rv-crumb-p")) q("#rv-crumb-p").onclick = () => { if (inOneOfMany()) backToSet() }
  syncBack()
  dropdown(q("#rv-more"), () => S.ctx.items(), { align: "end" })
  wireItem()
  q("#rv-info").onclick = (e) => { e.stopPropagation(); popover(q("#rv-pop").hidden) }
  // a click anywhere else folds it (set once: the header is drawn again with each redraw, the page isn't)
  if (!el.dataset.pop) { el.dataset.pop = "1"; el.addEventListener("pointerdown", (e) => { if (!e.target.closest("#rv-pop, #rv-info")) popover(false); if (!e.target.closest("#rv-sharepop, #rv-share")) SH.close(el) })
    el.addEventListener("click", (e) => {
      const b = e.target.closest(".rv-views .rv-view")
      if (!b) return
      if (b.classList.contains("rv-wktog")) {
        if (S.offCanvas) { S.offCanvas(); S.offCanvas = null; S.layer = null }
        if (S.adOpen) { S.adOpen = false; redraw() }
        return void syncViews()
      }
      if (b.classList.contains("rv-cvtog")) return void ((!atAll() || !videoSet(S)) && toggleCanvas())
      if (b.classList.contains("rv-exptog")) return void toggleLayer("exports")
      if (S.offCanvas) toggleLayer(null)
      if (b.classList.contains("rv-cards") && !done(S.p)) setView("grid")
      syncViews()
    }) }
  // Share: the review link or Publish, from one card (share.js)
  // a look-only stop: Got it (seen, its agent told), or the chat
  q("#rv-got")?.addEventListener("click", async (e) => {
    e.currentTarget.disabled = true
    if (S.demo) return void toast("Demo: nothing was sent")
    if (await S.ctx.act.ack?.()) closeReview({ decided: true })
    else { const b = S?.el.querySelector("#rv-got"); if (b) b.disabled = false }
  })
  q("#rv-chat")?.addEventListener("click", () => S.ctx.act.openChat?.())
  q("#rv-share")?.addEventListener("click", (e) => {
    e.stopPropagation()
    if (q("#rv-sharepop")) return SH.close(el)
    popover(false)
    SH.open(q(".rv-top"), e.currentTarget, S.p, S.ctx, { copyLink: () => S.ctx.act.copyLink?.(), openLink: () => S.ctx.act.openLink?.() })
  })
  // opened to share (the feed's Share › Publish…): its Share card opens once, as if clicked
  if (S.ctx.openShare && !S.shareOpened && q("#rv-share")) { S.shareOpened = true; requestAnimationFrame(() => S?.el.querySelector("#rv-share")?.click()) }
  q("#rv-toggle")?.addEventListener("click", (e) => { const c = q("#rv-sum").classList.toggle("open"); e.currentTarget.textContent = c ? "Show less" : "Show all" })
  wireBriefRows(S.el)
  q("#rv-signoff")?.addEventListener("click", (e) => S.ctx.act.signOff(e.currentTarget))
  q("#rv-loop")?.addEventListener("click", (e) => S.ctx.act.loop?.(e.currentTarget))
  q("#rv-again")?.addEventListener("click", () => S.ctx.act.again())
  PUB.wireDone(S.el, S.p, (np) => S.ctx.act.changed?.(np))
  q("#rv-dlall")?.addEventListener("click", downloadAll)
  q("#rv-private-zip")?.addEventListener("click", async ({ currentTarget: button }) => {
    button.disabled = true
    try { await S.ctx.act.archive(videoSet(S).privateZip, saveAs) }
    catch (e) { if (e.name !== "AbortError") toast(`Couldn’t export videos. ${e.message}`) }
    finally { button.disabled = false }
  })
  q("#rv-linkset")?.addEventListener("click", () => S.ctx.act.linkSettings())
  q("#rv-copylink")?.addEventListener("click", () => S.ctx.act.copyLink?.())
  q("#rv-dapprove")?.addEventListener("click", (e) => deliveryAnswer(true, e.currentTarget))
  q("#rv-dchanges")?.addEventListener("click", (e) => deliveryAnswer(false, e.currentTarget))
  el.querySelectorAll(".rv-frow[data-i]").forEach((b) => (b.onclick = () => pick(Number(b.dataset.i))))
  if (editable(S.p) && S.el.querySelector("#rv-text")) { wireNotes(); wireGeneralCard() }
  // the chat beside a stop's files: put back where the side panel was drawn again, its questions and decision at its foot
  mountChat()
  if (S.el.querySelector(".rv-chatfoot")) { S.ask = wireQuestions(S.el, S.p, stopKey(), drawChatFoot); drawChatFoot() }
  if (!el.dataset.chatwired) {
    el.dataset.chatwired = "1"
    el.addEventListener("click", (e) => {
      const t = e.target.closest(".rv-tab[data-tab]")
      if (t) {
        S.sideTab = t.dataset.tab
        el.querySelectorAll(".rv-tab").forEach((b) => b.setAttribute("aria-selected", String(b === t)))
        el.querySelectorAll(".rv-pane").forEach((p) => (p.hidden = p.dataset.pane !== S.sideTab))
        if (S.sideTab === "chat") requestAnimationFrame(() => S?.chat?.el.querySelector("[contenteditable]")?.focus({ preventScroll: true }))
        return
      }
      const v = e.target.closest(".rv-vsw [data-ver]")
      if (v && S.chat) { S.chat.view.set(v.dataset.doc, v.dataset.ver); restage() }
      const gm = e.target.closest("[data-game]")
      if (gm) stepGame(gm.dataset.game)
    })
  }
  wireStage()
  wireGrid()
}

function popover(open) {
  const pop = S?.el.querySelector("#rv-pop")
  if (!pop) return
  pop.hidden = !open
  S.el.querySelector("#rv-info").setAttribute("aria-expanded", String(open))
}

function wireStage() {
  const el = S.el, q = (s) => el.querySelector(s)
  S.cmp?.close()
  S.mk?.destroy()
  S.mk = null
  S.player?.destroy()
  S.player = null
  // with no files bar above the picture, the Canvas toggle floats in the stage's corner
  const stage = q("#rv-stage")
  q(".rg-back")?.addEventListener("click",()=>setView("grid"))
  if (!S.files?.length && stage && !stage.querySelector(".rv-views") && viewSwitch()) stage.insertAdjacentHTML("afterbegin", `<div class="rv-floatv">${viewSwitch()}</div>`)
  // (no player while the agent's live view has the stage)
  if (!S.files?.length || !q("#rv-player")) return
  q("#rv-allgen")?.addEventListener("click", openGeneral)
  const gen = q("#rv-gen")
  if (gen) gen.onclick = openGeneral
  const fa = q("#rv-fileact")
  if (fa) fa.onclick = () => fileMenu(fa)
  if (S.view === "grid") return
  const reviewing = editable(S.p)
  S.player = createPlayer(q("#rv-player"), {
    full: q("#rv-stage"),
    onMarker: (id) => goTo(S.store.notes.find((n) => n.id === id)),
    // the player can still tick once the review has closed (S gone): nothing to update then
    onTime: (t) => { if (!S) return; const a = q("#rv-at span"); if (a && !S.whole) a.textContent = fmt(t); showMarks() },
    onLoad: () => drawMarks(),
  })
  if (reviewing) {
    S.mk = createMarkup(S.player.frame, S.player.video, {
      onPin: () => { S.player.pause(); S.whole = false; drawDraft(); q("#rv-text")?.focus() },
      // focus stays on the picture, so P, A, B and C still pick tools; Enter (or a click) goes to the box
      onDraw: () => { S.player.pause(); S.whole = false; drawDraft() },
      onOpen: (id) => select(id, true),
    })
    q("#rv-tools").addEventListener("click", (e) => {
      const t = e.target.closest("[data-tool]"), c = e.target.closest("[data-color]")
      if (t) setTool(t.dataset.tool)
      if (c) { S.mk.setColor(c.dataset.color); el.querySelectorAll(".rv-color").forEach((b) => b.setAttribute("aria-pressed", String(b === c))) }
      if (e.target.closest("#rv-undo")) S.mk.undo()
    })
  }
  S.groups = groupsOf(S.files)
  wireStrip()
  // 11-28, Shane: "all projects default to showing the v1, not the latest version first": the first look is the first
  // ad's latest version (files come oldest first, so index 0 was its v1); after that, what the person picked stays
  const start = !S.opened && S.groups[0] ? S.groups[0].latest.items[0] : Math.min(S.idx, S.files.length - 1)
  if (S.files.length) S.opened = true
  pick(start, true)
}
/** hide or show the comments over the picture: its pins, drawings and the scrubber's markers; the list stays */
function toggleComments() {
  const on = !commentsShown()
  showComments(on)
  S.el.classList.toggle("rv-nocmts", !on)
  S.el.querySelectorAll(".rv-cmtvis").forEach((b) => b.outerHTML = commentsButton(glyph, "rv-tool rv-cmtvis", on))
  toast(on ? "Comments shown on the picture" : "Comments hidden on the picture (H shows them)")
}
function setTool(t) {
  if (!S.mk) return
  S.mk.setTool(t)
  S.el.querySelectorAll(".rv-tool[data-tool]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.tool === t)))
  if (t !== "comment") S.player?.pause()
}

// a variation's own word: Hook B, Alt 2, Angle 1 (deliver.js tagOf says them this way)
const VARIATION = /^(hook|alt|angle|take|var|variant|option|opt|cut|edit|look|concept|scene|shot|story|int|interview|ad)\s+([a-z]|\d+)$/i
/** the ad on show, said by its parts (deliver.js): its concept above, then a tag each for what it is: the variation
 *  (Hook B), its own name (Textresponse), the version (v2, a menu when there are more) and the size (9:16), then where
 *  it is among the ads */
function adLabel(f, g, size, many) {
  const parts = S.adParts?.get(fileKey(S.files[g.versions[g.versions.length - 1].items[0]]?.src ?? "")) ?? null
  const meta=S.ctx.workspaceReview?cutMeta(f):null
  const words = meta?[meta.name||"Cut",...meta.tags.filter(t=>!/^D\d+$/.test(t))]:parts ? parts.tags : [g.name]
  if(meta)size=meta.ratio||size
  const tags = words.map((w) => VARIATION.test(w)
    ? `<span class="rv-chip var" title="The variation">${esc(w)}</span>`
    : `<b class="rv-adtitle" title="${esc(f.name)}">${esc(w)}</b>`).join("")
  const latest = g.cur === g.latest
  const v = g.cur?.v
  const ver = many
    ? `<button class="rv-chip ver${latest ? "" : " old"}" id="rv-ver" aria-haspopup="menu" title="Version ${v} of ${g.versions.length}: pick another">v${v}${latest ? "" : " · older"}${icon("chev", 10)}</button>`
    : meta ? (meta.badge==="Cut"?"":`<span class="rv-chip ver">${esc(meta.badge)}</span>`)
    : v ? `<span class="rv-chip ver" title="Version ${v}">v${v}</span>` : ""
  // its size, unless the strip under it already shows its sizes as thumbnails
  const sizes = new Set((g.cur?.items ?? []).map((j) => g.label(j)).filter(Boolean)).size
  const sz = size && sizes < 2 ? `<span class="rv-chip size" title="Size">${esc(size)}</span>` : ""
  const gi = S.groups.indexOf(g), G = S.groups.length
  return `<span class="rv-adname">${!meta && parts?.concept ? `<small class="rv-concept">${esc(parts.concept)}</small>` : ""}<span class="rv-adtags">${tags}${ver}${sz}${G > 1 ? `<small class="rv-adof">${gi + 1} of ${G}</small>` : ""}</span></span>`
}

/** show file i in the player */
function pick(i, first = false) {
  if (!S.player || i < 0 || i >= S.files.length || (i === S.idx && !first)) return
  S.idx = i
  if (!first && S.mk) { S.mk.clearDraft(); drawDraft() }
  const f = S.files[i]
  S.player.load(f.src)
  // the version this file is in becomes the ad's version on show
  S.vsel ??= {}
  S.groups = groupsOf(S.files)
  let g = groupAt(i)
  const ver = versionAt(g, i)
  if (ver && ver !== g.cur) { S.vsel[g.key] = ver.v; S.groups = groupsOf(S.files); g = groupAt(i) }
  const gi = S.groups.indexOf(g), G = S.groups.length
  const strip = S.el.querySelector("#rv-strip")
  if (strip && !strip.querySelector(`.rv-thumb[data-i="${i}"]`)) { strip.innerHTML = stripHtml(); wireStrip() }
  const size = g.label(i), many = g.versions.length > 1
  S.el.querySelector("#rv-fname").innerHTML = S.ctx.workspaceReview || G > 1 || many || size
    ? `${G > 1 ? `<button class="rv-gnav" data-gnav="-1" aria-label="Previous cut" title="Previous cut ([)" ${gi === 0 ? "disabled" : ""}>${icon("chev", 13)}</button>` : ""}${adLabel(f, g, size, many)}${G > 1 ? `<button class="rv-gnav next" data-gnav="1" aria-label="Next cut" title="Next cut (])" ${gi === G - 1 ? "disabled" : ""}>${icon("chev", 13)}</button>` : ""}`
    : `<span class="rv-adname"><b class="rv-adtitle" title="${esc(f.name)}">${esc(f.name)}</b></span>`
  S.el.querySelectorAll("[data-gnav]").forEach((b) => (b.onclick = () => stepAd(Number(b.dataset.gnav))))
  syncBack()
  const vb = S.el.querySelector("#rv-ver")
  if (vb) dropdown(vb, () => [...g.versions].reverse().map((x) => ({
    label: `v${x.v}${x === g.latest ? " · latest" : ""}${Object.keys(x.master).length ? " · has a master" : ""}`,
    checked: x === g.cur,
    onSelect: () => { S.vsel[g.key] = x.v; pick(x.items[Math.max(0, g.cur.items.indexOf(i))] ?? x.items[0]) },
  })))
  S.el.querySelectorAll(".rv-thumb").forEach((b) => b.setAttribute("aria-selected", String(Number(b.dataset.i) === i)))
  S.el.querySelectorAll(".rv-frow[data-i]").forEach((b) => b.classList.toggle("on", Number(b.dataset.i) === i))
  drawCompareBtn()
  drawNotes()
}

/** what the file on screen can be compared with: the ad's other versions (by their names: v1, v2), then the stop's
 *  earlier rounds (each time the agent stopped here before), the file in the same place in each */
function comparable() {
  const f = S.files?.[S.idx]
  if (!f) return []
  const out = [], seen = new Set([f.key])
  const add = (src, label) => { const k = fileKey(src); if (!seen.has(k)) { seen.add(k); out.push({ src, label }) } }
  const g = groupAt(S.idx)
  const at = g ? versionAt(g, S.idx) : null
  if (g) for (const ver of [...g.versions].reverse()) {
    if (ver === at) continue
    const i = ver.items[Math.max(0, at?.items.indexOf(S.idx) ?? 0)] ?? ver.items[0]
    if (S.files[i]) add(S.files[i].src, `v${ver.v} · ${g.name}`)
  }
  const reps = S.p.reports || []
  const last = reps.length - 1
  const step = (S.p.waiting?.step ?? reps[last]?.step ?? "").toLowerCase()
  const place = (reps[last]?.links || []).findIndex((u) => fileKey(u) === f.key)
  let round = reps.filter((r) => (r.step || "").toLowerCase() === step).length
  for (let i = last - 1; i >= 0; i--) {
    if ((reps[i].step || "").toLowerCase() !== step) continue
    round--
    const vids = (reps[i].links || []).filter(isVideo)
    const pickd = place >= 0 && reps[i].links?.[place] && isVideo(reps[i].links[place]) ? [reps[i].links[place]] : vids
    pickd.forEach((u, k) => add(u, `Round ${round}${pickd.length > 1 ? ` · file ${k + 1}` : ""}`))
  }
  return out.slice(0, 12)
}
function drawCompareBtn() {
  const b = S.el.querySelector("#rv-cmp")
  if (!b) return
  b.hidden = !comparable().length
  b.onclick = startCompare
}
function startCompare() {
  const options = comparable()
  const f = S.files?.[S.idx]
  if (!options.length || !f || S.cmp) return
  S.player?.pause()
  const g = groupAt(S.idx), ver = g && versionAt(g, S.idx)
  // named the way its alternatives are: its version of the ad, or its round at this stop
  const reps = S.p.reports || []
  const step = (S.p.waiting?.step ?? reps.at(-1)?.step ?? "").toLowerCase()
  const round = reps.filter((r) => (r.step || "").toLowerCase() === step).length
  const label = g && g.versions.length > 1 ? `v${ver.v} · ${g.name}` : options.every((o) => o.label.startsWith("Round")) && round > 1 ? `Round ${round}` : g?.name ?? f.name
  const st = S.el.querySelector("#rv-stage")
  st.classList.add("comparing")
  S.cmp = openCompare(st, {
    a: { src: f.src, label: `${label} (this one)` },
    options,
    at: S.player?.time ?? 0,
    onClose: (t) => { S.cmp = null; st.classList.remove("comparing"); S.player?.seek(t) },
  })
}

/** the ad before or after: its first version */
function stepAd(d) {
  const gi = S.groups.indexOf(groupAt(S.idx)) + d
  if (gi >= 0 && gi < S.groups.length) pick(S.groups[gi].cur.items[0])
}

/* ---------- comments ---------- */

function wireNotes() {
  const q = (s) => S.el.querySelector(s)
  const text = q("#rv-text")
  // a note for the whole thing, kept by an older page, becomes a comment
  // the notes for every file stay their own (refreshGeneral); an old page's "general" note is the same thing
  text.onfocus = () => S.player?.pause()
  text.oninput = () => { grow(text); q("#rv-add").disabled = !text.value.trim() }
  text.onkeydown = (e) => {
    if (S.mentionKeys?.(e)) return
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); addNote() }
    if (e.key === "Escape" && !text.value && S.mk) { S.mk.clearDraft(); drawDraft() }
  }
  text.addEventListener("input", drawDiscard)
  q("#rv-cx").onclick = discardDraft
  if(S.ctx.workspaceReview) q("#rv-add").textContent="Add"
  q("#rv-add").onclick = addNote
  q("#rv-at").onclick = () => { S.whole = !S.whole; drawDraft(); text.focus() }
  q("#rv-list").addEventListener("click", (e) => {
    const li = e.target.closest(".rv-c")
    if (!li) return
    const n = noteById(li.dataset.id)
    if (e.target.closest(".rv-x")) return removeNote(li.dataset.id)
    if (e.target.closest(".rv-ed")) return editBox(li)
    if (e.target.closest(".rv-ebox")) return
    if (e.target.closest("[data-flip]")) { if (n && n.mine !== false) { S.store.set(n.id, { kind: n.kind === "note" ? "edit" : "note" }); drawNotes() } return }
    if (e.target.closest("[data-reply]")) return replyBox(li)
    if (e.target.closest("[data-resolve]")) { S.store.resolve?.(li.dataset.id, !n?.resolved); return }
    if (e.target.closest(".rv-rbox")) return
    goTo(n)
  })
  q("#rv-list").addEventListener("dblclick", (e) => { const li = e.target.closest(".rv-c"); if (li && e.target.closest(".rv-c-b > p")) editBox(li) })
  // a click anywhere but a comment, its pin, its mark or its quote lets go of it (11-28, Shane: "when you select off a
  // comment it unselects from the sidebar")
  if (S.offWired !== S.el) {
    S.offWired = S.el
    // on the way down, so a pin dropped on the picture (markup.js takes its pointerdown) lets go too
    S.el.addEventListener("pointerdown", (e) => {
      if (!S.sel || e.button !== 0 || e.target.closest(".rv-c, .mk-pin, .pl-mark, mark.rv-q, .ui-menu, dialog")) return
      unselect()
    }, true)
  }
  q("#rv-draft").addEventListener("click", (e) => { if (e.target.closest(".rv-dx")) { S.quote = null; dropStagePin(); S.mk?.clearDraft(); drawDraft() } })
  wireDocComments()
  S.ask = wireQuestions(S.el, S.p, stopKey(), drawHint)
  // the Publish stop of a publishing workflow: its post is a form here, and Approve is Publish (publishcard.js)
  S.pub = PUB.atPublish(S.p) ? PUB.wire(S.el, S.p, drawHint) : null
  // an edit or a note: what the next comment is (11-23, Shane: "a note/edit would mean it has to be done before
  // approving"; a note is just for communicating)
  S.kind = S.kind ?? "edit"
  const kinds = () => S.el.querySelectorAll(".rv-kind [data-kind]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.kind === S.kind)))
  q(".rv-kind").onclick = (e) => { const b = e.target.closest("[data-kind]"); if (b) { S.kind = b.dataset.kind; kinds(); text.focus() } }
  kinds()
  wireMentions(text)
  drawDraft()
  drawNotes()
}

/* ---------- @ people: the workspace's members, and the client's delivery contact ---------- */
let peopleP = null
function people() {
  if (S.ctx.guest) return Promise.resolve([])
  peopleP ??= Promise.all([
    api("/v1/settings/people").then((j) => j.data ?? []).catch(() => []),
    S.p.client ? api(`/v1/clients/${S.p.client}`).catch(() => null) : null,
  ]).then(([ps, c]) => {
    const out = ps.filter((x) => x.email).map((x) => ({ name: x.name || x.email.split("@")[0], email: x.email, pic: x.picture || null, who: "Team" }))
    if (c?.email && !out.some((x) => x.email === c.email)) out.push({ name: c.name, email: c.email, pic: c.logo || null, who: "Client" })
    return out
  })
  return peopleP
}
function wireMentions(text) {
  const box = S.el.querySelector("#rv-ment")
  let rows = [], on = 0, at = -1
  S.mentions = S.mentions ?? []
  const close = () => { box.hidden = true; at = -1 }
  const draw = () => {
    box.innerHTML = rows.map((x, i) => `<li role="option" data-i="${i}" aria-selected="${i === on}">${x.pic ? `<img src="${esc(x.pic)}" alt="">` : `<span class="rv-mi">${esc(x.name[0]?.toUpperCase() ?? "?")}</span>`}<b>${esc(x.name)}</b><small>${esc(x.who)} · ${esc(x.email)}</small></li>`).join("") || `<li class="rv-mnone">No one by that name</li>`
    box.hidden = false
  }
  const look = async () => {
    const all = await people()
    // read where the @ is after the names arrive: the box may have moved on while they loaded
    const c = text.selectionStart, before = text.value.slice(0, c)
    const m = /(^|\s)@([\w.\-]*)$/.exec(before)
    if (!m || document.activeElement !== text) return close()
    at = c - m[2].length - 1
    const q = m[2].toLowerCase()
    rows = all.filter((x) => !q || x.name.toLowerCase().includes(q) || x.email.toLowerCase().startsWith(q)).slice(0, 6)
    on = 0
    draw()
  }
  const pick = (x) => {
    if (!x || at < 0) return close()
    const c = text.selectionStart
    const tag = `@${x.name.split(" ")[0]}`
    text.value = `${text.value.slice(0, at)}${tag} ${text.value.slice(c)}`
    const end = at + tag.length + 1
    text.setSelectionRange(end, end)
    if (!S.mentions.some((y) => y.email === x.email)) S.mentions.push({ ...x, tag })
    close()
    text.dispatchEvent(new Event("input"))
    text.focus()
  }
  text.addEventListener("input", look)
  text.addEventListener("click", look)
  text.addEventListener("blur", () => setTimeout(close, 150))
  box.addEventListener("mousedown", (e) => { const li = e.target.closest("[data-i]"); if (li) { e.preventDefault(); pick(rows[Number(li.dataset.i)]) } })
  const tagAt = S.el.querySelector("#rv-tag-at")
  if (tagAt) tagAt.onmousedown = (e) => e.preventDefault() // the box keeps the focus
  if (tagAt) tagAt.onclick = () => {
    const c = text.selectionStart ?? text.value.length
    const pre = text.value.slice(0, c)
    const add = `${pre && !/\s$/.test(pre) ? " " : ""}@`
    text.value = `${pre}${add}${text.value.slice(c)}`
    text.setSelectionRange(c + add.length, c + add.length)
    text.focus()
    look()
  }
  // the list's keys, before the box's own (Enter adds the comment otherwise)
  S.mentionKeys = (e) => {
    if (box.hidden) return false
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); on = (on + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % Math.max(rows.length, 1); draw(); return true }
    if ((e.key === "Enter" || e.key === "Tab") && rows.length) { e.preventDefault(); pick(rows[on]); return true }
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); return true }
    return false
  }
}
const grow = (t) => { t.style.height = "auto"; t.style.height = `${Math.min(t.scrollHeight, 160)}px` }

/** what the comment being written carries: its moment (or the whole video), its pin, what was drawn */
function drawDraft() {
  const q = (s) => S.el.querySelector(s)
  const at = q("#rv-at"), box = q("#rv-draft"), text = q("#rv-text")
  if (!at) return
  // a comment on a passage of the document: its quote, until it's added or cleared
  if (S.quote) {
    at.hidden = true
    box.hidden = false
    box.innerHTML = `<span class="rv-qd">“${esc(shortQuote(S.quote))}”</span><button class="rv-dx" aria-label="Comment on the whole thing instead" title="Clear">${glyph("x", 12)}</button>`
    text.placeholder = "What should change here?"
    placeCompose(null)
    return drawDiscard()
  }
  // a pin dropped on the stage's own view (a picture, a scene, a page: the feed's handoff.tsx): written here
  if (S.stagePin) {
    at.hidden = true
    box.hidden = false
    box.innerHTML = `${glyph("pin", 12)}<span>${S.stagePin.space ? "Pinned in the scene" : "Pinned on the picture"}${S.stagePin.marks?.length ? ` · ${S.stagePin.marks.length} mark${S.stagePin.marks.length === 1 ? "" : "s"}` : ""}</span><button class="rv-dx" aria-label="Clear the pin" title="Clear">${glyph("x", 12)}</button>`
    text.placeholder = "Say what to change here"
    placeCompose(null)
    return drawDiscard()
  }
  const vid = !!S.files?.length
  at.hidden = !vid
  at.classList.toggle("whole", !!S.whole)
  at.querySelector("span").textContent = S.whole ? "Whole video" : fmt(S.player?.time ?? 0)
  const d = S.mk?.draft ?? { marks: [], pin: null }
  const parts = [d.pin && "Pinned on the picture", d.marks.length && `${d.marks.length} mark${d.marks.length === 1 ? "" : "s"}`].filter(Boolean)
  box.hidden = S.whole || !parts.length
  box.innerHTML = parts.length ? `${glyph(d.marks.length ? "pen" : "pin", 12)}<span>${parts.join(" · ")}</span><button class="rv-dx" aria-label="Clear the marks" title="Clear">${glyph("x", 12)}</button>` : ""
  text.placeholder = !vid ? "What should change?" : S.whole ? "Comment on the whole video" : d.marks.length || d.pin ? "Say what to change here" : "Comment on this frame"
  placeCompose(!S.whole && (d.pin || d.marks.at(-1)?.p.at(-1)))
  drawDiscard()
}
/** the comment box's X (11-28, Shane: "comment bubbles have an X to close in case I want to discard a comment after
 *  starting one"): there while anything has been started, its pin, marks, quote or words */
function drawDiscard() {
  const x = S.el.querySelector("#rv-cx"), box = S.el.querySelector("#rv-compose"), text = S.el.querySelector("#rv-text")
  if (!x || !box) return
  x.hidden = !(box.classList.contains("float") || S.quote || S.stagePin || text?.value.trim() || S.mk?.draft?.pin || S.mk?.draft?.marks?.length)
}
function discardDraft() {
  const text = S.el.querySelector("#rv-text")
  S.quote = null
  dropStagePin()
  S.mk?.clearDraft()
  S.whole = false
  if (text) { text.value = ""; grow(text); text.blur() }
  const add = S.el.querySelector("#rv-add")
  if (add) add.disabled = true
  drawDraft()
}

/** the one box to write in: beside the pin (or the last mark) while a comment is being made on the picture, as the
 *  desktop app's review has it; back at the thread's foot otherwise */
function placeCompose(pt) {
  const box = S.el.querySelector("#rv-compose"), foot = S.el.querySelector(".rv-foot")
  const frame = S.player?.frame, layer = frame?.querySelector(".mk")
  if (!box || !foot) return
  if (!pt || !layer) {
    if (box.parentElement !== foot) { foot.prepend(box); box.classList.remove("float") }
    return
  }
  let host = frame.querySelector(".rv-float")
  if (!host) { host = document.createElement("div"); host.className = "rv-float"; frame.append(host) }
  const had = document.activeElement
  if (box.parentElement !== host) { host.append(box); box.classList.add("float"); if (had && box.contains(had)) had.focus({ preventScroll: true }) }
  const f = frame.getBoundingClientRect(), l = layer.getBoundingClientRect()
  const x = l.left - f.left + pt[0] * l.width, y = l.top - f.top + pt[1] * l.height
  const w = host.offsetWidth, h = host.offsetHeight
  let left = x + 38
  if (left + w > f.width - 10) left = x - 12 - w
  host.style.left = `${Math.max(10, left)}px`
  host.style.top = `${Math.min(Math.max(10, y - 30), f.height - h - 10)}px`
}

/* ---------- comments on a document (11-25, Shane: "can a plan when i need to approve it be a document ... so then i
   can leave comments on the document or plan"): select a passage, Comment, and the comment carries its quote. The
   agent reads "On “...”: ..." (notes.js compose); each quote is marked in the page while its comment stands. ---------- */
const shortQuote = (s) => (s.length > 240 ? `${s.slice(0, 238).trimEnd()}…` : s)
function wireDocComments() {
  if (S.docWired === S.el) return
  S.docWired = S.el
  S.el.addEventListener("mouseup", () => requestAnimationFrame(pickQuote))
  S.el.addEventListener("keyup", (e) => { if (e.shiftKey) pickQuote() })
  S.el.addEventListener("click", (e) => {
    const m = e.target.closest("mark.rv-q")
    if (m) select(m.dataset.id, true)
  })
}
function quoteChip() {
  let chip = document.querySelector(".rv-qchip")
  if (!chip) {
    chip = document.createElement("button")
    chip.className = "rv-qchip"
    chip.type = "button"
    chip.innerHTML = `${glyph("pen", 13)}<span>Comment</span>`
    chip.addEventListener("mousedown", (e) => e.preventDefault())
    document.body.append(chip)
  }
  return chip
}
function pickQuote() {
  const chip = document.querySelector(".rv-qchip")
  if (!S?.store || !S.el.isConnected) return chip?.remove()
  const sel = getSelection()
  const doc = sel && !sel.isCollapsed ? sel.anchorNode?.parentElement?.closest(".rv-doc") : null
  const text = doc && doc.contains(sel.focusNode) ? sel.toString().replace(/\s+/g, " ").trim() : ""
  if (!text) return chip?.remove()
  const r = sel.getRangeAt(0).getBoundingClientRect()
  const c = quoteChip()
  c.style.left = `${Math.max(8, r.left + r.width / 2)}px`
  c.style.top = `${Math.max(8, r.top - 40)}px`
  c.onclick = () => {
    S.quote = text.slice(0, 400)
    c.remove()
    getSelection()?.removeAllRanges()
    drawDraft()
    const t = S.el.querySelector("#rv-text")
    t?.focus()
  }
}
/** each standing comment's quote marked in the document, the selected one stronger */
function markQuotes() {
  const docs = [...S.el.querySelectorAll(".rv-doc")]
  if (!docs.length) return
  for (const d of docs) {
    d.querySelectorAll("mark.rv-q").forEach((m) => m.replaceWith(...m.childNodes))
    d.normalize()
  }
  for (const n of S.store?.notes ?? []) if (n.quote) docs.some((d) => wrapQuote(d, n))
}
function wrapQuote(root, n) {
  // the passage as one text run (most are); else its first words, so it's still found
  const tries = [n.quote, n.quote.split(" ").slice(0, 6).join(" ")]
  for (const q of tries) {
    if (!q || q.length < 3) continue
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    for (let node; (node = w.nextNode()); ) {
      const i = node.data.replace(/\s+/g, " ").indexOf(q)
      if (i < 0 || node.data.length !== node.data.replace(/\s+/g, " ").length) continue
      const r = document.createRange()
      r.setStart(node, i)
      r.setEnd(node, i + q.length)
      const m = document.createElement("mark")
      m.className = `rv-q${n.kind === "note" ? " note" : ""}${n.id === S.sel ? " on" : ""}`
      m.dataset.id = n.id
      r.surroundContents(m)
      return true
    }
  }
  return false
}

/** C: the Comment tool, the video paused, and the box to write in */
function startNote() {
  setTool("comment")
  S.player?.pause()
  const t = S.el.querySelector("#rv-text")
  t?.focus()
}
async function addNote() {
  const t = S.el.querySelector("#rv-text")
  const words = t.value.trim()
  if (!words) return
  const quote = S.quote
  const timed = !quote && !!S.files?.length && !S.whole
  const d = S.mk?.draft ?? { marks: [], pin: null }
  const at = S.player?.time ?? 0
  const tagged = (S.mentions ?? []).filter((m) => words.includes(m.tag)).map(({ name, email }) => ({ name, email }))
  const place = !quote && S.stagePin ? placeWords(S.stagePin) : null
  const n = S.store.add(timed ? S.files[S.idx].key : null, timed ? at : null, words, { ...(timed ? { pin: d.pin, marks: d.marks } : {}), ...(quote ? { quote } : {}), ...(place ? { place } : {}), kind: S.kind ?? "edit", ...(tagged.length ? { mentions: tagged } : {}) })
  S.quote = null
  dropStagePin()
  // the frame and its drawing, for the agent to see: taken now, while the picture is on that frame
  if (timed && (d.marks.length || d.pin) && !S.demo && S.mk) {
    const s = S
    const job = S.mk.snapshot(d.marks, d.pin).then(async (blob) => {
      if (!blob) return
      const form = new FormData()
      form.append("file", blob, `comment-${fmt(at).replace(/[:.]/g, "-")}.jpg`)
      form.append("purpose", "review")
      const f = await api("/v1/files", { method: "POST", body: form })
      if (f?.url) s.store.set(n.id, { img: f.url })
    }).catch(() => {})
    S.uploads.add(job)
    job.finally(() => s.uploads.delete(job))
  }
  S.mk?.clearDraft()
  S.whole = false
  t.value = ""
  grow(t)
  S.el.querySelector("#rv-add").disabled = true
  setTool("comment")
  S.sel = null
  drawDraft()
  drawNotes(n.id)
}
/** a comment by its id, open or resolved */
const noteById = (id) => S.store?.notes.find((x) => x.id === id) ?? S.store?.resolved?.find((x) => x.id === id)
function removeNote(id) {
  if (noteById(id)?.mine === false) return
  const li = S.el.querySelector(`.rv-c[data-id="${id}"]`)
  const gone = () => { S.store.remove(id); if (S.sel === id) S.sel = null; drawNotes() }
  if (!li || reduce.matches) return gone()
  li.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateX(12px)" }], { duration: 160, easing: "ease-in" }).onfinish = gone
}
/** nothing picked: no comment marked in the list, the picture or the page */
function unselect() {
  S.sel = null
  S.el.querySelectorAll(".rv-c.on, mark.rv-q.on").forEach((x) => x.classList.remove("on"))
  showMarks()
  drawMarks()
}
/** a comment's words changed in place (11-28, Shane: "make sure you can edit comments in review"): Enter keeps them,
 *  Escape puts them back, leaving the box keeps them */
function editBox(li) {
  const n = noteById(li.dataset.id), p = li.querySelector(".rv-c-b > p")
  if (!n || n.mine === false && !n.guest || n.pending || n.resolved || !p || li.querySelector(".rv-ebox")) return
  const ta = document.createElement("textarea")
  ta.className = "rv-ebox"
  ta.rows = 1
  ta.value = n.text
  ta.setAttribute("aria-label", "The comment's words")
  p.replaceWith(ta)
  grow(ta)
  ta.focus()
  ta.setSelectionRange(ta.value.length, ta.value.length)
  let done = false
  const finish = (keep) => {
    if (done) return
    done = true
    const words = ta.value.trim()
    if (keep && words && words !== n.text) { S.store.edit(n.id, words); n.text = words }
    drawNotes()
  }
  ta.oninput = () => grow(ta)
  ta.onkeydown = (e) => {
    e.stopPropagation()
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); finish(true) }
    if (e.key === "Escape") { e.preventDefault(); finish(false) }
  }
  ta.onblur = () => finish(true)
}
/** a comment picked (from its pin or the list): marked in both */
function select(id, scroll = false) {
  S.sel = id
  S.el.querySelectorAll(".rv-c").forEach((li) => li.classList.toggle("on", li.dataset.id === id))
  S.el.querySelectorAll("mark.rv-q").forEach((m) => m.classList.toggle("on", m.dataset.id === id))
  if (scroll) S.el.querySelector(`.rv-c[data-id="${id}"]`)?.scrollIntoView({ block: "nearest", behavior: reduce.matches ? "auto" : "smooth" })
  showMarks()
  drawMarks(id)
}
function goTo(n) {
  if (!n) return
  if (n.quote) S.el.querySelector(`mark.rv-q[data-id="${n.id}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" })
  if (n.file == null) return select(n.id)
  const i = S.files.findIndex((f) => f.key === n.file)
  if (i < 0) return
  // a comment clicked while the grid shows: its file opens in the review, at its moment
  if (S.view === "grid") { setView("one", i); S.player.video.addEventListener("loadedmetadata", () => S.player.seek(n.t), { once: true }); S.player.pause(); return select(n.id) }
  if (i !== S.idx) { pick(i); S.player.video.addEventListener("loadedmetadata", () => S.player.seek(n.t), { once: true }) } else S.player.seek(n.t)
  S.player.pause()
  select(n.id)
}
/** the comments as markup.js shows them, numbered as the list is */
function shown() {
  if (!S.store || !S.files?.length) return []
  const key = S.files[S.idx].key
  return ordered(S.store.notes, S.files).map((n, i) => ({ ...n, n: i + 1 })).filter((n) => n.file === key)
}
function showMarks() {
  if (!S?.mk || !S.player) return
  S.mk.show(shown(), S.player.time ?? 0, !S.player.video.paused, S.sel)
}
function drawMarks(on) {
  if (!S?.player) return
  const f = S.files[S.idx]
  S.player.marks(S.store ? S.store.notes.filter((n) => n.file === f.key).map((n) => ({ id: n.id, t: n.t, text: n.text, on: n.id === (on ?? S.sel) })) : [])
}
function drawNotes(fresh) {
  if (!S.store) return drawMarks()
  const list = S.el.querySelector("#rv-list")
  if (!list) return drawMarks()
  const notes = ordered(S.store.notes, S.files || [])
  const many = (S.files?.length ?? 0) > 1
  const threads = !!S.store.threads
  const item = (n, k, done = false) => {
    const i = n.file == null ? -1 : S.files.findIndex((f) => f.key === n.file)
    const when = n.quote ? `<i class="rv-cq">“${esc(shortQuote(n.quote))}”</i>` : n.where ? esc(n.where) : n.place ? "Pinned" : n.file == null ? (S.docs?.length ? "Whole thing" : "Whole video") : `${many ? `File ${i + 1} · ` : ""}${fmt(n.t)}`
    const mine = n.mine !== false
    const who = mine ? "You" : `${esc(n.name || "Someone")}${n.owner ? ` <small class="rv-team">Team</small>` : ""}`
    const tag = n.kind === "note" ? "Note" : "Edit"
    const kindTag = mine || n.guest
      ? `<button class="rv-ktag ${n.kind === "note" ? "note" : "edit"}" data-flip title="${n.kind === "note" ? "A note: nothing has to change. Click to make it an edit" : "An edit: it has to be done before it's approved. Click to make it a note"}">${tag}</button>`
      : `<span class="rv-ktag ${n.kind === "note" ? "note" : "edit"}" title="${n.kind === "note" ? "A note: nothing has to change" : "An edit: it has to be done before it's approved"}">${tag}</span>`
    const replies = threads && n.replies?.length ? `<ul class="rv-reps">${n.replies.map((r) => `<li><b>${esc(r.name)}</b>${r.owner ? ` <small class="rv-team">Team</small>` : ""}<p>${esc(r.text)}</p></li>`).join("")}</ul>` : ""
    const acts = threads && !n.pending ? `<div class="rv-c-acts"><button type="button" class="linkish quiet" data-reply>Reply</button><button type="button" class="linkish quiet" data-resolve>${done ? "Reopen" : "Resolve"}</button>${done && n.resolved_by ? `<small>Resolved by ${esc(n.resolved_by)}</small>` : ""}</div>` : ""
    return `<li class="rv-c${n.id === fresh ? " fresh" : ""}${n.id === S.sel ? " on" : ""}${i >= 0 && i !== S.idx ? " other" : ""}${done ? " resolved" : ""}${n.pending ? " pending" : ""}" data-id="${n.id}" tabindex="0">
      <span class="rv-c-n${n.file == null ? " whole" : ""}">${done ? glyph("check", 12) : n.file == null ? glyph("video", 12) : k + 1}</span>
      <div class="rv-c-b"><div class="rv-c-top"><b>${who}</b><span>${when}</span>${kindTag}${n.marks?.length ? `<span class="rv-c-m" title="With a drawing on the frame">${glyph("pen", 12)}</span>` : ""}</div><p>${esc(n.text)}</p>${replies}${acts}</div>
      ${(mine || n.guest) && !done ? `${n.pending ? "" : `<button class="rv-ed" aria-label="Change the words" title="Change the words">${glyph("pen", 13)}</button>`}<button class="rv-x" aria-label="Delete this comment" title="Delete">${glyph("x", 14)}</button>` : ""}</li>`
  }
  const gone = threads ? ordered(S.store.resolved ?? [], S.files || []) : []
  list.innerHTML = (notes.map((n, k) => item(n, k)).join("") + (gone.length ? `<li class="rv-gone"><details><summary>${gone.length} resolved</summary><ol class="rv-cmts">${gone.map((n, k) => item(n, k, true)).join("")}</ol></details></li>` : "")) || `<li class="rv-none">${S.ctx.workspaceReview && S.files?.length ? "Select a moment to leave a comment." : S.ctx.guest && S.files?.length ? (S.view === "grid" ? "Open a cut to leave feedback." : "Comments are visible to everyone with the link.") : S.p.private_review ? "Leave feedback on a specific moment or add edits for the whole test." : atAll() && !(S.model?.head.ads) && stopBrief(S.p) ? `Open the brief to read it and answer its questions.` : atAll() ? `Open an ad to comment on it: a frame, a region, a moment. Edits for all go with every ad. With nothing to change, approve them all.` : S.files?.length ? `Click the picture to comment there, or mark it up with the tools under it. Mark each comment an edit (it has to be done) or a note (just saying). ${S.ctx.guest ? "Everyone with this link sees them. " : ""}Edits go back to ${esc(S.ctx.agent?.name ?? "the agent")}; with only notes, you can approve.` : S.docs?.length ? "Comment on any part of it, or write below." : "Say what should change, or approve it."}</li>`
  S.el.querySelectorAll(".rv-thumb").forEach((b) => {
    const c = notes.filter((n) => n.file === S.files[Number(b.dataset.i)].key).length
    const badge = b.querySelector("b")
    badge.hidden = !c
    badge.textContent = c
  })
  if (fresh) S.el.querySelector(`.rv-c[data-id="${fresh}"]`)?.scrollIntoView({ block: "nearest" })
  if (S.replyTo) { const li = S.el.querySelector(`.rv-c[data-id="${S.replyTo.id}"]`); if (li) replyBox(li, S.replyTo.text) }
  markQuotes()
  drawMarks()
  showMarks()
  drawHint()
}
/** an answer to a comment, written under it (Enter sends, Escape drops it) */
function replyBox(li, text = "") {
  if (li.querySelector(".rv-rbox")) return li.querySelector(".rv-rbox textarea").focus()
  const box = document.createElement("div")
  box.className = "rv-rbox"
  box.innerHTML = `<textarea rows="1" placeholder="Answer…" aria-label="Your answer"></textarea><button type="button" class="rv-add" aria-label="Send the answer">${glyph("send", 14)}</button>`
  li.querySelector(".rv-c-b").append(box)
  const ta = box.querySelector("textarea")
  ta.value = text
  S.replyTo = { id: li.dataset.id, text }
  const go = async () => {
    const words = ta.value.trim()
    if (!words) return
    ta.disabled = true
    try { await S.store.reply(li.dataset.id, words); S.replyTo = null } catch { ta.disabled = false }
  }
  ta.oninput = () => { grow(ta); if (S.replyTo) S.replyTo.text = ta.value }
  ta.onkeydown = (e) => {
    e.stopPropagation()
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); go() }
    if (e.key === "Escape") { e.preventDefault(); S.replyTo = null; box.remove() }
  }
  box.querySelector("button").onclick = go
  ta.focus()
}
/** the comments came again (a client's link polls them): drawn again where they are */
export function notesChanged() {
  if (!S?.store || !S.el?.isConnected) return
  drawNotes()
}

/** the decisions say what they'll do */
function drawHint() {
  const btns = S.el.querySelector("#rv-btns"), hint = S.el.querySelector("#rv-dhint")
  if (!btns || btns.classList.contains("sent")) return
  if (btns.closest(".rv-chatfoot")) return drawChatFoot()
  const all = ordered(S.store.notes, S.files || [])
  const edits = all.filter((n) => n.kind !== "note").length + (S.store.general.trim() ? 1 : 0)
  const notes = all.filter((n) => n.kind === "note").length
  const name = esc(S.ctx.agent?.name ?? "the agent")
  const batch=feedbackCount(S.ctx,edits,notes)
  if(batch) {
    btns.innerHTML=`<button type="button" class="rv-edits ready" id="rv-edits">${glyph("send",16)}<span>Send feedback (${batch})</span></button>`
    hint.hidden=false
    hint.textContent=done(S.p)?"Reopens the project with all your comments.":"Sends all your comments together for revision."
    return wireDecision(btns)
  }
  if (done(S.p)) {
    // delivered: nothing to approve; Send shows once a comment is written, and opens it again with them
    const n = edits + notes
    btns.innerHTML = n ? `<button class="rv-edits ready" id="rv-edits" title="It opens again with your comments: ${name} makes the changes and stops for you again">${glyph("send", 16)}<span>Send ${n} comment${n === 1 ? "" : "s"}</span></button>` : ""
    hint.hidden = true
    return wireDecision(btns)
  }
  if ((!edits || briefQuestion(S.p)) && exportAction(btns, hint)) return
  btns.innerHTML = edits
    ? `<button class="rv-edits ready" id="rv-edits" title="Your edits${notes ? " and notes" : ""} go back to ${name}, who makes the changes and stops here again">${glyph("send", 16)}<span>Send ${edits} edit${edits === 1 ? "" : "s"}${notes ? ` and ${notes} note${notes === 1 ? "" : "s"}` : ""}</span></button>`
    : S.pub
      ? `<button class="rv-approve" id="rv-approve" ${S.pub.ready() ? "" : "aria-disabled=\"true\""} title="${esc(S.pub.why() || "It's posted, and the project is Done")}">${glyph("send", 16)}<span>${esc(S.pub.label())}</span></button>`
      : `<button class="rv-approve" id="rv-approve" title="It goes on to the next step${notes ? "; your notes go with it" : ""}">${glyph("check", 17)}<span>${notes ? `Approve with ${notes} note${notes === 1 ? "" : "s"}` : "Approve"}</span></button>`
  if (S.p.private_review) { hint.hidden = true; return wireDecision(btns) }
  hint.hidden = !edits && !notes
  const act = S.pub ? "Publish" : "Approve"
  // the plan's questions still open (stages.ts openQuestions): approving takes the agent's defaults, so it says so
  const asked = !edits && !notes ? openAsked(S.p.waiting?.document) : 0
  if (asked) {
    hint.hidden = false
    hint.textContent = `${asked === 1 ? "1 question in the plan is" : `${asked} questions in the plan are`} still open. Approving uses the suggested answer for ${asked === 1 ? "it" : "each"}; comment on any you want decided.`
    return wireDecision(btns)
  }
  hint.textContent = edits ? (S.store.threads ? `${act} comes back once nothing's left to change: mark your edits as notes, or resolve the ones that are done.` : `${act} comes back once nothing's left to change. Mark an edit as a note to ${act.toLowerCase()} with it.`) : notes ? "Notes go with the approval: nothing has to change for them." : ""
  wireDecision(btns)
}
function wireDecision(btns) {
  btns.querySelector("#rv-edits")?.addEventListener("click", () => decide(false))
  btns.querySelector("#rv-approve")?.addEventListener("click", () => decide(true))
}
/** how many lines of a plan are marked to be confirmed (the same marks as stages.ts openQuestions) */
const openAsked = (doc) => String(doc || "").split("\n").filter((l) => /\[\s*(to confirm|tbc|tbd|confirm|question|open question)\s*\]|\b(to confirm|open question)\s*:/i.test(l)).length

/* ---------- the two decisions ---------- */

async function decide(approve) {
  if (S.busy || briefQuestion(S.p) || (approve && ["private","missing"].includes(exportDecision(S.p)))) return
  if (S.ctx.workspaceReview && S.el.querySelector("#rv-text")?.value.trim()) {
    await addNote()
    toast("Comment added. Check your feedback before sending.")
    return
  }
  const want = approve ? S.ask?.missing() ?? [] : []
  if (want.length) {
    S.ask.flag(want[0])
    toast(`Answer ${want.map((x) => x.label).join(", ")} to approve`)
    return
  }
  if (approve && S.pub && !S.pub.ready()) return void toast(S.pub.why())
  const briefSaid = briefAnswers()
  if (!approve && !ordered(S.store.notes, S.files || []).some((n) => n.kind !== "note" || done(S.p) || feedbackCount(S.ctx,0,1)) && !S.store.general.trim() && !Object.keys(briefSaid).length) {
    const c = S.el.querySelector("#rv-compose")
    c.classList.remove("shake"); void c.offsetWidth; c.classList.add("shake")
    toast("Add a comment first: click the picture, or write one below")
    S.el.querySelector("#rv-text")?.focus()
    return
  }
  S.busy = true
  S.player?.pause()
  S.el.classList.add("deciding")
  // the drawings' snapshots still on their way go with the comments
  if (S.uploads.size) await Promise.race([Promise.all([...S.uploads]), new Promise((r) => setTimeout(r, 8000))])
  let note = S.store.threads ? S.store.general.trim() : compose(S.store.notes, S.files || [], S.store.general)
  // the chat's version of a document, when it's the one in view: kept as a file, and the agent told to go on from it
  if (approve && S.chat && !S.demo) {
    const chosen = chatDocs().filter((d) => chatVersion(d) !== undefined)
    try {
      const lines = await Promise.all(chosen.map(async (d) => {
        const form = new FormData()
        form.append("file", new Blob([chatVersion(d)], { type: d.kind === "playable" ? "text/html" : "text/markdown" }), d.name)
        form.append("purpose", "review")
        const f = await api("/v1/files", { method: "POST", body: form })
        if (!f?.url) throw new Error(`${d.name} wasn't kept`)
        return `Use this version of ${d.name}, the file you showed at ${S.p.waiting?.step || "this check"}: ${f.url}. The team changed it in a chat before approving: download it, put it in place of your copy, and go on from it.`
      }))
      note = [note, ...lines].filter(Boolean).join("\n\n")
    } catch (e) {
      S.busy = false
      S.el.classList.remove("deciding")
      return void toast(`Couldn't send the chat's version: ${e.message}`)
    }
  }
  const p = S.p, demo = S.demo
  const show = approve ? approveMoment(p) : sendMoment()
  const pub = approve ? S.pub : null, posting = pub?.edits()
  const ok = demo ? true : done(p) ? await reopenWith(p, note) : await S.ctx.act.decide(approve, note, { ...(S.ask?.answers() ?? {}), ...briefSaid }, posting)
  await show
  // (the same project, by its id: the board hands this page the project again as it moves, updateReview, and a
  // decision answered at once, a post published, had moved it before the moment ended; the page then never closed)
  if (!S || S.p.id !== p.id) return
  if (!ok) { S.busy = false; S.el.classList.remove("deciding"); S.el.querySelector(".rv-moment")?.remove(); return }
  if (!demo && !S.ctx.guest && !p.mode) tellTagged(p, S.store.notes)
  const n = ordered(S.store.notes, S.files || []).length + (S.store.general.trim() ? 1 : 0)
  if (!demo) { S.store.clear(); S.ask?.clear(); clearBriefAnswers() }
  toast(demo ? "Demo: nothing was sent" : approve ? (pub ? (posting.at ? `Scheduled: ${clean(p.title)}` : `Published: ${clean(p.title)}`) : `Approved: ${clean(p.title)}`) : S.ctx.workspaceReview ? "Feedback sent" : `Sent back to ${S.ctx.agent?.name ?? "the agent"} with ${n} note${n === 1 ? "" : "s"}`)
  // a client's link stays open: it shows what happens next (guest.js reads the link again)
  if (S.ctx.guest) { S.busy = false; S.el.classList.remove("deciding"); S.el.querySelector(".rv-moment")?.remove(); return S.ctx.onDecided?.(approve) }
  closeReview({ decided: !demo })
}

/** a delivered project opened again with the comments as its edits (POST reopen, then them as the reopened stop's
 *  edits, as the canvas sends them) */
async function reopenWith(p, note) {
  try {
    await api(`/v1/projects/${p.id}/reopen`, { method: "POST", body: "{}" })
    await api(`/v1/projects/${p.id}/decide`, { method: "POST", body: JSON.stringify({ approve: false, note }) })
    return true
  } catch (e) { toast(`Couldn't send them: ${e.message}`); return false }
}

/** each person @-tagged gets the comments they're in, by mail, with the review's link (POST /v1/projects/:id/mentions) */
function tellTagged(p, notes) {
  const by = new Map()
  for (const n of notes) for (const m of n.mentions ?? []) {
    const e = by.get(m.email) ?? { ...m, said: [] }
    e.said.push(n.text.trim())
    by.set(m.email, e)
  }
  for (const m of by.values()) api(`/v1/projects/${p.id}/mentions`, { method: "POST", body: JSON.stringify({ to: [{ name: m.name, email: m.email }], text: m.said.join("\n\n") }) }).catch(() => {})
}
/** approve: the page settles and a check draws itself, once */
function approveMoment(p) {
  const next = p.steps?.[p.passed + 1]
  const m = document.createElement("div")
  m.className = "rv-moment ok"
  m.innerHTML = `<div class="rv-check"><svg viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="24"/><path d="M15 27l7 7 15-16"/></svg></div><b>Approved</b><span>${esc(next ? `Next: ${next}` : "It goes on to delivery")}</span>`
  S.el.append(m)
  return new Promise((r) => setTimeout(r, reduce.matches ? 500 : 1150))
}
/** send edits: the notes gather into the button, which says where they went */
function sendMoment() {
  const btn = S.el.querySelector("#rv-edits"), br = btn.getBoundingClientRect()
  const lis = [...S.el.querySelectorAll(".rv-c")]
  if (!reduce.matches) lis.forEach((li, i) => {
    const r = li.getBoundingClientRect()
    li.animate([{ transform: "none", opacity: 1 }, { transform: `translate(${br.left + br.width / 2 - r.left - r.width / 2}px, ${br.top - r.top}px) scale(.3)`, opacity: 0 }], { duration: 420, delay: i * 45, easing: "cubic-bezier(.5,0,.75,0)", fill: "forwards" })
  })
  const receipt=S.ctx.workspaceReview?"Feedback sent":"Sent to "+esc(S.ctx.agent?.name ?? "the agent")
  setTimeout(() => { btn.classList.add("sent"); btn.innerHTML = `${glyph("check", 16)}<span>${receipt}</span>` }, reduce.matches ? 0 : 380 + lis.length * 45)
  return new Promise((r) => setTimeout(r, reduce.matches ? 500 : 900 + lis.length * 45))
}

/* ---------- opening and closing ---------- */

function cardRect(host, card) {
  if (!card?.isConnected) return null
  const h = host.getBoundingClientRect(), c = card.getBoundingClientRect()
  if (!c.width || c.bottom < h.top || c.top > h.bottom) return null
  return `inset(${c.top - h.top}px ${h.right - c.right}px ${h.bottom - c.bottom}px ${c.left - h.left}px round 10px)`
}


export function openReview(ctx) {
  if (S && S.p.id === ctx.p.id && S.demo === ctx.demo && S.el.isConnected && (S.ctx.host ?? null) === (ctx.host ?? null) && !ctx.open) return updateReview(ctx.p, ctx.live)
  if (S) teardown()
  // over the app, or docked in an element of its own (12-03: a chat's panel beside it, ctx.host): there it's drawn as on
  // a narrow window, and has the keys only while what's focused is in it
  const host = ctx.host ?? document.querySelector(".app")
  if (ctx.host) dockStyles()
  const key = reviewKey(ctx.p,ctx.demo)
  S = { p: ctx.p, ctx, demo: ctx.demo, files: null, places: [], idx: 0, store: editable(ctx.p, ctx) ? storeFor(ctx, key) : null, player: null, mk: null, sel: null, whole: false, uploads: new Set(), busy: false, el: null }
  host.insertAdjacentHTML("beforeend", frame())
  S.el = host.lastElementChild
  S.el.classList.toggle("rv-docked", !!ctx.host)
  S.el.classList.toggle("rv-compact", !!ctx.host && !ctx.workspaceReview)
  S.el.classList.toggle("rv-nocmts", !commentsShown())
  // comments on the picture shown or hidden, wherever its toggle is (the markup toolbar, the canvas's large view)
  S.el.addEventListener("click", (e) => { if (e.target.closest(".rv-cmtvis")) toggleComments() })
  wire()
  addEventListener("keydown", onKey, true)
  S.el.focus({ preventScroll: true })
  // the card opens into the page: its outline grows to fill the app, and the page's parts arrive just behind it
  const from = ctx.host ? null : cardRect(host, ctx.from)
  if (reduce.matches || ctx.host) S.el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 140 })
  else {
    if (from) S.el.animate([{ clipPath: from, opacity: 0.7 }, { clipPath: "inset(0px 0px 0px 0px round 0px)", opacity: 1 }], { duration: 380, easing: EASE })
    else S.el.animate([{ opacity: 0, transform: "scale(.985)" }, { opacity: 1, transform: "none" }], { duration: 240, easing: EASE })
    ;[".rv-top", ".rv-stage", ".rv-side"].forEach((s, i) => S.el.querySelector(s).animate([{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], { duration: 320, delay: 90 + i * 50, easing: EASE, fill: "backwards" }))
  }
  loadFiles(S)
  if (LINK.canAsk() && !ctx.demo && !ctx.guest) { const s = S; s.linkTimer = setInterval(() => (S === s ? pullLink(s) : clearInterval(s.linkTimer)), LINK.MINUTE) }
}

/* ---------- the canvas (canvas.js): every picture the project has, at any status, to mark with notes and tags ---------- */

/** its pictures in three rows: what it delivered, what its stops showed on the way (previews), what came with its brief */
/** a link's file name, when it has one: a link that says only its file's id (/f/ag/file-9f3c…) has none, so a card reads
 *  "Cut N" rather than an id (Shane 11-28: "why is this so ugly and confusing", every card captioned file-e86a9e…) */
const tailName = (u) => {
  const t = decodeURIComponent(fileKey(u).split("/").pop() || "")
  return /^file-[0-9a-f]{8,}$/i.test(t) ? "" : t
}
/** what the model is made from: the same again is the same model, with nothing asked (the level a project opens at is
 *  worked out before it's drawn, then the canvas asks for it again) */
const modelKey = (s) => [s.p.id, s.p.status, s.p.reports?.length ?? 0, s.p.waiting?.call_id ?? "", s.items ? s.items.length : "-", s.deliverables?.length ?? 0, s.ctx.report ?? ""].join("|")
async function canvasModel() {
  const p = S.p, s = S, key = modelKey(S)
  if (S.model && S.modelKey === key) return S.model
  // opened before the review's own load came back: its files are read here
  const items = S.items ?? (S.demo ? [] : await ST.load(`/v1/library?project=${p.id}`, { maxAge: 15000 }).then((j) => j.data || []).catch(() => []))
  const byFile = new Map(items.filter((i) => i.file).map((i) => [i.file, i]))
  // every stop that showed something is a round; its files named as the agent made them (the stop's names, the library's,
  // or the file's own headers)
  const rounds = []
  // the stop it's waiting at is the newest round, whether or not its report is written yet
  const reps = [...(p.reports || [])]
  const w = p.status === "needs_you" ? p.waiting : null
  if (w?.links?.length && (reps.at(-1)?.links || []).join() !== w.links.join()) reps.push({ step: w.step, links: w.links, board: null })
  for (const [report, r] of reps.entries()) {
    const links = r.links || []
    const kinds = await Promise.all(links.map(kindOf))
    rounds.push({ report, step: r.step, board: r.board ?? null, files: links.map((u, j) => ({ src: u, kind: kinds[j] === "other" && /\.html?$/i.test(r.names?.[j] || byFile.get(fileId(u))?.name || nameNow(u) || tailName(u) || "") ? "playable" : kinds[j], name: r.names?.[j] || byFile.get(fileId(u))?.name || nameNow(u) || tailName(u) })) })
  }
  const ours = S.deliverables?.length ? S.deliverables : done(p) ? deliverablesFor(p, items) : []
  const delivered = ours.map((d) => ({ src: d.src, name: d.name, kind: d.kind }))
  // opened on one round (an Inbox round card: #/projects/<id>?report=N) shows that round first
  if (S !== s) return deliveryOf({ rounds, delivered })
  const m = deliveryOf({ rounds, delivered, ...(S.ctx.report != null ? { pick: { report: S.ctx.report } } : {}) })
  if (S) {
    S.model = m
    S.modelKey = key
    // the player says an ad's name as all its ads do: its concept, then its own
    S.adNames = new Map(m.concepts.flatMap((c) => c.ads.flatMap((a) => a.files.map((f) => [fileKey(f.src), [c.title, a.title].filter(Boolean).join(" › ")]))))
    S.adParts = new Map(m.concepts.flatMap((c) => c.ads.flatMap((a) => a.files.map((f) => [fileKey(f.src), { concept: c.title, tags: String(a.title).split(" · ").filter(Boolean) }]))))
  }
  return m
}

/* ---------- Exports: what it delivered, apart from the work on the way ---------- */

/** its delivered files, every kind (a cut, stills, a deck, a zip): the review's own once loaded, else its library's */
async function exportsOf() {
  if (S.demo) return S.deliverables ?? []
  const s = S
  const items = S.deliverables?.length ? null : S.items ?? (await ST.load(`/v1/library?project=${S.p.id}`, { maxAge: 15000 }).then((j) => j.data || []).catch(() => []))
  const ds = S.deliverables?.length ? S.deliverables : deliverablesFor(S.p, items)
  // each named as it was made (brackenvole_a1_fakeface_v1_9x16.mp4), never "File 1" (11-30, Shane: "why are exports not
  // using a naming convention?"): a link says only its file's id, so the project's names are read first (one read),
  // then the headers of any file still unnamed
  const unnamed = (d) => !d.name || /^File \d+$/.test(d.name)
  if (ds.some(unnamed)) {
    await learnNames(s, ds.map((d) => d.src))
    await Promise.all(ds.filter(unnamed).map((d) => kindOf(d.src)))
    for (const d of ds) if (unnamed(d)) d.name = IDNAME.get(fileId(d.src)) || nameNow(d.src) || d.name
  }
  return ds
}
function exportsHtml(ds) {
  if (!ds.length) return `<div class="rv-exnone">${glyph("download", 22)}<b>Nothing exported yet</b><span>${done(S.p) ? "It finished without a file to hand over." : "What it delivers lands here, ready to download, apart from the work on the way."}</span></div>`
  const thumb = (d) => (d.kind === "video" ? `<video src="${esc(d.src)}#t=1" muted preload="metadata" playsinline></video>` : d.kind === "image" ? `<img src="${esc(d.src)}" alt="" loading="lazy">` : `<span class="rv-exic">${glyph("box", 22)}</span>`)
  return `<header><b>Exports</b><span>${ds.length} file${ds.length === 1 ? "" : "s"} delivered${done(S.p) ? "" : " so far"}</span></header>
    <div class="rv-exgrid">${ds.map((d) => `<figure class="rv-ex">${thumb(d)}<figcaption><b title="${esc(d.name)}">${esc(d.name)}</b><span>${esc([d.kind === "other" ? "" : d.kind, sizeOf(d.bytes)].filter(Boolean).join(" · "))}</span></figcaption><a class="rv-exdl" href="${esc(d.src)}" download="${esc(d.name)}" title="Download ${esc(d.name)}" aria-label="Download ${esc(d.name)}">${glyph("download", 15)}</a></figure>`).join("")}</div>`
}

/** the canvas's notes to the agent, by where the project is: a note while it works, edits at its stop, and a delivered
 *  one reopened with them (POST reopen, then the notes as the reopened stop's edits) */
async function canvasSend(text, notes = []) {
  const p = S.p
  if (S.demo) { toast("Demo: nothing was sent"); return false }
  try {
    if (p.status === "working") await api(`/v1/projects/${p.id}/note`, { method: "POST", body: JSON.stringify({ text }) })
    // at a stop, what's marked on the canvas joins the review's comments, so everything goes with its one Send (the oux
    // audit F-06: a canvas note sent the decision at once, past comments still waiting in the player)
    else if ((p.status === "needs_you" || done(p)) && S.store) {
      // each mark its own comment, said where it is, as the player's are
      if (notes.length) for (const n of notes) S.store.add(null, null, `${n.text}${n.tags?.length ? ` [${n.tags.map((t) => `#${t}`).join(" ")}]` : ""}`, { place: noteWhere(n), where: String(n.name || "").replace(/\.[a-z0-9]{2,4}$/i, "") })
      else S.store.add(null, null, text, { place: "Marked on all ads" })
      drawNotes()
      drawHint()
      toast(done(p) ? "Added to your comments: Send opens it again with them" : "Added to your comments: they go with Send edits")
    } else if (p.status === "needs_you") return !!(await S.ctx.act.decide(false, text))
    else if (done(p)) {
      await api(`/v1/projects/${p.id}/reopen`, { method: "POST", body: "{}" })
      await api(`/v1/projects/${p.id}/decide`, { method: "POST", body: JSON.stringify({ approve: false, note: text }) })
    } else { toast("It isn't running: start it again, then send them"); return false }
    return true
  } catch (e) { toast(`Couldn't send them: ${e.message}`); return false }
}
const stillsOnly = (s) => s.p.status === "needs_you" && s.files?.length === 0 && !ownView() && s.docs?.length > 0 && s.docs.every((d) => d.kind === "image")
/** Open once per round. A direct file link and a still without a brief start on the file itself. */
async function openLevel() {
  if (!S || S.files === null || S.autoCanvas || S.offCanvas || !canBrowseCanvas(S)) return
  if (S.ctx.open) { S.autoCanvas = true; return void toggleCanvas({ open: S.ctx.open }) }
  if (stillsOnly(S)) {
    S.autoCanvas = true
    const first = groupsOf(S.docs.map((d) => ({ name: decodeURIComponent(fileKey(d.url).split("/").pop() || "") })))[0]
    return void toggleCanvas(stopBrief(S.p) ? {} : { open: S.docs[first?.latest.items[0] ?? 0].url })
  }
  if (atWork() || (S.ctx.guest && !videoSet(S)?.canvas)) return void (S.autoCanvas = true)
  const s = S
  const m = await canvasModel()
  if (S !== s || S.autoCanvas || S.offCanvas) return
  S.autoCanvas = true
  if (m.head.ads >= 1 || stopBrief(s.p)) toggleCanvas()
}
const toggleCanvas = (opt) => toggleLayer("canvas", opt)
/** all its ads are on show (the canvas), not one: the side's comment box gives way to opening an ad */
const atAll = () => !!S?.offCanvas && S.layer === "canvas"
/** the review's level, for its styles (review.css [data-level]) and the side's words */
/** one ad open of a project with several (Esc's own rule): back goes up to all of them, the project's canvas */
const backToSet = () => S.fromCards ? setView("grid") : toggleCanvas()
const inOneOfMany = () => !!S && S.view !== "grid" && !S.deliverables?.length && canBrowseCanvas(S) && !S.offCanvas && !(atWork() && !S.adOpen) && ((S.model?.head.ads ?? 0) >= 1 || (S.groups?.length ?? 0) > 1 || !!stopBrief(S.p))
/** the ad open, in a few words for the trail: its concept and tags (deliver.js), and its version */
function adCrumb() {
  try {
    const f = S.files[S.idx]
    const g = groupAt(S.idx)
    const parts = g ? S.adParts?.get(fileKey(S.files[g.versions[g.versions.length - 1].items[0]]?.src ?? "")) : null
    const words = parts ? [parts.concept, ...parts.tags].filter(Boolean) : [g?.name ?? f?.name]
    return `${words.join(" · ")}${g?.cur?.v ? ` · v${g.cur.v}` : ""}`
  } catch {
    return S.files?.[S.idx]?.name ?? ""
  }
}
function syncBack() {
  if (!S?.el) return
  const one = !S.ctx.workspaceReview && inOneOfMany()
  const ad = S.el.querySelector("#rv-crumb-ad"), name = S.el.querySelector("#rv-crumb-adname"), proj = S.el.querySelector("#rv-crumb-p"), back = S.el.querySelector("#rv-back")
  if (ad) ad.hidden = !one
  if (name && one) name.textContent = S.showBrief && stopBrief(S.p) ? "Brief" : adCrumb()
  if (proj) {
    proj.inert = !one
    proj.classList.toggle("up", one)
    if (one) { proj.removeAttribute("aria-current"); proj.title = "All of this project's ads" } else { proj.setAttribute("aria-current", "page"); proj.removeAttribute("title") }
  }
  if (back) back.title = S.ctx.workspaceReview ? "Back" : one ? "Back to all its ads (Esc)" : `Back to ${S.ctx.back || "Projects"} (Esc)`
}
function syncLevel() {
  syncBack()
  const root = S?.el && (S.el.matches(".rv") ? S.el : S.el.querySelector(".rv"))
  if (!root) return
  if (atAll() || S.view === "grid") root.setAttribute("data-level", "all")
  else root.removeAttribute("data-level")
  if (S.store) drawNotes()
}
/** a layer over the stage: the canvas, or Exports. The same one again closes it; the other takes its place */
async function toggleLayer(kind, opt) {
  const was = S.layer
  if (S.offCanvas) {
    S.offCanvas(); S.offCanvas = null; S.layer = null; syncViews()
    // Exports switched off goes back to the canvas, as closing an ad does (11-30, Shane: "always go to the canvas"),
    // not to whichever ad or brief sat under it
    if (was === kind && kind === "exports" && inOneOfMany()) kind = "canvas"
    else if (was === kind || !kind) return
  }
  S.layer = kind
  // the stage's video stops under a layer (Shane 11-28: a canvas cut played while "a bunch of videos underneath" did)
  S.player?.pause?.()
  // a layer of its own in the stage's cell of the grid, over the stage (the side stays), so a redraw of the stage
  // (fresh data, a new state) leaves it be
  const main = S.el.querySelector(".rv-main")
  const host = document.createElement("div")
  host.className = "rv-canvas"
  main.append(host)
  const s = S
  s.offCanvas = () => host.remove()
  // the same switcher as the viewer's, at the same place, the Canvas pressed
  host.innerHTML = `<div class="rv-cvbar">${viewSwitch()}</div>`
  syncViews()
  if (kind === "exports") {
    const box = document.createElement("div")
    box.className = "rv-exports"
    host.append(box)
    box.innerHTML = exportsHtml(await exportsOf())
    return
  }
  let model = await canvasModel()
  if (S !== s || !host.isConnected) return
  // the round picked from the canvas's menu is the one it comes back at (11-30: opening the brief or an ad from Round 3
  // and stepping back showed Round 4 again)
  if (s.round != null && model.src) model = deliveryOf({ ...model.src, pick: s.round })
  // an ad the review has in its player opens there (its comments in the side, one Send), else large on the canvas
  const openAd = (f) => {
    // a playable opens alone on the stage, large, its video ad beside it, ‹ › to the others (12-04)
    const g = f.kind === "playable" ? gamesAt().findIndex((d) => fileKey(d.url) === fileKey(f.src)) : -1
    if (g >= 0 && gamesAt().length > 1) { s.gameAt = g; toggleCanvas(); restage(); return true }
    const i = s.files?.findIndex((x) => fileKey(x.src) === fileKey(f.src)) ?? -1
    if (i < 0) return false
    s.adOpen = true
    s.fromCards = false
    toggleCanvas()
    if (s.files.length > 1) setView("one", i)
    pick(i)
    return true
  }
  s.showBrief = false
  const openBrief = () => {
    toggleCanvas()
    if (!S) return
    S.showBrief = true
    const st = S.el.querySelector("#rv-stage")
    if (st) { st.innerHTML = stage(); st.classList.remove("grid"); wireStage() }
    syncBack()
  }
  const off = openCanvas(host, { p: s.p, model, send: canvasSend, collect: done(s.p) && !!s.store, open: opt?.open, openAd, brief: stopBrief(s.p), openBrief, onRound: (k) => { s.round = k } })
  s.offCanvas = () => { off(); host.remove(); queueMicrotask(syncLevel) }
  syncLevel()
}

/** what a file link is, by its name: a /f/ link says nothing in its address, so its headers are read (HEAD, once) */
const KINDS = new Map() // by the link without its signature, which each load signs again
/** what kindOf found, if it has */
export const kindNow = (u) => KINDS.get(u.split("?")[0])
/** a file link's own name, once kindOf has read its headers */
const NAMES = new Map()
export const nameNow = (u) => NAMES.get(u.split("?")[0]) ?? ""
const byName = (n) => (/\.(mp4|mov|webm|m4v)$/i.test(n) ? "video" : /\.(png|jpe?g|webp|gif)$/i.test(n) ? "image" : /\.html?$/i.test(n) ? "playable" : /\.(md|txt|markdown)$/i.test(n) ? "text" : /\.(wav|mp3|m4a|aac|flac|ogg)$/i.test(n) ? "audio" : "other")
// What a file is never changes (its id is its content's), so what was found is kept in this browser: a project opened
// again, or after a reload, asks nothing. Before (11-30) every file of a project was asked for its headers each visit,
// 24 to 35 requests before the page could choose what to draw.
// (-2, 12-02: an .html page is a playable now, where it was "other" before)
const KEPT = "rv-kinds-2"
try { for (const [k, kind, name] of JSON.parse(localStorage.getItem(KEPT) || "[]")) { KINDS.set(k, kind); if (name) NAMES.set(k, name) } } catch {}
let keeping = 0
const keepKinds = () => { clearTimeout(keeping); keeping = setTimeout(() => { try { localStorage.setItem(KEPT, JSON.stringify([...KINDS].slice(-1500).map(([k, kind]) => [k, kind, NAMES.get(k) ?? ""]))) } catch {} }, 400) }
/** a file's name by its id, as the library has it (the same file under another link: a stop's, a report's) */
const IDNAME = new Map()
/** what the project's own data says of its files (the library's items, a report's names): nothing to ask for those */
function learn(items, p) {
  const note = (u, name) => { const k = String(u).split("?")[0]; if (!name || KINDS.has(k)) return; NAMES.set(k, name); KINDS.set(k, byName(name)) }
  for (const i of items ?? []) { if (!i.name) continue; if (i.file) IDNAME.set(i.file, i.name); if (/\/f\//.test(i.src ?? "")) note(i.src, i.name) }
  for (const r of p?.reports ?? []) (r.links ?? []).forEach((u, j) => note(u, r.names?.[j]))
  keepKinds()
}
export async function kindOf(u) {
  if (kindNow(u)) return kindNow(u)
  let k = byName(u.split("?")[0])
  if (k === "other" && /\/f\//.test(u)) {
    const known = IDNAME.get(fileId(u))
    const h = known ? null : await fetchUrl(u, { method: "HEAD" }).then((r) => (r.ok ? r.headers : null)).catch(() => null)
    const name = known || (/filename="?([^";]+)"?/i.exec(h?.get("content-disposition") ?? "")?.[1] ?? "")
    // the name it was made with (a1_int1_v1_9x16.mp4): the link says only its id, and the library may have no item
    if (name) NAMES.set(u.split("?")[0], name)
    const type = h?.get("content-type") ?? ""
    k = name ? byName(name) : /^video\//.test(type) ? "video" : /^image\//.test(type) ? "image" : /^text\/html/.test(type) ? "playable" : /^text\//.test(type) ? "text" : /^audio\//.test(type) ? "audio" : h ? "other" : "video"
    // (a link that couldn't be asked is taken for a video this once, and asked again next time)
    if (!known && !h) return k
  }
  KINDS.set(u.split("?")[0], k)
  keepKinds()
  return k
}
/** the project's files' names in one read (GET /v1/projects/:id/names), when two or more of them aren't known yet.
 *  An API without the route (an older one) is asked once, then each file is asked for its headers as before */
let namesRoute = true
async function learnNames(s, links) {
  if (!namesRoute || s.demo || s.ctx.guest) return
  const unknown = links.filter((u) => /\/f\//.test(u) && !kindNow(u) && byName(u.split("?")[0]) === "other" && !IDNAME.has(fileId(u)))
  if (unknown.length < 2) return
  try {
    const j = await api(`/v1/projects/${encodeURIComponent(s.p.id)}/names`)
    for (const [id, name] of Object.entries(j?.names ?? {})) if (name) IDNAME.set(id, name)
  } catch (e) {
    if (e?.status === 404 || e?.status === 400) namesRoute = false
  }
}
async function loadFiles(s, fresh = false) {
  // (fresh: the project moved under the open review, so what it made is read again, never taken from the last read)
  const items = await ST.load(`/v1/library?project=${s.p.id}`, { maxAge: 15000, force: fresh }).then((j) => j.data || []).catch(() => [])
  learn(items, s.p)
  // only cuts go in the player; a stop's document (a plan.md) is read and shown in its place
  const all = filesFor(s.p, items)
  await learnNames(s, [...all.map((f) => f.src), ...(done(s.p) ? resultFiles(s.p).slice(0, 60) : []), ...(s.p.waiting?.links || [])])
  if (S !== s) return
  const kinds = await Promise.all(all.map((f) => kindOf(f.src)))
  // a delivered project's last hand-over, read for its files' names and kinds (deliverablesFor)
  if (done(s.p)) await Promise.all(resultFiles(s.p).slice(0, 60).map(kindOf))
  // a file the library hasn't named is named as it was made (its headers, read just now), not "File 2"
  for (const f of all) if (/^File \d+$/.test(f.name) && nameNow(f.src)) f.name = nameNow(f.src)
  let docs = []
  if (s.p.status === "needs_you" && !s.demo) {
    const links = s.p.waiting?.links || []
    const lk = await Promise.all(links.map(kindOf))
    // what isn't a cut is shown in its order too: a still, a sound, a page to read
    // a playable ad's page (.html) is shown too, playing, and its text kept for the chat beside it (reviewchat.js)
    const named = links.map((u, i) => ({ url: u, kind: lk[i] === "other" && /\.html?$/i.test(nameNow(u) || tailName(u) || u.split("?")[0]) ? "playable" : lk[i], name: nameNow(u) || tailName(u) || "" }))
    const taken = new Set()
    for (const d of named) {
      let n = d.name || (d.kind === "playable" ? "playable.html" : d.kind === "text" ? "plan.md" : d.kind)
      for (let k = 2; taken.has(n); k++) n = n.replace(/(\.[^.]*)?$/, (ext) => `-${k}${ext}`)
      taken.add(n)
      d.name = n
    }
    // a playable's network builds (NAME-meta.html …) are its packages, not pages of their own: one phone, its preview's
    // (12-02: the stuffed-animal stop showed four phones, and fetched each 4.5 MB page for the chat)
    const stemOf = (n) => n.replace(/(-preview)?\.html?$/i, "")
    const mains = named.filter((d) => d.kind === "playable" && !NET.test(d.name))
    const shown = named.filter((d) => { const m = d.kind === "playable" && NET.exec(d.name); return !(m && mains.some((x) => stemOf(x.name) === m[1])) })
    docs = await Promise.all(shown.filter((d) => d.kind === "text" || d.kind === "image" || d.kind === "audio" || d.kind === "playable").slice(0, 24).map(async (d) => (d.kind === "text" || (d.kind === "playable" && !s.ctx.guest) ? { ...d, text: await fetchUrl(d.url).then((r) => (r.ok ? r.text() : "")).catch(() => "") } : d)))
  }
  // on the desktop, what a session showed has its own view (a game, a scene, questions, a board): drawn in the stage
  // where this review has none for it, and a click away for the rest
  const item = s.demo ? null : await Promise.resolve(globalThis.raeaDesktop?.shown?.(s.p.id)).catch(() => null)
  if (S !== s) return
  s.item = item ?? null
  s.docs = docs
  s.files = done(s.p) ? [] : all.filter((f, i) => kinds[i] === "video")
  s.deliverables = done(s.p) ? deliverablesFor(s.p, items) : []
  if (done(s.p) && !s.deliverables.length) s.files = all.filter((f, i) => kinds[i] === "video")
  s.places = done(s.p) ? placesFor(s.p, items) : []
  s.items = items
  if (s.ctx.workspaceReview) {
    if (done(s.p)) s.files=all.filter((f,i)=>kinds[i]==="video")
    const inReports=new Set((s.p.reports||[]).flatMap(r=>r.links||[]).map(fileId).filter(Boolean))
    const prior=items.filter(i=>inReports.has(i.file)&&i.type==="video"&&i.src)
      .map(i=>({src:i.src,key:fileKey(i.src),name:i.name,bytes:i.bytes||0}))
    const copies = !DESKTOP && !s.ctx.guest ? reviewCopies(s.files, BASE) : null
    if (copies?.ambiguous) toast("Multiple files match the same cut. Check the source before reviewing.")
    s.store?.setAliases?.(copies?.aliases)
    s.files = cutHistory(copies?.files ?? s.files, prior)
    const index = requestedCut(s.files, s.ctx.open, fileKey, copies?.aliases)
    if(index>=0){
      const g=groupsOf(s.files).find(g=>versionAt(g,index))
      s.idx=g?.latest.items[0]??index;s.opened=true;s.adOpen=true
    }
  }
  if (galleryFirst(s)) { s.view = "grid"; s.fromCards = true; s.autoCanvas = true }
  // The level it opens at is known before anything is drawn (11-30: it drew the player, or the agent at work, and a
  // moment later put all its ads over it: three pages for one click). The model the canvas draws is made here, so the
  // draw below and the canvas over it land in the same frame.
  if (!s.autoCanvas && !s.offCanvas && canBrowseCanvas(s) && !stillsOnly(s)) await canvasModel().catch(() => null)
  if (S !== s) return
  redraw()
  pullLink(s)
}

/** a client's comments on the project's review link, on the desktop (linknotes.js, R4c): into a stop's comments, or
 *  listed under a delivered project's message */
async function pullLink(s) {
  if (s.demo || s.ctx.guest || !LINK.canAsk()) return
  const cs = await LINK.fetchFor(s.p)
  if (S !== s) return
  const before = (s.linkCmts || []).map((c) => c.id).join()
  s.linkCmts = cs
  if (s.store) { if (LINK.merge(s.store, s.p, cs, s.files)) drawNotes() }
  else if (done(s.p) && cs.map((c) => c.id).join() !== before) redraw()
}
/** a delivered project's client comments, to send with Reopen */
function linkBlock() {
  const cs = S.linkCmts || []
  if (!cs.length) return ""
  const name = S.ctx.agent?.name ?? "the agent"
  return `<section class="rv-linkc"><h4>From the review link <small>${cs.length}</small></h4><ol>${cs.map((c) => `<li><b>${esc(String(c.name || "A reviewer"))} <small>guest</small></b>${typeof c.t === "number" ? `<span>${fmt(c.t)}</span>` : ""}<p>${esc(String(c.body))}</p></li>`).join("")}</ol>${S.ctx.act.reopen ? `<p class="rv-quiet">Reopen it to include these edits with yours.</p>` : ""}</section>`
}

/** what's typed in the page's box moves to the box it has once it's drawn again: a note started while the agent works
 *  becomes the comment's start when its plan arrives, where it went with the old box (11-29, Shane: "before I could
 *  finish writing, then it prompted me with the brief so I lost my work"). The cursor stays where it was. */
const BOXES = "#rv-text, #wk-text"
function keepTyping() {
  const was = [...S.el.querySelectorAll(BOXES)].find((t) => t.value.trim())
  if (!was) return () => {}
  const text = was.value, focused = document.activeElement === was, at = [was.selectionStart, was.selectionEnd]
  return () => {
    const box = S?.el.querySelector(BOXES)
    if (!box || box.value.trim()) return
    box.value = text
    box.dispatchEvent(new Event("input", { bubbles: true }))
    if (focused) { box.focus({ preventScroll: true }); box.setSelectionRange(at[0], at[1]) }
  }
}

/** draw the stage and the side again (new files, a new state) and keep the notes, and what's being typed */
function redraw() {
  const typed = keepTyping()
  // the status can change under an open review (reopened, a stop reached): its styles key off it
  ;(S.el.matches(".rv") ? S.el : S.el.querySelector(".rv"))?.setAttribute("data-state", S.p.status)
  const st = S.el.querySelector("#rv-stage")
  S.offWork?.()
  S.offWork = null
  st.innerHTML = stage()
  const wh = st.querySelector("#wk-host")
  // the viewer shows each cut it works on as its stops last showed it: every stop's files, newest first, by the names
  // they were made with where they're known (the desk asks the rest for theirs)
  const cuts = [...(S.p.reports || [])].reverse().flatMap((r) => (r.links || []).map((u, j) => ({ src: u, name: nameNow(u) || r.names?.[j] || "" })))
  if (wh) S.offWork = mountWorking(wh, { p: S.p, agent: S.ctx.agent, live: S.ctx.live, demo: S.demo, stop: () => S.ctx.act.stop?.(), guest: !!S.ctx.guest, source: S.ctx.work, cuts })
  st.classList.toggle("bare", S.files !== null && !S.files.length && !S.deliverables?.length && !["working", "queued"].includes(S.p.status))
  st.classList.toggle("grid", !!(done(S.p) && S.deliverables?.length && !S.files?.length) || (S.view === "grid" && S.files?.length > 0))
  S.el.querySelector(".rv-side").innerHTML = side()
  const top = S.el.querySelector(".rv-top")
  top.outerHTML = frame().match(/<header class="rv-top">[\s\S]*?<\/header>/)[0]
  wire()
  openLevel()
  if (S.view === "grid") syncLevel()
  typed()
}

export function updateReview(p, live) {
  if (!S || S.demo || S.p.id !== p.id) return
  const before = S.p
  S.p = p
  S.ctx.live = live
  const moved = before.status !== p.status || before.passed !== p.passed || before.waiting?.call_id !== p.waiting?.call_id
  if (moved && !S.busy) {
    S.store = p.status === "needs_you" ? storeFor(S.ctx, `${p.id}:${p.waiting?.call_id ?? p.passed}`) : null
    S.files = null
    // a canvas opened for the last stop's stills goes with it; the next stop opens its own
    if (S.autoCanvas) { S.offCanvas?.(); S.offCanvas = null; S.layer = null; S.autoCanvas = false }
    S.round = S.view = S.gridTop = S.fromCards = S.findCut = null
    S.model = null
    redraw()
    loadFiles(S, true)
    return
  }
  // renamed while it's open (projects.js Rename…): the header says the new name
  if (before.title !== p.title && !S.busy) redraw()
  const l = S.el.querySelector("#rv-live")
  if (l && live) l.textContent = live
}

function teardown() {
  clearInterval(S.linkTimer)
  S.chat?.close()
  S.offItem?.()
  S.offWork?.()
  removeEventListener("keydown", onKey, true)
  S.mk?.destroy()
  S.player?.destroy()
  S.el.remove()
  S = null
}

/** fold the page back into its card (or fade, when the card has moved out of sight) */
export function closeReview({ decided = false, quiet = false } = {}) {
  if (!S || S.closing) return
  const s = S
  s.closing = true
  clearInterval(s.linkTimer)
  document.querySelector(".rv-qchip")?.remove()
  s.offWork?.()
  s.offWork = null
  removeEventListener("keydown", onKey, true)
  if (document.fullscreenElement) document.exitFullscreen?.()
  s.player?.pause()
  if (s.ctx.host) quiet = true
  const host = s.ctx.host ?? document.querySelector(".app")
  const card = document.querySelector(`.card[data-id="${CSS.escape(s.p.id)}"]`)
  const to = cardRect(host, card)
  const finish = () => {
    s.mk?.destroy()
    s.player?.destroy()
    s.el.remove()
    if (S === s) S = null
    if (card && !reduce.matches) card.animate([{ boxShadow: "0 0 0 2px rgba(20,20,22,.9)" }, { boxShadow: "0 0 0 2px rgba(20,20,22,0)" }], { duration: 700, easing: "ease-out" })
    card?.focus({ preventScroll: true })
  }
  s.ctx.onClose?.(decided)
  if (quiet) return finish()
  const a = reduce.matches
    ? s.el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120 })
    : to
      ? s.el.animate([{ clipPath: "inset(0px 0px 0px 0px round 0px)", opacity: 1 }, { clipPath: to, opacity: 0.4 }], { duration: 300, easing: "cubic-bezier(.4,0,.2,1)" })
      : s.el.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(.985)" }], { duration: 200, easing: "ease-in" })
  // (a window that isn't on screen never advances an animation, so never finished one: the page stayed up over the
  // board, at its old stop. The clock ends it too.)
  let over = false
  const end = () => { if (over) return; over = true; finish() }
  a.onfinish = end
  a.oncancel = end
  setTimeout(end, 500)
}

/* ---------- the keyboard, while it's open ---------- */

function onKey(e) {
  // the lightbox has its own keys (Esc closes it, the arrows step)
  if (!S || document.querySelector(".ui-menu, dialog[open], .rv-lb")) return
  // docked beside a chat: the chat's keys are the chat's
  if (S.ctx.host && e.target !== document.body && !S.el.contains(e.target)) return
  // typing to the chat (its box is no textarea): every key is the chat's
  if (e.target.closest?.(".rv-chat")) return
  // a comment's words being changed: its own box has Enter and Escape
  if (e.target.closest?.(".rv-ebox")) return
  if (S.cmp && !e.target.closest?.("textarea, input")) { if (S.cmp.key(e)) { e.preventDefault(); e.stopPropagation() } return }
  // the notes for every file are open: Escape closes them, and every other key is typing
  // the canvas has its own keys (an open picture's Esc and arrows): Esc on the canvas itself folds it away
  // Esc goes up a level (deliver.js): from all its ads, out of the project; G back to one ad
  if (S.offCanvas) {
    if (S.el.querySelector(".cv-focus") || e.target.closest?.("textarea, input")) return
    if (e.key === "Escape" && !S.ctx.guest) { e.preventDefault(); e.stopPropagation(); closeReview() }
    else if (e.key.toLowerCase() === "g" && !e.metaKey && !e.ctrlKey && (S.files?.length || gamesAt().length > 1)) { e.preventDefault(); toggleCanvas() }
    return
  }
  const pad = S.el.querySelector(".rv-genpad")
  if (pad) { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); pad.querySelector(".rv-gendone").click() } return }
  const typing = e.target.closest?.("textarea, input")
  if (e.key === "Escape") {
    e.preventDefault()
    e.stopPropagation()
    if (typing) return e.target.blur()
    if (S.el.querySelector("#rv-pop")?.hidden === false) return popover(false)
    if (S.gameAt != null && gamesAt().length > 1) return stepGame("all")
    if (S.mk && (S.mk.draft.marks.length || S.mk.draft.pin)) { S.mk.clearDraft(); drawDraft(); return }
    if (S.mk && S.mk.tool !== "comment") return setTool("comment")
    if (document.fullscreenElement) return
    // one ad, or the brief: up to the canvas they were opened from
    if (inOneOfMany()) return backToSet()
    if (!S.ctx.guest) return closeReview()
    return
  }
  if (!typing && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z" && S.mk) { e.preventDefault(); S.mk.undo(); return }
  if (typing || e.metaKey || e.ctrlKey || e.altKey) return
  if (S.gameAt != null && gamesAt().length > 1 && (e.key === "ArrowLeft" || e.key === "ArrowRight")) { e.preventDefault(); return stepGame(e.key === "ArrowLeft" ? "prev" : "next") }
  const P = S.player, k = e.key.length === 1 ? e.key.toLowerCase() : e.key
  const run = {
    " ": () => P?.toggle(), k: () => P?.toggle(), j: () => P?.seekBy(-2), l: () => P?.seekBy(2),
    ArrowLeft: () => (e.shiftKey ? P?.seekBy(-1) : P?.step(-1)), ArrowRight: () => (e.shiftKey ? P?.seekBy(1) : P?.step(1)),
    f: () => P?.full(), m: () => P?.mute(), c: () => S.mk && startNote(),
    Enter: () => S.mk && (S.mk.draft.marks.length || S.mk.draft.pin) && S.el.querySelector("#rv-text")?.focus(),
    p: () => S.mk && setTool("pen"), a: () => S.mk && setTool("arrow"), b: () => S.mk && setTool("box"),
    "[": () => stepAd(-1), "]": () => stepAd(1),
    g: () => canBrowseCanvas(S) && toggleCanvas(),
    h: () => toggleComments(),
    n: () => {}, "/": () => {}, // the board's own keys wait until it's back
  }[k] ?? (/^[1-9]$/.test(k) ? () => pick(Number(k) - 1) : null)
  if (!run) return
  if (e.target.closest?.("button") && (k === " " || k === "Enter")) return
  e.preventDefault()
  e.stopPropagation()
  run()
}

/* ---------- right-click inside it ---------- */

/** a right-click on the review: a note's own items, a file's, else the project's (ctx.items) */
export function reviewMenu(t) {
  if (!S || !t.closest(".rv")) return null
  const li = t.closest(".rv-c")
  if (li) {
    const n = S.store?.notes.find((x) => x.id === li.dataset.id)
    if (n) return [
      { label: "Go to this comment", icon: "arrow", onSelect: () => goTo(n) },
      { label: "Copy comment", onSelect: () => copy(`${n.t == null ? "Whole video" : fmt(n.t)}: ${n.text}`, "Comment copied") },
      ...(n.mine === false || n.pending ? [] : [{ label: "Change the words", icon: "pen", onSelect: () => editBox(li) }]),
      ...(n.mine === false ? [] : ["-", { label: "Delete comment", icon: "trash", danger: true, onSelect: () => removeNote(n.id) }]),
    ]
  }
  if (t.closest(".rv-player video, .rv-thumb") && S.files?.length) {
    const f = S.files[t.closest(".rv-thumb") ? Number(t.closest(".rv-thumb").dataset.i) : S.idx]
    return [
      { label: "Open file in a new tab", hidden: !!DESKTOP, onSelect: () => window.open(f.src, "_blank", "noopener") },
      { label: "Comment on this frame", icon: "plus", kbd: "C", hidden: !S.mk || t.closest(".rv-thumb"), onSelect: startNote },
      "-",
      { label: "Copy file link", onSelect: () => copy(f.src, "Link copied") },
    ]
  }
  return S.ctx.items()
}
