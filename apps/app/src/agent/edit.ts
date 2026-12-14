// Hand edits (docs/craft-system.md, L): what the person did on the timeline and the picture, written back to the
// composition by the feed's host (POST /host/make {op: "edit"}) as the next version's file, rendered, posted as a new
// version that replaces the one edited, and critiqued like any other render. A game is edited through a recorded
// play (POST /host/play): the play is a watch item that replays its input log, and retuning it replays the same
// inputs through the retuned game.
import { critiqueItem, suiteOf, type CritiqueDeps } from "./critique"
import { correct, editSaid, type TasteDeps } from "./taste"
import type { Item, ListenItem, PlayItem, WatchItem } from "@/model/types"

/** A <Sequence> clip edited on the strip (host/sequences.ts): each on the clips as the ones before it left them */
export type SeqOp =
  | { op: "move"; i: number; from: number; to: number }
  | { op: "split"; i: number; at: number }
  | { op: "delete"; i: number }
  /** a sequence's keyed properties as they now stand: [frame of the sequence, value, ease?] a key (host/sequences.ts) */
  | { op: "keys"; i: number; keys: Record<string, [number, number, ("linear" | "hold" | [number, number, number, number])?][]> }
  /** the footage a sequence holds played at this speed, its length following */
  | { op: "speed"; i: number; speed: number }
  /** a sequence's still placement as it now stands: its <Nudge>'s props */
  | { op: "nudge"; i: number; look: { x?: number; y?: number; scale?: number; rotate?: number; opacity?: number; mirror?: boolean; crop?: [number, number, number, number] } }
  /** a recording made at the timeline, placed as a new sequence holding an <Audio> of its file */
  | { op: "voice"; at: number; frames: number; file: string }
  | { op: "media"; at: number; frames: number; kind: "video" | "image" | "audio"; file: string; after?: number; before?: number }
  /** an effect put on the picture as a new sequence, and an effect clip's kind or amount */
  | { op: "effect"; at: number; frames: number; kind: string; amount: number; parts?: [string, number, number, string?][] }
  | { op: "fx"; i: number; kind?: string; amount?: number }
  /** a text sequence's words, and words put on the picture as a new sequence */
  | { op: "words"; i: number; text: string }
  | { op: "text"; at: number; frames: number; text: string; style?: { place: "top" | "center" | "bottom"; style: Record<string, string | number> } }
  /** the footage a sequence holds played by a speed curve over `source` frames of it, the sequence `frames` long */
  | { op: "curve"; i: number; curve: [number, number][] | null; source: number; frames: number }
  /** how a sequence comes in, goes out or moves throughout: its <Transition>'s in, out or combo, taken off with 0 frames */
  | { op: "edge"; i: number; side: "in" | "out" | "combo"; kind: string; frames: number }
  /** a <Video>'s or an <Audio>'s own level */
  | { op: "level"; i: number; volume: number }
  /** an <Audio> played from a copy of its file with its noise reduced or its voice changed (TL8d); no `of`, its file as it is */
  | { op: "heard"; i: number; file: string; of?: string; denoise?: boolean; voice?: string }
  /** a <Video> played from a copy of its file held steady (TL7k) or with its faces retouched (TL7n); no `of`, `file` as it is */
  | { op: "steady"; i: number; file: string; of?: string; level?: string }
  | { op: "retouch"; i: number; file: string; of?: string; smooth?: number; brighten?: number; slim?: number; eyes?: number }
  /** a <Video>'s own sound taken out: it muted, an <Audio> of its file in a new sequence from `at` for `frames` */
  | { op: "extract"; i: number; at: number; frames: number }

/** a note on the piano roll, in seconds of the render */
export interface RollNote {
  start: number
  length: number
  pitch: number
  velocity: number
}
/** a clip on a listen item's tracks, in seconds of the render: where it starts and ends, how far into its source it
 *  starts, and its gain in dB */
export interface ClipSpan {
  start: number
  end: number
  offset: number
  gainDb: number
}

export interface HandEdit {
  /** the version file a sitting started (detail/timeline/sitting.ts): the host writes into it, not a new one */
  into?: string
  /** frames of the render as it stands, played in order */
  segments?: [number, number][]
  /** a caption moved on the picture: its words and the move in composition pixels */
  nudges?: { text: string; src?: string[]; x: number; y: number; scale?: number; opacity?: number; at?: [number, number, number, number] }[]
  /** a game's top-level numbers retuned */
  tune?: Record<string, number>
  /** the frame the retune takes effect from (the paused frame): the play is the same up to it */
  from?: number
  /** a game's recorded play, replayed through the new version */
  input?: string
  /** <Ad>'s parts moved or trimmed on the strip: each one's new span, in frames of the render as it stands */
  parts?: { i: number; from: number; to: number }[]
  /** a composition's <Sequence>s moved, trimmed, split or deleted on the strip, in order (host/sequences.ts) */
  sequences?: SeqOp[]
  /** a listen item's notes changed on the piano roll: the render's key for each, and the note before and after (none: removed) */
  notes?: { key: string; from: RollNote; to?: RollNote }[]
  /** a listen item's clips changed on its tracks: what each plays, and its span and gain before and after */
  clips?: { src: string; prompt?: string; prompt2?: string; from: ClipSpan; to: ClipSpan }[]
  /** a listen item's buses set on its faders, in dB */
  buses?: Record<string, number>
  /** a listen item's lines reworded: what each said, and its new words */
  lines?: { from: string; to: string }[]
  /** .mid files (base64) imported into a listen item's parts, by the part's name */
  midi?: { part: string; file: string }[]
  /** the render's frame rate and height, so the taste loop reads the cut in seconds and moves in the frame's terms */
  fps?: number
  height?: number
}

