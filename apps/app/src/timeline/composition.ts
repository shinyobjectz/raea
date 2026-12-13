// A film's composition edited on the timeline (raea docs/timeline.feature TL9a, TL10d; docs/editing.feature E1,
// E4b): its sequences driven through the host (seq.ts); each edit written into the working version the moment it is
// made (the sitting, no confirm step); the picture shown as a draft of that edit, the seconds around the playhead
// first for a long piece and then the whole of it; and Send, or leaving, finishing the version, posting it once and
// telling the agent the edits were made.
import { useCallback, useMemo, useRef } from "react"
import type { HandEdit, SeqOp } from "@/agent/edit"
import { useDraft } from "@/compositions/CompositionEditor"
import { useSitting } from "@/detail/timeline/sitting"
import type { WatchItem } from "@/model/types"
import { useNav } from "@/nav"
import { useStore } from "@/store"
import { useRangeDrafts, PARTLY } from "./rangeDrafts"
import { changed, length as lengthOf, type Range, without } from "./sdk"
import { editsPrompt } from "./send"
import { useSequences } from "./seq"
import type { Edited } from "./state"
import { useTell } from "./useTell"

/** `now`: the playhead, in seconds, read when an edit is drafted (the seconds around it first): read then, not as a
 *  value the view would have to render again for at each tick of a playing film */
export function useComposition(item: WatchItem | undefined, now: () => number, fps = 30) {
  // a game's recorded play isn't cut on a timeline
  const src = item?.source && !item.input ? item.source : undefined
  const seq = useSequences(src, fps)
  const { handEdit } = useStore()
  const { open } = useNav()
  const tellAgent = useTell()
  const rate = seq?.real.fps ?? fps
  const frameAt = useRef({ now, rate })
  frameAt.current = { now, rate }
  const frame = useCallback(() => Math.round(frameAt.current.now() * frameAt.current.rate), [])
  const edits = seq?.edits
  const pending = useMemo<HandEdit | null>(() => (edits?.length ? { sequences: edits as SeqOp[], fps: rate } : null), [edits, rate])
  const live = useRef({ item, seq, open, tellAgent, steps: [] as Edited[] })
  live.current = { item, seq, open, tellAgent, steps: seq?.steps ?? [] }
  // the version rendered and posted, its agent told what was done, and the new version opened: the edits are in it
  const finish = useCallback(
    async (e: HandEdit) => {
      const { item, seq, tellAgent, steps } = live.current
      if (!item) return
      const next = await handEdit(item, e)
      await tellAgent(item, editsPrompt(item, steps, { applied: `${next.title} (${next.source?.split("/").pop() ?? "its next version"})`, fps: e.fps ?? 30, all: true })).catch((err: Error) => console.warn("the agent wasn't told of the timeline's edits:", err.message))
      seq?.reset()
      // the open of now, which knows the version just posted: the one from before handEdit didn't, so it held the id
      // for when the item landed, which it already had, and the version never opened (raea's window, TL9b's test)
      live.current.open(next.id)
    },
    [handEdit],
  )
  const sitting = useSitting(src, seq ? pending : null, finish)
  const frames = seq ? lengthOf(seq.real) : 0
  // what the edits changed of the picture, against the composition as it was read (TL10c): a small part of it is
  // drafted range by range and played over the render; most of it, and the whole is drafted as the editor does
  const dirty = useMemo<Range[]>(() => (seq?.base && pending ? changed(seq.base, seq.real) : []), [seq?.base, seq?.real, pending])
  const partly = !!pending && dirty.length > 0 && lengthOf(seq!.real) === lengthOf(seq!.base!) && dirty.reduce((n, [a, b]) => n + b - a, 0) <= frames * PARTLY
  const ranges = useRangeDrafts(src, seq ? pending : null, dirty, frame, rate, frames, partly)
  const draft = useDraft(src, seq && !partly ? pending : null, frame, rate, frames)
  // what is ready to play: all of it but the changed ranges still being drawn
  const ready: Range[] = !pending ? [] : partly ? without([[0, frames]], ranges.left) : draft?.media ? [[0, frames]] : draft?.window ? [[draft.window.a, draft.window.b]] : []
  return { seq, sitting, draft, ranges: partly ? ranges : undefined, ready, frames, fps: rate, tsx: src }
}

export type Composition = ReturnType<typeof useComposition>
