// Thumbnails and loading skeletons for raea cloud's files (11-30, Shane: "thumbnails that get picked always get
// compressed and aren't just full res", and "loading states ... till we get thumbnails or items in a feed or canvas
// each has a loading skeleton").
//
// A raea cloud file link (/f/<bot>/<file>?exp=&sig=) answers ?thumb=1 with the file's thumbnail: a WebP or JPEG at most
// 480 px across (src/harness/files.ts). The first browser to show a file has none to load, so it shows the file once,
// draws it at 480 px and hands the picture back (PUT .../thumb); every page after that loads the thumbnail, never the
// file. A video's thumbnail is a frame a second in (or halfway through a shorter one), so a grid of masters stays a grid
// of small pictures.
//   thumbOf(url)                  the link of a file's thumbnail (another link unchanged)
//   thumbImg(url, kind, attrs)    markup for a grid or a card: <img> of the thumbnail, the file shown in its place (and
//                                 its thumbnail made) when there's none yet
// Every picture or video in a card or a grid shows a skeleton (a soft shimmer) until it has something to show.

const CLOUD = /^https:\/\/api(?:-staging)?\.raea\.cloud\/f\/[A-Za-z0-9_-]+\/file-[0-9a-f]{24}\?(?=.*\bsig=)/
/** the longest side of a thumbnail made here, in pixels */
const PX = 480

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c])
/** whether a link is a raea cloud file's, which answers ?thumb=1 */
export const thumbable = (url) => CLOUD.test(url ?? "") && !/[?&]thumb=1/.test(url)
/** a file's thumbnail link (any other link as it is) */
export const thumbOf = (url) => (thumbable(url) ? `${url}&thumb=1` : url)
const putOf = (url) => { const u = new URL(url); u.pathname += "/thumb"; u.searchParams.delete("thumb"); return u.href }

/** markup for a file in a grid or on a card: its thumbnail; a video's file stays out of the page until it's needed */
export function thumbImg(url, kind = "image", attrs = "") {
  // a playable's page is never drawn as a picture: only its made thumbnail, when its link has one
  if (kind === "playable" && !thumbable(url)) return ""
  if (!thumbable(url)) return kind === "video" ? `<video src="${esc(url)}#t=1" muted preload="metadata" playsinline class="sk" ${attrs}></video>` : `<img src="${esc(url)}" alt="" loading="lazy" class="sk" ${attrs}>`
  return `<img src="${esc(thumbOf(url))}" alt="" loading="lazy" decoding="async" class="sk" data-thumb-of="${esc(url)}" data-kind="${kind}" ${attrs}>`
}

const made = new Set()
/** whether a drawn picture is one flat colour (a frame that wasn't decoded yet): its pixels' spread, sampled */
function blank(g, w, h) {
  const d = g.getImageData(0, 0, w, h).data
  let lo = 255, hi = 0
  for (let i = 0; i < d.length; i += 4 * 97) { const y = (d[i] * 3 + d[i + 1] * 6 + d[i + 2]) / 10; if (y < lo) lo = y; if (y > hi) hi = y }
  return hi - lo < 12
}
/** once a video shows the frame it's on (a seek's frame is decoded a moment after "seeked") */
const painted = (v) => new Promise((r) => (v.requestVideoFrameCallback ? v.requestVideoFrameCallback(() => r()) : requestAnimationFrame(() => requestAnimationFrame(() => r()))))

/** draws a shown picture or video frame at PX and hands it back as the file's thumbnail; the picture made, or null
 *  (quiet when it can't) */
export async function keepThumb(el, url) {
  if (made.has(url)) return null
  made.add(url)
  try {
    const w = el.videoWidth || el.naturalWidth, h = el.videoHeight || el.naturalHeight
    if (!w || !h) return null
    const k = Math.min(1, PX / Math.max(w, h))
    const c = document.createElement("canvas")
    c.width = Math.round(w * k)
    c.height = Math.round(h * k)
    const g = c.getContext("2d", { willReadFrequently: true })
    g.drawImage(el, 0, 0, c.width, c.height)
    // a frame not yet decoded draws black (WebKit, right after a seek), and a thumbnail is kept for good: never hand
    // back a blank one
    if (blank(g, c.width, c.height)) { made.delete(url); return null }
    // WebP where the browser writes it (Safari gives back PNG for it: JPEG there)
    let b = await new Promise((r) => c.toBlob(r, "image/webp", 0.74))
    if (!b || b.type !== "image/webp") b = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.8))
    if (!b) return null
    // through the transport, imported when first used: this module imports nothing at its top, so a test (raea cloud's
    // thumbs.test.ts) reads it without the page's "/x.js" roots
    import("/base.js").then(({ fetchUrl }) => fetchUrl(putOf(url), { method: "PUT", headers: { "content-type": b.type }, body: b })).catch(() => {})
    return b
  } catch {
    // a tainted canvas (the file came without CORS), an old API: the page shows the file, as before
    return null
  }
}

/** what a card says a file is, in one word: its inline badge in a grid or on the canvas (12-04, Shane: "if playable
 *  versus video or image etc it has an inline badge") */
export function kindWord(kind, name = "") {
  if (kind === "playable") return "Playable"
  if (kind === "video") return "Video"
  if (kind === "image") return "Image"
  if (kind === "audio") return "Audio"
  if (kind === "text") return "Doc"
  const ext = String(name).split("?")[0].split(".").pop()
  return ext && ext.length <= 5 && ext !== name ? ext.toUpperCase() : "File"
}
/** a card's badge: what the file is, before its name */
export const kindBadge = (kind, name) => `<i class="kind-badge kind-${esc(kind || "file")}">${esc(kindWord(kind, name))}</i>`

