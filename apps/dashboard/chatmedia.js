// A chat's files on screen (12-03, Shane: in the chat "none of the thumbnails/icons and stuff work or show any content
// at all"; he wants "full coverage of asset and deliverable types to view and examine in chat and even leave feedback
// on like we do from inbox or within a project").
//
// Two sources, one look:
//   - what a run's calls named in the session's folder (out/cuts/a1_v1_9x16.mp4): a tile each, its picture a small
//     JPEG the box makes (GET /v1/chats/:bot/:session/file?thumb=1, raea media still), never the file itself
//   - what a project's stop handed over (its signed links): the stop's own files, under its "Waiting on you"
// A tile of a file the project delivered opens the project's review beside the chat (onReview: comments, markup,
// approve, the canvas), the same page the Inbox opens. Anything else opens over the page: a video or sound plays from a
// file link (GET /v1/chats/:bot/:session/link, which streams and seeks), a picture is shown, a page or a PDF is shown
// in a frame, and text is read in the library's reader (onText).
//   mediaIn(parts)                  the folder's files a run's calls named, at most 8, each once
//   mediaRow(files)                 their tiles (filled in by wireMedia)
//   stopRow(links, names)           a stop's links as tiles, named
//   wireMedia(v, root, opts)        pictures into the tiles, and each tile's click
//   openFile(v, path, opts)         one file of the session's, as it opens over the page
//   projectFiles(v)                 the chat's project as read now, its file names and links (null without one)
import { esc, api, state, LOCAL, BASE, authHeader } from "/app.js"
import { icon, toast } from "/ui.js"
import { thumbImg } from "/thumbs.js"

export const VIDEO_FILE = /\.(mp4|mov|webm|m4v)$/i
const AUDIO_FILE = /\.(wav|mp3|m4a|aac|flac|ogg)$/i
const PIC_FILE = /\.(png|jpe?g|webp|gif|avif|svg)$/i
const PAGE_FILE = /\.html?$/i
/** what a run's calls name that gets a tile: pictures, video, sound and documents to look at */
export const MEDIA_FILE = /\.(png|jpe?g|webp|gif|avif|svg|mp4|mov|webm|m4v|wav|mp3|m4a|aac|flac|ogg|pdf)$/i
/** a file's kind by its name: what its tile shows and how it opens */
export const kindOfPath = (p) => (VIDEO_FILE.test(p) ? "video" : AUDIO_FILE.test(p) ? "audio" : PIC_FILE.test(p) ? "image" : /\.pdf$/i.test(p) ? "pdf" : PAGE_FILE.test(p) ? "page" : "file")
const KIND_ICON = { video: "play", audio: "waveform", image: "image", pdf: "file", page: "globe", file: "file" }
const baseName = (p) => String(p).split("?")[0].split("/").pop() || p
/** what a tile says: its name, with its folder when the name alone says little (looks/1.jpg, not 1.jpg) */
const tileName = (p) => { const parts = String(p).split("?")[0].split("/"), n = parts.pop() || p; return n.replace(/\.[^.]+$/, "").length < 6 && parts.length ? `${parts.pop().replace(/\.[^.]*$/, "")}/${n}` : n }

/** a path a call named, as one in the session's folder: relative, or absolute with its threads/<id>/ in it. None for a
 *  template ({name}.mp4), a glob (out/*.mp4), a URL, a place outside the folder (/tmp/x.mp4) or a dotfile: each of
 *  those drew a black tile that nothing could fill (12-03, the Brackenvole chat: 23 of them for 4 masters) */
