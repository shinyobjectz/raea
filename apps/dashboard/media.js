// A picture's or a video's own doors, wherever one is shown (11-29, Shane: "for all apps theres no share export or
// right click export for videos when open anymore"). raea.app's own right-click on media (Show in Finder, Share…,
// Export…, Copy) went with its React views when the desktop came to draw these pages; this puts them back here, so
// raea cloud and raea.app have them alike: on a right-click over any picture or video (ui.js contextMenu adds these
// rows first), and from the open ad's button (review.js).
//   mediaAt(target, event)    the picture or video under the pointer (under an overlay too), or null
//   mediaItems(hit, at)       its rows: on raea.app, the Mac's file doors (the host's /host/media-file, through
//                             raeaDesktop.media: v3/desktop.ts); in a browser, Download, Share… and Copy link
import { DESKTOP, fetchUrl } from "/base.js"
import { toast } from "/ui.js"

/** the file a light copy stands for: a card plays the small copy (feedcard.js small), the doors give its file */
export const fullOf = (url) => String(url).replace(/([?&])(thumb|light)=1(&|$)/, (_, a, _w, b) => (b ? a : "")).replace(/[?&]$/, "")

const srcOf = (el) => el.dataset.file || el.dataset.thumbOf || el.currentSrc || el.getAttribute("src") || el.dataset.src || el.querySelector?.("source")?.getAttribute("src") || ""
const big = (el) => { const r = el.getBoundingClientRect(); return r.width >= 40 && r.height >= 40 }

/** the picture or video under the pointer: what's under an overlay (comment pins, the markup layer) counts, as long as
 *  it's at least 40 px across; from the keyboard, the one in the focused element */
export function mediaAt(t, e) {
  let el = t?.closest?.("video, img")
  if (!el && e && "clientX" in e && e.clientX) el = document.elementsFromPoint(e.clientX, e.clientY).find((x) => x.matches("video, img"))
  if (!el) el = t?.querySelector?.("video, img")
  if (!el || !big(el)) return null
  const src = srcOf(el)
  if (!src || src.startsWith("data:")) return null
  const url = fullOf(new URL(src, location.href).href)
  const file = decodeURIComponent(new URL(url).pathname.split("/").pop() || "")
  const name = el.dataset.name || el.getAttribute("title") || el.getAttribute("alt") || file || "file"
  return { url, name, file: file || name, video: el.tagName === "VIDEO" }
}

let manager = null
/** what this computer calls its file manager (Finder, File Explorer, Files), asked of the host once */
const fileManager = () => (manager ??= DESKTOP?.media?.({ how: "where" }).then((r) => r?.manager || "Finder", () => "Finder") ?? Promise.resolve("Finder"))
if (DESKTOP?.media) fileManager()
let fm = "Finder"
fileManager().then((m) => (fm = m))

const fail = (e) => toast(`Couldn't: ${e?.message ?? e}`)

/** the file fetched (files answer CORS) and handed to the browser as a download with its own name */
async function download(hit) {
  try {
    const r = await fetchUrl(hit.url)
    if (!r.ok) throw new Error(r.status)
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(await r.blob()), download: hit.file })
    document.body.append(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(a.href), 30000)
  } catch { window.open(hit.url, "_blank", "noopener") }
}

/** the browser's share sheet with the file itself where it takes files (Safari, a phone), else its link */
async function shareWeb(hit) {
  try {
    const blob = await (await fetchUrl(hit.url)).blob()
    const f = new File([blob], hit.file, { type: blob.type })
    if (navigator.canShare?.({ files: [f] })) return await navigator.share({ files: [f], title: hit.name })
    await navigator.share({ url: hit.url, title: hit.name })
  } catch (e) { if (e?.name !== "AbortError") fail(e) }
}

/** the rows for a picture or video; `at` is where the share sheet opens beside (the click) */
export function mediaItems(hit, at = { x: 0, y: 0 }) {
  if (!hit) return []
  const what = hit.video ? "video" : "picture"
  if (DESKTOP?.media && !hit.url.startsWith("blob:")) {
    const ask = (how) => DESKTOP.media({ how, url: hit.url, name: hit.name, x: at.x, y: at.y })
    return [
      { label: `Show in ${fm}`, icon: "folder", onSelect: () => void ask("reveal").catch(fail) },
      // until the shell opens the Mac's share sheet, the file is shown selected in Finder to share from (desktop.ts)
      { label: "Share…", icon: "share", onSelect: () => void ask("share").then((r) => r?.shown && toast(`Shown in ${fm}: share it from there`), fail) },
      { label: "Export…", icon: "download", onSelect: () => void ask("export").then((r) => r && !r.cancelled && toast(`Exported to ${String(r.file ?? "").split(/[\\/]/).pop()}`), fail) },
      { label: `Copy ${what}`, icon: "copy", onSelect: () => void ask("copy").then(() => toast(`Copied “${hit.name}”: paste it anywhere`), fail) },
    ]
  }
  return [
    { label: "Download", icon: "download", onSelect: () => void download(hit) },
    { label: "Share…", icon: "share", hidden: !navigator.share, onSelect: () => void shareWeb(hit) },
    { label: "Copy link", icon: "link", hidden: hit.url.startsWith("blob:"), onSelect: () => void navigator.clipboard.writeText(hit.url).then(() => toast("Copied the link"), fail) },
  ]
}
