// The timeline under a scene in the feed (raea docs/timeline.feature TL14c): the scene's own sequences as tracks,
// each edit written into the scene's file so the stage plays it; a scene with none is one clip, its length. Send
// tells the scene's agent what was done: the edits are in the file already.
import { type ReactNode, useMemo } from "react"
import type { Item, Note } from "@/model/types"
import { authorInfo } from "@/ui/primitives"
import { TimelineEditor } from "./Editor"
import { fromRender, type Timeline } from "./sdk"
import { editsPrompt } from "./send"
import { type Timing, useSceneSequences } from "./sceneSeq"
import type { Edited } from "./state"
import { useTell } from "./useTell"

export function SceneTimeline({ item, file, rev, frames, fps, frame, onSeek, playing, onToggle, onWrote, onRetime, notes = [], onOpen, ready, above }: { /** an edit the stage can show before the file is opened again: the sequences it retimes, by name (null: none now) */ onRetime?: (by: Record<string, Timing> | null) => void; /** the ranges of the scene whose frames are kept (TL10f): the bar on the ruler */ ready?: [number, number][]; /** over the timeline, at its right: the drawn frames' switch */ above?: ReactNode; /** an edit was written into the scene's file: the stage opens it again */ onWrote?: () => void; item: Item; /** the scene's file on this computer */ file: string; /** counts the stage's own writes to it */ rev: number; frames: number; fps: number; /** the stage's frame */ frame: number; onSeek: (frame: number) => void; playing: boolean; onToggle: () => void; notes?: Note[]; onOpen?: (id: string) => void }) {
  const seq = useSceneSequences(file, fps, rev, onWrote, onRetime)
  const tell = useTell()
  const whole = useMemo(() => fromRender({ frames: Math.max(1, frames), fps }), [frames, fps])
  const comments = notes.flatMap((n) => (n.pin?.t === undefined ? [] : [{ id: n.id, at: Math.round(n.pin.t * fps), color: authorInfo(n.author).color, line: n.text.split("\n")[0] }]))
  const send = (steps: Edited[], _now: Timeline) => tell(item, editsPrompt(item, steps, { applied: `the scene's own file (${file.split("/").pop()})`, fps, all: true }))
  return (
    <div className="shrink-0 border-t border-line bg-side px-2 pt-1 pb-2" data-testid="scene-timeline" data-of={seq ? "sequences" : "scene"}>
      {above && <div className="flex justify-end pb-0.5">{above}</div>}
      <TimelineEditor key={file} panel="scene" item={{ id: item.id, title: item.title, project: item.project }} length={frames} source={seq?.real ?? whole} controller={seq} time={frame} onSeek={onSeek} playing={playing} onToggle={onToggle} transport={{}} onSend={seq ? send : undefined} comments={comments} onComment={onOpen} ready={ready} />
    </div>
  )
}
