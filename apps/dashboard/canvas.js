// All a project's ads, on a canvas: the project view's middle level (deliver.js: the project, all its ads, one ad). The
// round being delivered, latest first, as its concepts, each a row of its ads; an ad's card is its newest version in the
// round's first size, its other sizes and versions inside it (said on the card, switched when it's open), never cards of
// their own. One round at a time: "Round 3 · 7 ads" over it is a menu of the rounds (and Delivered), newest first, and
// picking one shows that round's ads (11-30, Shane: rounds as a dropdown in the canvas's nav, not a group). No paragraphs: a concept's
// title and each ad's own name say what it is (11-28, Shane: "make it CRYSTAL CLEAR how and what is being delivered ...
// not showing a bunch of revision rounds and weird groupings and text boxes").
// Pan (drag, or the wheel) and zoom (pinch, ⌘/Ctrl and the wheel, or −, + and Fit). A card opens its ad: in the review's
// player when the review has it (openAd, its comments in the review's side), else large here to mark a region or a point
// with a note and tags, sent to the agent as the review's own notes are.
//   openCanvas(host, { p, model, send(text) -> Promise<bool>, open?, openAd?(file) -> bool }) -> close()
//     model   deliveryOf(...) (deliver.js)
//     open    a file's src to open large at once (a stop that showed only stills: review.js)
import { esc } from "/base.js"
import { glyph } from "/glyphs.js"
import { noteStore, fileKey, commentsButton } from "/notes.js"
import { createPlayer } from "/player.js"
import { toast, dropdown, logo } from "/ui.js"
import { deliveryOf } from "/deliver.js"
import { attachGuides } from "/safezones.js"
import { kindBadge, startCover, thumbImg } from "/thumbs.js"
import { composeCanvas, pct, tagsOf } from "/canvasnote.js"
import { pictureView } from "/picview.js"

const H = 240 // a card's height on the canvas, before zoom
/** a playable ad's page plays from its own host (cloud harness/play.ts): the file's signed link, sent there by /play/ */
const playSrc = (src) => String(src).replace("/f/", "/play/")
/** a playable's frame: its own host, scripts only (an opaque origin, no network: play.ts) */
const playFrame = (src, title, attrs = "") => `<iframe src="${esc(playSrc(src))}" sandbox="allow-scripts" allow="autoplay" title="${esc(title)}" ${attrs}></iframe>`

