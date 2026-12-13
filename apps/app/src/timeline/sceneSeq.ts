// A scene's sequences as the editor's timeline (raea docs/timeline.feature TL14c): the host lists them from the
// scene's own file and writes each edit into it at once (POST /host/scene), as a hand's move on the stage is
// written; the stage opens the file again, so the edit is what plays. Undo is the file's own, the inspector's too.
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { applyAll, fromSequences, type Op, type SeqEdit, seqEdits, type SeqRow, type Timeline } from "./sdk"
import type { Controller, Edited } from "./state"

/** A sequence's timing as its own props say it: `from` counted from its parent's start */
export interface Timing {
  from: number
  durationInFrames: number
}

/** A row as the host lists it, with what the stage retimes it by: its name prop, and its parent's start */
type Part = SeqRow & { named?: string; base?: number; written?: number }

interface Laid {
  parts: Part[]
  fps: number
  total: number
  undoable?: boolean
}
const ask = async (body: Record<string, unknown>): Promise<Laid> => {
  const r = await fetch("/host/scene", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  if (!r.ok) throw new Error((await r.text()) || `the host answered ${r.status}`)
  return (await r.json()) as Laid
}

/** What those edits do to the sequences they move or take off, by name, for the stage to show before the file is
 *  opened again (TL13a): their props as the host writes them (a move's `from` counted from the parent's start, its
 *  length at least a frame; a delete as no frames). Null when anything in them can't be shown that way (a split makes
 *  a sequence the stage doesn't have; a nudge, keys or a speed change what is in it) or a sequence it touches has no
 *  name of its own, or shares it: those wait for the file. */
export function retimings(parts: Part[], edits: SeqEdit[]): Record<string, Timing> | null {
  // a sequence is named by its place among the file's elements, as it is before the edit: one taken off moves the
  // places of everything after it, so an edit after a delete names an element before the one deleted
  const at = new Map(parts.map((p) => [p.i, p]))
  const count = new Map<string, number>()
  for (const p of parts) if (p.named !== undefined) count.set(p.named, (count.get(p.named) ?? 0) + 1)
  const by: Record<string, Timing> = {}
  let off = Infinity
  for (const e of edits) {
    if (e.op !== "move" && e.op !== "delete") return null
    const p = e.i < off ? at.get(e.i) : undefined
    if (!p || p.named === undefined || count.get(p.named) !== 1) return null
    if (e.op === "delete") {
      by[p.named] = { from: 0, durationInFrames: 0 }
      off = e.i
      continue
    }
    const from = Math.round(e.from)
    const len = Math.max(from + 1, Math.round(e.to)) - from
    // carried with its length as shown, it keeps its length as written (shown cut where its parent ends)
    by[p.named] = { from: from - (p.base ?? 0), durationInFrames: p.written !== undefined && len === p.to - p.from ? p.written : len }
  }
  return Object.keys(by).length ? by : null
}

/** A step of moves undone, as moves: each sequence it moved back where the step found it. Null for a step that did
 *  anything else (a split, a delete): undoing those changes what sequences there are. */
export function undoneMoves(step: { before: Timeline; edits: SeqEdit[] }): SeqEdit[] | null {
  const clips = step.before.tracks.flatMap((k) => k.clips)
  const out: SeqEdit[] = []
  for (const e of step.edits) {
    if (e.op !== "move") return null
    const c = clips.find((x) => x.id === `seq-${e.i}`)
    if (!c) return null
    out.push({ op: "move", i: e.i, from: c.start, to: c.start + c.length })
  }
  return out
}

/** The scene at `file` as a timeline driven through the host, or undefined while it is read or when it has no
 *  sequences of its own. `rev` counts the stage's own writes to the file: it is read again after one. With `onRetime`,
 *  an edit the stage can show at once is handed to it first (`retimings`), and null when what was handed is wrong now
 *  (the write failed; an undo). */
export function useSceneSequences(file: string | undefined, fps: number, rev = 0, onWrote?: () => void, onRetime?: (by: Record<string, Timing> | null) => void): Controller | undefined {
  const [laid, setLaid] = useState<Laid>()
  const [steps, setSteps] = useState<(Edited & { edits: SeqEdit[] })[]>([])
  const [future, setFuture] = useState<(Edited & { edits: SeqEdit[] })[]>([])
  const [passing, setPassing] = useState<Timeline>()
  const [ahead, setAhead] = useState<Timeline>()
  const [said, setSaid] = useState<string>()
  useEffect(() => (setSteps([]), setFuture([]), setLaid(undefined), setAhead(undefined)), [file])
  useEffect(() => {
    if (!file) return
    let live = true
    ask({ op: "tracks", file }).then((l) => live && (setLaid(l), setAhead(undefined)), () => live && setLaid({ parts: [], fps, total: 0 }))
    return () => {
      live = false
    }
  }, [file, fps, rev])
  const read = useMemo(() => (laid?.parts.length ? fromSequences(laid.parts, laid.fps || fps) : undefined), [laid, fps])
  const now = ahead ?? read
  const nowRef = useRef(now)
  nowRef.current = now
  const told = useRef(onWrote)
  told.current = onWrote
  const retold = useRef(onRetime)
  retold.current = onRetime
  // the parts as the file last said, and writes not back yet that take a sequence off (the indices after it move)
  const parts = useRef<Part[]>([])
  parts.current = laid?.parts ?? []
  const shifting = useRef(0)
  const write = useCallback(
    (body: Record<string, unknown>) =>
      ask({ ...body, file }).then(
        // the file changed: the stage is told, and opens it again on the frame it was on
        (l) => (setLaid(l), setAhead(undefined), told.current?.()),
        (e: Error) => (setSaid(e.message), setAhead(undefined), retold.current?.(null)),
      ),
    [file],
  )
  const run = useCallback(
    (ops: Op[]): string | undefined => {
      const t = nowRef.current
      if (!t || !ops.length) return
      const edits: SeqEdit[] = []
      for (const op of ops) {
        if (op.op === "option" || op.op === "track") continue
        const e = seqEdits(t, op)
        if (!Array.isArray(e)) return void setSaid(e.why), e.why
        if (e.some((x) => x.op !== "move" && x.op !== "split" && x.op !== "delete")) {
          const why = "a scene's parts take a move, a trim, a split or a delete here: their props are the stage's"
          return void setSaid(why), why
        }
        edits.push(...e)
      }
      const r = applyAll(t, ops)
      if (r.refused) return void setSaid(r.refused.why), r.refused.why
      setSaid(undefined)
      setPassing(undefined)
      setAhead(r.timeline)
      if (edits.length) {
        setSteps((s) => [...s, { ops, before: t, after: r.timeline, edits }])
        setFuture([])
        // the stage shows it first, where it can: the file is opened again after the write, in a second or so
        const by = shifting.current ? null : retimings(parts.current, edits)
        if (by) retold.current?.(by)
        const off = edits.some((e) => e.op === "delete" || e.op === "split")
        if (off) shifting.current++
        void write({ op: "sequences", ops: edits }).finally(() => off && shifting.current--)
      }
    },
    [write],
  )
  const show = useCallback((ops?: Op[]) => {
    const t = nowRef.current
    if (!t || !ops?.length) return setPassing(undefined)
    const r = applyAll(t, ops)
    setPassing(r.refused ? undefined : r.timeline)
  }, [])
  if (!now) return undefined
  return {
    timeline: passing ?? now,
    real: now,
    steps,
    run,
    show,
    undo: () => {
      const last = steps[steps.length - 1]
      if (!last) return
      setSteps(steps.slice(0, -1))
      setFuture([...future, last])
      setPassing(undefined)
      // moves undone show at once too (each sequence back where it was); anything else waits for the file
      const back = undoneMoves(last)
      retold.current?.(back && !shifting.current ? retimings(parts.current, back) : null)
      void write({ op: "untrack" })
    },
    redo: () => {
      const next = future[future.length - 1]
      if (!next) return
      setFuture(future.slice(0, -1))
      setSteps([...steps, next])
      const by = shifting.current ? null : retimings(parts.current, next.edits)
      if (by) retold.current?.(by)
      void write({ op: "sequences", ops: next.edits })
    },
    canUndo: steps.length > 0,
    canRedo: future.length > 0,
    said,
  }
}
