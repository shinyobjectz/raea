// An agent's edit to the open timeline (raea docs/timeline.feature TL9c): editor_edit's fields as the SDK's
// operations on the timeline as it stands, the clips an edit touched (what the strip flashes so the person sees it
// happen), and the timeline as editor_selection gives it to an agent.
import type { EditorEdit, OpenTimeline } from "@/compositions/selection"
import { clips, find, length, type Op, type Timeline } from "./sdk"

/** editor_edit as operations on `t`, made as one step; undefined when it isn't the timeline's (a part on the
 *  picture is the composition editor's). Throws, saying why, when it names no clip there or says no change. */
export function agentOps(t: Timeline, e: EditorEdit): Op[] | undefined {
  if (e.ops !== undefined) {
    if (!Array.isArray(e.ops) || !e.ops.length) throw new Error("ops is a list of operations (raea/editor's Op), at least one")
    const bad = e.ops.findIndex((o) => !o || typeof o !== "object" || typeof (o as { op?: unknown }).op !== "string")
    if (bad >= 0) throw new Error(`ops[${bad}] has no "op": each is one of raea/editor's operations, as { op: "split", at: 30, ids: ["seq-1"] }`)
    return e.ops
  }
  if (e.clip === undefined) return undefined
  // the composition editor's numbering: its <Sequence> i is clip seq-i here
  const id = `seq-${e.clip}`
  const c = find(t, id)?.clip
  if (!c) throw new Error(`no clip ${e.clip} on the timeline: editor_selection's timeline lists its clips by id, for ops`)
  const f = (s: number) => Math.round(s * t.fps)
  if (e.delete) return [{ op: "remove", ids: [id] }]
  if (e.split !== undefined) return [{ op: "split", at: f(e.split), ids: [id] }]
  if (e.from === undefined && e.to === undefined) throw new Error("say what happens to the clip: from/to, split or delete")
  const from = e.from !== undefined ? f(e.from) : c.start
  const to = e.to !== undefined ? f(e.to) : from + c.length
  if (to <= from) throw new Error(`the clip would end (${e.to} s) before it starts`)
  // its length first (the end trimmed where it is), then moved to start at `from`: on a magnetic main track a move
  // lands where the magnet puts it, and the length holds either way
  const ops: Op[] = []
  if (to - from !== c.length) ops.push({ op: "trim", id, edge: "end", to: c.start + (to - from) })
  if (from !== c.start) ops.push({ op: "move", ids: [id], by: from - c.start })
  if (!ops.length) throw new Error("the clip is already there")
  return ops
}

/** The clips `after` holds that `before` didn't, or held otherwise: what an edit touched */
export function touched(before: Timeline, after: Timeline): string[] {
  const was = new Map(clips(before).map((c) => [c.id, JSON.stringify(c)]))
  return clips(after)
    .filter((c) => was.get(c.id) !== JSON.stringify(c))
    .map((c) => c.id)
}

/** The timeline as an agent reads it (editor_selection's `timeline`): tracks and clips by id, in frames */
export function openTimeline(t: Timeline, o: { frame: number; picked: string[]; unsent: number; item?: { id: string; title?: string } }): OpenTimeline {
  return {
    ...(o.item && { item: o.item }),
    fps: t.fps,
    frame: Math.round(o.frame),
    length: length(t),
    tracks: t.tracks.map((k) => ({
      id: k.id,
      kind: k.kind,
      ...(k.name && { name: k.name }),
      clips: k.clips.map((c) => ({
        id: c.id,
        kind: c.kind,
        ...(c.name && { name: c.name }),
        start: c.start,
        length: c.length,
        ...(c.speed !== undefined && c.speed !== 1 && { speed: c.speed }),
        ...(c.keys && Object.keys(c.keys).length > 0 && { keyed: Object.keys(c.keys) }),
      })),
    })),
    picked: o.picked,
    unsent: o.unsent,
  }
}