/** a picture's size as people say it: the nearest of the usual ad sizes, else its own W:H */
const RATIOS = [[9, 16], [4, 5], [1, 1], [16, 9], [4, 3], [3, 4], [2, 3]]
export const ratioOf = (w, h) => {
  const r = w / h, [a, b] = RATIOS.reduce((x, y) => (Math.abs(y[0] / y[1] - r) < Math.abs(x[0] / x[1] - r) ? y : x))
  return Math.abs(a / b - r) < 0.03 ? `${a}:${b}` : `${w}×${h}`
}
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export function openCanvas(host, { p, model, send, open, openAd, brief, openBrief, onRound, collect }) {
  // docked beside a chat (review.js ctx.host), a key is the canvas's only when it's pressed in it, or with nothing
  // focused: typing to the chat beside it never steps or plays the picture
  const elsewhere = (e) => !!host.closest(".rv-docked") && e.target !== document.body && !host.contains(e.target)
  const store = noteStore(`${p.id}:canvas`)
  // the round shown: picked from the menu over the canvas (a model from deliveryOf carries what it was made from)
  let all = model.files
  let ads = model.concepts.flatMap((c) => c.ads)
  const showRound = (key) => {
    if (!model.src) return
    model = deliveryOf({ ...model.src, pick: key })
    // the review remembers it: the canvas comes back at this round after an ad or the brief was opened from it
    onRound?.(key)
    all = model.files
    ads = model.concepts.flatMap((c) => c.ads)
    unfocus?.(); unfocus = null
    touched = false
    draw()
    fit()
  }
  const adOf = (f) => ads.find((a) => a.key === f?.ad)
  // the cards in the order they're drawn, for ← and → when one is open: each ad's cover
  const order = () => ads.map((a) => a.cover.i)
  let k = 1, x = 24, y = 24 // the view: scale and offset of the world in the canvas
  let unfocus = null // the open picture's listeners, let go when it closes or its notes are sent
  const el = document.createElement("div")
  el.className = "cv"
  el.setAttribute("role", "region")
  el.setAttribute("aria-label", "All its ads")
  const count = (f) => store.notes.filter((n) => n.file === fileKey(f.src)).length
  // each ad's cover as its thumbnail (thumbs.js: a picture 480 px across, never the master), a skeleton till it shows
  // a playable's card is its thumbnail, a picture the API draws from its page, over its name until that's made
  // (12-04, Shane: never every game playing at once, each too small to play; never its video beside it)
  const media = (f) => (f.kind === "playable"
    ? `<span class="cv-play"><span class="cv-ptile"><b>${esc(String(f.name || "Playable").replace(/(-preview)?\.html?$/i, ""))}</b></span>${thumbImg(f.src, "playable", 'draggable="false"')}</span>`
    : thumbImg(f.src, f.kind === "video" ? "video" : "image", 'draggable="false"'))
  // an ad: its cover, its name, and what's inside it (its version; its other sizes; its earlier versions)
  const adCard = (a) => {
    const f = a.cover, c = ads.reduce((n, x) => (x === a ? n + x.files.reduce((m, y) => m + count(y), 0) : n), 0)
    // only what the line over the canvas doesn't already say for every ad: a version or size of its own, more sizes, the
    // versions before this one
    const top = Math.max(0, ...ads.map((x) => x.cover.v || 0)), one = model.head.sizes.length === 1
    const more = [f.v && f.v !== top ? `v${f.v}` : "", f.size && !one ? f.size : "", a.sizes.length > 1 ? `+${plural(a.sizes.length - 1, "size")}` : "", a.versions.length > 1 ? plural(a.versions.length - 1, "earlier version") : ""].filter(Boolean)
    return `<figure class="cv-card" data-i="${f.i}" tabindex="0" title="${esc(a.title)}: open it">${media(f)}${c ? `<b class="cv-n">${glyph("comment", 11)}${c}</b>` : ""}<figcaption><b>${kindBadge(f.kind, f.name)}${esc(a.title)}</b>${more.length ? `<small class="cv-x">${esc(more.join(" · "))}</small>` : ""}</figcaption></figure>`
  }
  // the stop's brief, one card ahead of the ads, opening it (11-30, Shane: "if we have a brief and a storyboard ...
  // take always to the canvas first and just show the brief as a clickable card in the canvas")
  const briefCard = () => {
    if (!brief || !openBrief) return ""
    const open = brief.rows.filter((r) => r.group === "Questions" && r.state === "open").length
    return `<section class="cv-row"><div class="cv-cards"><figure class="cv-card cv-brief" data-brief-card tabindex="0" title="Open the brief"><div class="cv-bpage"><small>The brief</small><b>${esc(brief.title)}</b>${brief.logline ? `<p>${esc(brief.logline)}</p>` : ""}</div><figcaption><b>Brief</b>${open ? `<small class="cv-bq">${plural(open, "question")}</small>` : ""}</figcaption></figure></div></section>`
  }
  const draw = () => {
    const rows = briefCard() + model.concepts.map((c) => `<section class="cv-row">${c.title ? `<h3>${esc(c.title)}</h3>` : ""}<div class="cv-cards">${c.ads.map(adCard).join("")}</div></section>`).join("")
    const notes = store.notes.length
    el.innerHTML = `<div class="cv-world" style="transform:translate(${x}px,${y}px) scale(${k});--k:${k}">${rows || `<p class="cv-none">Nothing to see yet: what it makes lands here.</p>`}</div>
      <div class="cv-head">${headLine()}</div>
      <div class="cv-tools"><button data-z="-" title="Zoom out" aria-label="Zoom out">−</button><button data-z="fit" title="Fit everything">Fit</button><button data-z="+" title="Zoom in" aria-label="Zoom in">+</button></div>
      ${notes ? `<div class="cv-foot"><span>${plural(notes, "note")} on pictures</span><button class="cv-send" data-send title="${esc(sendTitle())}">${sendWord()}</button></div>` : ""}`
    const rb = el.querySelector("[data-rounds]")
    if (rb) dropdown(rb, () => model.head.rounds.map((r) => ({ label: r.label, icon: false, hint: r.step && r.step !== r.label ? r.step : "", checked: r.label === model.head.label, onSelect: () => showRound(r.key) })))
    el.querySelectorAll(".cv-card video").forEach((v) => v.addEventListener("loadedmetadata", () => {
      // a size its name doesn't say, read off the video, so a 16:9 among 9:16s shows
      const cap = v.closest(".cv-card")?.querySelector("figcaption")
      if (!cap || model.head.sizes.length || /\d:\d/.test(cap.textContent) || !v.videoWidth) return
      cap.insertAdjacentHTML("beforeend", `<small class="cv-x">${ratioOf(v.videoWidth, v.videoHeight)}</small>`)
    }, { once: true }))
    el.querySelectorAll(".cv-card video").forEach((v) => v.addEventListener("loadeddata", () => { try { v.currentTime = Math.min(1, (v.duration || 2) / 2) } catch {} }, { once: true }))
    // a thumbnail says the size too
    el.querySelectorAll(".cv-card img[data-thumb-of]").forEach((im) => im.addEventListener("load", () => {
      const cap = im.closest(".cv-card")?.querySelector("figcaption")
      if (!cap || model.head.sizes.length || /\d:\d/.test(cap.textContent) || !im.naturalWidth) return
      cap.insertAdjacentHTML("beforeend", `<small class="cv-x">${ratioOf(im.naturalWidth, im.naturalHeight)}</small>`)
    }, { once: true }))
  }
  // what's being delivered, in one line over the canvas: "Round 3 ▾ · 7 ads · 9:16"; the round a menu of them all
  const headLine = () => {
    const h = model.head
    if (!h.ads && !(h.rounds?.length > 1)) return ""
    const label = h.rounds?.length > 1 && model.src
      ? `<button type="button" class="cv-round" data-rounds title="Another round">${esc(h.label)}<i>${glyph("chevron", 12)}</i></button>`
      : h.label ? `<b>${esc(h.label)}</b>` : ""
    return `${label}${h.ads ? `<b>${esc(plural(h.ads, "ad"))}</b>` : ""}${h.sizes.length ? `<span>${esc(h.sizes.join(", "))}</span>` : ""}`
  }
  // at a stop, marks join the review's comments (review.js canvasSend) and go with its one Send; anywhere else they go now
  // a delivered project the review keeps comments on (review.js editable): marks join them, as at a stop, and its Send reopens it
  const atStop = p.status === "needs_you" || !!collect
  const delivered = p.status === "done" || p.status === "delivered"
  const sendWord = (n) => { const ns = n ? ` ${n} note${n === 1 ? "" : "s"}` : ""; return atStop ? `Add${n ? ` ${n}` : ""} to comments` : delivered ? `Reopen with${ns || " notes"}` : `Send${ns}` }
  const sendTitle = () => (collect ? "They join your comments; Send opens it again with them" : p.status === "done" || p.status === "delivered" ? "It's reopened, and the agent makes them" : p.status === "working" ? "A note to it while it works" : "Sent back with your edits at this stop")
  const world = () => el.querySelector(".cv-world")
  const place = () => { const w = world(); if (w) { w.style.transform = `translate(${x}px,${y}px) scale(${k})`; w.style.setProperty("--k", k) } }
  const zoomAt = (f, cx, cy) => { touched = true; const nk = Math.min(4, Math.max(0.15, k * f)); x = cx - ((cx - x) * nk) / k; y = cy - ((cy - y) * nk) / k; k = nk; place() }
  // fitted when it has a size (a layout can come a frame after it's added), and again as its box changes until the
  // person pans or zooms it themselves
  let touched = false
  const fit = (tries = 0) => {
    const w = world()
    if (!w) return
    const r = el.getBoundingClientRect()
    if ((r.height < 40 || r.width < 40) && tries < 120) return requestAnimationFrame(() => fit(tries + 1))
    // the width its concepts wrap at that shows them largest in this box (a row of three, or two rows of two ...), then
    // fitted to what's drawn, not the world's own width; below the view switcher the review lays over its top left
    // (review.css .rv-cvbar), so a first heading isn't under it
    const measure = () => {
      const ww = Math.max(320, ...[...w.children].map((c) => c.offsetLeft + c.offsetWidth))
      const wh = w.scrollHeight
      return { ww, wh, k: Math.min(1.15, Math.max(0.15, Math.min((r.width - 48) / ww, (r.height - 136) / wh))) }
    }
    let best = null
    for (const width of [560, 760, 960, 1160, 1360, 1560, 1960, 2600]) {
      w.style.width = `${width}px`
      const m = measure()
      if (!best || m.k > best.k + 0.01) best = { ...m, width }
    }
    w.style.width = `${best.width}px`
    const { ww } = best
    k = best.k
    x = Math.max(24, (r.width - ww * k) / 2)
    y = 64
    place()
  }

  // pan: a drag on the canvas (a press on a card that moves pans too; one that doesn't opens it)
  let drag = null
  el.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || e.target.closest(".cv-tools, .cv-foot, .cv-focus, .cv-head button")) return
    drag = { sx: e.clientX, sy: e.clientY, x, y, moved: false, card: e.target.closest(".cv-card") }
    el.setPointerCapture(e.pointerId)
  })
  el.addEventListener("pointermove", (e) => {
    if (!drag) return
    const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy
    if (!drag.moved && Math.hypot(dx, dy) < 4) return
    drag.moved = true
    touched = true
    el.classList.add("panning")
    x = drag.x + dx; y = drag.y + dy; place()
  })
  // a press that panned isn't a click on the card under it (the capture sends the click to the canvas itself)
  let panned = false, pressed = null
  el.addEventListener("pointerup", () => {
    panned = !!drag?.moved
    pressed = drag?.card ?? null
    drag = null
    el.classList.remove("panning")
  })
  el.addEventListener("wheel", (e) => {
    if (e.target.closest(".cv-focus")) return
    e.preventDefault()
    const r = el.getBoundingClientRect()
    if (e.ctrlKey || e.metaKey) zoomAt(Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top)
    else { touched = true; x -= e.deltaX; y -= e.deltaY; place() }
  }, { passive: false })
  el.addEventListener("click", async (e) => {
    const c = e.target.closest(".cv-focus") ? null : e.target.closest(".cv-card") ?? pressed
    const was = panned
    panned = false
    pressed = null
    if (c?.matches("[data-brief-card]")) { if (!was) openBrief?.(); return }
    if (c) { if (!was) openOne(Number(c.dataset.i)); return }
    const z = e.target.closest("[data-z]")?.dataset.z
    if (z) { const r = el.getBoundingClientRect(); if (z === "fit") touched = false; return z === "fit" ? fit() : zoomAt(z === "+" ? 1.25 : 0.8, r.width / 2, r.height / 2) }
    if (e.target.closest("[data-send]")) {
      const b = e.target.closest("[data-send]")
      b.disabled = true
      const notes = store.notes.map((n) => ({ ...n, name: all.find((it) => fileKey(it.src) === n.file)?.name ?? n.file }))
      if (await send(composeCanvas(notes, p.title), notes)) { store.clear(); if (!atStop) toast("Sent to the agent"); unfocus?.(); unfocus = null; draw() } else b.disabled = false
    }
  })
  el.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.matches("[data-brief-card]")) return void openBrief?.()
    if (e.key === "Enter" && e.target.matches(".cv-card")) openOne(Number(e.target.dataset.i))
  })

  // an ad opens in the review's player when the review has it there (its comments in the review's side), else here
  function openOne(i) {
    if (all[i] && openAd?.(all[i])) return
    focus(i)
  }
  // an ad's other versions and sizes, to switch to while it's open: "v1 v2" and "9:16 4:5 1:1"
  const switches = (it) => {
    const a = adOf(it)
    if (!a) return ""
    const at = (v, size) => a.files.find((f) => f.v === v && f.size === size) ?? a.files.find((f) => f.v === v)
    const vs = a.versions.length > 1 ? `<span class="cv-sw" role="group" aria-label="Versions">${a.versions.map((v) => `<button data-to="${at(v, it.size)?.i}" aria-pressed="${v === it.v}">v${v}</button>`).join("")}</span>` : ""
    const sizes = [...new Set(a.files.filter((f) => f.v === it.v).map((f) => f.size).filter(Boolean))]
    const ss = sizes.length > 1 ? `<span class="cv-sw" role="group" aria-label="Sizes">${sizes.map((z) => `<button data-to="${at(it.v, z)?.i}" aria-pressed="${z === it.size}">${esc(z)}</button>`).join("")}</span>` : ""
    return vs + ss
  }

  // a still (an image ad, a storyboard, a contact sheet) opens on a canvas of its own (picview.js): it pans and zooms,
  // a tool bar comments on a point or a region, and its side is Comments, as a video's is (12-01, Shane)
  function focusStill(i, it) {
    const key = fileKey(it.src)
    const box = document.createElement("div")
    box.className = "cv-focus cv-still"
    box.innerHTML = `<div class="cv-fbar"><b>${esc(adOf(it)?.title ?? (it.name || "").replace(/\.[a-z0-9]{2,4}$/i, ""))}</b>${switches(it)}<span></span>${commentsButton(glyph, "cv-guide rv-cmtvis")}<button class="cv-guide" data-f="guides" title="Frame guides and each network's safe zone" aria-label="Frame guides">${glyph("guides", 16)}</button><button data-f="x" aria-label="Back to the canvas (Esc)" title="Back to all of them (Esc)">${glyph("x", 16)}</button></div>
      <div class="cv-fbody"></div>`
    el.append(box)
    const gb = box.querySelector("[data-f=guides]")
    const pv = pictureView(box.querySelector(".cv-fbody"), {
      src: it.src,
      notes: () => store.notes.filter((n) => n.file === key),
      add: (mark, text, tags) => store.add(key, null, text, { ...mark, tags }),
      remove: (id) => store.remove(id),
      // every picture's comments go at once, from here too
      sendHtml: () => { const n = store.notes.length; return n ? `<button class="cv-send" data-send title="${esc(sendTitle())}">${sendWord(n)}</button>` : "" },
      guide: (stage, img) => attachGuides(stage, img, gb, { dropdown, icons: { frame: glyph("guides", 15), box: glyph("box", 15), logo: (n) => logo(n, 15) } }),
    })
    const shut = () => { box.remove(); unfocus?.(); unfocus = null; draw() }
    const key2 = (e) => {
      if (elsewhere(e) || pv.busy() || e.target.closest?.("input, textarea")) return
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault()
        const o = order(), here = o.indexOf(adOf(it)?.cover.i ?? i)
        shut(); return focus(o[(Math.max(0, here) + (e.key === "ArrowLeft" ? -1 : 1) + o.length) % o.length])
      }
      if (e.key === "h" && !e.metaKey && !e.ctrlKey) { e.preventDefault(); return void box.querySelector(".rv-cmtvis")?.click() }
      // a tool put down first, then Escape goes back to all of them
      if (pv.key(e)) { e.preventDefault(); e.stopPropagation(); return }
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); shut() }
    }
    box.querySelector("[data-f=x]").onclick = shut
    box.querySelector(".cv-fbar").addEventListener("click", (e) => { const to = e.target.closest("[data-to]")?.dataset.to; if (to !== undefined && to !== "undefined") { shut(); focus(Number(to)) } })
    unfocus = () => { removeEventListener("keydown", key2, true); pv.destroy() }
    addEventListener("keydown", key2, true)
  }

  // one picture, large, to mark: a drag is a region, a click a point
  function focus(i) {
    const it = all[i]
    if (!it) return
    const play = it.kind === "playable"
    if (it.kind !== "video" && !play) return focusStill(i, it)
    const key = fileKey(it.src)
    const box = document.createElement("div")
    box.className = `cv-focus${play ? " cv-playing" : ""}`
    // a playable is played, and marked when Mark is on (12-02, Shane: "a place in the canvas to play, and comment and
    // click into them"): its marks lie over the phone, out of the way of its touches while it's being played
    const pkgs = play && it.packages?.length ? `<span class="cv-pkgs" title="Each network's package">${it.packages.map((k) => `<a href="${esc(k.src)}" download="${esc(k.name || k.network)}">${esc(k.network)}</a>`).join("")}</span>` : ""
    const modes = play ? `<span class="cv-sw" role="group" aria-label="Play or mark"><button data-mode="play" aria-pressed="true" title="Play it (P)">Play</button><button data-mode="mark" aria-pressed="false" title="Mark it: click a point or drag over a region to comment there (M)">Mark</button></span><button class="cv-guide" data-f="again" title="Play it from the start" aria-label="Restart">${glyph("playFill", 14)}</button>` : ""
    box.innerHTML = `<div class="cv-fbar"><b>${esc(adOf(it)?.title ?? (it.name || "").replace(/\.[a-z0-9]{2,4}$/i, ""))}</b>${switches(it)}${modes}${play ? "" : "<small>Drag over it for a region, or click a point · ← → the next · Esc all ads</small>"}${pkgs}<span class="cv-fsend"></span>${commentsButton(glyph, "cv-guide rv-cmtvis")}${it.kind === "video" || play ? "" : `<button class="cv-guide" data-f="guides" title="Frame guides and each network's safe zone" aria-label="Frame guides">${glyph("guides", 16)}</button>`}<button data-f="x" aria-label="Back to the canvas (Esc)">${glyph("x", 16)}</button></div>
      <div class="cv-fbody"><div class="cv-pic${it.kind === "video" ? " vid" : ""}">${it.kind === "video" ? `<div class="cv-player"></div>` : play ? `<div class="cv-phone">${startCover(playFrame(it.src, it.name || "Playable"), it.src, it.name || "Playable")}<div class="cv-marks"></div></div>` : `<img src="${esc(it.src)}" alt="" draggable="false">`}${play ? "" : `<div class="cv-marks"></div>`}</div><ol class="cv-list"></ol></div>`
    el.append(box)
    if (play) {
      const setMode = (m) => { box.classList.toggle("cv-marking", m === "mark"); box.querySelectorAll("[data-mode]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mode === m))) }
      box.querySelectorAll("[data-mode]").forEach((b) => (b.onclick = () => setMode(b.dataset.mode)))
      box.querySelector("[data-f=again]").onclick = () => { const f = box.querySelector(".cv-phone iframe"); if (f) f.src = f.src }
      box.addEventListener("keydown", (e) => { if (e.target.closest?.("input, textarea")) return; if (e.key === "m") setMode("mark"); else if (e.key === "p") setMode("play") })
    }
    // a video plays in the review's own player (Shane 11-28: "opening a video from the canvas allows us to play it like
    // any other video"): its bar, scrubber, frame steps, sound and frame guides; the marks lie on its picture only
    const pl = it.kind === "video" ? createPlayer(box.querySelector(".cv-player"), {}) : null
    pl?.load(it.src)
    const pic = box.querySelector(".cv-pic"), media = pl ? pl.video : play ? pic.querySelector(".cv-phone .pl-slot") : pic.querySelector("img"), marks = box.querySelector(".cv-marks"), list = box.querySelector(".cv-list")
    if (pl) pl.frame.append(marks)
    // a still's frame guides and each network's safe zone, as the player has them (safezones.js), under the marks
    const gb = play ? null : box.querySelector(".cv-guide")
    const unguide = gb ? attachGuides(pic, media, gb, { dropdown, icons: { frame: glyph("guides", 15), box: glyph("box", 15), logo: (n) => logo(n, 15) } }) : null
    if (gb) marks.before(pic.querySelector(".pl-guides"))
    const mine = () => store.notes.filter((n) => n.file === key)
    const show = () => {
      const ns = mine()
      // its notes go from here too, so a picture opened large needn't be left to send them
      const n = store.notes.length
      box.querySelector(".cv-fsend").innerHTML = n ? `<button class="cv-send" data-send title="${esc(sendTitle())}">${sendWord(n)}</button>` : ""
      marks.innerHTML = ns.map((n, j) => n.box
        ? `<i class="cv-box" style="left:${pct(n.box.x)};top:${pct(n.box.y)};width:${pct(n.box.w)};height:${pct(n.box.h)}"><em>${j + 1}</em></i>`
        : `<i class="cv-pin" style="left:${pct(n.pin.x)};top:${pct(n.pin.y)}"><em>${j + 1}</em></i>`).join("")
      list.innerHTML = ns.length ? ns.map((n, j) => `<li><span class="cv-num">${j + 1}</span><div><p>${esc(n.text)}</p>${n.tags?.length ? `<p class="cv-tags">${n.tags.map((t) => `<span>#${esc(t)}</span>`).join("")}</p>` : ""}${n.t != null ? `<small>at ${n.t.toFixed(1)} s</small>` : ""}</div><button data-rm="${esc(n.id)}" aria-label="Delete note ${j + 1}" title="Delete">${glyph("x", 13)}</button></li>`).join("") : `<li class="cv-empty">No marks on it yet</li>`
    }
    // the picture's own box (the media is fitted inside its frame, never cropped), for fractions of it
    const rect = () => {
      const r = media.getBoundingClientRect()
      const nw = media.naturalWidth || media.videoWidth || r.width, nh = media.naturalHeight || media.videoHeight || r.height
      const s = Math.min(r.width / nw, r.height / nh)
      const w = nw * s, h = nh * s
      return { left: r.left + (r.width - w) / 2, top: r.top + (r.height - h) / 2, width: w, height: h }
    }
    const fitMarks = () => { const r = rect(), pr = marks.parentElement.getBoundingClientRect(); Object.assign(marks.style, { left: `${r.left - pr.left}px`, top: `${r.top - pr.top}px`, width: `${r.width}px`, height: `${r.height}px` }) }
    const at = (e) => { const r = rect(); return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) } }
    let start = null, ghost = null
    marks.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || box.querySelector(".cv-say")) return
      start = at(e)
      marks.setPointerCapture(e.pointerId)
      ghost = document.createElement("i")
      ghost.className = "cv-box ghost"
      marks.append(ghost)
    })
    marks.addEventListener("pointermove", (e) => {
      if (!start) return
      const p2 = at(e)
      Object.assign(ghost.style, { left: pct(Math.min(start.x, p2.x)), top: pct(Math.min(start.y, p2.y)), width: pct(Math.abs(p2.x - start.x)), height: pct(Math.abs(p2.y - start.y)) })
    })
    marks.addEventListener("pointerup", (e) => {
      if (!start) return
      const p2 = at(e), s = start
      start = null
      const w = Math.abs(p2.x - s.x), h = Math.abs(p2.y - s.y)
      const mark = w > 0.02 && h > 0.02 ? { box: { x: Math.min(s.x, p2.x), y: Math.min(s.y, p2.y), w, h } } : { pin: s }
      if (mark.pin) ghost.remove()
      say(mark, () => ghost?.remove())
    })
    function say(mark, done) {
      const t = media.tagName === "VIDEO" ? media.currentTime : null
      const form = document.createElement("form")
      form.className = "cv-say"
      form.innerHTML = `<b>${mark.box ? "This region" : "This point"}${t != null ? ` at ${t.toFixed(1)} s` : ""}</b>
        <textarea name="text" rows="3" placeholder="What's here, or what should change" required></textarea>
        <input name="tags" placeholder="Tags: #logo #hand" autocomplete="off">
        <div><button type="button" data-cancel>Cancel</button><button type="button" class="cv-send" data-add>Add</button></div>`
      box.querySelector(".cv-fbody").append(form)
      form.querySelector("textarea").focus()
      const close = () => { form.remove(); done?.() }
      form.querySelector("[data-cancel]").onclick = close
      // Add is a plain button: the review's own click handling can cancel a form's submit
      const add = () => {
        const text = form.querySelector("textarea").value.trim()
        if (!text) return
        store.add(key, t, text, { ...mark, tags: tagsOf(form.querySelector("input").value) })
        close()
        show()
      }
      form.querySelector("[data-add]").onclick = add
      form.onsubmit = (e) => { e.preventDefault(); add() }
      form.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); close() } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey || e.target.matches("input"))) { e.preventDefault(); add() } })
    }
    list.addEventListener("click", (e) => { const rm = e.target.closest("[data-rm]"); if (rm) { store.remove(rm.dataset.rm); show() } })
    const shut = () => { box.remove(); unfocus?.(); unfocus = null; draw() }
    const key2 = (e) => {
      if (elsewhere(e)) return
      // a comment's words being changed, or an answer being written, in the list: their Escape is their own
      if (box.querySelector(".cv-say") || e.target.closest?.(".rv-ebox, .rv-rbox")) return
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); shut() }
      else if (e.target.closest?.("input, textarea")) return
      else if (pl && (e.key === " " || e.key === "k") && !e.target.closest?.("button")) { e.preventDefault(); e.stopPropagation(); pl.toggle() }
      else if (e.key === "h" && !e.metaKey && !e.ctrlKey) { e.preventDefault(); box.querySelector(".rv-cmtvis")?.click() }
      else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        // the next card on the canvas (an ad's cover), whichever of its versions or sizes is open
        e.preventDefault()
        const o = order(), here = o.indexOf(adOf(it)?.cover.i ?? i)
        shut(); focus(o[(Math.max(0, here) + (e.key === "ArrowLeft" ? -1 : 1) + o.length) % o.length])
      }
    }
    box.querySelector("[data-f=x]").onclick = shut
    box.querySelector(".cv-fbar").addEventListener("click", (e) => { const to = e.target.closest("[data-to]")?.dataset.to; if (to !== undefined && to !== "undefined") { shut(); focus(Number(to)) } })
    unfocus = () => { removeEventListener("keydown", key2, true); removeEventListener("resize", fitMarks); unguide?.(); pl?.destroy() }
    addEventListener("keydown", key2, true)
    addEventListener("resize", fitMarks)
    media.addEventListener(media.tagName === "VIDEO" ? "loadedmetadata" : "load", fitMarks)
    requestAnimationFrame(fitMarks)
    show()
  }

  draw()
  host.append(el)
  if (open) { const i = all.findIndex((it) => fileKey(it.src) === fileKey(open)); if (i >= 0) focus(i) }
  // fitted once the cards have their shapes
  const imgs = [...el.querySelectorAll("img, video")]
  Promise.all(imgs.map((m) => new Promise((ok) => (m.complete || m.readyState >= 1 ? ok() : (m.addEventListener("load", ok, { once: true }), m.addEventListener("loadedmetadata", ok, { once: true }), m.addEventListener("error", ok, { once: true }), setTimeout(ok, 3000)))))).then(() => el.isConnected && fit())
  const ro = typeof ResizeObserver === "function" ? new ResizeObserver(() => { if (!touched && !el.querySelector(".cv-focus")) fit() }) : null
  ro?.observe(el)
  return () => { ro?.disconnect(); el.remove() }
}

