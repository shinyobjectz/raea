// A card's picture asked for at the size the card draws it (the window's memory, docs/shell.md): raea's window
// decodes a picture whose URL asks raea-w / raea-h fitted to that, its shape kept and never larger (blitz-dom net.rs
// fit); the servers and a browser ignore the query. The feed's column is 720 points at most and a tall picture's
// stage 440 high (cards.tsx framing), at the screen's pixels, 2 at most. A 2560x1440 still held 14.7 MB decoded on a
// card that draws it 1440 pixels wide at most (e2e/memory.spec.ts measures the window).
import { createContext, useContext, useSyncExternalStore } from "react"
import { mediaUrl } from "@/model/data"

/** The feed column's widest card, and a tall picture's stage, in points (cards.tsx framing). */
export const CARD_W = 720
export const STAGE_H = 440

/** `url` asking to be decoded no larger than `fit` points (raea-w, raea-h), at the screen's pixels. */
export function fitted(url: string, fit: { w?: number; h?: number }): string {
  const dpr = Math.min(Math.max(globalThis.devicePixelRatio || 1, 1), 2)
  const q = [fit.w ? `raea-w=${Math.ceil(fit.w * dpr)}` : "", fit.h ? `raea-h=${Math.ceil(fit.h * dpr)}` : ""].filter(Boolean).join("&")
  if (!q) return url
  const [base, hash] = url.split("#", 2)
  return `${base}${base.includes("?") ? "&" : "?"}${q}${hash === undefined ? "" : `#${hash}`}`
}

/** A card's picture: as wide as the card, or as high as the stage when it's tall (cards.tsx framing). */
export const cardFit = (tall: boolean) => (tall ? { h: STAGE_H } : { w: CARD_W })

/** The picture at `path` as a card draws it, and as a menu names it (its own file, unfitted: menus/media.tsx). */
export function cardMedia(path: string, fit: { w?: number; h?: number }) {
  const url = mediaUrl(path)
  return { src: fitted(url, fit), "data-media-src": url }
}

/** Which of a feed's cards let their pictures go: those further than NEAR screens from what's in view (FeedList keeps
 *  it). A card that far off keeps its box, sized by its item's shape and not its picture (cards.tsx framing), and draws
 *  no <img>, so raea's window frees what it decoded (blitz-dom's image goes with its element); scrolled near again it
 *  draws it again, from the window's image cache while that still holds it. Before, every card drawn kept its picture:
 *  the window grew with every card scrolled past and never shrank (e2e/memory.spec.ts). */
export const NEAR = 2

export function farStore() {
  const subs = new Set<() => void>()
  let far = new Set<string>()
  return {
    has: (id: string) => far.has(id),
    set(next: Set<string>) {
      if (next.size === far.size && [...next].every((id) => far.has(id))) return
      far = next
      subs.forEach((f) => f())
    },
    sub: (f: () => void) => (subs.add(f), () => void subs.delete(f)),
  }
}
export type Far = ReturnType<typeof farStore>

/** A feed's list provides its own; a card anywhere else (the Inbox, a project page) never lets its picture go. */
export const FarContext = createContext<Far>(farStore())

/** Whether the card for `id` lets its picture go: only that card redraws when it changes. */
export function useFar(id: string): boolean {
  const far = useContext(FarContext)
  return useSyncExternalStore(far.sub, () => far.has(id))
}