export function folderPath(word) {
  let p = String(word ?? "").trim().replace(/^[(<[]+/, "").replace(/[)>\],.;:!?]+$/, "")
  if (!p || /[{}*$<>%|]/.test(p) || /^[a-z][a-z0-9+.-]*:/i.test(p)) return null
  p = p.replace(/\\/g, "/")
  const t = /\/threads\/[^/]+\/(.+)$/.exec(p)
  if (t) p = t[1]
  else if (p.startsWith("/") || p.startsWith("~")) return null
  p = p.replace(/^\.\//, "")
  if (!p || p.split("/").some((x) => x === ".." || x === "" || x.startsWith("."))) return null
  return MEDIA_FILE.test(p) ? p : null
}

/** the folder's files a run's calls named (what they read, looked at, made or posted), at most 8, each once: a bare
 *  name that a longer path in the same calls ends in is that file */
export function mediaIn(parts) {
  const out = []
  const take = (v) => {
    if (typeof v === "string") { for (const w of v.split(/[\s"'`=,]+/)) { const p = folderPath(w); if (p && !out.includes(p)) out.push(p) } }
    else if (Array.isArray(v)) v.forEach(take)
    else if (v && typeof v === "object") Object.values(v).forEach(take)
  }
  for (const p of parts) {
    if (p.type !== "mcp_call" || p.error) continue
    let a = p.arguments
    try { a = JSON.parse(a) } catch {}
    take(a)
  }
  return out.filter((f, i) => !(!f.includes("/") && out.some((g, j) => j !== i && g.endsWith(`/${f}`)))).slice(0, 8)
}

const tile = (attrs, kind, name, pic = "") => `<button type="button" class="cm-tile" data-kind="${kind}" ${attrs} title="${esc(name)}">
  <span class="cm-pic">${pic || `<span class="cm-sk sk-box"></span>`}${kind === "video" ? `<span class="cm-play">${icon("play", 12)}</span>` : ""}${kind !== "video" && kind !== "image" ? `<span class="cm-ico">${icon(KIND_ICON[kind], 20)}</span>` : ""}</span>
  <span class="cm-name">${esc(tileName(name))}</span></button>`

/** a run's files as tiles: each one's picture comes in once it's read (wireMedia) */
export const mediaRow = (files) => (files.length ? `<div class="cm-row" data-testid="chat-run-media">${files.map((f) => tile(`data-run-file="${esc(f)}"`, kindOfPath(f), f, kindOfPath(f) === "image" || kindOfPath(f) === "video" ? "" : " ")).join("")}</div>` : "")

/** a stop's links as tiles (its videos, pictures, sound, pages and documents), named as they were made; a plan's .md or
 *  a deck's .json is the stop's words, already in its card, so it gets none */
export function stopRow(links, names = new Map()) {
  const shown = links.map((u) => ({ u, name: names.get(fileIdOf(u)) ?? "" })).filter((x) => !/\.(md|json|txt)$/i.test(x.name))
  if (!shown.length) return ""
  return `<div class="cm-row cm-stop" data-testid="chat-stop-files">${shown.map(({ u, name }) => {
    const kind = name ? kindOfPath(name) : "video"
    const pic = kind === "video" || kind === "image" ? thumbImg(u, kind) : " "
    return tile(`data-stop-link="${esc(u)}"`, kind, name || "File", pic)
  }).join("")}</div>`
}
const fileIdOf = (u) => /\/(file-[0-9a-f]{24})/.exec(u)?.[1] ?? ""

/* ---------- reads, each once a session and file ---------- */

const keyOf = (v, path) => `${v.bot}~${v.id} ${path}`
const opts = () => ({ credentials: LOCAL ? "same-origin" : "include", headers: { ...(state.ws ? { "x-raea-workspace": state.ws } : {}), ...(LOCAL ? {} : { "x-requested-with": "raea-studio" }), ...(authHeader() ? { authorization: authHeader() } : {}) } })
const fileUrl = (v, path, q = {}) => `${BASE}/v1/chats/${encodeURIComponent(v.bot)}/${encodeURIComponent(v.id)}/file?${new URLSearchParams({ path, ...q })}`
/** bytes as a data URL: raea's window draws no blob: URL */
async function dataUrl(res) {
  const bytes = new Uint8Array(await res.arrayBuffer())
  let bin = ""
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000))
  return `data:${res.headers.get("content-type") || "application/octet-stream"};base64,${btoa(bin)}`
}

const thumbs = new Map() // key -> Promise<data URL | null>
/** a file's small picture (480 px, made on its box): its data URL, "gone" when the folder doesn't hold it, or null when
 *  there's no picture of it to show */
export function thumbOf(v, path) {
  const k = keyOf(v, path)
  if (!thumbs.has(k)) thumbs.set(k, (async () => {
    const res = await fetch(fileUrl(v, path, { thumb: "1" }), opts()).catch(() => null)
    if (res?.status === 404 || res?.status === 400) return "gone"
    // (an API before ?thumb=1 sends the file itself: a video's is never drawn as a picture, nor read)
    if (!res?.ok || !/^image\//.test(res.headers.get("content-type") ?? "")) { res?.body?.cancel().catch(() => {}); return null }
    return dataUrl(res)
  })())
  return thumbs.get(k)
}
const fulls = new Map() // key -> Promise<data URL | null>
/** a file of the session's whole, as a data URL: a picture or a text to read */
export function fileOf(v, path) {
  const k = keyOf(v, path)
  if (!fulls.has(k)) fulls.set(k, (async () => {
    const res = await fetch(fileUrl(v, path), opts()).catch(() => null)
    return res?.ok ? dataUrl(res) : null
  })())
  return fulls.get(k)
}
const links = new Map() // key -> Promise<{ url, type, name } | null>
/** a file of the session's as a signed file link (a week): what a player streams and seeks */
export function linkOf(v, path) {
  const k = keyOf(v, path)
  if (!links.has(k)) links.set(k, (async () => {
    const res = await fetch(`${BASE}/v1/chats/${encodeURIComponent(v.bot)}/${encodeURIComponent(v.id)}/link?${new URLSearchParams({ path })}`, opts()).catch(() => null)
    if (!res?.ok) { links.delete(k); return null }
    return res.json()
  })())
  return links.get(k)
}

const projects = new Map() // project id -> { at, p: Promise<{ p, names } | null> }
/** the chat's project as it is now (read again after 20 s), with its files' names by id: what its stops handed over */
export function projectFiles(v) {
  const id = v?.data?.project?.id
  if (!id) return Promise.resolve(null)
  const was = projects.get(id)
  if (was && Date.now() - was.at < 20_000) return was.p
  const p = Promise.all([api(`/v1/projects/${encodeURIComponent(id)}`), api(`/v1/projects/${encodeURIComponent(id)}/names`).catch(() => ({}))])
    .then(([p, n]) => (p?.id ? { p, names: new Map(Object.entries(n?.names ?? {})) } : null)).catch(() => null)
  projects.set(id, { at: Date.now(), p })
  return p
}
/** forget a project's read (after a decision, it has moved) */
export const projectMoved = (id) => projects.delete(id)
/** the links a project's stop at `step` handed over: the stop it waits at, else the newest report of that step */
export function stopLinks(pf, step) {
  if (!pf) return []
  const { p } = pf
  if (p.waiting && (!step || p.waiting.step === step)) return p.waiting.links ?? []
  // (a call names its step shorter than the project keeps it: "Client sign-off" for "Client sign-off: Approve before…")
  const r = [...(p.reports ?? [])].reverse().find((x) => x.links?.length && (x.step === step || (step && String(x.step ?? "").startsWith(step))))
  return r?.links ?? []
}
/** the project's link of a file the folder holds, by its name: the master the stop handed over */
export function linkFor(pf, path) {
  if (!pf) return null
  const want = baseName(path)
  const all = [...(pf.p.waiting?.links ?? []), ...(pf.p.reports ?? []).flatMap((r) => r.links ?? [])]
  return all.find((u) => pf.names.get(fileIdOf(u)) === want) ?? null
}

/* ---------- on the page ---------- */

/** pictures into a page's tiles, and each one's click: a project's file opens its review beside the chat
 *  (opts.onReview(link)); anything else opens over the page */
export function wireMedia(v, root, { onReview, onText } = {}) {
  const pf = v.data?.project?.id ? projectFiles(v) : Promise.resolve(null)
  root.querySelectorAll("[data-run-file]:not([data-wired])").forEach(async (b) => {
    b.dataset.wired = ""
    const path = b.dataset.runFile, kind = b.dataset.kind
    b.onclick = async () => {
      const link = onReview ? linkFor(await pf, path) : null
      if (link) return onReview(link)
      openFile(v, path, { onText })
    }
    if (kind !== "video" && kind !== "image") return
    // the project's own thumbnail when it delivered this file (made once, shared with the Inbox and the canvas)
    const link = linkFor(await pf, path)
    if (link) return void b.querySelector(".cm-pic")?.insertAdjacentHTML("afterbegin", thumbImg(link, kind))
    const url = await thumbOf(v, path)
    // not in the folder (a library's file it named, one since moved): no tile; no picture of it: a plain one
    if (url === "gone") return void b.remove()
    if (!url) return void b.classList.add("bare")
    const img = Object.assign(document.createElement("img"), { src: url, alt: "", className: "ld" })
    b.querySelector(".cm-sk")?.replaceWith(img)
  })
  root.querySelectorAll("[data-stop-link]:not([data-wired])").forEach((b) => {
    b.dataset.wired = ""
    b.onclick = () => (onReview ? onReview(b.dataset.stopLink) : window.open(b.dataset.stopLink, "_blank", "noopener"))
  })
}

/** one file of the session's over the page; Escape or a click beside it closes it */
export async function openFile(v, path, { onText } = {}) {
  const kind = kindOfPath(path)
  if (kind === "file" && onText) {
    const url = await fileOf(v, path)
    return url ? onText(path, url) : toast(`Couldn't read ${path} from this session's folder`)
  }
  const box = document.createElement("div")
  box.className = "cs-lightbox"
  box.innerHTML = `<div class="cm-wait sk-box"></div><div class="cap">${esc(path)}</div>`
  const close = () => { box.querySelectorAll("video, audio").forEach((m) => m.pause()); box.remove(); document.removeEventListener("keydown", onKey) }
  const onKey = (e) => { if (e.key === "Escape") close() }
  box.onclick = (e) => { if (e.target === box) close() }
  document.addEventListener("keydown", onKey)
  document.body.appendChild(box)
  // a picture is small enough to show from the folder; the rest plays or shows from its file link (an API without one:
  // the folder's copy, as before)
  const l = kind === "image" ? null : await linkOf(v, path)
  const url = l?.url ?? (await fileOf(v, path))
  if (!box.isConnected) return
  if (!url) { close(); return toast(`Couldn't read ${path} from this session's folder`) }
  const el = kind === "video" ? `<video src="${esc(url)}" controls autoplay playsinline></video>`
    : kind === "audio" ? `<div class="cm-sound">${icon("waveform", 28)}<b>${esc(baseName(path))}</b><audio src="${esc(url)}" controls autoplay></audio></div>`
    : kind === "pdf" || kind === "page" ? `<iframe class="cm-frame" src="${esc(url)}" ${kind === "page" ? 'sandbox="allow-scripts"' : ""} title="${esc(path)}"></iframe>`
    : `<img src="${esc(url)}" alt="${esc(path)}">`
  box.querySelector(".cm-wait").outerHTML = el
}

export const CHAT_MEDIA_CSS = `
.cm-row { display: flex; flex-wrap: wrap; gap: 8px; margin: 8px 0 2px; }
.cm-stop { margin: 12px 0 2px; }
.cm-tile { display: flex; flex-direction: column; gap: 5px; width: 96px; padding: 0; border: 0; background: none; cursor: zoom-in; color: inherit; text-align: left; font: inherit; }
.cm-pic { position: relative; width: 96px; height: 128px; border-radius: 8px; overflow: hidden; display: grid; place-items: center; background: color-mix(in srgb, var(--ink, #141416) 6%, transparent); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ink, #141416) 8%, transparent); transition: box-shadow .15s, transform .15s; }
.cm-tile:hover .cm-pic, .cm-tile:focus-visible .cm-pic { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ink, #141416) 30%, transparent), 0 4px 14px -6px rgba(0,0,0,.25); }
.cm-pic > img, .cm-pic > video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.cm-sk { position: absolute; inset: 0; }
.cm-play { position: absolute; left: 6px; bottom: 6px; width: 22px; height: 22px; border-radius: 50%; display: grid; place-items: center; background: rgba(0,0,0,.55); color: #fff; }
.cm-play svg { margin-left: 1px; }
.cm-ico { color: var(--ink-3, #8a8990); }
.cm-tile.bare .cm-sk { display: none; }
.cm-tile.bare .cm-pic { background: #141416; }
.cm-tile.bare .cm-play { left: 50%; top: 50%; bottom: auto; transform: translate(-50%, -50%); width: 30px; height: 30px; background: rgba(255,255,255,.14); }
.cm-name { font-size: 11.5px; line-height: 1.25; color: var(--ink-3, #8a8990); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cm-wait { width: min(60vw, 420px); height: min(60vh, 520px); border-radius: 8px; }
.cm-sound { display: grid; justify-items: center; gap: 12px; padding: 28px 32px; border-radius: 12px; background: var(--card, #fff); color: var(--ink, #141416); }
.cm-sound audio { width: min(70vw, 420px); }
.cm-frame { width: min(92vw, 1100px); height: calc(100% - 40px); border: 0; border-radius: 8px; background: #fff; }
`