const css = document.createElement("style")
css.textContent = `
.cv { position: absolute; inset: 0; overflow: hidden; background: var(--page); background-image: radial-gradient(color-mix(in srgb, var(--ink) 10%, transparent) 1px, transparent 1px); background-size: 22px 22px; cursor: grab; z-index: 5; touch-action: none; user-select: none; }
.cv.panning { cursor: grabbing; }
/* concepts side by side, wrapping, read left to right like a page */
.cv-world { position: absolute; left: 0; top: 0; transform-origin: 0 0; width: 1560px; display: flex; flex-wrap: wrap; align-items: flex-start; gap: 40px 56px; }
.cv-world > .cv-none { flex-basis: 100%; }
.cv-row h3 { margin: 0 0 12px; font: 600 max(16px, calc(13px / var(--k, 1)))/1.25 var(--sans, system-ui); color: var(--ink); }
.cv-cards { display: flex; flex-wrap: wrap; gap: 18px; max-width: 2600px; }
/* the brief: a page, the height of an ad's cover */
.cv-bpage { box-sizing: border-box; height: ${H}px; width: ${Math.round(H * 0.78)}px; padding: 18px 16px; border-radius: 8px; background: var(--page, #f9f7f3); display: flex; flex-direction: column; gap: 8px; overflow: hidden; pointer-events: none; }
.cv-bpage small { font: 500 11px var(--sans, system-ui); color: var(--ink-3); }
.cv-bpage b { font: 600 15px/1.3 var(--sans, system-ui); color: var(--ink); }
.cv-bpage p { margin: 0; font: 12.5px/1.5 var(--sans, system-ui); color: var(--ink-2); display: -webkit-box; -webkit-line-clamp: 9; -webkit-box-orient: vertical; overflow: hidden; }
.cv-card .cv-bq { justify-self: start; width: fit-content; margin: 2px 0 0; padding: 0 7px; border-radius: 999px; background: color-mix(in srgb, var(--accent, #f0612e) 14%, transparent); color: var(--accent-ink, #b8431a); font-weight: 500; }
.cv-card { position: relative; margin: 0; width: min-content; background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 6px 6px 0; box-shadow: 0 1px 2px rgba(0,0,0,.06); cursor: pointer; }
.cv-card:hover, .cv-card:focus-visible { outline: 2px solid color-mix(in srgb, var(--ink) 30%, transparent); outline-offset: 2px; }
.cv-play { position: relative; display: block; height: ${H}px; width: ${Math.round((H * 390) / 844)}px; border-radius: 8px; overflow: hidden; background: #000; }
.cv-ptile { position: absolute; inset: 0; display: grid; place-items: center; padding: 14px; background: linear-gradient(160deg, #23262d, #121317); }
.cv-ptile b { font: 700 15px/1.25 var(--sans, system-ui); color: #fff; text-align: center; }
.cv-play img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.cv-play iframe { position: absolute; left: 0; top: 0; width: 360px; height: 640px; border: 0; transform: scale(${H / 640}); transform-origin: 0 0; pointer-events: none; }
.kind-badge { display: inline-block; vertical-align: 1px; margin-right: 6px; padding: 1px 6px; border-radius: 5px; font: 650 10px/1.4 var(--sans, system-ui); font-style: normal; letter-spacing: .02em; text-transform: uppercase; background: color-mix(in srgb, var(--ink, #111) 8%, transparent); color: var(--ink-2, #555); } .kind-badge.kind-playable { background: color-mix(in srgb, var(--accent, #f0612e) 16%, transparent); color: var(--accent, #f0612e); } .kind-badge.kind-video { background: color-mix(in srgb, #3b6fe0 14%, transparent); color: #3b6fe0; } 
.pl-slot { position: absolute; inset: 0; } .pl-slot > iframe { width: 100%; height: 100%; border: 0; display: block; background: #000; } .pl-cover { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 18px; background: #15161a; } .pl-cover > b { position: relative; padding: 0 16px; text-align: center; font: 650 17px/1.25 var(--sans, system-ui); color: rgba(255,255,255,.75); } .pl-cover > img ~ b { display: none; } .pl-cover > img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; filter: brightness(.62); } .pl-go { position: relative; display: inline-flex; align-items: center; gap: 8px; height: 48px; padding: 0 24px 0 20px; border: 0; border-radius: 999px; background: #fff; color: #111; font: 700 16px/1 var(--sans, system-ui); cursor: pointer; box-shadow: 0 10px 30px rgba(0,0,0,.35); transition: transform .14s ease; } .pl-go:hover { transform: scale(1.05); } .pl-go svg { width: 14px; height: 14px; } 
.cv-ptag { position: absolute; left: 6px; top: 6px; display: inline-flex; align-items: center; gap: 4px; padding: 2px 7px 2px 6px; border-radius: 999px; background: rgba(0,0,0,.62); color: #fff; font: 600 10.5px/1.4 var(--sans, system-ui); backdrop-filter: blur(6px); }
.cv-phone { position: relative; height: calc(100% - 18px); max-height: calc(100% - 18px); aspect-ratio: 390 / 844; max-width: calc(100% - 18px); border-radius: 27px; overflow: hidden; background: #000; box-shadow: 0 0 0 9px #111, 0 18px 50px rgba(0,0,0,.3); }
.cv-phone iframe { width: 100%; height: 100%; border: 0; display: block; }
.cv-phone .cv-marks { position: absolute; inset: 0 !important; width: auto !important; height: auto !important; }
.cv-playing:not(.cv-marking) .cv-phone .cv-marks { pointer-events: none; }
.cv-marking .cv-phone .cv-marks { cursor: crosshair; }
.cv-fbar .cv-pkgs, .cv-playing .cv-fbar .cv-sw { flex: none; } .cv-fbar .cv-send { white-space: nowrap; }
.cv-pkgs { display: inline-flex; gap: 4px; } .cv-pkgs a { padding: 2px 8px; border: 1px solid var(--line); border-radius: 999px; font-size: 12px; color: var(--ink-2); text-decoration: none; text-transform: capitalize; } .cv-pkgs a:hover { color: var(--ink); }
.cv-card img, .cv-card video { display: block; height: ${H}px; width: auto; max-width: ${H * 3}px; border-radius: 8px; background: #000; pointer-events: none; }
/* its name, then what's inside it, each one line as wide as its picture */
.cv-card figcaption { width: 0; min-width: 100%; box-sizing: border-box; display: grid; gap: 1px; padding: 7px 2px 8px; font: max(13px, calc(11px / var(--k, 1)))/1.3 var(--sans, system-ui); }
.cv-card figcaption b { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
.cv-card figcaption .cv-x { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cv-card figcaption b { font-weight: 600; color: var(--ink); }
.cv-card figcaption .cv-x { color: var(--ink-3); font-size: .88em; }
/* what's being delivered, one line over the canvas, past the review's view switcher */
.cv-head { position: absolute; left: 300px; top: 20px; display: flex; gap: 10px; align-items: center; font: 14px var(--sans, system-ui); color: var(--ink-2); pointer-events: none; }
.cv-head b { font-weight: 600; color: var(--ink); font-size: 15px; }
.cv-head span { color: var(--ink-3); }
.cv-head b + b::before, .cv-head .cv-round + b::before { content: "·"; margin-right: 10px; color: var(--ink-3); font-weight: 500; }
.cv-round { pointer-events: auto; display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--line); background: var(--card); color: var(--ink); border-radius: 9px; padding: 5px 10px 5px 12px; font: 600 15px var(--sans, system-ui); cursor: pointer; box-shadow: 0 1px 2px color-mix(in srgb, var(--ink) 8%, transparent); }
.cv-round:hover { background: color-mix(in srgb, var(--ink) 5%, var(--card)); }
.cv-round[aria-expanded="true"] { border-color: var(--ink-3); }
.cv-round i { display: inline-grid; color: var(--ink-3); }
/* an open ad's versions and sizes */
.cv-sw { display: inline-flex; gap: 2px; padding: 2px; border-radius: 8px; background: color-mix(in srgb, var(--ink) 7%, transparent); align-self: center; }
.cv-sw button { border: 0; background: none; color: var(--ink-2); border-radius: 6px; padding: 3px 8px; font: 600 12px var(--sans, system-ui); cursor: pointer; }
.cv-sw button[aria-pressed="true"] { background: var(--card); color: var(--ink); box-shadow: 0 1px 2px rgba(0,0,0,.2); }
.cv-n { position: absolute; top: 12px; right: 12px; display: inline-flex; gap: 3px; align-items: center; padding: 2px 7px; border-radius: 99px; background: rgba(0,0,0,.65); color: #fff; font: 600 11px/1.4 var(--sans, system-ui); }
.cv-none { color: var(--ink-3); font: 14px/1.5 var(--sans, system-ui); }
.cv-tools { position: absolute; right: 14px; top: 14px; display: flex; gap: 2px; background: var(--card); border: 1px solid var(--line); border-radius: 10px; padding: 3px; cursor: default; }
.cv-tools button { min-width: 30px; height: 28px; border: 0; background: none; color: var(--ink-2); border-radius: 7px; font: 500 13px var(--sans, system-ui); }
.cv-tools button:hover { background: color-mix(in srgb, var(--ink) 8%, transparent); }
.cv-foot { position: absolute; left: 50%; bottom: 16px; transform: translateX(-50%); display: flex; gap: 12px; align-items: center; padding: 7px 8px 7px 16px; background: var(--card); border: 1px solid var(--line); border-radius: 12px; font: 13px var(--sans, system-ui); color: var(--ink-2); cursor: default; box-shadow: 0 4px 16px rgba(0,0,0,.08); }
.cv-send { height: 30px; padding: 0 12px; border: 0; border-radius: 8px; background: var(--ink); color: var(--page); font: 600 13px var(--sans, system-ui); }
.cv-send:disabled { opacity: .5; }
.cv-focus { position: absolute; inset: 0; display: flex; flex-direction: column; background: var(--page); cursor: default; z-index: 2; }
.cv-fbar { display: flex; align-items: baseline; gap: 12px; padding: 12px 16px; border-bottom: 1px solid var(--line); font: 14px var(--sans, system-ui); }
.cv-fbar small { color: var(--ink-3); } .cv-fbar span { flex: 1; text-align: right; }
.cv-fbar button { border: 0; background: none; color: var(--ink-2); }
.cv-fbar .cv-guide { width: 30px; height: 28px; border-radius: 7px; display: inline-grid; place-items: center; align-self: center; }
.cv-fbar .cv-guide:hover, .cv-fbar .cv-guide[aria-pressed="true"] { background: color-mix(in srgb, var(--ink) 8%, transparent); color: var(--ink); }
.cv-fbar .cv-send { background: var(--ink); color: var(--page); }
.cv-fbody { flex: 1; min-height: 0; display: flex; position: relative; }
.cv-pic { flex: 1; min-width: 0; position: relative; display: grid; place-items: center; padding: 16px; background: color-mix(in srgb, var(--ink) 4%, var(--page)); }
.cv-pic img { max-width: 100%; max-height: 100%; width: 100%; height: 100%; object-fit: contain; }
.cv-marks { position: absolute; cursor: crosshair; }
/* a column, so the player is held to the picture's height (in a row it grew to the video's own: 960 px in 835) */
.cv-pic.vid { padding: 0; display: flex; flex-direction: column; align-items: stretch; overflow: hidden; }
.cv-player { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.cv-box { position: absolute; border: 2px solid #ffcc00; background: rgba(255,204,0,.12); border-radius: 3px; pointer-events: none; }
.cv-box.ghost { border-style: dashed; }
.cv-pin { position: absolute; width: 0; height: 0; pointer-events: none; }
.cv-pin em, .cv-box em { position: absolute; left: -10px; top: -10px; min-width: 20px; height: 20px; border-radius: 10px; background: #ffcc00; color: #000; font: 700 11px/20px var(--sans, system-ui); text-align: center; font-style: normal; }
.cv-box em { left: -2px; top: -22px; }
.cv-list { width: 300px; flex: none; margin: 0; padding: 12px; list-style: none; overflow: auto; border-left: 1px solid var(--line); display: grid; align-content: start; gap: 10px; font: 13.5px/1.45 var(--sans, system-ui); }
.cv-list li { display: flex; gap: 8px; align-items: start; } .cv-list li > div { flex: 1; min-width: 0; } .cv-list p { margin: 0; }
.cv-list button { border: 0; background: none; color: var(--ink-3); }
.cv-num { flex: none; width: 20px; height: 20px; border-radius: 10px; background: #ffcc00; color: #000; font: 700 11px/20px var(--sans, system-ui); text-align: center; }
.cv-tags { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px !important; } .cv-tags span { padding: 1px 7px; border-radius: 99px; background: color-mix(in srgb, var(--ink) 8%, transparent); color: var(--ink-2); font-size: 12px; }
.cv-empty { color: var(--ink-3); }
.cv-say { position: absolute; right: 316px; bottom: 16px; width: 320px; display: grid; gap: 8px; padding: 12px; background: var(--card); border: 1px solid var(--line); border-radius: 12px; box-shadow: 0 8px 28px rgba(0,0,0,.16); font: 13.5px var(--sans, system-ui); }
.cv-say textarea, .cv-say input { width: 100%; box-sizing: border-box; padding: 8px 10px; border: 1px solid var(--line); border-radius: 8px; background: var(--page); color: var(--ink); font: inherit; }
.cv-say div { display: flex; justify-content: flex-end; gap: 8px; } .cv-say [data-cancel] { border: 0; background: none; color: var(--ink-2); }
`
document.head.append(css)
