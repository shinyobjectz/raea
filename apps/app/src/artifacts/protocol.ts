// What an artifact and the feed say to each other over postMessage (docs/ecosystem.feature, phase 1). The frame asks
// with raea:call; the page answers each with raea:answer, and refuses any call it doesn't offer, naming it. The page
// hands the frame its code with raea:load (and each new version with raea:hmr), or a compile error with raea:error.
// A plugin's contribution (src/plugins/PluginFrame.tsx) speaks the same protocol with more calls, each allowed only
// by a permission the person approved at install (src/plugins/manifest.ts PERMISSIONS), and its frame reaches only
// the network hosts its manifest names (raea:load's network).

/** A piece of the item's media, as the artifact reaches it. */
export interface ArtifactMedia {
  url: string
  kind: string
  path: string
}

/** What `item()` answers: the artifact's item, its media, and where it's shown. */
export interface ArtifactInfo {
  id: string
  title: string
  ask: string
  status: string
  media: ArtifactMedia[]
  /** shown on its card in the feed, small and not to be acted on */
  preview: boolean
  /** its result has gone to the agent already */
  answered: boolean
}

/** A place on the artifact, 0 to 1 across and down, that a comment is pinned to. */
export interface ArtifactPin {
  x: number
  y: number
}

/** Where a plugin's contribution is shown, and on what. */
export interface PluginContext {
  plugin: string
  contribution: string
  point: "tool" | "panel" | "item" | "lane"
  project: { id: string; name: string }
  /** the item it's shown on (a tool, a plugin item), when there is one */
  itemId?: string
  /** a plugin item's data: the JSON file the agent posted with it */
  data?: unknown
}

/** A feed item as `items()` answers it. */
export interface FeedItemInfo {
  id: string
  type: string
  title: string
  status: string
  media: ArtifactMedia[]
  notes: { id: string; text: string; by: string; resolved: boolean }[]
}

/** What a plugin's stage tool is told while it is on (src/tools/PluginTool.tsx): the pointer pressed, moved and let
 *  go on the picture, 0 to 1 across and down, with the part under it on a press and a let-go (its name, its code's
 *  place, and in 3D where the pointer's ray met it, in metres). */
export interface StageEvent {
  kind: "down" | "move" | "up"
  x: number
  y: number
  shift?: boolean
  part?: { name?: string; key?: string; point?: [number, number, number] }
  /** the picture's own size in pixels, when the preview knows it (a composition's frame, a model's view) */
  size?: [number, number]
}

/** What a timeline lane plugin draws from (src/detail/strip/PluginLane.tsx): the render's length and everything the
 *  host has read from it, the same data the built-in lanes draw. Times are seconds into the render. Each part is absent
 *  until the host has it, and a lane is told again (raea:lane) as more arrives. */
export interface LaneFilm {
  /** the render's file, as the feed serves it */
  url: string
  duration: number
  /** the lane's own size in CSS px, and whether it is the tall lane (56 px, with room for words) or the thin one */
  size: { width: number; height: number; tall: boolean }
  /** the filmstrip: one sheet of frames, `count` tiles of w×h, `cols` across (a frame a second) */
  frames?: { url: string; count: number; w: number; h: number; cols: number }
  /** the sound's loudness, 0 to 1, ten a second */
  peaks?: number[]
  /** how much the picture changes from one filmstrip frame to the next, 0 to 1 */
  motion?: number[]
  /** where the scenes cut */
  cuts?: number[]
  /** the words on screen, from the render's manifest */
  captions?: { text: string; start: number; end: number }[]
  /** the words said, from the transcript */
  words?: { text: string; start: number; end: number }[]
  /** the newest critique's findings at a moment */
  checks?: { at: number; rank?: string; label: string }[]
  /** the comments pinned to a moment */
  notes?: { t: number; to?: number; text: string; resolved: boolean }[]
}

/** A mark a stage tool draws over the picture, its points 0 to 1 across and down: a dot, a line through its points, a
 *  box from its first point to its second, or a label at its first. */
export interface StageMark {
  kind: "dot" | "line" | "box" | "label"
  points: [number, number][]
  text?: string
}
export const MAX_MARKS = 200
export const CURSORS = ["crosshair", "pointer", "text", "move", "default"] as const

