// Where parts and points of the scene are on the picture now, asked of the stage again and again while it is live
// (stage.locate): a selection's box, a comment's pin, a gizmo's handles and a path's keys all follow the camera, the
// frame and the code as they change.
import { useEffect, useState } from "react"
import type { Located, StageControl } from "@/preview/stage"
import type { Px, Vec3 } from "./math"

export interface Places {
  parts: ([number, number, number, number] | null)[]
  points: (Px | null)[]
}

const NONE: Places = { parts: [], points: [] }

/** `keys` and `points` placed every `every` ms while `on`. What it answers is for the keys and points it was last
 *  asked: `of` is their signature, so a reader can tell an answer for an older list from one for this one. */
/** Set while something on the picture is changing (the camera moving, the scene playing, a write being drawn): the
 *  marks follow it closely then, and only look in now and then while it stands still. */
let busyUntil = 0
export const stir = (ms = 1500) => void (busyUntil = Math.max(busyUntil, Date.now() + ms))
const IDLE = 700

export function useLocated(stage: Pick<StageControl, "locate">, on: boolean, keys: string[], points: Vec3[], every = 90): Places & { of: string } {
  const sig = JSON.stringify([keys, points])
  const [at, setAt] = useState<Places & { of: string }>({ ...NONE, of: "" })
  useEffect(() => {
    if (!on || (!keys.length && !points.length)) return void setAt({ ...NONE, of: sig })
    let up = true
    let busy = false
    // how long the stage takes to answer (a part's box is every vertex of its meshes, placed): on a heavy scene the
    // next ask waits twice that, so placing never takes more than a third of the stage's time
    let cost = 0
    let asked = 0
    const read = () => {
      if (busy) return
      busy = true
      asked = performance.now()
      void stage.locate(keys, points).then((l: Located | null) => {
        busy = false
        cost = performance.now() - asked
        if (up && l) setAt((was) => (was.of === sig && JSON.stringify(was.parts) === JSON.stringify(l.parts) && JSON.stringify(was.points) === JSON.stringify(l.points) ? was : { parts: l.parts, points: l.points as (Px | null)[], of: sig }))
      })
    }
    read()
    // one timer at the fast rate; while nothing stirs, most of its ticks pass
    let last = 0
    const t = setInterval(() => {
      const now = Date.now()
      // nothing to follow in a window nobody sees
      if (typeof document !== "undefined" && document.hidden) return
      if (now - last < cost * 2) return
      if (now > busyUntil && now - last < IDLE) return
      last = now
      read()
    }, every)
    return () => {
      up = false
      clearInterval(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the lists by their content
  }, [sig, on, every])
  return at.of === sig ? at : { ...NONE, of: sig }
}
