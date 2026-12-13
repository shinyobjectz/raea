// A timeline being edited (docs/timeline.feature TL3i, TL9a): the model as it stands, one history for undo and redo,
// what is picked, and a drag's passing state (shown as it goes, one step in the history when it lands).
import { useCallback, useEffect, useRef, useState } from "react"
import { applyAll, clips, type Op, type Timeline } from "./sdk"

export type Tool = "select" | "blade"

export interface Edited {
  /** the operations as made, in order */
  ops: Op[]
  before: Timeline
  after: Timeline
  /** an agent made it (editor_edit, docs/timeline.feature TL9c), not the person: Send tells it as the agent's own */
  by?: "agent"
}

/** What drives an editor's timeline: the model as it is drawn, edits made and shown, one history, and what stands
 *  unsent. The editor's own (useTimeline) keeps the model; a composition's (seq.ts) keeps it in the code. */
export interface Controller {
  timeline: Timeline
  real: Timeline
  steps: Edited[]
  run: (ops: Op[]) => string | undefined
  show: (ops?: Op[]) => void
  undo: () => void
  redo: () => void
  canUndo: boolean
  canRedo: boolean
  said?: string
}

/** each step keeps the operations that made it, so what was done since the source is always the steps behind `now` */
type Step = { t: Timeline; ops: Op[] }
export type History = { past: Step[]; now: Step; future: Step[] }

/** A sitting on an editor's own model (a film cut here, a sound, docs/timeline.feature TL9b): its history, the
 *  operations of each step sent to the agent, and why the last send failed. Left, it is kept for the page's life by
 *  what the editor was opened on, so the item opened again shows its edits as they were left: sent, or still waiting
 *  with why. */
export interface Sitting {
  hist?: History
  /** each sent step's operations (a step is its `ops`, the same list for as long as it stands) */
  sent: WeakSet<Op[]>
  /** the operations an agent made (editor_edit, TL9c): a step of only these is told as the agent's own */
  agent: WeakSet<Op>
  error?: string
}
const sittings = new Map<string, Sitting>()
/** The sitting kept for `key`, or a new one. */
export const sittingFor = (key: string | undefined): Sitting => (key && sittings.get(key)) || { sent: new WeakSet(), agent: new WeakSet() }
export const keepSitting = (key: string, s: Sitting) => void sittings.set(key, s)
/** The heights the person dragged tracks to, by track id, kept for the page's life by what the editor was opened on, as
 *  a sitting is: how tall a track looks is how the timeline is seen, never an edit (not in undo, not sent, not saved
 *  into an item), and the item opened again shows its tracks as they were left. */
const trackHeights = new Map<string, Record<string, number>>()
export const keptHeights = (key: string | undefined): Record<string, number> => (key && trackHeights.get(key)) || {}
export const keepHeights = (key: string, h: Record<string, number>) => void trackHeights.set(key, h)
/** The timeline a sitting kept for `key` left, when its edits stand: what the player plays, as it did before */
export const keptTimeline = (key: string | undefined): Timeline | undefined => {
  const h = key ? sittings.get(key)?.hist : undefined
  return h?.past.length ? h.now.t : undefined
}

export function useTimeline(source: Timeline, onEdit?: (e: Edited) => void, kept?: History) {
  const [hist, setHist] = useState<History>(() => kept ?? { past: [], now: { t: source, ops: [] }, future: [] })
  // another item, or the source read again after an edit landed in the code: its timeline, a new history
  const from = useRef(source)
  // (read again while edits stand, as a film's cuts or sound arriving late does, it waits: edits made are never
  // dropped by a re-read; another item is another editor, keyed by its id where it is mounted)
  const edits = useRef(0)
  edits.current = hist.past.length + hist.future.length
  // the history as it stands, for an edit, an undo or a redo: each is worked out from this and the page told after,
  // never from the render's own copy (an action that waited on the host lands on what was done meanwhile, not on the
  // timeline it was asked on) and never from inside a state update (React runs those while it renders, where telling
  // the page would update it mid-render)
  const held = useRef(hist)
  held.current = hist
  useEffect(() => {
    if (from.current === source || edits.current > 0) return
    from.current = source
    const fresh = { past: [], now: { t: source, ops: [] }, future: [] }
    held.current = fresh
    setHist(fresh)
  }, [source])
  const [picked, setPicked] = useState<string[]>([])
  const [tool, setTool] = useState<Tool>("select")
  const [said, setSaid] = useState<string>()
  // a drag as it goes: the timeline it would leave, drawn in place of the real one until it lands
  const [passing, setPassing] = useState<Timeline>()
  const now = hist.now.t
  const edited = useRef(onEdit)
  edited.current = onEdit

  /** Operations made as one step. Answers why not, when the first of them is refused. */
  const run = useCallback((ops: Op[]): string | undefined => {
    if (!ops.length) return
    const h = held.current
    const was = h.now.t
    const r = applyAll(was, ops)
    if (r.refused && r.timeline === was) {
      setSaid(r.refused.why)
      return r.refused.why
    }
    setSaid(r.refused?.why)
    setPassing(undefined)
    const made = r.refused ? ops.slice(0, ops.indexOf(r.refused.op)) : ops
    const next = { past: [...h.past, h.now].slice(-200), now: { t: r.timeline, ops: made }, future: [] }
    held.current = next
    setHist(next)
    // what was picked and is gone (removed, or split into another id) is no longer picked
    const there = new Set(clips(r.timeline).map((c) => c.id))
    setPicked((p) => (p.every((id) => there.has(id)) ? p : p.filter((id) => there.has(id))))
    edited.current?.({ ops: made, before: was, after: r.timeline })
    return r.refused?.why
  }, [])
  /** What `ops` would leave, shown without being made (a drag under way); undefined puts the real one back. */
  const show = useCallback((ops?: Op[]) => {
    if (!ops?.length) return setPassing(undefined)
    const r = applyAll(held.current.now.t, ops)
    setPassing(r.refused ? undefined : r.timeline)
    setSaid(r.refused?.why)
  }, [])
  const step = useCallback((back: boolean) => {
    setPassing(undefined)
    setSaid(undefined)
    const h = held.current
    const from = back ? h.past : h.future
    if (!from.length) return
    const to = from[from.length - 1]
    const next = back ? { past: h.past.slice(0, -1), now: to, future: [...h.future, h.now] } : { past: [...h.past, h.now], now: to, future: h.future.slice(0, -1) }
    held.current = next
    setHist(next)
    edited.current?.({ ops: [{ op: "restore", timeline: to.t }], before: h.now.t, after: to.t })
  }, [])
  // what stands: each step made since the source, with the timeline it was made on (undone steps aren't in it)
  const steps: Edited[] = [...hist.past.slice(1), hist.now].filter((x) => x.ops.length).map((x, i) => ({ ops: x.ops, before: (hist.past[i] ?? hist.now).t, after: x.t }))
  return { timeline: passing ?? now, real: now, source: from.current, history: hist, steps, run, show, undo: () => step(true), redo: () => step(false), canUndo: hist.past.length > 0, canRedo: hist.future.length > 0, picked, setPicked, tool, setTool, said }
}
