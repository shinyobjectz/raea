// A render's poster and its scrub sheet, asked of the host once per file while the page is open (host/frames.ts makes
// each once and keeps it beside the render): the feed's cards, a render's page and an ask's preview share them.
import { useEffect, useState } from "react"
import { mediaUrl } from "@/model/data"
import type { Thumbs } from "@/detail/timeline/Strip"

const post = <T,>(url: string, body: unknown) =>
  fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
    .then((r) => (r.ok ? (r.json() as Promise<T>) : undefined))
    .catch(() => undefined)

const posters = new Map<string, Promise<string | null>>()
const sheets = new Map<string, Promise<Thumbs | null>>()

/** Asked once; a miss (the host down, the file not written yet) is forgotten, so the next card to show it asks again. */
function cached<T>(m: Map<string, Promise<T | null>>, key: string, ask: () => Promise<T | null>): Promise<T | null> {
  let p = m.get(key)
  if (!p) {
    p = ask().then((v) => {
      if (v === null) m.delete(key)
      return v
    })
    m.set(key, p)
  }
  return p
}

/** A render's poster (a frame with something in it: host/frames.ts posterOf), as a URL; null when none can be made. */
export const posterFor = (media: string) => cached(posters, media, () => post<{ media: string }>("/host/make", { op: "poster", media }).then((p) => (p?.media ? mediaUrl(p.media) : null)))

/** The render's poster set to the frame at `seconds` (the timeline's cover): its new URL, which the cards ask for from now on. */
export async function setPoster(media: string, seconds: number): Promise<string | null> {
  const p = await post<{ media: string }>("/host/make", { op: "poster", media, at: seconds })
  const url = p?.media ? `${mediaUrl(p.media)}?at=${Math.round(seconds * 1000)}` : null
  if (url) posters.set(media, Promise.resolve(url))
  return url
}

/** A render's scrub sheet (host/frames.ts scrubOf); null when none can be made. */
export const scrubFor = (media: string) => cached(sheets, media, () => post<Thumbs>("/host/thumbs", { media, scrub: true }).then((t) => (t?.url ? { ...t, url: mediaUrl(t.url.replace(/^\/media\//, "")) } : null)))

/** `ask`'s answer for `key`: undefined while asked, null when there is none. */
function useAsked<T>(key: string | undefined, ask: (key: string) => Promise<T | null>): T | null | undefined {
  const [got, setGot] = useState<{ key: string; v: T | null }>()
  useEffect(() => {
    if (!key) return
    let live = true
    void ask(key).then((v) => live && setGot({ key, v }))
    return () => {
      live = false
    }
  }, [key, ask])
  return key && got?.key === key ? got.v : undefined
}

/** A render's poster: its URL, undefined while it's made, null when it can't be. No media: undefined. */
export const usePosterOf = (media: string | undefined) => useAsked(media, posterFor)

/** A render's poster URL, once there is one. */
export const usePoster = (media: string | undefined) => usePosterOf(media) ?? undefined

/** A render's scrub sheet, asked for only once `on` (the pointer first came over its card). */
export const useScrub = (media: string | undefined, on: boolean) => useAsked(on ? media : undefined, scrubFor)
