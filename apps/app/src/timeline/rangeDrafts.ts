// Only what an edit changed is drawn again (raea docs/timeline.feature TL10b to TL10d): the ranges of a composition
// that differ from the render as it stands are drafted by the host a few seconds at a time, from the playhead on,
// and played over the render where they are; everything else plays from the render itself. The host keeps each
// draft by the source that makes it, so an undo plays its frames again at once, and keeps the store under its size.
import { useEffect, useRef, useState } from "react"
import type { HandEdit } from "@/agent/edit"
import { ahead, joined, type Range, without } from "./sdk"

export interface Drawn {
  media: string
  a: number
  b: number
}

/** A range drafted in one ask is at most this many seconds */
const CHUNK = 4
/** Past this share of the film changed, the whole of it is drafted at once instead (the editor's own draft) */
export const PARTLY = 0.6

/** The drafts of `ranges` (frames of the composition) for the edit `pending` on `tsx`, as they come; `left` is what
 *  is still to draw. Nothing is asked while `ranges` is empty or `on` is false. */
export function useRangeDrafts(tsx: string | undefined, pending: HandEdit | null, ranges: Range[], /** the playhead, read as the drafting starts */ frame: () => number, fps: number, total: number, on: boolean): { drawn: Drawn[]; left: Range[]; error?: string } {
  const [drawn, setDrawn] = useState<Drawn[]>([])
  const [error, setError] = useState<string>()
  const key = tsx && pending && on && ranges.length ? JSON.stringify([tsx, pending, ranges]) : ""
  const at = useRef({ frame, fps, total })
  at.current = { frame, fps, total }
  useEffect(() => {
    setDrawn([])
    setError(undefined)
    if (!key) return
    let live = true
    const t = setTimeout(async () => {
      const { frame, fps, total } = at.current
      // from the playhead on, a few seconds each, then what is behind it
      const todo = ahead(total, without([[0, total]], ranges), frame(), Math.max(1, Math.round(CHUNK * fps)))
      for (const [a, b] of todo) {
        if (!live) return
        try {
          const r = await fetch("/host/make", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "draft", tsx, ...pending, window: [a, b] }) })
          if (!r.ok) throw new Error((await r.text()) || `the host answered ${r.status}`)
          const { media } = (await r.json()) as { media: string }
          if (live) setDrawn((d) => [...d, { media, a, b }])
        } catch (e) {
          if (live) setError((e as Error).message)
          return
        }
      }
    }, 400)
    return () => {
      live = false
      clearTimeout(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return { drawn, left: without(ranges, joined(drawn.map((d): Range => [d.a, d.b]))), ...(error ? { error } : {}) }
}
