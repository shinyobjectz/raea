// The timeline an item declares of its own data (raea docs/timeline.feature TL0d, TL9d): a feed item of any kind, or a
// controller, posted with `timeline` gets the editor under it. An edit changes that data where it is kept (the
// item, saved with it), and Send tells the item's agent each one as done, with the timeline as it now stands.
import { useMemo, useState } from "react"
import type { Item } from "@/model/types"
import { useStore } from "@/store"
import { TimelineEditor } from "./Editor"
import { readTimeline, type Timeline } from "./sdk"
import { editsPrompt } from "./send"
import type { Edited } from "./state"
import { useTell } from "./useTell"

/** Whether the item has a timeline of its own to draw: one it declares, on a kind that has none already. */
export const declaresTimeline = (item: Item): boolean => item.timeline !== undefined && item.type !== "watch" && item.type !== "listen" && item.type !== "scene"

export function ItemTimeline({ item }: { item: Item }) {
  const { updateItem } = useStore()
  const tell = useTell()
  // read once per posted timeline: the person's edits are written back as they are made, and aren't a new read
  const [posted] = useState(item.timeline)
  const { timeline, errors } = useMemo(() => readTimeline(posted), [posted])
  const [frame, setFrame] = useState(0)
  if (!timeline)
    return (
      <p className="shrink-0 border-t border-line bg-side px-3 py-2 text-2xs text-ink-4" data-testid="item-timeline-problem">
        This item's timeline can't be drawn: {errors[0]}
      </p>
    )
  const send = (steps: Edited[], now: Timeline) =>
    tell(item, `${editsPrompt(item, steps, { applied: "the item's own timeline (its `timeline` field in the feed)", fps: now.fps, all: true })}\n\nThe timeline as it now stands:\n${JSON.stringify({ fps: now.fps, tracks: now.tracks, markers: now.markers })}`)
  return (
    <div className="shrink-0 border-t border-line bg-side px-2 pt-1 pb-2" data-testid="item-timeline" data-problems={errors.length || undefined} title={errors.length ? `Left out: ${errors.join("; ")}` : undefined}>
      <TimelineEditor
        key={item.id}
        panel="item"
        source={timeline}
        item={{ id: item.id, title: item.title, project: item.project }}
        time={frame}
        onSeek={setFrame}
        // the data is the item's: each edit is kept in it at once
        onEdit={(e) => updateItem(item.id, (i) => ({ ...i, timeline: { fps: e.after.fps, tracks: e.after.tracks, markers: e.after.markers, magnet: e.after.magnet, snapping: e.after.snapping, linkage: e.after.linkage } }))}
        onSend={send}
      />
    </div>
  )
}