/** a playable's screen before it's started (12-04, Shane: "when i click in dont have it auto play for me just have a
 *  start button overlay on the phone"): its thumbnail, its name and Start. Its page (frameHtml, an <iframe>) is kept in
 *  a <template> and made only on Start, so nothing plays, loads or sounds until then. The slot fills the phone and stays
 *  where it is, so what measures the screen (the canvas's marks) measures the same box before and after */
export function startCover(frameHtml, url, name = "") {
  return `<div class="pl-slot"><template>${frameHtml}</template><div class="pl-cover">${thumbImg(url, "playable")}<b>${esc(String(name).replace(/(-preview)?\.html?$/i, ""))}</b><button type="button" class="pl-go" aria-label="Start ${esc(name)}"><svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M4 2.5v11l9.5-5.5z"/></svg>Start</button></div></div>`
}

/** a thumbnail that isn't made yet: show the file in its place, then make it */
function fallback(img) {
  const url = img.dataset.thumbOf
  delete img.dataset.thumbOf
  // a playable's is made by the API from its page (src/harness/page-thumb.ts): none means it couldn't be drawn, and
  // the card keeps the name under it. Its page is never loaded into a card
  if (img.dataset.kind === "playable") { img.remove(); return }
  if (img.dataset.kind !== "video") {
    img.crossOrigin = "anonymous"
    img.addEventListener("load", () => keepThumb(img, url), { once: true })
    img.src = url
    return
  }
  // a video: its frame, then the frame as a picture in the same place, and the video let go
  const v = document.createElement("video")
  v.muted = true
  v.playsInline = true
  v.preload = "metadata"
  v.crossOrigin = "anonymous"
  v.className = img.className
  for (const a of img.getAttributeNames()) if (!["src", "class", "loading", "decoding", "data-kind", "alt"].includes(a)) v.setAttribute(a, img.getAttribute(a))
  v.addEventListener("loadedmetadata", () => { try { v.currentTime = Math.min(1, (v.duration || 2) / 2) } catch {} }, { once: true })
  v.addEventListener("seeked", async () => {
    v.classList.add("ld")
    await painted(v)
    const b = await keepThumb(v, url)
    if (!b || !v.isConnected) return
    // the frame as a picture, and the video let go: a grid of masters holds no decoders
    const pic = document.createElement("img")
    for (const a of v.getAttributeNames()) if (!["src", "muted", "playsinline", "preload", "crossorigin"].includes(a)) pic.setAttribute(a, v.getAttribute(a))
    pic.dataset.file = url
    pic.src = URL.createObjectURL(b)
    v.replaceWith(pic)
    v.removeAttribute("src")
    v.load()
  }, { once: true })
  v.src = url
  img.replaceWith(v)
}

// Start on a playable's cover: its page in the slot's place, and the frame given focus so its keys are its own
if (typeof document !== "undefined" && !window.__startCover) {
  window.__startCover = true
  document.addEventListener("click", (e) => {
    const go = e.target.closest?.(".pl-go")
    const slot = go?.closest(".pl-slot")
    const t = slot?.querySelector(":scope > template")
    if (!t) return
    e.stopPropagation()
    slot.replaceChildren(t.content.cloneNode(true))
    slot.querySelector("iframe")?.focus()
  }, true)
}

// one listener for the whole page (load and error don't bubble: caught on the way down)
if (typeof document !== "undefined" && !window.__thumbs) {
  window.__thumbs = true
  document.addEventListener("error", (e) => { const t = e.target; if (t instanceof HTMLImageElement && t.dataset.thumbOf) fallback(t) }, true)
  const done = (e) => { const t = e.target; if (t instanceof HTMLImageElement || t instanceof HTMLVideoElement) t.classList.add("ld") }
  document.addEventListener("load", done, true)
  document.addEventListener("loadeddata", done, true)
  const css = document.createElement("style")
  css.textContent = `
@keyframes sk-shim { from { background-position: 150% 0; } to { background-position: -50% 0; } }
img.sk:not(.ld), video.sk:not(.ld), .sk-box { color: transparent; background-color: color-mix(in srgb, var(--ink, #141416) 8%, transparent); background-image: linear-gradient(100deg, transparent 30%, color-mix(in srgb, var(--ink, #141416) 7%, transparent) 50%, transparent 70%); background-size: 200% 100%; animation: sk-shim 1.3s ease-in-out infinite; }
img.sk:not(.ld) { min-height: 40px; }
img.sk { transition: opacity .2s; }
img.sk:not(.ld)[src] { opacity: 1; }
.sk-row { display: grid; gap: 10px; }
.sk-line { height: 12px; border-radius: 6px; }
.sk-card { border-radius: 12px; height: var(--sk-h, 96px); }
@media (prefers-reduced-motion: reduce) { img.sk:not(.ld), video.sk:not(.ld), .sk-box { animation: none; } }`
  document.head.append(css)
}

/** a list's skeleton while its items load: n card-shaped blocks (a feed, an inbox, a grid) */
export const skeleton = (n = 4, h = 96) => `<div class="sk-row" aria-busy="true" aria-label="Loading">${Array.from({ length: n }, () => `<div class="sk-box sk-card" style="--sk-h:${h}px"></div>`).join("")}</div>`
