// A right-click on any picture or video (Shane 11-14: "context menus on any video or image to copy, open in finder or
// share"): what's under the pointer, and the rows it gets (catalog surface "media"). Alone, ui/MediaMenu.tsx shows them;
// inside a thing's own menu (a feed card), ObjectMenu puts them first. The file is the host's to find from the URL the
// element plays (host/media-file.ts), so a proxy or a thumbnail stands for its render.
import Download from "~icons/solar/download-minimalistic-linear"
import Share from "~icons/solar/share-linear"
import { WEB } from "@/host"
import { copyText, inWindow, shareBlob, shareFiles } from "@/lib/native"
import type { Acts } from "./ObjectMenu"

export interface MediaHit {
  kind: "picture" | "video"
  /** the URL it plays from, as the element has it */
  src: string
  /** what the copy is called: its alt or title, else its file's name */
  name: string
  /** its file is the host's to find (/media, a project's asset, a recording); else only its address can be copied */
  local: boolean
}

/** Smaller than this across, a picture is an icon or a face, not media */
export const MEDIA_MIN = 40

const HOST_PATH = /^(?:\/v1\/nodes\/[^/]+)?\/(?:media\/|host\/asset\?|host\/attachment\?)/

function hitOf(el: Element): MediaHit | null {
  const tag = el.tagName
  if (tag !== "IMG" && tag !== "VIDEO") return null
  if (el.closest("[data-no-media-menu]")) return null
  const r = el.getBoundingClientRect()
  if (r.width < MEDIA_MIN || r.height < MEDIA_MIN) return null
  const m = el as HTMLImageElement & HTMLVideoElement
  // a poster standing for its film names the film (data-media-src, data-media-kind="video")
  const src = el.getAttribute("data-media-src") || m.currentSrc || m.src || el.querySelector("source")?.getAttribute("src") || ""
  if (!src || /^(blob|data):/.test(src)) return null
  const u = new URL(src, location.href)
  const local = HOST_PATH.test(u.pathname + u.search)
  // the app's own pictures (its marks, its logos) aren't anyone's media
  if (!local && u.origin === location.origin) return null
  const file = decodeURIComponent(u.searchParams.get("path") ?? u.searchParams.get("name") ?? u.pathname).split("/").pop() ?? ""
  const name = (el.getAttribute("alt") || el.getAttribute("title") || file.replace(/\.[a-z0-9]+$/i, "") || "raea").trim()
  const kind = el.getAttribute("data-media-kind") === "video" || tag === "VIDEO" ? "video" : "picture"
  return { kind, src, name, local }
}

/** The picture or video a right-click at (x, y) is on: the element clicked, or one under a player's own overlays (its
 *  pins, its scrubber) inside the same frame. Null for anything else. */
export function mediaUnder(target: EventTarget | null, x: number, y: number, doc: Document = document): MediaHit | null {
  const t = target as Element | null
  if (!t || typeof t.closest !== "function") return null
  const own = t.closest("img, video")
  if (own) return hitOf(own)
  // a picture the pointer passes through (pointer-events: none) inside the part clicked
  for (const el of t.querySelectorAll("img, video")) {
    const r = el.getBoundingClientRect()
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return hitOf(el)
  }
  for (const el of doc.elementsFromPoint?.(x, y) ?? []) {
    if (el.tagName !== "IMG" && el.tagName !== "VIDEO") continue
    // an overlay of this player, or a part holding it that took the pointer (a comparison's wipe); never a dialog
    // drawn over the page
    const frame = (el as HTMLElement).offsetParent
    return frame?.contains(t) || t.contains(el) ? hitOf(el) : null
  }
  return null
}

const post = (b: object) =>
  fetch("/host/media-file", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }).then(async (r) => {
    if (!r.ok) throw new Error((await r.text()) || "It couldn't be done")
    return r.json() as Promise<{ manager?: string; file?: string; cancelled?: boolean; copied?: boolean }>
  })

let manager: Promise<string> | undefined
let known = "Finder"
/** What this system calls its file manager (Finder, File Explorer, Files), asked once: the rows use the answer after */
export const fileManager = () => (manager ??= post({ how: "where" }).then((r) => (known = r.manager ?? "Finder"), () => "Finder"))

const ext = (src: string) => /\.[a-z0-9]+(?=$|[?#])/i.exec(new URL(src, location.href).pathname)?.[0] ?? ""

async function blobOf(hit: MediaHit) {
  const blob = await (await fetch(hit.src)).blob()
  return new File([blob], hit.name + ext(hit.src), { type: blob.type })
}

/** The rows for what's under the pointer: copy it, show it in the file manager, share it, export a copy. `at`: the
 *  click, where the share menu opens; `say`: the line at the bottom of the window (ObjectMenu's tell). */
export function mediaActs(hit: MediaHit | null, at: { x: number; y: number }, say: (text: string) => void, fm = known): Acts {
  if (!hit) return {}
  const what = hit.kind === "video" ? "video" : "image"
  const fail = (e: Error) => say(e.message || "It couldn't be done")
  if (!hit.local) return { "copy-address": { run: () => void copyText(new URL(hit.src, location.href).href).then((ok) => say(ok ? "Copied the address" : "Couldn't copy here")) } }
  const ask = (how: string) => post({ url: hit.src, how, name: hit.name })
  if (WEB) {
    const nav = navigator as Navigator & { canShare?: unknown }
    return {
      "copy-media": {
        label: `Copy ${what}`,
        run: () =>
          void blobOf(hit)
            .then(async (f) => {
              // a browser copies a PNG's pixels and nothing else: the rest, by address
              if (f.type === "image/png" && typeof ClipboardItem !== "undefined") return navigator.clipboard.write([new ClipboardItem({ [f.type]: f })]).then(() => say(`Copied “${hit.name}”`))
              return copyText(new URL(hit.src, location.href).href).then((ok) => say(ok ? "Copied the address" : "Couldn't copy here"))
            })
            .catch(fail),
      },
      share: !!nav.canShare && { icon: <Share />, run: () => void blobOf(hit).then(shareBlob).then((ok) => !ok && say("This browser can't share it")).catch(fail) },
      save: {
        icon: <Download />,
        label: "Download",
        run: () =>
          void blobOf(hit)
            .then((f) => {
              const a = document.createElement("a")
              a.href = URL.createObjectURL(f)
              a.download = f.name
              a.click()
              setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
            })
            .catch(fail),
      },
    }
  }
  return {
    "copy-media": { label: `Copy ${what}`, run: () => void ask("copy").then(() => say(`Copied “${hit.name}”: paste it anywhere`), fail) },
    reveal: { label: `Show in ${fm}`, run: () => void ask("reveal").catch(fail) },
    share: {
      icon: <Share />,
      run: () =>
        void ask("file")
          .then(async (r) => {
            if (inWindow() && (await shareFiles([r.file!], at.x, at.y))) return
            // a raea before 0.1.5 has no share menu: the file in the Finder, to share from there
            await ask("reveal")
            say(`Share it from ${fm}: this raea can't open the share menu`)
          })
          .catch(fail),
    },
    save: { icon: <Download />, run: () => void ask("export").then((r) => !r.cancelled && say(`Exported to ${r.file?.split(/[\\/]/).pop()}`), fail) },
  }
}
