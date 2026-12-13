// @deprecated 2026-11-29: nothing raea.app ships reaches this file; only its tests import it. It was v2's Publish board (Board.tsx, deleted 11-29).
// Delete it together with its test, or mount it again and drop this note.
// Posts the person has put away on the Publish page (Shane 11-09: a post that needs a retry "also allows me to remove
// the post or hide the alert"). "removed": off the line of time (a "Show removed" switch brings them back to look at or
// put back); its destinations that hadn't gone are canceled first, and anything already out stays out on its network.
// "quiet": kept on the line, its failure no longer an alert (a plain "Failed", not counted in "N posts need a retry").
// raea-api has no delete for a post, only cancel, so this is kept on this computer, in localStorage (the app keeps that
// across launches: tools/raea-app/launch.sh BEVY_TSX_STORAGE).
import { useSyncExternalStore } from "react"

export type Put = "removed" | "quiet"

const KEY = "raea.publish.hidden"

function load(): Record<string, Put> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}") as unknown
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, Put>) : {}
  } catch {
    return {}
  }
}

let hidden = load()
const subs = new Set<() => void>()

/** How the post is put away, if it is. */
export const putOf = (id: string): Put | undefined => hidden[id]

/** Puts the post away (`removed` or `quiet`), or back (undefined). */
export function put(id: string, how: Put | undefined) {
  if (hidden[id] === how) return
  const next = { ...hidden }
  if (how) next[id] = how
  else delete next[id]
  hidden = next
  try {
    localStorage.setItem(KEY, JSON.stringify(hidden))
  } catch {
    // no storage (a private window): for this page load only
  }
  subs.forEach((f) => f())
}

/** Every post put away, re-rendering when that changes. */
export function useHidden(): Record<string, Put> {
  return useSyncExternalStore(
    (f) => (subs.add(f), () => void subs.delete(f)),
    () => hidden,
  )
}
