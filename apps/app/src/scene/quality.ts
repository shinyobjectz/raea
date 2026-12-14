// How big the stage draws a scene (raea docs/scene-feed.feature SF9): its own size, half or a quarter. Left on Auto it
// steps down by itself when this computer is short of memory (the host's reading of the system's memory pressure) or when
// the scene can't keep its own frame rate while it plays, and says why; the person can hold it at a size. A smaller
// picture is the same scene from the same camera: every pick, pin and handle works on it as on the full one.
import { useEffect, useRef, useState } from "react"
import { osWords } from "@/lib/machine"

export type Choice = "auto" | 1 | 0.5 | 0.25
export type Pressure = "ok" | "warn" | "critical"
const ORDER: Choice[] = ["auto", 1, 0.5, 0.25]
const STORE = "raea.scene.quality"

const kept = (): Choice => {
  try {
    const v = JSON.parse(localStorage.getItem(STORE) ?? '"auto"') as Choice
    return ORDER.includes(v) ? v : "auto"
  } catch {
    return "auto"
  }
}

/** The scale Auto draws at: under memory pressure no more than half (a quarter when it is critical), and no more
 *  than `slow`, the size it stepped down to when the scene couldn't keep up. */
export const autoScale = (pressure: Pressure, slow: number): number => Math.min(pressure === "critical" ? 0.25 : pressure === "warn" ? 0.5 : 1, slow)

/** One step down from a scale; a quarter is the floor. */
export const lower = (s: number) => (s > 0.5 ? 0.5 : 0.25)

/** Whether a second of play fell behind: fewer than half the frames the scene's rate asks for. A jump back (the
 *  loop's start, a seek) says nothing. */
export const behind = (frames: number, seconds: number, fps: number) => frames >= 0 && seconds > 0.5 && frames / seconds < fps * 0.5

export const sized = ([w, h]: [number, number], scale: number): [number, number] => (scale >= 1 ? [w, h] : [Math.max(2, Math.round((w * scale) / 2) * 2), Math.max(2, Math.round((h * scale) / 2) * 2)])

export const nameOf = (s: number) => (s >= 1 ? "full size" : s >= 0.5 ? "half size" : "quarter size")

export interface Quality {
  choice: Choice
  /** what the stage draws at now */
  scale: number
  /** why Auto is under full size, when it is */
  why?: string
  pressure: Pressure
  cycle: () => void
}

/** `clock`: whether the scene is live and playing, its frame and its rate. */
export function useQuality(clock: { live: boolean; playing: boolean; frame: number; fps: number; /** counts the stage's reopenings of the file (a change written): play isn't measured across one */ rev?: number } | null): Quality {
  const [choice, setChoice] = useState<Choice>(kept)
  const [pressure, setPressure] = useState<Pressure>("ok")
  const [slow, setSlow] = useState(1)
  const live = !!clock?.live
  // the system's memory pressure, asked of the host every few seconds while a scene is live
  useEffect(() => {
    if (!live) return
    let up = true
    const read = () =>
      fetch("/host/scene", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "pressure" }) })
        .then((r) => (r.ok ? (r.json() as Promise<{ level: Pressure }>) : null))
        .then((p) => up && p && setPressure(p.level), () => {})
    void read()
    const t = setInterval(read, 6000)
    return () => {
      up = false
      clearInterval(t)
    }
  }, [live])
  // playing: a sample a second; two in a row behind, and Auto draws a step smaller
  const now = useRef(clock)
  now.current = clock
  const auto = choice === "auto"
  const scale = auto ? autoScale(pressure, slow) : choice
  const scaleNow = useRef(scale)
  scaleNow.current = scale
  const playing = !!clock?.playing && live
  useEffect(() => {
    if (!playing || !auto) return
    let last = { frame: now.current?.frame ?? 0, at: performance.now() }
    let strikes = 0
    // the first seconds after it starts, or after the stage opened the file again, say nothing of how it plays
    const from = performance.now() + 3000
    const t = setInterval(() => {
      const c = now.current
      if (!c) return
      const at = performance.now()
      if (at < from) return void (last = { frame: c.frame, at })
      const late = behind(c.frame - last.frame, (at - last.at) / 1000, c.fps)
      last = { frame: c.frame, at }
      strikes = late ? strikes + 1 : 0
      if (strikes >= 2 && scaleNow.current > 0.25) {
        strikes = 0
        setSlow(lower(scaleNow.current))
      }
    }, 1000)
    return () => clearInterval(t)
  }, [playing, auto, clock?.rev, scale])
  const cycle = () => {
    const next = ORDER[(ORDER.indexOf(choice) + 1) % ORDER.length]
    setChoice(next)
    // back on Auto, it starts from full size again
    if (next === "auto") setSlow(1)
    try {
      localStorage.setItem(STORE, JSON.stringify(next))
    } catch {
      // not kept: Auto next time
    }
  }
  const why = !auto || scale >= 1 ? undefined : pressure !== "ok" && autoScale(pressure, 1) <= slow ? osWords("this Mac is short of memory") : "the scene wasn't keeping its frame rate"
  return { choice, scale, why, pressure, cycle }
}
