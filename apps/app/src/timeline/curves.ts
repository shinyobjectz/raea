// The workspace's saved curves (raea docs/timeline.feature TL5c): read from its folder once a page load (host/curves.ts,
// timeline/curves.json) and shared by every timeline open in it; saving or forgetting one writes the folder, and every
// curve editor shows the change at once. A timeline says which workspace it is in through CurvesWorkspace.
import { createContext, useContext, useEffect, useSyncExternalStore } from "react"
import type { Ease } from "./sdk"

export type SavedCurves = Record<string, Ease>

/** The workspace (its name) of the timeline around: its saved curves are offered there */
export const CurvesWorkspace = createContext<string | undefined>(undefined)

const NONE: SavedCurves = {}
const kept = new Map<string, SavedCurves>()
const asked = new Set<string>()
const subs = new Set<() => void>()
const subscribe = (f: () => void) => (subs.add(f), () => void subs.delete(f))
const keep = (ws: string, s: SavedCurves) => (kept.set(ws, s), subs.forEach((f) => f()))

async function call(body: Record<string, unknown>): Promise<SavedCurves> {
  const r = await fetch("/host/curves", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  if (!r.ok) throw new Error((await r.text()) || `the host answered ${r.status}`)
  return r.json() as Promise<SavedCurves>
}

/** The saved curves of the timeline's workspace, and saving and forgetting one (none outside a timeline) */
export function useSavedCurves(): { saved: SavedCurves; save?: (name: string, ease: Ease) => Promise<void>; forget?: (name: string) => Promise<void> } {
  const ws = useContext(CurvesWorkspace)
  const saved = useSyncExternalStore(subscribe, () => (ws && kept.get(ws)) || NONE)
  useEffect(() => {
    if (!ws || asked.has(ws)) return
    asked.add(ws)
    // a page with no host (the web build) offers none, and asks again on the next timeline
    call({ op: "ls", workspace: ws }).then(
      (s) => keep(ws, s),
      () => asked.delete(ws),
    )
  }, [ws])
  if (!ws) return { saved }
  return {
    saved,
    save: async (name, ease) => keep(ws, await call({ op: "put", workspace: ws, name, ease })),
    forget: async (name) => keep(ws, await call({ op: "rm", workspace: ws, name })),
  }
}
