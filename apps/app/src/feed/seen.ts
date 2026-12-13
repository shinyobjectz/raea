// What the person has seen (Shane 11-09: "once seen on feed it is considered seen"): an item counts as seen once its
// card has been on screen in a feed for a moment, or when it's opened. The sidebar's badges (the Inbox, each project's
// folder or Feed row) count the posted items not seen yet. A new version is a new item, so it's news again. Kept in
// localStorage (the app keeps that across launches: tools/raea-app/launch.sh BEVY_TSX_STORAGE), the newest few
// thousand only.
import { useEffect, useSyncExternalStore, type RefObject } from "react"

const KEY = "raea.seen"
const MOST = 4000

function load(): Record<string, number> {
  try {
    const raw = localStorage.getItem(KEY)
    const v = raw ? (JSON.parse(raw) as unknown) : {}
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, number>) : {}
  } catch {
    return {}
  }
}

let seen = load()
let rev = 0
const subs = new Set<() => void>()

export const isSeen = (id: string) => id in seen

/** Marks the items seen now; a no-op for ones already seen. */
export function markSeen(ids: Iterable<string>) {
  const now = Date.now()
  let fresh = false
  for (const id of ids) {
    if (!id || id in seen) continue
    seen[id] = now
    fresh = true
  }
  if (!fresh) return
  const all = Object.entries(seen)
  if (all.length > MOST) seen = Object.fromEntries(all.sort((a, b) => b[1] - a[1]).slice(0, MOST))
  try {
    localStorage.setItem(KEY, JSON.stringify(seen))
  } catch {
    // no storage (a private window): seen for this page load only
  }
  rev += 1
  subs.forEach((f) => f())
}

/** News again: a reviewer commented on it (src/share/sync.ts), so it counts in the Inbox until its card is seen. */
export function markUnseen(id: string) {
  if (!(id in seen)) return
  delete seen[id]
  try {
    localStorage.setItem(KEY, JSON.stringify(seen))
  } catch {
    // no storage: unseen for this page load only
  }
  rev += 1
  subs.forEach((f) => f())
}

/** Re-renders when anything is newly seen; answers a number that changes then, for memo deps. */
export function useSeen(): number {
  return useSyncExternalStore(
    (f) => (subs.add(f), () => void subs.delete(f)),
    () => rev,
  )
}

/** How long a card stays on screen, after the scrolling stops, before it counts as seen. */
const DWELL = 600

/** Marks seen the cards (`[data-item]`) on screen in the scrolling list: half of a card in view, or 200 px of a tall
 *  one, once the list has held still for a moment. `sig` changes when the entries do. */
export function useSeenOnScreen(list: RefObject<HTMLElement | null>, sig: string, on = true) {
  useEffect(() => {
    const el = list.current
    if (!on || !el) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const look = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return
      const box = el.getBoundingClientRect()
      const ids: string[] = []
      el.querySelectorAll<HTMLElement>("[data-item]").forEach((card) => {
        const r = card.getBoundingClientRect()
        const shown = Math.min(r.bottom, box.bottom) - Math.max(r.top, box.top)
        if (r.height > 0 && shown > 0 && (shown >= r.height / 2 || shown >= 200)) ids.push(card.dataset.item!)
      })
      markSeen(ids)
    }
    const soon = () => {
      clearTimeout(timer)
      timer = setTimeout(look, DWELL)
    }
    soon()
    el.addEventListener("scroll", soon, { passive: true })
    return () => {
      clearTimeout(timer)
      el.removeEventListener("scroll", soon)
    }
  }, [list, sig, on])
}
