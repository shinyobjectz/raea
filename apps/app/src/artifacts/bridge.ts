// @raea/app: what an artifact imports to talk to the feed it runs in. The artifact runs sandboxed, so this is its only
// way out: each call goes to the page over postMessage and comes back answered, or refused with the reason.
//
//   import { app, useItem } from "@raea/app"
//   const item = useItem()                       // the item: title, ask, media
//   await app.result("Picked 2")                 // the answer, to the agent that asked
//   await app.comment("Too warm", { x: 0.4, y: 0.3 })
import { useEffect, useState } from "react"
import type { ArtifactInfo, ArtifactPin, CallName, Calls, LaneFilm, PageMessage, PluginContext, StageEvent, StageMark } from "./protocol"

export type { ArtifactInfo, ArtifactMedia, ArtifactPin, FeedItemInfo, LaneFilm, PluginContext, StageEvent, StageMark } from "./protocol"

// the frame's one copy, shared by each version it runs; ids carry the frame's tag
const tag = Math.random().toString(36).slice(2, 8)
let seq = 0
const waiting = new Map<string, { ok: (v: unknown) => void; no: (e: Error) => void }>()

// a stage tool's listeners: told each press, move and let-go on the picture while the tool is on
const listeners = new Set<(e: StageEvent) => void>()
// a timeline lane's listeners: told as more of the film is read, the lane resizes, and the playhead moves
const lanes = new Set<(m: { film?: LaneFilm; t?: number; playing?: boolean }) => void>()

if (typeof window !== "undefined")
  window.addEventListener("message", (e: MessageEvent<PageMessage>) => {
    if (e.source !== window.parent) return
    const d = e.data
    if (d?.type === "raea:event") return void listeners.forEach((f) => f(d.event))
    if (d?.type === "raea:lane") return void lanes.forEach((f) => f(d))
    if (d?.type !== "raea:answer") return
    const w = waiting.get(d.id)
    if (!w) return
    waiting.delete(d.id)
    if (d.ok) w.ok(d.value)
    else w.no(new Error(d.error))
  })

/** Any call by name: the typed ones below are the calls there are, and anything else is refused by the feed. */
export function call<C extends CallName>(name: C, ...args: Calls[C]["args"]): Promise<Calls[C]["answer"]>
export function call(name: string, ...args: unknown[]): Promise<unknown>
export function call(name: string, ...args: unknown[]): Promise<unknown> {
  const id = `${tag}-${++seq}`
  return new Promise((ok, no) => {
    waiting.set(id, { ok, no })
    window.parent.postMessage({ type: "raea:call", id, call: name, args }, "*")
  })
}

export const app = {
  /** the artifact's item (or the item a plugin is shown on): its title, the agent's ask, its media (with URLs to show
   *  them), and where it's shown */
  item: () => call("item"),
  /** the artifact's answer, sent to the agent that made it as its next message */
  result: (text: string) => call("result", text),
  /** a comment on the item, for the person and the agent to read, optionally pinned to a place on it (0 to 1 across
   *  and down); a plugin may name another item by id (permission comments:write) */
  comment: (text: string, pin?: ArtifactPin, itemId?: string) => call("comment", text, pin, itemId),
  /** a plugin: where it's shown (tool, panel, item), the project, the item it's on, and a plugin item's data */
  context: () => call("context"),
  /** a plugin: the project's feed items and their notes (permission items:read) */
  items: () => call("items"),
  /** a plugin: a short notice for the person (permission notify) */
  notify: (text: string) => call("notify", text),
  /** a stage tool: its marks over the picture, all of them each time (points 0 to 1 across and down) */
  marks: (marks: StageMark[]) => call("marks", marks),
  /** a stage tool: words put into the preview's composer, for the person to read and send (permission
   *  composer:write) */
  compose: (text: string) => call("compose", text),
  /** a stage tool: the pointer over the picture while it is on */
  cursor: (c: Calls["cursor"]["args"][0]) => call("cursor", c),
  /** a stage tool: its own panel's height over the toolbar, px (0 hides it) */
  size: (height: number) => call("size", height),
  /** a stage tool: hand back to Select */
  done: () => call("done"),
  /** a timeline lane: what the render has (its length, frames, loudness, motion, cuts, captions, words, checks and
   *  notes) and the lane's size */
  film: () => call("film"),
  /** a timeline lane: told as more of the film is read, as the lane resizes, and as the playhead moves */
  onLane: (f: (m: { film?: LaneFilm; t?: number; playing?: boolean }) => void) => {
    lanes.add(f)
    return () => void lanes.delete(f)
  },
  /** a stage tool: each press, move and let-go on the picture while it is on; returns the way to stop listening */
  onStage: (f: (e: StageEvent) => void) => {
    listeners.add(f)
    return () => void listeners.delete(f)
  },
}

/** A stage tool's events, as a hook: `f` is called with each press, move and let-go on the picture. */
export function useStageEvents(f: (e: StageEvent) => void) {
  useEffect(() => {
    const off = app.onStage((e) => f(e))
    return off
  }, [f])
}

/** A plugin's context, once the app has answered (null until then). */
export function usePlugin(): PluginContext | null {
  const [c, setC] = useState<PluginContext | null>(null)
  useEffect(() => {
    let live = true
    void app.context().then((x) => live && setC(x))
    return () => {
      live = false
    }
  }, [])
  return c
}

/** The item, once the feed has answered (null until then, and in a plugin panel, which is shown on no item). */
export function useItem(): ArtifactInfo | null {
  const [item, setItem] = useState<ArtifactInfo | null>(null)
  useEffect(() => {
    let live = true
    app.item().then(
      (i) => live && setItem(i),
      () => {},
    )
    return () => {
      live = false
    }
  }, [])
  return item
}

/** A timeline lane's whole state, as a hook: the film (null until the app answers), the playhead in seconds, and
 *  whether it plays. The lane's frame is the lane: draw to its full width and height (film.size). The strip under it
 *  takes the pointer (scrubbing, the menu, comments), so a lane draws and never handles a press.
 *
 *    import { useLane } from "@raea/app"
 *    export default function Beats() {
 *      const { film, t } = useLane()
 *      if (!film?.peaks) return null
 *      // ...an <svg> as wide as film.size.width, a mark at each loud peak, the played part brighter than t
 *    }
 */
export function useLane(): { film: LaneFilm | null; t: number; playing: boolean } {
  const [film, setFilm] = useState<LaneFilm | null>(null)
  const [t, setT] = useState(0)
  const [playing, setPlaying] = useState(false)
  useEffect(() => {
    // a lane is exactly its frame: none of the room an artifact keeps under it for the toolbar
    document.body.style.padding = "0"
    document.body.style.overflow = "hidden"
    let live = true
    void app.film().then((f) => live && setFilm(f), () => {})
    const off = app.onLane((m) => {
      if (m.film) setFilm(m.film)
      if (m.t !== undefined) setT(m.t)
      if (m.playing !== undefined) setPlaying(m.playing)
    })
    return () => {
      live = false
      off()
    }
  }, [])
  return { film, t, playing }
}