/** The calls an artifact may make, with their arguments and answers; a plugin's add context, items and notify, and a
 *  stage tool's marks, compose, cursor, size and done. */
export interface Calls {
  item: { args: []; answer: ArtifactInfo }
  result: { args: [text: string]; answer: { sent: true } }
  comment: { args: [text: string, pin?: ArtifactPin, itemId?: string]; answer: { id: string } }
  context: { args: []; answer: PluginContext }
  items: { args: []; answer: FeedItemInfo[] }
  notify: { args: [text: string]; answer: { shown: true } }
  /** a stage tool's marks over the picture, all of them (an empty list clears them) */
  marks: { args: [marks: StageMark[]]; answer: { drawn: number } }
  /** words put into the preview's composer, for the person to read and send */
  compose: { args: [text: string]; answer: { written: true } }
  cursor: { args: [cursor: (typeof CURSORS)[number]]; answer: { set: true } }
  /** the tool's own panel over the toolbar: its height in px, 0 to hide it */
  size: { args: [height: number]; answer: { set: true } }
  /** the tool hands back: Select is on again */
  done: { args: []; answer: { done: true } }
  /** a timeline lane: what the render has, to draw */
  film: { args: []; answer: LaneFilm }
}
export type CallName = keyof Calls
export const CALLS: CallName[] = ["item", "result", "comment"]
export const PLUGIN_CALLS: CallName[] = ["context", "item", "items", "comment", "notify", "marks", "compose", "cursor", "size", "done", "film"]
/** the permission each plugin call needs (none: anything a plugin is shown on, it may read) */
export const NEEDS: Partial<Record<CallName, string>> = { items: "items:read", comment: "comments:write", notify: "notify", compose: "composer:write" }

export interface BuildError {
  message: string
  file?: string
  line?: number
  column?: number
}

export type FrameMessage =
  | { type: "raea:call"; id: string; call: string; args: unknown[] }
  | { type: "raea:ready" }
  | { type: "raea:mounted"; version: number }
export type PageMessage =
  | { type: "raea:answer"; id: string; ok: true; value: unknown }
  | { type: "raea:answer"; id: string; ok: false; error: string }
  | { type: "raea:load" | "raea:hmr"; version: number; code: string; css: string; network?: string[] }
  | { type: "raea:error"; version: number; error: BuildError }
  | { type: "raea:event"; event: StageEvent }
  /** a timeline lane's news: more of the film read, its size changed, or the playhead moved (and whether it plays) */
  | { type: "raea:lane"; film?: LaneFilm; t?: number; playing?: boolean }

export interface Handlers {
  item: () => ArtifactInfo
  result: (text: string) => void
  comment: (text: string, pin?: ArtifactPin) => string
}

/** A plugin's side: what it's shown on, and the person's approved permissions. */
export interface PluginHandlers {
  permissions: string[]
  context: () => PluginContext
  /** the item it's shown on, when there is one */
  item?: () => ArtifactInfo
  items: () => FeedItemInfo[]
  /** a note on an item: the one it's shown on unless it names another */
  comment: (text: string, pin: ArtifactPin | undefined, itemId: string) => string
  notify: (text: string) => void
  /** a stage tool's, where the plugin runs as one (src/tools/PluginTool.tsx); each call is offered only when given */
  marks?: (m: StageMark[]) => void
  compose?: (text: string) => void
  cursor?: (c: (typeof CURSORS)[number]) => void
  size?: (height: number) => void
  done?: () => void
  /** a timeline lane's, where the plugin runs as one (src/detail/strip/PluginLane.tsx) */
  film?: () => LaneFilm
}

const isMark = (m: unknown): m is StageMark => {
  const k = m as StageMark | null
  return (
    !!k &&
    typeof k === "object" &&
    ["dot", "line", "box", "label"].includes(k.kind) &&
    Array.isArray(k.points) &&
    k.points.length > 0 &&
    k.points.length <= 64 &&
    k.points.every((p) => Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === "number" && Number.isFinite(n))) &&
    (k.text === undefined || (typeof k.text === "string" && k.text.length <= 80))
  )
}

const isText = (t: unknown): t is string => typeof t === "string" && t.trim().length > 0 && t.length <= 4000
const isPin = (p: unknown): p is ArtifactPin => {
  const q = p as ArtifactPin | null
  return !!q && typeof q === "object" && [q.x, q.y].every((n) => typeof n === "number" && n >= 0 && n <= 1)
}