const root = (item: Item, items: Item[]) => {
  let cur = item
  for (let guard = 0; guard < 50 && cur.replaces; guard++) cur = items.find((i) => i.id === cur.replaces) ?? cur
  return cur
}

/** The edit rendered and posted as the next version. Resolves once the render is posted; the critique follows. */
export async function handEdit<T extends WatchItem | ListenItem>(d: TasteDeps, item: T, edit: HandEdit): Promise<T> {
  if (!item.source) throw new Error("this render has no composition to write the edit into")
  const res = await fetch("/host/make", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "edit", tsx: item.source, input: item.type === "watch" ? item.input : undefined, ...edit }) })
  if (!res.ok) throw new Error((await res.text()) || `the host answered ${res.status}`)
  const out = (await res.json()) as { tsx: string; media: string; duration: number }
  const items = d.items()
  const first = root(item, items)
  // the version is the file's own number when it has one (NAME-v3.tsx is v3), else the next in the chain
  const counted = items.filter((i) => i.type === item.type && suiteOf(i, items) === suiteOf(item, items)).length + 1
  const n = Number(out.tsx.match(/-v(\d+)\.tsx$/)?.[1]) || counted
  const next: T = {
    ...item,
    id: `${first.id}-v${n}`,
    title: `${first.title}, v${n}`,
    status: "posted",
    // an item only the composition editor held (a render not in the feed) starts a chain here
    ...(items.some((i) => i.id === item.id) ? { replaces: item.id } : { replaces: undefined, id: `${item.project}-${path(out.tsx)}`, title: item.title }),
    when: new Date().toISOString(),
    notes: [],
    comments: [],
    edited: { by: "person", said: shortSaid(edit, edit.fps) },
    source: out.tsx,
    duration: out.duration,
    media: [{ ...(item.media.find((m) => m.kind === "video") ?? item.media[0]), path: out.media }],
  }
  d.addItem(next)
  // a film is critiqued again; a game's play is checked by its own events on the strip
  if (item.type === "watch" && !item.input) void critiqueItem(d, next as WatchItem).catch((e: Error) => console.warn("the edit's critique didn't run:", e.message))
  // a hand edit is a correction: the taste loop reads it against the person's earlier ones
  void correct(d, item, { by: "edit", said: editSaid(edit, edit.fps) }).catch((e: Error) => console.warn("the taste loop didn't run:", e.message))
  return next
}

const path = (tsx: string) => tsx.split("/").pop()!.replace(/\.tsx$/, "")

/** A hand edit in a few words, for the feed's small update: "1.2 s cut · 2 moved · 3 notes". */
export function shortSaid(e: HandEdit, fps = 30): string {
  const cut = e.segments?.length ? e.segments.reduce((n, [a, b]) => n + b - a, 0) / fps : undefined
  return (
    [
      cut !== undefined && `cut to ${cut.toFixed(1)} s`,
      e.nudges?.length && `${e.nudges.length} moved`,
      e.parts?.length && `${e.parts.length} retimed`,
      e.tune && Object.keys(e.tune).length && `${Object.keys(e.tune).length} retuned`,
      e.notes?.length && `${e.notes.length} note${e.notes.length === 1 ? "" : "s"} changed`,
      e.clips?.length && `${e.clips.length} clip${e.clips.length === 1 ? "" : "s"} changed`,
      e.buses && Object.keys(e.buses).length && "mix changed",
      e.lines?.length && `${e.lines.length} line${e.lines.length === 1 ? "" : "s"} changed`,
    ]
      .filter(Boolean)
      .join(" · ") || "edited"
  )
}

/** A play of a game recorded offscreen to the end of its composition, replayed as a render, and posted as a watch
 *  item beside the game. */
export async function recordPlay(d: CritiqueDeps, game: PlayItem): Promise<WatchItem> {
  if (!game.source) throw new Error("this game has no composition to play")
  const res = await fetch("/host/play", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "record", tsx: game.source }) })
  if (!res.ok) throw new Error((await res.text()) || `the host answered ${res.status}`)
  const out = (await res.json()) as { input: string; render: { media: string; duration: number } }
  const n = d.items().filter((i) => i.id.startsWith(`${game.id}-play-`) && !i.replaces).length + 1
  const play: WatchItem = {
    id: `${game.id}-play-${n}`,
    type: "watch",
    title: `${game.title}, play ${n}`,
    project: game.project,
    status: "posted",
    about: [{ composition: game.about[0]?.composition ?? game.game, sequence: "a recorded play" }],
    when: new Date().toISOString(),
    notes: [],
    media: [{ ...game.media[0], path: out.render.media, kind: "video" }],
    component: { template: "review" },
    connection: game.connection,
    duration: out.render.duration,
    source: game.source,
    input: out.input,
  }
  d.addItem(play)
  return play
}
