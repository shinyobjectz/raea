// The range an export renders (raea docs/timeline.feature TL2f, CapCut's In and Out): marked with I and O in either
// order, or Shift+X around the picked clips, cleared with Option+X. It is how the item's timeline is seen, not an
// edit: never sent, kept with the item (in this computer's storage, by its id) until it is cleared, and read by the
// item's Export, which then renders only that span.
import { useSyncExternalStore } from "react"

/** In seconds. Only `from`: from there to the end; only `to`: from the start to there. */
export interface Range {
  from?: number
  to?: number
}

/** The range with one end set at `at`: the other end kept while it is still on its side, dropped when it isn't
 *  (an In after the Out starts a new range from there). */
export function markAt(r: Range | undefined, end: "from" | "to", at: number): Range {
  const t = Math.max(0, at)
  if (end === "from") return r?.to !== undefined && r.to > t ? { from: t, to: r.to } : { from: t }
  return r?.from !== undefined && r.from < t ? { from: r.from, to: t } : { to: t }
}

/** The span an export renders, in seconds, or undefined for the whole of it (no range, or one covering it all). */
export function exportSpan(r: Range | undefined, duration: number): [number, number] | undefined {
  if (!r || (r.from === undefined && r.to === undefined)) return undefined
  const from = Math.min(Math.max(0, r.from ?? 0), duration)
  const to = Math.min(Math.max(from, r.to ?? duration), duration)
  if (to - from <= 0 || (from <= 0 && to >= duration)) return undefined
  return [from, to]
}

const KEY = (id: string) => `raea.timeline.range.${id}`
const kept = new Map<string, Range | undefined>()
const told = new Set<() => void>()

export function rangeOf(id: string): Range | undefined {
  if (!kept.has(id)) {
    let r: Range | undefined
    try {
      const v = localStorage.getItem(KEY(id))
      r = v ? (JSON.parse(v) as Range) : undefined
    } catch {
      r = undefined
    }
    kept.set(id, r)
  }
  return kept.get(id)
}

export function setRange(id: string, r: Range | undefined) {
  const clean = r && (r.from !== undefined || r.to !== undefined) ? r : undefined
  kept.set(id, clean)
  try {
    if (clean) localStorage.setItem(KEY(id), JSON.stringify(clean))
    else localStorage.removeItem(KEY(id))
  } catch {
    // kept for this sitting only
  }
  for (const f of told) f()
}

const subscribe = (f: () => void) => (told.add(f), () => void told.delete(f))

/** The item's range as it changes, wherever it is marked. */
export function useRange(id: string | undefined): Range | undefined {
  return useSyncExternalStore(subscribe, () => (id ? rangeOf(id) : undefined))
}
