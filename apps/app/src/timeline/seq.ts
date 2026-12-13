// A composition's sequences as the editor's timeline (docs/timeline.feature TL0c, TL9a; docs/editing.feature E3):
// the host lists them (POST /host/parts), each edit made on the strip is the host's edit to that element, kept in
// order, and the list is read again with them applied. An edit shows at once from the SDK's own model, then as the
// host has it. Undo drops the last edit and the host reads the composition without it.
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { applyAll, fromSequences, type Op, type SeqEdit, seqEdits, type SeqRow, type Timeline } from "./sdk"
import type { Controller, Edited } from "./state"

interface Laid {
  parts: SeqRow[]
  fps?: number
  mode?: "parts" | "sequences"
  error?: string
}
interface Step extends Edited {
  edits: SeqEdit[]
}

/** The composition at `tsx` as a timeline driven through the host, or undefined while it is read or when it has no
 *  sequences of its own (an <Ad>'s parts, a file that isn't there). `edits` is every standing edit, for the send. */
export function useSequences(tsx: string | undefined, fps: number): (Controller & { edits: SeqEdit[]; /** the edits are in a version now: the list starts again */ reset: () => void; /** the composition as it was read before any of the edits here */ base?: Timeline }) | undefined {
  const [steps, setSteps] = useState<Step[]>([])
  const [future, setFuture] = useState<Step[]>([])
  const [laid, setLaid] = useState<Laid>()
  const [passing, setPassing] = useState<Timeline>()
  const [ahead, setAhead] = useState<Timeline>()
  const [said, setSaid] = useState<string>()
  useEffect(() => (setSteps([]), setFuture([]), setLaid(undefined), setAhead(undefined)), [tsx])
  const edits = useMemo(() => steps.flatMap((s) => s.edits), [steps])
  useEffect(() => {
    if (!tsx) return
    let live = true
    fetch("/host/parts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tsx, ops: edits, media: true }) })
      .then((r) => (r.ok ? (r.json() as Promise<Laid>) : undefined))
      .then((l) => {
        if (!live || !l) return
        setLaid(l)
        setAhead(undefined)
        if (l.error) setSaid(l.error)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [tsx, edits])
  const read = useMemo(() => (laid?.mode === "sequences" ? fromSequences(laid.parts, laid.fps ?? fps) : undefined), [laid, fps])
  // as it was read with no edit standing: what an edit's changed ranges are measured against
  const [base, setBase] = useState<Timeline>()
  useEffect(() => setBase(undefined), [tsx])
  useEffect(() => {
    if (read && !edits.length) setBase(read)
  }, [read, edits.length])
  const now = ahead ?? read
  const nowRef = useRef(now)
  nowRef.current = now
  const run = useCallback((ops: Op[]): string | undefined => {
    const t = nowRef.current
    if (!t || !ops.length) return
    // the view's own switches and a track's height live in the model alone
    const edits: SeqEdit[] = []
    for (const op of ops) {
      if (op.op === "option" || op.op === "track") continue
      const e = seqEdits(t, op)
      if (!Array.isArray(e)) return void setSaid(e.why), e.why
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
    }
  }, [])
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
    edits,
    base,
    reset: () => (setSteps([]), setFuture([])),
    run,
    show,
    undo: () => steps.length && (setFuture((f) => [...f, steps[steps.length - 1]]), setSteps(steps.slice(0, -1)), setPassing(undefined)),
    redo: () => future.length && (setSteps([...steps, future[future.length - 1]]), setFuture(future.slice(0, -1))),
    canUndo: steps.length > 0,
    canRedo: future.length > 0,
    said,
  }
}