/** One call answered, or refused with why: the page's whole side of the bridge, kept free of the DOM so it's tested. */
export function answer(call: string, args: unknown[], h: Handlers): { ok: true; value: unknown } | { ok: false; error: string } {
  switch (call) {
    case "item":
      return { ok: true, value: h.item() }
    case "result":
      if (!isText(args[0])) return { ok: false, error: "result takes the result as text (1 to 4000 characters)" }
      h.result(args[0].trim())
      return { ok: true, value: { sent: true } }
    case "comment":
      if (!isText(args[0])) return { ok: false, error: "comment takes the comment as text (1 to 4000 characters)" }
      if (args[1] !== undefined && !isPin(args[1])) return { ok: false, error: "comment's pin is { x, y }, each 0 to 1" }
      return { ok: true, value: { id: h.comment(args[0].trim(), args[1] as ArtifactPin | undefined) } }
  }
  return { ok: false, error: `${call} isn't a call an artifact can make: ${CALLS.join(", ")}` }
}

/** One call from a plugin's contribution answered, or refused: by name when it isn't one, by permission when the
 *  person didn't approve it. */
export function answerPlugin(call: string, args: unknown[], h: PluginHandlers): { ok: true; value: unknown } | { ok: false; error: string } {
  const stage: CallName[] = ["marks", "compose", "cursor", "size", "done", "film"]
  const offered = PLUGIN_CALLS.filter((c) => (c !== "item" || h.item) && (!stage.includes(c) || h[c as "marks"]))
  if (!offered.includes(call as CallName)) return { ok: false, error: `${call} isn't a call a plugin can make here: ${offered.join(", ")}` }
  const need = NEEDS[call as CallName]
  if (need && !h.permissions.includes(need)) return { ok: false, error: `${call} needs the ${need} permission, which this plugin wasn't given` }
  switch (call) {
    case "context":
      return { ok: true, value: h.context() }
    case "item":
      return { ok: true, value: h.item!() }
    case "items":
      return { ok: true, value: h.items() }
    case "notify":
      if (!isText(args[0]) || args[0].length > 200) return { ok: false, error: "notify takes a short notice as text (1 to 200 characters)" }
      h.notify(args[0].trim())
      return { ok: true, value: { shown: true } }
    case "comment": {
      if (!isText(args[0])) return { ok: false, error: "comment takes the comment as text (1 to 4000 characters)" }
      if (args[1] !== undefined && args[1] !== null && !isPin(args[1])) return { ok: false, error: "comment's pin is { x, y }, each 0 to 1" }
      const on = typeof args[2] === "string" ? args[2] : h.context().itemId
      if (!on) return { ok: false, error: "comment needs an item: name its id (from items()), or show the plugin on an item" }
      return { ok: true, value: { id: h.comment(args[0].trim(), (args[1] ?? undefined) as ArtifactPin | undefined, on) } }
    }
    case "marks": {
      const list = args[0]
      if (!Array.isArray(list) || list.length > MAX_MARKS || !list.every(isMark)) return { ok: false, error: `marks takes a list of up to ${MAX_MARKS} marks: { kind: dot | line | box | label, points: [[x, y], ...] (0 to 1), text? (80 characters) }` }
      h.marks!(list)
      return { ok: true, value: { drawn: list.length } }
    }
    case "compose":
      if (!isText(args[0])) return { ok: false, error: "compose takes the words as text (1 to 4000 characters)" }
      h.compose!(args[0].trim())
      return { ok: true, value: { written: true } }
    case "cursor":
      if (!CURSORS.includes(args[0] as (typeof CURSORS)[number])) return { ok: false, error: `cursor is one of ${CURSORS.join(", ")}` }
      h.cursor!(args[0] as (typeof CURSORS)[number])
      return { ok: true, value: { set: true } }
    case "size":
      if (typeof args[0] !== "number" || !(args[0] >= 0 && args[0] <= 480)) return { ok: false, error: "size takes the panel's height in px, 0 to 480" }
      h.size!(Math.round(args[0]))
      return { ok: true, value: { set: true } }
    case "done":
      h.done!()
      return { ok: true, value: { done: true } }
    case "film":
      return { ok: true, value: h.film!() }
  }
  return { ok: false, error: `${call} isn't answered` }
}
