// What the person has open and picked in a composition's editor, for an agent to read (the feed tool
// editor_selection): the composition and version, the playhead, and the part picked in the frame with any unsaved
// move or scale on it. One editor is open at a time, so this is one value; null when none is. A film's, a scene's or a
// sound's open timeline (src/timeline) adds itself as `timeline`, and takes the agent's edits (raea
// docs/timeline.feature TL9c).
import type { Op } from "@/timeline/sdk"

/** The timeline open under an item, as an agent reads it: its tracks and clips by id, in frames */
export interface OpenTimeline {
  /** the feed item it is the timeline of */
  item?: { id: string; title?: string; project?: string }
  fps: number
  /** the playhead */
  frame: number
  /** the whole timeline's length */
  length: number
  tracks: { id: string; kind: string; name?: string; clips: { id: string; kind: string; name?: string; start: number; length: number; speed?: number; keyed?: string[] }[] }[]
  /** the clips the person has picked */
  picked: string[]
  /** the edits made in this sitting and not yet sent */
  unsent: number
}

export interface EditorSelection {
  project: string
  composition: string
  /** the version's file, in the project's folder */
  file: string
  version: number
  /** the playhead, in seconds */
  time: number
  picked?: { id: string; name: string; box: [number, number, number, number]; edit?: Record<string, unknown> }
  /** unsaved changes in the editor, by part id */
  unsaved: number
  /** what's on the picture at the playhead: what editor_edit's `part` names */
  parts?: { id: string; name: string; box: [number, number, number, number] }[]
  /** the composition's <Sequence>s on the timeline, in seconds of the render: what editor_edit's `clip` names */
  clips?: { i: number; label: string; from: number; to: number }[]
}

/** An agent's change to the open editor (editor_edit, docs/editing.feature E5): applied as the person's own changes
 *  are, to the same working version, so it shows on the picture and undo takes it back. */
export interface EditorEdit {
  /** a part on the picture (its id from editor_selection's parts), moved by dx, dy pixels, its size and opacity times these */
  part?: string
  dx?: number
  dy?: number
  scale?: number
  opacity?: number
  /** a <Sequence> clip (its i from editor_selection's clips): moved or trimmed to from..to, split at, or deleted (seconds) */
  clip?: number
  from?: number
  to?: number
  split?: number
  delete?: boolean
  /** the open timeline's own operations (raea/editor's Op: move, trim, split, remove, set, key, ease, transition, ...)
   *  on the clip ids and frames that editor_selection's `timeline` gives, made as one step */
  ops?: Op[]
}

/** The open timeline's hand: what it shows, and an agent's edit made in it as the person's are (undefined when the
 *  edit isn't the timeline's: a part on the picture goes on to the composition editor) */
export interface TimelineHand {
  read: () => OpenTimeline
  apply: (e: EditorEdit) => string | undefined
}

let current: EditorSelection | null = null
let clips: EditorSelection["clips"]
let apply: ((e: EditorEdit) => string) | null = null
// the timelines open, the last opened last: it takes the agent's edits, and closing it gives them back to the one before
const hands: TimelineHand[] = []

/** A timeline opened: it takes agents' edits until the returned function closes it */
export function claimTimeline(h: TimelineHand): () => void {
  hands.push(h)
  return () => {
    const i = hands.indexOf(h)
    if (i >= 0) hands.splice(i, 1)
  }
}

export function setEditorSelection(s: EditorSelection | null) {
  current = s
}

/** The timeline's clips, from the strip (Editor.tsx) */
export function setEditorClips(c: EditorSelection["clips"]) {
  clips = c
}

/** The open editor's hand for agents' changes, or null when it closes */
export function setEditorApply(f: ((e: EditorEdit) => string) | null) {
  apply = f
}

const NOT_OPEN = { open: false, note: "The person has no composition open in the editor." } as const

export function editorSelection(): EditorSelection | { open: true; timeline: OpenTimeline } | typeof NOT_OPEN {
  const timeline = hands.at(-1)?.read()
  if (current) return { ...current, ...(clips?.length ? { clips } : {}), ...(timeline && { timeline }) }
  return timeline ? { open: true, timeline } : NOT_OPEN
}

/** editor_edit: the change applied in the open editor, and what it did, or why it couldn't */
export function editorEdit(e: EditorEdit): { done: string } | { error: string } {
  const hand = hands.at(-1)
  if (!hand && !apply) return { error: NOT_OPEN.note }
  try {
    // the open timeline takes it, else (a part on the picture) the composition editor
    const done = hand?.apply(e) ?? apply?.(e)
    if (done === undefined) throw new Error(hand ? "the open timeline takes `ops` or a `clip`; a `part` needs the composition editor open" : NOT_OPEN.note)
    return { done }
  } catch (x) {
    return { error: (x as Error).message }
  }
}
