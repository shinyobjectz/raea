// The timeline (docs/timeline.feature): CapCut's, drawn from the SDK's model. A bar of tools over a ruler and the
// tracks, each with its head; clips are picked, dragged, trimmed by their edges and split, with snapping's line
// where an edge snapped; every edit is one of the SDK's operations, made at once and handed to `onEdit`.
// Comments aren't made here (TL12): a press on the tracks or the ruler moves the playhead and nothing else.
import { memo, type ReactNode, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react"
import Blade from "~icons/solar/scissors-linear"
import Undo from "~icons/solar/undo-left-linear"
import Redo from "~icons/solar/undo-right-linear"
import Trash from "~icons/solar/trash-bin-minimalistic-linear"
import Flag from "~icons/solar/flag-linear"
import Magnet from "~icons/solar/magnet-linear"
import More from "~icons/solar/menu-dots-linear"
import Link from "~icons/solar/link-linear"
import Ruler from "~icons/solar/ruler-linear"
import Fit from "~icons/solar/maximize-square-linear"
import Lock from "~icons/solar/lock-linear"
import Unlocked from "~icons/solar/lock-unlocked-linear"
import Eye from "~icons/solar/eye-linear"
import EyeOff from "~icons/solar/eye-closed-linear"
import Loud from "~icons/solar/volume-loud-linear"
import Muted from "~icons/solar/volume-cross-linear"
import PictureIcon from "~icons/solar/video-frame-linear"
import TextIcon from "~icons/solar/text-square-linear"
import SoundIcon from "~icons/solar/soundwave-linear"
import ExtractIcon from "~icons/solar/music-note-slider-2-linear"
import EffectIcon from "~icons/solar/layers-minimalistic-linear"
import GalleryIcon from "~icons/solar/gallery-add-linear"
import CaptionsIcon from "~icons/solar/subtitles-linear"
import { cn } from "@/lib/cn"
import { DropdownMenu } from "radix-ui"
import AddIcon from "~icons/solar/add-circle-linear"
import Chevron from "~icons/solar/alt-arrow-right-linear"
import PauseIcon from "~icons/solar/pause-bold"
import PlayIcon from "~icons/solar/play-bold"
import Check from "~icons/solar/check-read-linear"
import { menu, menuRow } from "@/shell/rows"
import { portalRoot } from "@/ui/portal"
import { IconButton, Tip } from "@/ui/primitives"
import { KeysRow } from "./Keys"
import { MediaPanel, type Picked } from "./Media"
import { type TrackView, ViewPicker } from "./Views"
import { markAt, rangeOf, setRange, useRange } from "./range"
import { actionOps, attributeOps, type Copied, copyOf, cutAfter, cutBefore, type Drag, dragOp, dropCopies, type Grip, pasteOps, pickOf, withGroup } from "./gesture"
import { apply as applyOp, applyAll, captionLines, type Clip, end, find, type Frames, gridFrames, heard, length as lengthOf, type Op, type Said, speedOf, type Target, timecode, type Timeline, type Track, type Value } from "./sdk"
import type { Stroke } from "./strokes"
import { type Retouch, retouchProps } from "./retouching"
import { sourceSeconds } from "./steady"
import { useVoice } from "@/ui/voice"
import { claimTimeline } from "@/compositions/selection"
import { agentOps, openTimeline, touched } from "./agent"
import { CurvesWorkspace } from "./curves"
import { workspaceNameOf } from "@/model/workspace"
import { usePalette } from "./palette"
import { colourAsked } from "./pick"
import type { Live } from "../detail/clock"
import { playheadAt, useLivePlayhead } from "./livePlayhead"
import { fileUrl, ownSoundUrl } from "./sounds"
import { mediaUrl } from "@/model/data"
import type { VoiceWant } from "./Voice"
import { isView, said } from "./send"
import { type Action, actionOf, KEYS } from "./shortcuts"
import { type Controller, type Edited, keepHeights, keepSitting, keptHeights, sittingFor, useTimeline } from "./state"
import { againIn, type Asked, askedOf } from "./again"
import { maxPanel, pageTo, reveal, tracksHeight, wheelPlan } from "./navigate"
import { ZoomBar, type ZoomBarApi } from "./ZoomBar"
import { TracksBar } from "./TracksBar"
import { PanelEdge } from "./PanelEdge"
import { usePanelHeight } from "@/ui/resize"
import { osWords } from "@/lib/machine"

/** the heads' width: the icon, the lock and the eye or mute leave the name about 60 px, so "Track 12" reads whole.
 *  At 112 every head read "Track…", and once the tracks scroll the name is what says which ones you are looking at */
const HEAD = 132
const ROW = 40
/** a track's height goes from a line to this (TL1c) */
const LOW = 18
const HIGH = 160
const TALL = 76
const RULER = 22
/** A ruler tick's words, as an editor's: m:ss on a whole second, its frame within the second between (15f), where
 *  every tick said mm:ss:ff (00:01:00 read as a minute). The playhead's time keeps the whole timecode. */
/** A film's scene as read off it (sdk/timeline read.ts: id scene-N, named "Scene N"), not yet named by anyone. */
export const autoNamed = (c: { id: string; name?: string }) => {
  const n = /^scene-(\d+)$/.exec(c.id)?.[1]
  return !!n && c.name === `Scene ${n}`
}
/** A clip whose name is its track's (a sound's stems: track "bass", clip "bass"): the track's head already says it. */
export const namedAsTrack = (c: { name?: string }, k: { name?: string }) => !!c.name && c.name === k.name

export function rulerLabel(f: number, fps: number): string {
  const whole = Math.round(fps)
  const at = Math.max(0, Math.round(f))
  if (at % whole) return `${at % whole}f`
  const s = at / whole
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`
}

/** collapsed, the ruler is a scrubber this tall, in one row with the toggle */
const SCRUB = 32
/** the most the strip zooms in, px a frame */
const MOST_ZOOM = 24
/** how near an edge snaps, in px (TL4b) */
const REACH = 8
/** a clip's edge takes a trim this far in, in px */
const GRIP = 7
/** a clip carried within this many px of the tracks' top or bottom edge scrolls them, at most this many px a frame */
const EDGE = 16
const EDGE_STEP = 16
/** a carrying pointer, as much of its event as a drag step reads */
type Held = Pick<PointerEvent, "clientX" | "clientY" | "metaKey" | "ctrlKey" | "altKey">
/** the keys a collapsed timeline still answers: the playhead's, play, and the export's range */
const NAVIGATION = new Set<Action>(["play", "frame-back", "frame-on", "frames-back", "frames-on", "cut-before", "cut-after", "first", "last", "mark-in", "mark-out", "range-clear"])
const ICON: Record<string, typeof PictureIcon> = { main: PictureIcon, overlay: PictureIcon, text: TextIcon, sound: SoundIcon, effect: EffectIcon }
const HUE: Record<string, string> = { main: "bg-accent/25 ring-accent/50", overlay: "bg-sky-400/20 ring-sky-400/40", text: "bg-amber-400/20 ring-amber-400/40", sound: "bg-emerald-400/20 ring-emerald-400/40", effect: "bg-fuchsia-400/20 ring-fuchsia-400/40" }

export function TimelineEditor({
  source,
  time,
  live,
  onSeek,
  onEdit,
  playing,
  onToggle,
  transport,
  onSend,
  controller,
  beats,
  lanes,
  ready,
  project,
  cover,
  onPreview,
  comments,
  onComment,
  content,
  views,
  speech,
  item,
  length,
  files,
  tsx,
  film,
  size,
  keep,
  panel,
  className,
}: {
  /** which kind of item's timeline this is: the tracks area's height the person drags it to is kept for each kind */
  panel?: "watch" | "listen" | "scene" | "item"
  /** the film's media (raea's media/ path), for a film cut here: its own sound, taken out onto a sound track, can be
   *  worked on there (TL8d) */
  film?: string
  /** what is said in it (TL7c): given, the bar has Captions, which makes caption clips of the words, transcribing
   *  first when there are none yet. `words` are its transcript's, in frames of the film as rendered (a film cut here
   *  says them where its clips now play them), null until transcribed */
  speech?: { words: Said[] | null; transcribing?: boolean; failed?: string; transcribe?: () => void }
  /** the film's size, in px: a mask chosen on a clip starts round on it (TL7f) */
  size?: { w: number; h: number }
  /** how long it runs when that is past its last clip (a scene's animation runs on after its sequences end) */
  length?: Frames
  /** the timeline as it was read: edits start from it, and a new one starts a new history */
  source: Timeline
  /** the feed item this is the timeline of: an agent reading the open timeline is told which (TL9c) */
  item?: { id: string; title?: string; /** its project: the curves saved in its workspace are offered here (TL5c) */ project?: string }
  /** the playhead, in frames */
  time: Frames
  /** where the playhead is at every frame the window draws while it plays (clock.ts Live, in frames): `time` moves four
   *  times a second, and the playhead drawn from it alone stepped a quarter second at a time */
  live?: Live
  onSeek: (frame: Frames) => void
  /** an edit made: its operations, and the timeline before and after */
  onEdit?: (e: Edited) => void
  playing?: boolean
  onToggle?: () => void
  /** the timeline is the transport too (Shane 11-15: one row under the picture, not two with two clocks): play stands
   *  first in the bar, and `tail` (the loudness, the film's own menu) last. Collapsed, they share the scrubber's row */
  transport?: { tail?: ReactNode; /** the item's own rows (a film's folder, CapCut) in the bar's one ⋯, after its modes */ more?: ReactNode }
  /** the standing edits not yet sent, applied and handed to the agent (TL9b); a refusal is said in the bar */
  onSend?: (steps: Edited[], now: Timeline) => Promise<void>
  /** what drives the timeline, when it isn't the editor's own model (a composition's sequences, through the host) */
  controller?: Controller
  /** the sound's beats, in frames: ticks on the ruler that edges snap to (TL8b) */
  beats?: Frames[]
  /** lanes under the tracks that only draw (a plugin's: raea docs/timeline.feature TL1c, TL11a): each is given the
   *  width its time runs across, and a press on one moves the playhead */
  lanes?: { id: string; title: string; height: number; render: (width: number) => React.ReactNode }[]
  /** the ranges ready to play (the player's buffer, or frames kept), drawn as a bar on the ruler (TL10b) */
  ready?: [Frames, Frames][]
  /** the preview axis (TL2d): the frame under the pointer to show in the picture, or none when it leaves */
  onPreview?: (frame: Frames | undefined) => void
  /** the viewer's comments, each a marker on the ruler at its moment; a click opens it in the viewer (TL12b) */
  /** what a clip shows of itself (its frames, its waveform), drawn under its name: given the clip, its box in px, and
   *  what its track's switcher shows (one of `views`' ids, when the track has them) */
  content?: (clip: Clip, track: Track, width: number, height: number, view?: string) => React.ReactNode
  /** what a track's clips can show, picked by the switcher on its head (TL1c): the first is shown until another is */
  views?: (track: Track) => TrackView[] | undefined
  comments?: { id: string; at: Frames; color: string; line: string }[]
  onComment?: (id: string) => void
  /** the film's poster, on the main track's head (TL1d): a click makes the frame at the playhead the poster */
  cover?: { src?: string | null; set: () => void }
  /** the project a recording made here is kept in (its attachments): given, the bar has Record (TL8b) */
  project?: string
  /** the project's files can be added from Media (TL3j): into a composition's code, or over a film cut here */
  files?: "composition" | "film"
  /** the composition's file, when it is one: a sound's copy is made from its media folder and kept there (TL8d) */
  tsx?: string
  /** what this sitting is kept by when the editor is left (its item and what it was read from): opened again, the
   *  edits are there as they were left, sent or still waiting (TL9b). A controller's edits are in its code already */
  keep?: string
  className?: string
}) {
  // the sitting kept for this item when it was last left, else a new one
  const [sitting] = useState(() => sittingFor(controller ? undefined : keep))
  const own = useTimeline(source, onEdit, sitting.hist)
  // a composition's sequences are driven through the host (seq.ts); the picks and the tool stay the editor's
  const s = controller ? { ...own, ...controller } : own
  // what Send carries: each standing step not sent yet (a step sent is its operations, kept in the sitting; an undo
  // takes a step away, and an edit after it is a new one)
  const [sending, setSending] = useState<"going" | string | undefined>(sitting.error)
  // (the source read again, as a composition's is after its edits land: a send that failed is tried afresh)
  const read = useRef(source)
  useEffect(() => {
    if (read.current === source) return
    read.current = source
    sitting.error = undefined
    setSending((x) => (x === "going" ? x : undefined))
  }, [source, sitting])
  // the operations an agent made here (TL9c): a step of only these is told as the agent's own when sent
  const agentMade = useRef(sitting.agent)
  const unsent = s.steps
    .filter((x) => !sitting.sent.has(x.ops) && x.ops.some((o) => !isView(o)))
    .map((x): Edited => (x.ops.every((o) => isView(o) || agentMade.current.has(o)) ? { ...x, by: "agent" } : x))
  /** The steps given to `onSend`, marked sent while they go (so leaving meanwhile doesn't send them again), and
   *  unmarked with why when they couldn't be. */
  const sendSteps = async (steps: Edited[], now: Timeline, to: NonNullable<typeof onSend>) => {
    for (const x of steps) sitting.sent.add(x.ops)
    sitting.error = undefined
    try {
      await to(steps, now)
    } catch (e) {
      for (const x of steps) sitting.sent.delete(x.ops)
      sitting.error = (e as Error).message || "It couldn't be sent"
      throw e
    }
  }
  const send = async () => {
    if (!onSend || !unsent.length || sending === "going") return
    setSending("going")
    try {
      await sendSteps(unsent, s.real, onSend)
      setSending(undefined)
    } catch {
      setSending(sitting.error)
    }
  }
  // leaving with edits unsent sends them, as Send would (a composition's sitting finishes its version as it is left:
  // sitting.ts): Back, the review's Send and Esc all close the item. The sitting is kept for when it is opened again.
  // (Put off a moment: React's strict mode, in development, takes every effect down and up again at mount)
  const leave = useRef({ unsent, real: s.real, onSend, history: own.history, keep, controller })
  leave.current = { unsent, real: s.real, onSend, history: own.history, keep, controller }
  const leaving = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => {
    clearTimeout(leaving.current)
    return () => {
      leaving.current = setTimeout(() => {
        const { unsent, real, onSend, history, keep, controller } = leave.current
        if (controller) return
        sitting.hist = history
        if (keep) keepSitting(keep, sitting)
        if (onSend && unsent.length) void sendSteps(unsent, real, onSend).catch((e: Error) => console.warn("a timeline's edits weren't sent as it was left; they wait in it:", e.message))
      })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as the editor is left
  }, [])
  // an agent's edits (editor_edit, TL9c) are made here as the person's are: the same operations through the same
  // run, so they land in this sitting's history, undo takes them back and Send carries them. Each one rings the clips
  // it touched and is said in the bar, so the person sees it happen
  const [agentDid, setAgentDid] = useState<{ line: string; ids: Set<string>; n: number }>()
  const hand = useRef({ s, time, unsent: unsent.length, item })
  hand.current = { s, time, unsent: unsent.length, item }
  useEffect(
    () =>
      claimTimeline({
        read: () => openTimeline(hand.current.s.real, { frame: hand.current.time, picked: hand.current.s.picked, unsent: hand.current.unsent, item: hand.current.item }),
        apply: (e) => {
          const { s } = hand.current
          const ops = agentOps(s.real, e)
          if (!ops) return undefined
          const before = s.real
          const r = applyAll(before, ops)
          if (r.refused && r.timeline === before) throw new Error(r.refused.why)
          for (const op of ops) agentMade.current.add(op)
          const why = s.run(ops)
          const made = r.refused ? ops.slice(0, ops.indexOf(r.refused.op)) : ops
          const line = made.map((op) => said(op, before, r.timeline)).join("; ")
          setAgentDid((d) => ({ line, ids: new Set(touched(before, r.timeline)), n: (d?.n ?? 0) + 1 }))
          return why ? `${line}. The rest was refused: ${why}` : line
        },
      }),
    [],
  )
  // the line stays a few seconds after the last edit; the rings play once
  useEffect(() => {
    if (!agentDid) return
    const off = setTimeout(() => setAgentDid(undefined), 6000)
    return () => clearTimeout(off)
  }, [agentDid])
  const t = s.timeline
  // while a drag passes, the bar and the picked clip's row are the ones drawn before it (TL13a): nothing in them can be
  // used mid-drag, and drawing them again each step was most of a step's work in raea's window. A step that is refused
  // passes nothing, so they are drawn again to say why
  const drawn = useRef<Record<string, ReactNode>>({})
  const still = (k: string, draw: () => ReactNode) => (t !== s.real && k in drawn.current ? drawn.current[k] : (drawn.current[k] = draw()))
  const total = Math.max(lengthOf(t), length ?? 0, 1)
  // the range an export renders (TL2f), in frames: its In, and its Out (the end, when it has none)
  const range = useRange(item?.id)
  const marked = range && { from: Math.round((range.from ?? 0) * t.fps), to: range.to !== undefined ? Math.round(range.to * t.fps) : total }
  const rangeDrag = useRef<"from" | "to">(undefined)
  // the strip scrolls through time; inside it, under the ruler, `rows` scrolls the tracks up and down, and `heads`
  // is moved with it (Shane 11-14: "how do i scroll or navigate when it gets too long")
  const scroller = useRef<HTMLDivElement>(null)
  const rows = useRef<HTMLDivElement>(null)
  const heads = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  // px a frame; unset fits the whole timeline in the strip's width
  const [zoom, setZoom] = useState<number>()
  // the length the fit is for: it holds while clips get shorter (the strip doesn't re-zoom under the pointer on a
  // trim or a delete), grows when the film does, and is taken again when Fit is asked for or another film is read
  const [fitFor, setFitFor] = useState(total)
  useEffect(() => setFitFor((f) => Math.max(f, total)), [total])
  // (a composition is read again after each of its edits: that isn't another film)
  const standing = useRef(0)
  standing.current = s.steps.length
  useEffect(() => void (standing.current === 0 && setFitFor(Math.max(lengthOf(source), length ?? 0, 1))), [source, length])
  // put away (Shane 11-13: "collapse to a custom scrubber timeline only if i wanted it out of the way or resize
  // handle on the top edge"): the ruler alone, which only ever seeks; kept for the next film
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem("raea.timeline.collapsed") === "1"
    } catch {
      return false
    }
  })
  // where the strip was scrolled when it was put away, and the playhead then: opened again, it is there at the zoom it
  // had, unless the scrubber moved the playhead meanwhile, which is then brought into view (N5)
  const leftWhenShut = useRef(0)
  const timeWhenShut = useRef(time)
  const collapse = (v: boolean) => {
    if (v === collapsed) return
    // (nothing stays picked under tracks that can't be seen: a key can't act on what isn't there)
    if (v) {
      s.setPicked([])
      leftWhenShut.current = scroller.current?.scrollLeft ?? 0
      timeWhenShut.current = time
    }
    setCollapsed(v)
    try {
      localStorage.setItem("raea.timeline.collapsed", v ? "1" : "0")
    } catch {
      // kept for this sitting only
    }
  }
  const fit = width > 0 ? Math.max(0.01, (width - 24) / Math.max(fitFor, total)) : 1
  // collapsed, the scrubber is the whole film whatever the zoom (kept for when it opens)
  const ppf = collapsed ? fit : (zoom ?? fit)
  // the playhead's line and the scrubber's played part, placed at every frame while it plays (livePlayhead.ts)
  const head = useLivePlayhead({ time, ppf, playing: !!playing, live })
  /** The playhead's frame now: the live one while it plays. */
  const here = () => Math.round(playheadAt(time, !!playing, live))
  useLayoutEffect(() => {
    const el = scroller.current
    if (collapsed || !el) return
    if (leftWhenShut.current) el.scrollLeft = leftWhenShut.current
    const to = time !== timeWhenShut.current ? reveal(time * ppf, el.scrollLeft, el.clientWidth) : undefined
    if (to !== undefined) el.scrollLeft = to
    // eslint-disable-next-line react-hooks/exhaustive-deps -- as it is opened
  }, [collapsed])
  const [line, setLine] = useState<Target>()
  const drag = useRef<{ d: Drag; x: number; y: number; moved: boolean; /** the pointer that pressed: the clip's element made again mid-drag takes its capture back (catch, below) */ pointer?: number; /** each track's top and bottom on screen when the drag began, and how far the tracks were scrolled: the track under the pointer is found from these, with no question asked of the page at each step (TL13a) */ rows?: { id: string; top: number; bottom: number }[]; scrolled?: number; /** the tracks' room on screen when the drag began: the pointer counts as inside it, so a clip only goes to a track that shows */ room?: { top: number; bottom: number }; /** the track the clip is carried to now */ row?: string; /** the last move's pointer and keys: when the tracks scroll under a held clip, it is carried again from there */ last?: Held }>(undefined)
  // a held clip near the tracks' top or bottom edge, or past it, scrolls them, a frame at a time (rollOn)
  const rolling = useRef<number>(undefined)
  const scrub = useRef(false)
  const sizing = useRef<{ id: string; y: number; from: number }>(undefined)
  // each track's height as the person dragged it or double-clicked its head: how the timeline is seen, not an edit (it
  // was one step of undo, and was written into an item's saved data). Kept for the page's life by what the editor was
  // opened on (state.ts keptHeights); a height in the model (the agent's, a posted item's) stays the default
  const heightKey = keep ?? item?.id
  const [heights, setHeights] = useState(() => keptHeights(heightKey))
  useEffect(() => void (heightKey && keepHeights(heightKey, heights)), [heightKey, heights])
  const hOf = (k: Track) => heights[k.id] ?? k.height ?? ROW
  const setHeight = (id: string, h: number) => setHeights((m) => (m[id] === h ? m : { ...m, [id]: h }))
  // what each track's clips show (TL1c): picked on its head, kept for this track and for the next film's track of
  // its kind (the frames on the main track, say, until the energy is picked)
  const [shows, setShows] = useState<Record<string, string>>({})
  const kindShows = useRef<Record<string, string>>(
    (() => {
      try {
        return JSON.parse(localStorage.getItem("raea.timeline.views") ?? "{}") as Record<string, string>
      } catch {
        return {}
      }
    })(),
  )
  const viewOf = (k: Track) => {
    const vs = views?.(k)
    if (!vs?.length) return undefined
    const ready = vs.filter((v) => !v.make)
    const want = shows[k.id] ?? kindShows.current[k.kind]
    return { all: vs, now: (ready.find((v) => v.id === want) ?? ready[0] ?? vs[0]).id }
  }
  const pickView = (k: Track, id: string) => {
    setShows((m) => ({ ...m, [k.id]: id }))
    kindShows.current = { ...kindShows.current, [k.kind]: id }
    try {
      localStorage.setItem("raea.timeline.views", JSON.stringify(kindShows.current))
    } catch {
      // kept for this sitting only
    }
  }
  // the tracks area's height as the person left it under this kind of item (PanelEdge): undefined, it sizes itself
  const panelH = usePanelHeight(`timeline.${panel ?? "item"}`)
  // a sound's level line being dragged: the clip's height is 0 to twice as loud
  const leveling = useRef<{ id: string; y: number; from: number; h: number }>(undefined)
  const levelAt = (g: { y: number; from: number; h: number }, y: number) => Math.round(Math.min(2, Math.max(0, g.from + ((g.y - y) / Math.max(1, g.h)) * 2)) * 100) / 100
  // a text clip's words edited where it is: a double-click, then Enter (TL7c)
  const [wording, setWording] = useState<string>()
  // a transition picked on the strip: its kind and length are set in its own row
  const { transitions: kinds, tracks: trackKinds, effects, texts, tools: presets, snaps: grids } = usePalette()
  // words put on the picture at the playhead for three seconds, in one of the palette's styles (TL7c)
  const addText = (kind: string) => {
    const style = texts.find((x) => x.kind === kind)
    if (!style) return
    const taken = new Set(s.real.tracks.flatMap((k) => k.clips.map((c) => c.id)))
    let n = 1
    while (taken.has(`text-${n}`)) n++
    s.run([{ op: "add", kind: "text", clip: { id: `text-${n}`, kind: "text", name: "Text", props: { text: style.kind, style: JSON.stringify(style) }, start: Math.max(0, Math.round(time)), length: Math.round(3 * s.real.fps) } }])
  }
  // captions made from what is said (TL7c, CapCut's auto captions): the words as this timeline says them now, in
  // lines on a caption track of their own, one edit. With no transcript yet, Captions transcribes first and makes
  // them once the words come
  const madeCaptions = s.real.tracks.some((k) => k.clips.some((c) => c.props?.said === true))
  // a film whose render has captions of its own has them in its frames already
  const ownCaptions = s.real.tracks.some((k) => k.clips.some((c) => c.kind === "caption"))
  const [captionsWanted, setCaptionsWanted] = useState(false)
  const makeCaptions = (words: Said[]) => {
    const style = texts.find((x) => x.kind === "caption") ?? texts[0]
    const lines = captionLines(controller ? words : heard(s.real, words), s.real.fps)
    if (style && lines.length) s.run([{ op: "captions", lines, style }])
  }
  const captions = () => {
    if (!speech) return
    if (speech.words?.length) return makeCaptions(speech.words)
    setCaptionsWanted(true)
    speech.transcribe?.()
  }
  useEffect(() => {
    if (!captionsWanted || speech?.transcribing) return
    // a transcript that failed: said on the button, and pressed again to try again
    if (speech?.failed) return setCaptionsWanted(false)
    if (!speech?.words) return
    setCaptionsWanted(false)
    if (speech.words.length) makeCaptions(speech.words)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- made once, when the words the press asked for come
  }, [captionsWanted, speech?.words, speech?.transcribing])
  // a recording made here (TL8b): it starts at the playhead with the picture playing, and stopped it is a clip on
  // a sound track where it began, named by what was said
  // the beats turned off by hand (TL8b): drawn dim, and nothing snaps to them
  const [beatsOff, setBeatsOff] = useState<Set<number>>(() => new Set())
  const beatsOn = useMemo(() => beats?.filter((f) => !beatsOff.has(f)), [beats, beatsOff])
  // what edges snap to beside the clips: the beats left on, and each plugin's grid (TL11a)
  const gridLength = lengthOf(source)
  const snapsOn = useMemo(() => [...(beatsOn ?? []), ...grids.flatMap((g) => gridFrames(g, source.fps, gridLength))], [beatsOn, grids, source.fps, gridLength])
  // what a handler that waited acts on: the timeline as it stands when it lands, never the render it was made in (an
  // action on the host, a recording being heard). Edits made meanwhile stay, and new clips' ids are taken from it
  const latest = () => hand.current.s
  /** `ops` made as one step; refused, why is said beside the control that asked as well as in the bar. */
  const edit = (ops: Op[]) => {
    const why = latest().run(ops)
    if (why) throw new Error(why)
  }
  // the bar's word when an action's answer found its clip gone (again.ts), until the next edit
  const [notice, setNotice] = useState<string>()
  useEffect(() => setNotice(undefined), [s.steps.length])
  /** An action's answer put on the clip it was asked for, found again as the timeline now stands (again.ts): refused,
   *  and said in the bar and beside the control, when it is gone or can't be told apart from another. */
  const landOn = (asked: Asked, set: (id: string) => Op[]) => {
    const at = againIn(latest().real, asked, !!controller)
    if ("why" in at) {
      setNotice(at.why)
      throw new Error(at.why)
    }
    edit(set(at.id))
  }
  const recAt = useRef<number | null>(null)
  const voice = useVoice(
    project ?? "",
    (n) => {
      const from = recAt.current ?? Math.max(0, Math.round(time))
      recAt.current = null
      const { real } = latest()
      const taken = new Set(real.tracks.flatMap((k) => k.clips.map((c) => c.id)))
      let k = 1
      while (taken.has(`voice-${k}`)) k++
      latest().run([{ op: "add", kind: "sound", clip: { id: `voice-${k}`, kind: "audio", name: n.text ? n.text.slice(0, 48) : `Voice ${k}`, props: { file: n.path ?? n.name, attachment: n.name, ...(n.text && { said: n.text }) }, start: from, length: Math.max(1, Math.round(n.duration * real.fps)) } }])
    },
    { quiet: true },
  )
  const recording = voice.state.kind === "recording"
  const record = () => {
    if (recording) {
      if (playing) onToggle?.()
      return void voice.stop()
    }
    recAt.current = Math.max(0, Math.round(time))
    void voice.start()
    if (!playing) onToggle?.()
  }
  // an effect put on the picture at the playhead for three seconds, a clip of its own (TL7b)
  const addEffect = (kind: string) => {
    const e = effects.find((x) => x.kind === kind)
    if (!e) return
    const taken = new Set(s.real.tracks.flatMap((k) => k.clips.map((c) => c.id)))
    let n = 1
    while (taken.has(`effect-${n}`)) n++
    s.run([{ op: "add", kind: "effect", clip: { id: `effect-${n}`, kind: "effect", name: e.title, props: { effect: e.kind, amount: 1, ...(e.parts && { parts: JSON.stringify(e.parts) }) }, start: Math.max(0, Math.round(time)), length: Math.round(3 * s.real.fps) } }])
  }
  // a file of the project's at the playhead (TL3j): footage and stills on a composition's main track (in at the cut
  // nearest the playhead, the magnet moving the rest on), over the picture of a film cut here (its own cut is its
  // scenes), a sound on a sound track; a still 3 s, as CapCut's. Answers why not, when it is refused
  const [media, setMedia] = useState(false)
  const addMedia = (m: Picked, at: Frames = time) => {
    const { real, run } = latest()
    const taken = new Set(real.tracks.flatMap((k) => k.clips.map((c) => c.id)))
    let n = 1
    while (taken.has(`file-${n}`)) n++
    const length = m.kind === "image" ? Math.round(3 * real.fps) : Math.max(1, Math.round(m.seconds * real.fps))
    const kind = m.kind === "audio" ? "sound" : files === "composition" && real.tracks.some((k) => k.kind === "main") ? "main" : "overlay"
    return run([{ op: "add", kind, clip: { id: `file-${n}`, kind: m.kind, name: m.name, start: Math.max(0, Math.round(at)), length, ...(m.kind !== "image" && { in: 0, source: length }), props: { asset: m.file, path: m.path } } }])
  }
  // a text's words read aloud (TL7j, CapCut's text to speech): a voice of them made on the host once, a sound of the
  // project's laid on a sound track from where the text starts, as a file from Media is
  const readAloud =
    project && files
      ? async (c: Clip) => {
          // (a text clip's words are its name, as the SDK reads and writes them)
          const text = (c.name ?? "").replace(/\s+/g, " ").trim()
          const r = await fetch("/host/read-aloud", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ workspace: workspaceNameOf(project), project, text }) })
          if (!r.ok) throw new Error((await r.text()) || "The words couldn't be read aloud")
          const got = (await r.json()) as { path: string; file: string; seconds: number }
          const why = addMedia({ kind: "audio", name: `“${text.length > 40 ? `${text.slice(0, 39)}…` : text}”`, path: got.path, file: got.file, seconds: got.seconds }, c.start)
          if (why) throw new Error(why)
        }
      : undefined
  // a sound's noise reduced and its voice changed (TL8d, CapCut's Reduce noise and Voice changer): a copy of its own
  // sound made on the host, which the clip then plays (sounds.ts); both off, its own again. In a composition the copy
  // is made from its <Audio>'s file and kept in its media folder, and the <Audio> plays it (host/sequences.ts heard)
  const ownFile = (c: Clip, kind = "audio") => (files === "composition" && tsx && c.kind === kind && typeof c.props?.file === "string" ? c.props.file : undefined)
  // a composition's <Video>: the file it plays now (its retouched copy, else its steadied one, else its own), which a
  // cutout's mattes are made of; while it wears them, what it plays can't change under them
  const playsNow = (c: Clip, file: string) => [c.props?.retouched, c.props?.steadied].find((x): x is string => typeof x === "string" && !!x) ?? file
  const UNDER_CUTOUT = "It wears a cutout made of what it plays: take the cutout off first, then change it, and cut it out again"
  const cutOut = (c: Clip) => typeof c.props?.matted === "string" && !!c.props.matted
  const changeVoice = async (c: Clip, want: VoiceWant) => {
    if (!want.denoise && !want.voice) return edit([{ op: "set", id: c.id, set: { props: { denoise: false, voice: "", voiced: "" } } }])
    const asked = askedOf(c)
    const file = ownFile(c)
    const url = !file && project && ownSoundUrl(c, project, film)
    if (!project || (!file && !url)) throw new Error("This sound's file isn't here to work on")
    const r = await fetch("/host/voice-change", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ workspace: workspaceNameOf(project), project, ...(file ? { tsx, file } : { url }), denoise: want.denoise, voice: want.voice }) })
    if (!r.ok) throw new Error((await r.text()) || "The sound couldn't be worked on")
    const got = (await r.json()) as { path: string }
    landOn(asked, (id) => [{ op: "set", id, set: { props: { denoise: want.denoise, voice: want.voice, voiced: got.path } } }])
  }
  const voiceOf = (c: Clip, k: Track) => (k.kind === "sound" && project && (files === "film" ? ownSoundUrl(c, project, film) : ownFile(c)) ? changeVoice : undefined)
  // footage held steady (TL7k, CapCut's Stabilize): its shake found by the host over the part of its file it shows,
  // the moves kept as a file of the project's that the player wears (steady.ts); off, as shot. In a composition its
  // <Video>'s whole file is read and raea renders a steadied copy, which the <Video> plays (host/sequences.ts steady)
  const pictureOf = (c: Clip, k: Track) => (c.kind !== "video" || !project ? null : typeof c.props?.path === "string" ? fileUrl(project, c.props.path) : k.kind === "main" && film ? mediaUrl(film) : null)
  const stabiliseClip = async (c: Clip, level: string) => {
    const asked = askedOf(c)
    const file = ownFile(c, "video")
    if (file && project) {
      // (a retouch is made from the steadied copy, so what is under it can't change while it is on)
      if (typeof c.props?.retouched === "string" && c.props.retouched) throw new Error("Its retouch was made from its steadied picture: take Retouch off first, then change Stabilise, and retouch it again")
      if (cutOut(c)) throw new Error(UNDER_CUTOUT)
      if (!level) return edit([{ op: "set", id: c.id, set: { props: { stabilise: "", steadied: "", stabiliseZoom: 1 } } }])
      const r = await fetch("/host/stabilise", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ workspace: workspaceNameOf(project), project, tsx, file, level }) })
      if (!r.ok) throw new Error((await r.text()) || "Its shake couldn't be read")
      const got = (await r.json()) as { zoom: number; copy?: string }
      const copy = got.copy
      if (!copy) throw new Error("The host made no steadied copy of it")
      return landOn(asked, (id) => [{ op: "set", id, set: { props: { stabilise: level, steadied: copy, stabiliseZoom: got.zoom } } }])
    }
    if (!level) return edit([{ op: "set", id: c.id, set: { props: { stabilise: "", stabilised: "", stabiliseZoom: 1 } } }])
    const k = s.real.tracks.find((x) => x.clips.some((y) => y.id === c.id))
    const url = k && pictureOf(c, k)
    if (!url || !project) throw new Error("This clip's picture isn't here to read")
    const fps = s.real.fps, from = (c.in ?? 0) / fps
    const r = await fetch("/host/stabilise", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ workspace: workspaceNameOf(project), project, url, from, to: from + (c.shows ?? c.length * speedOf(c)) / fps, level }) })
    if (!r.ok) throw new Error((await r.text()) || "Its shake couldn't be read")
    const got = (await r.json()) as { path: string; zoom: number }
    landOn(asked, (id) => [{ op: "set", id, set: { props: { stabilise: level, stabilised: got.path, stabiliseZoom: got.zoom } } }])
  }
  const stabiliseOf = (c: Clip, k: Track) => ((files === "film" ? pictureOf(c, k) : ownFile(c, "video")) ? stabiliseClip : undefined)
  // footage cut out (TL7l, CapCut's Auto cutout): each frame of the part of its file it shows matted by Apple's Vision
  // on the host, kept as files of the project's that the player wears as the top of its mask (mattes.ts); off, whole.
  // In a composition the whole of what its <Video> plays is matted into its media folder, and the <Video> wears the
  // mattes as its matte prop (host/sequences.ts cutout)
  const cutoutOf = async (c: Clip, file: string, ask: Record<string, unknown>, more: Record<string, Value> = {}) => {
    const asked = askedOf(c)
    const r = await fetch("/host/matte", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ workspace: workspaceNameOf(project!), project, tsx, file: playsNow(c, file), ...ask }) })
    if (!r.ok) throw new Error((await r.text()) || "It couldn't be cut out")
    const got = (await r.json()) as { path: string; matte?: { fps: number; every: number; count: number } }
    const m = got.matte
    if (!m) throw new Error("The host made no mattes for it to wear")
    landOn(asked, (id) => [{ op: "set", id, set: { props: { matte: String(ask.kind), matted: got.path, matteFps: m.fps, matteEvery: m.every, matteCount: m.count, ...more } } }])
  }
  const matteClip = async (c: Clip, kind: string) => {
    if (!kind) return edit([{ op: "set", id: c.id, set: { props: { matte: "", matted: "" } } }])
    const asked = askedOf(c)
    const file = ownFile(c, "video")
    if (file && project) return cutoutOf(c, file, { kind })
    const k = s.real.tracks.find((x) => x.clips.some((y) => y.id === c.id))
    const url = k && pictureOf(c, k)
    if (!url || !project) throw new Error("This clip's picture isn't here to cut out")
    const fps = s.real.fps, from = (c.in ?? 0) / fps
    const r = await fetch("/host/matte", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ workspace: workspaceNameOf(project), project, url, from, to: from + (c.shows ?? c.length * speedOf(c)) / fps, kind }) })
    if (!r.ok) throw new Error((await r.text()) || "It couldn't be cut out")
    const got = (await r.json()) as { path: string }
    landOn(asked, (id) => [{ op: "set", id, set: { props: { matte: kind, matted: got.path } } }])
  }
  const matteOf = (c: Clip, k: Track) => ((files === "film" ? pictureOf(c, k) : ownFile(c, "video")) ? matteClip : undefined)
  // footage cut out by what is brushed over it (TL7m): the strokes and the second of its file under the playhead to
  // the host, which follows what they pick out through the clip
  const brushClip = async (c: Clip, into: Frames, strokes: Stroke[]) => {
    const asked = askedOf(c)
    const file = ownFile(c, "video")
    // (a composition's strokes are on its frame, which a <Video> filling it shares)
    if (file && project) {
      const at = Math.round(sourceSeconds(c, into, s.real.fps) * 10000) / 10000
      return cutoutOf(c, file, { kind: "brushed", at, strokes }, { brushAt: at, brushStrokes: JSON.stringify(strokes) })
    }
    const k = s.real.tracks.find((x) => x.clips.some((y) => y.id === c.id))
    const url = k && pictureOf(c, k)
    if (!url || !project) throw new Error("This clip's picture isn't here to cut out")
    const fps = s.real.fps, from = (c.in ?? 0) / fps, at = Math.round(sourceSeconds(c, into, fps) * 10000) / 10000
    const r = await fetch("/host/matte", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ workspace: workspaceNameOf(project), project, url, from, to: from + (c.shows ?? c.length * speedOf(c)) / fps, kind: "brushed", at, strokes }) })
    if (!r.ok) throw new Error((await r.text()) || "It couldn't be cut out")
    const got = (await r.json()) as { path: string }
    // (a prop is a number, a string or a list of numbers: the strokes go as their JSON)
    landOn(asked, (id) => [{ op: "set", id, set: { props: { matte: "brushed", matted: got.path, brushAt: at, brushStrokes: JSON.stringify(strokes) } } }])
  }
  const brushOf = (c: Clip, k: Track) => ((files === "film" ? pictureOf(c, k) : ownFile(c, "video")) ? brushClip : undefined)
  // its faces retouched (TL7n, CapCut's Retouch): the host retouches each frame of the part of its file it shows into a
  // copy of the project's, with that part's sound, which the player shows in its place; off, its picture as shot. In a
  // composition its <Video>'s whole file (or its steadied copy, when it is held steady) is retouched into its media
  // folder, and the <Video> plays the copy (host/sequences.ts retouch)
  const retouchClip = async (c: Clip, want: Retouch | undefined) => {
    if (ownFile(c, "video") && cutOut(c)) throw new Error(UNDER_CUTOUT)
    if (!want) return edit([{ op: "set", id: c.id, set: { props: retouchProps(undefined) } }])
    const asked = askedOf(c)
    const file = ownFile(c, "video")
    if (file && project) {
      if (cutOut(c)) throw new Error(UNDER_CUTOUT)
      const under = typeof c.props?.steadied === "string" && c.props.steadied ? c.props.steadied : file
      const r = await fetch("/host/retouch", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ workspace: workspaceNameOf(project), project, tsx, file: under, ...want }) })
      if (!r.ok) throw new Error((await r.text()) || "It couldn't be retouched")
      const got = (await r.json()) as { path: string }
      return landOn(asked, (id) => [{ op: "set", id, set: { props: retouchProps(want, { path: got.path, from: 0, to: 0 }) } }])
    }
    const k = s.real.tracks.find((x) => x.clips.some((y) => y.id === c.id))
    const url = k && pictureOf(c, k)
    if (!url || !project) throw new Error("This clip's picture isn't here to retouch")
    const fps = s.real.fps, from = (c.in ?? 0) / fps, to = from + (c.shows ?? c.length * speedOf(c)) / fps
    const r = await fetch("/host/retouch", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ workspace: workspaceNameOf(project), project, url, from, to, ...want }) })
    if (!r.ok) throw new Error((await r.text()) || "It couldn't be retouched")
    const got = (await r.json()) as { path: string }
    landOn(asked, (id) => [{ op: "set", id, set: { props: retouchProps(want, { path: got.path, from, to }) } }])
  }
  const retouchOf = (c: Clip, k: Track) => ((files === "film" ? pictureOf(c, k) : ownFile(c, "video")) ? retouchClip : undefined)
  // what a track's head says: its own name, else its kind's title (raea's, or the plugin's that added the kind)
  const titleOf = (k: Track) => k.name ?? trackKinds.find((x) => x.kind === k.kind)?.title ?? k.kind
  const [pickedX, setPickedX] = useState<string>()
  const theX = t.transitions.find((x) => x.id === pickedX)
  // the preview axis: on, the picture shows the frame under the pointer, and a line marks it
  const [axis, setAxis] = useState(false)
  const [under, setUnder] = useState<Frames>()
  const previewing = useRef(onPreview)
  previewing.current = onPreview
  const hover = (f: Frames | undefined) => {
    if (f === under) return
    setUnder(f)
    previewing.current?.(f)
  }
  useEffect(() => () => previewing.current?.(undefined), [])
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    const read = () => setWidth(el.clientWidth)
    read()
    if (typeof ResizeObserver === "undefined") return
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const frameAt = (clientX: number): Frames => {
    const el = scroller.current
    if (!el) return 0
    const r = el.getBoundingClientRect()
    return Math.min(total, Math.max(0, Math.round((clientX - r.left + el.scrollLeft) / ppf)))
  }
  // a view asked for (a zoom, and where the strip is scrolled to at it), written once the strip is drawn at that zoom.
  // Asked again before then, as a trackpad's burst of wheel events does, each step starts from the one before it, not
  // from the zoom last drawn, so the steps compose
  const asked = useRef<{ zoom: number | undefined; left: number }>(undefined)
  const view = (z: number | undefined, left: number) => {
    const el = scroller.current
    if (!el) return
    if (!asked.current && z === zoom) return void (el.scrollLeft = Math.max(0, left))
    asked.current = { zoom: z, left: Math.max(0, left) }
    setZoom(z)
  }
  useLayoutEffect(() => {
    const a = asked.current
    if (!a) return
    asked.current = undefined
    const el = scroller.current
    if (!el) return
    el.scrollLeft = a.left
    // raea's window lays the page out after the script, so here the strip still has the old zoom's width and the
    // scroll is cut to it (Fit again came back to the zoom at the start of the film, not where it was): set again on
    // the next frames, once the strip is as wide as the zoom makes it. A few frames at most, and only while short
    let tries = 0
    const again = () => {
      if (scroller.current !== el || el.scrollLeft >= a.left - 1 || tries++ > 8) return
      el.scrollLeft = a.left
      requestAnimationFrame(again)
    }
    if (el.scrollLeft < a.left - 1) requestAnimationFrame(again)
  })
  /** The zoom and scroll the strip has, or is about to have. */
  const viewNow = () => (asked.current ? { ppf: asked.current.zoom ?? fit, left: asked.current.left } : { ppf, left: scroller.current?.scrollLeft ?? 0 })
  /** Zoomed by `k` about the frame `about`, which stays where it is on screen: at `x` px from the strip's left edge,
   *  or where it is now. */
  const zoomBy = (k: number, about: number = time, x?: number) => {
    unfit.current = undefined
    const now = viewNow()
    const at = x ?? about * now.ppf - now.left
    const next = Math.min(MOST_ZOOM, Math.max(fit, now.ppf * k))
    const z = next <= fit * 1.001 ? undefined : next
    view(z, about * (z ?? fit) - at)
  }
  // the zoom Fit came from, which Fit again goes back to
  const unfit = useRef<{ zoom: number; left: number }>(undefined)
  /** The playhead brought into view when it is out of it (navigate.ts reveal). */
  const showPlayhead = () => {
    const el = scroller.current
    if (!el) return
    const to = reveal(time * ppf, el.scrollLeft, el.clientWidth)
    if (to !== undefined) el.scrollLeft = to
  }
  // the playhead kept in view (Shane 11-14: "how do i navigate"): it ran off the strip as it played, and End sent it
  // off too. Playing, the page turns as it reaches the right edge (navigate.ts pageTo), until the person takes the
  // view themselves (the wheel, the zoom bar, a clip carried or trimmed); the next play, or the zoom bar's arrow,
  // follows it again. Paused, a seek out of view (a key, the player, a comment) scrolls just enough to show it
  // (reveal). Nothing at fit, where all of it shows, and never under a drag or on stop
  const follow = useRef(true)
  const before = useRef({ time, playing })
  useLayoutEffect(() => {
    const was = before.current
    before.current = { time, playing }
    if (playing && !was.playing) follow.current = true
    const el = scroller.current
    if (!el || collapsed || zoom === undefined) return
    if (drag.current || sizing.current || leveling.current || rangeDrag.current || scrub.current || panelH.dragging) return
    const x = time * ppf
    // (a seek only while it was paused before and is now: the last moment a stop lands on doesn't pull the view back)
    const seeked = !playing && !was.playing && time !== was.time
    const to = playing ? (follow.current ? pageTo(x, el.scrollLeft, el.clientWidth) : undefined) : seeked ? reveal(x, el.scrollLeft, el.clientWidth) : undefined
    if (to !== undefined) el.scrollLeft = to
    // eslint-disable-next-line react-hooks/exhaustive-deps -- as the playhead moves, play starts or stops, or the zoom changes
  }, [time, playing, ppf])
  // while it plays, the page turns where the playhead is drawn, at every frame (livePlayhead.ts), not at the clock's
  // timeupdates: the line ran up to a quarter second past the right edge before the clock's frame reached it (11-16)
  useEffect(() => {
    if (!playing || !live || collapsed || zoom === undefined) return
    return live.subscribe(() => {
      const el = scroller.current
      const at = live.get()
      if (at === undefined || !el || !follow.current) return
      if (drag.current || sizing.current || leveling.current || rangeDrag.current || scrub.current || panelH.dragging) return
      const to = pageTo(at * ppf, el.scrollLeft, el.clientWidth)
      if (to !== undefined) el.scrollLeft = to
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the drags are refs, read as each frame comes
  }, [playing, live, collapsed, zoom, ppf])
  /** The person moved the view: while it plays, the playhead no longer pulls it along. */
  const take = () => void (follow.current = false)
  // what the zoom bar asks, read when it acts
  const barApi = useRef<ZoomBarApi>(undefined as unknown as ZoomBarApi)
  barApi.current = { view, zoom: zoomBy, fit: () => act("fit"), reveal: () => ((follow.current = true), showPlayhead()), take }
  // the wheel over the heads and the tracks (navigate.ts wheelPlan): a listener of the page's own, not React's, which
  // Chrome makes passive, so its preventDefault was ignored and the page zoomed with the timeline
  const body = useRef<HTMLDivElement>(null)
  const wheeled = useRef<(e: WheelEvent) => void>(undefined)
  wheeled.current = (e) => {
    const el = scroller.current, r = rows.current
    if (!el || !r || collapsed) return
    // (nothing moves under a drag: where it lands is worked out from where the strip was when it began)
    if (sizing.current || leveling.current || rangeDrag.current || panelH.dragging) return void e.preventDefault()
    const plan = wheelPlan(e, { time: el.scrollWidth > el.clientWidth + 1, tracks: r.scrollHeight > r.clientHeight + 1 })
    // a clip held: the wheel scrolls the tracks to bring one out of view into reach, and the clip goes with the pointer
    // (opsOf counts the tracks' scroll since the drag began). Never through time or the zoom: where it lands along the
    // film is worked out from where the strip was when the drag began
    if (drag.current) {
      e.preventDefault()
      if (plan.do === "tracks") {
        r.scrollTop += plan.by
        carryAgain()
      }
      return
    }
    if (plan.do === "none") return
    e.preventDefault()
    if (plan.do !== "tracks") take()
    if (plan.do === "tracks") r.scrollTop += plan.by
    else if (plan.do === "time") el.scrollLeft += plan.by
    else {
      const x = e.clientX - el.getBoundingClientRect().left
      const now = viewNow()
      zoomBy(plan.factor, (x + now.left) / now.ppf, x)
    }
  }
  useEffect(() => {
    const el = body.current
    if (!el) return
    const on = (e: WheelEvent) => wheeled.current?.(e)
    el.addEventListener("wheel", on, { passive: false })
    return () => el.removeEventListener("wheel", on)
  }, [])

  // what was copied, and whose attributes: kept while the editor is open
  const copied = useRef<Copied>(undefined)
  const attributes = useRef<Clip>(undefined)
  const act = (a: Action) => {
    // what a key does at the playhead, it does where the picture is: while it plays, `time` moves four times a second
    // and a step back, a split or a mark went from up to a quarter second before the frame showing (11-16)
    const time = here()
    if (a === "copy" || a === "cut") {
      copied.current = copyOf(s.real, s.picked) ?? copied.current
      return a === "cut" && s.picked.length ? void s.run([{ op: "remove", ids: s.picked }]) : undefined
    }
    if (a === "paste") return copied.current ? void s.run(pasteOps(s.real, copied.current, time)) : undefined
    if (a === "copy-attributes") return void (attributes.current = s.picked.length ? find(s.real, s.picked[0])?.clip : attributes.current)
    if (a === "paste-attributes") return attributes.current ? void s.run(attributeOps(s.real, attributes.current, s.picked)) : undefined
    // Escape puts Media away first, and picks nothing after
    if (a === "pick-none" && media) return setMedia(false)
    const pick = pickOf(s.real, a, time)
    if (pick) return s.setPicked(pick)
    if (a === "play") return onToggle?.()
    if (a === "media") return void (files && project && setMedia(!media))
    // the range an export renders (TL2f): how the timeline is seen, never an edit
    if (a === "mark-in" || a === "mark-out") return void (item && setRange(item.id, markAt(rangeOf(item.id), a === "mark-in" ? "from" : "to", time / t.fps)))
    if (a === "range-clear") return void (item && setRange(item.id, undefined))
    if (a === "range-clip") {
      const cs = s.real.tracks.flatMap((k) => k.clips).filter((c) => s.picked.includes(c.id))
      if (item && cs.length) setRange(item.id, { from: Math.min(...cs.map((c) => c.start)) / t.fps, to: Math.max(...cs.map((c) => end(c))) / t.fps })
      return
    }
    // the picked clip's speed or speed curve, where the inspector sets them (CapCut opens its speed panel)
    if (a === "speed" || a === "curve") {
      const field = box.current?.querySelector<HTMLInputElement | HTMLSelectElement>(a === "speed" ? "[data-testid=value-speed]" : "[data-testid=speed-curve]")
      if (!field || field.disabled) return
      field.focus()
      if (field instanceof HTMLInputElement) field.select()
      return
    }
    if (a === "frame-back" || a === "frame-on") return onSeek(Math.min(total, Math.max(0, time + (a === "frame-on" ? 1 : -1))))
    if (a === "frames-back" || a === "frames-on") return onSeek(Math.min(total, Math.max(0, time + (a === "frames-on" ? 10 : -10))))
    if (a === "cut-before") return onSeek(cutBefore(s.real, time))
    if (a === "cut-after") return onSeek(cutAfter(s.real, time))
    if (a === "first") return onSeek(0)
    if (a === "last") return onSeek(total)
    if (a === "select" || a === "blade") return s.setTool(a)
    if (a === "preview-axis") return (axis && hover(undefined), setAxis(!axis))
    if (a === "undo") return s.undo()
    if (a === "redo") return s.redo()
    // Fit, and Fit again to go back to the zoom and the place it fitted from (Resolve's Shift+Z, Premiere's \)
    if (a === "fit") {
      const back = unfit.current
      if (zoom === undefined && back) return ((unfit.current = undefined), view(back.zoom, back.left))
      if (zoom !== undefined) unfit.current = { zoom, left: scroller.current?.scrollLeft ?? 0 }
      setFitFor(total)
      return view(undefined, 0)
    }
    if (a === "zoom-in") return zoomBy(1.5)
    if (a === "zoom-out") return zoomBy(1 / 1.5)
    s.run(actionOps(s.real, a, s.picked, time))
  }
  const able = (a: Action) => actionOps(s.real, a, s.picked, time).length > 0

  // the keys, while the pointer or the focus is in the timeline and not in a field
  const box = useRef<HTMLDivElement>(null)
  const acting = useRef(act)
  acting.current = act
  const shut = useRef(collapsed)
  shut.current = collapsed
  useEffect(() => {
    // where the pointer last was: raea's window never answers `:hover` to a script (its page matches no element
    // :hover), so the pointer being over the timeline is worked out from its place and the timeline's box
    // (or over what is the timeline's but drawn outside its box: Media's panel opens above it)
    let at: { x: number; y: number } | undefined
    let under: Node | null = null
    const moved = (e: PointerEvent) => void ((at = { x: e.clientX, y: e.clientY }), (under = e.target as Node | null))
    const over = () => {
      if (under && box.current?.contains(under)) return true
      // (drawn over the timeline but not its own, and keeping its keys: the volume's popover over a sound's timeline)
      if (under instanceof Element && under.closest("[data-keys=own]")) return false
      const r = box.current?.getBoundingClientRect()
      return !!at && !!r && at.x >= r.left && at.x <= r.right && at.y >= r.top && at.y <= r.bottom
    }
    const focused = () => {
      try {
        return !!box.current?.matches(":focus-within")
      } catch {
        return false
      }
    }
    const on = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      // (an open menu's keys are its own: a track's switcher goes up and down by its arrows; so are a slider's that
      // steps by them, data-keys=own)
      if (el?.closest?.("input, textarea, [contenteditable=true], [role=menu], [data-keys=own]")) return
      // (a control outside the timeline that has the focus and takes some keys for itself says which: the volume's
      // speaker opens its slider with ↑ or ↓ and closes it with Esc, data-own-keys)
      if (el?.closest?.("[data-own-keys]")?.getAttribute("data-own-keys")?.split(" ").includes(e.key)) return
      // (while the picture is asked for a colour, Escape stops that and keeps the clip picked: PickOver's, TL7h)
      if (e.key === "Escape" && colourAsked()) return
      if (!over() && !focused()) return
      const a = actionOf(e)
      if (!a) return
      // collapsed, the scrubber only moves the playhead: an edit's key would act on clips that can't be seen (a
      // Backspace deleted one), so it is left for the page as if the timeline weren't there
      if (shut.current && !NAVIGATION.has(a)) return
      e.preventDefault()
      e.stopPropagation()
      acting.current(a)
    }
    window.addEventListener("pointermove", moved, true)
    window.addEventListener("pointerdown", moved, true)
    window.addEventListener("keydown", on, true)
    return () => {
      window.removeEventListener("pointermove", moved, true)
      window.removeEventListener("pointerdown", moved, true)
      window.removeEventListener("keydown", on, true)
    }
  }, [])

  const press = (e: React.PointerEvent, track: Track, id: string) => {
    if (e.button !== 0) return
    e.stopPropagation()
    const at = frameAt(e.clientX)
    if (s.tool === "blade") return void s.run([{ op: "split", at, ids: [id] }])
    const r = e.currentTarget.getBoundingClientRect()
    const grip: Grip = track.locked ? "body" : e.clientX - r.left <= GRIP ? "start" : r.right - e.clientX <= GRIP ? "end" : "body"
    // a clip is picked with its group (TL3g)
    const mine = withGroup(s.real, id)
    const picked = e.metaKey || e.ctrlKey ? (s.picked.includes(id) ? s.picked.filter((x) => !mine.includes(x)) : [...new Set([...s.picked, ...mine])]) : s.picked.includes(id) ? s.picked : mine
    s.setPicked(picked)
    if (track.locked || !picked.includes(id)) return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { d: { id, grip, ids: grip === "body" ? picked : [id] }, x: e.clientX, y: e.clientY, moved: false, pointer: e.pointerId }
  }
  /** The pressed clip's element, made again mid-drag (carried over a clip, it's put down on another track for the
   *  step, so React makes it anew there): the pointer's capture goes with the old element, as Chrome lets it go, so
   *  the new one takes it back. Without it the moves after went to whatever was under the pointer (a release over an
   *  empty stretch of track never lifted the drag) and raea's window hit-tested every element for each one (TL13a). */
  const catchUp = (el: HTMLElement | null, id: string) => {
    const g = drag.current
    if (!el || g?.pointer === undefined || g.d.id !== id || el.hasPointerCapture(g.pointer)) return
    try {
      el.setPointerCapture(g.pointer)
    } catch {
      // (the pointer isn't down any more: nothing to keep)
    }
  }
  /** Where each track is on screen, read once when a clip is first carried. */
  const rowsNow = () => [...(box.current?.querySelectorAll<HTMLElement>("[data-track]") ?? [])].map((el) => {
    const b = el.getBoundingClientRect()
    return { id: el.getAttribute("data-track")!, top: b.top, bottom: b.bottom }
  })
  const opsOf = (e: Held): Op[] | undefined => {
    const g = drag.current
    if (!g) return
    // the track under the pointer, when a clip is carried to another
    let row: string | undefined
    if (g.d.grip === "body" && g.d.ids.length === 1) {
      // (the tracks scroll up and down in `rows`, not in the strip, whose own scrollTop is always 0)
      if (!g.rows) {
        g.rows = rowsNow()
        g.scrolled = rows.current?.scrollTop ?? 0
        const b = rows.current?.getBoundingClientRect()
        g.room = b && { top: b.top, bottom: b.bottom }
      }
      // (held over the ruler or the zoom bar, the pointer counts as at the room's edge: it was matched against every
      // track, those scrolled out of view too, so a clip went down on a track nobody could see, an edit written into
      // the code and sent unseen. Held there, the tracks scroll to bring the next one in: rollOn)
      const at = g.room ? Math.min(g.room.bottom - 1, Math.max(g.room.top, e.clientY)) : e.clientY
      const y = at + ((rows.current?.scrollTop ?? 0) - (g.scrolled ?? 0))
      row = g.rows.find((k) => y >= k.top && y < k.bottom)?.id
      g.row = row
    }
    const r = dragOp(s.real, g.d, (e.clientX - g.x) / ppf, { within: REACH / ppf, playhead: time, beats: snapsOn, free: e.metaKey || e.ctrlKey, track: row ?? undefined, speed: e.altKey && g.d.grip !== "body" })
    setLine(r.to)
    if (!r.op) return undefined
    // Option held: a copy is put down there, the clips left where they were (TL3b); on an edge, the speed changes
    return e.altKey && g.d.grip === "body" ? dropCopies(s.real, r.op) : [r.op, ...(r.also ? [r.also] : [])]
  }
  const move = (e: React.PointerEvent) => {
    const g = drag.current
    if (!g) return
    if (!g.moved && Math.abs(e.clientX - g.x) < 3 && Math.abs(e.clientY - g.y) < 3) return
    // (a clip carried or trimmed while it plays: the view stays where the person is working, N5)
    if (!g.moved) take()
    g.moved = true
    g.last = { clientX: e.clientX, clientY: e.clientY, metaKey: e.metaKey, ctrlKey: e.ctrlKey, altKey: e.altKey }
    // (a measurement asks for a drag step's parts, TL13: the operation worked out, then React's commit of it)
    const marks = (globalThis as { __raea_tl_marks?: { op: number[]; commit: number[]; at?: number } }).__raea_tl_marks
    const t0 = marks ? performance.now() : 0
    s.show(opsOf(e))
    if (marks) {
      marks.op.push(performance.now() - t0)
      marks.at = t0
    }
    if (rolling.current === undefined && rollBy(g) !== 0) rolling.current = requestAnimationFrame(() => roller.current())
  }
  /** How far a frame the tracks scroll under a clip carried to another track: none until the pointer is within EDGE px
   *  of the room's top or bottom, then faster the nearer it is and the further past it goes (most NLEs do this). */
  const rollBy = (g: NonNullable<typeof drag.current>) => {
    if (!g.room || !g.last) return 0
    const y = g.last.clientY
    const deep = y < g.room.top + EDGE ? y - (g.room.top + EDGE) : y > g.room.bottom - EDGE ? y - (g.room.bottom - EDGE) : 0
    // (only once it has been carried that way: a clip pressed on the row cut by the room's edge and moved along it
    // stays on its track)
    if (Math.sign(y - g.y) !== Math.sign(deep) || Math.abs(y - g.y) < 8) return 0
    return Math.sign(deep) * Math.min(EDGE_STEP, Math.ceil(Math.abs(deep) / 2))
  }
  /** The clip held where it is carried to again, as the tracks scroll under the pointer (the wheel, or rollOn). */
  const carryAgain = () => {
    const g = drag.current
    if (g?.moved && g.last) s.show(opsOf(g.last))
  }
  // a frame of the tracks scrolling under a held clip, and the next while the pointer stays at the edge (a ref, so the
  // frames run the editor as it is drawn now, not as it was when they began)
  const roller = useRef(() => {})
  roller.current = () => {
    rolling.current = undefined
    const g = drag.current, el = rows.current
    if (!g || !el) return
    const by = rollBy(g)
    if (!by) return
    const was = el.scrollTop
    el.scrollTop = was + by
    // (at the first or last track there is nothing more to bring in)
    if (el.scrollTop === was) return
    carryAgain()
    rolling.current = requestAnimationFrame(() => roller.current())
  }
  useEffect(() => () => cancelAnimationFrame(rolling.current ?? 0), [])
  useLayoutEffect(() => {
    const marks = (globalThis as { __raea_tl_marks?: { op: number[]; commit: number[]; at?: number } }).__raea_tl_marks
    if (marks?.at === undefined) return
    marks.commit.push(performance.now() - marks.at)
    marks.at = undefined
  })
  const lift = (e: React.PointerEvent) => {
    const g = drag.current
    if (!g) return
    const ops = g.moved ? opsOf(e) : undefined
    drag.current = undefined
    cancelAnimationFrame(rolling.current ?? 0)
    rolling.current = undefined
    setLine(undefined)
    if (!ops?.length) return void s.show(undefined)
    // put down on another track only partly in view (a sliver at the room's edge): the tracks scroll to show all of
    // it, so the person sees where the clip went
    const from = find(s.real, g.d.id)?.track.id
    if (s.run(ops) || !g.row || g.row === from) return
    const k = g.rows?.find((x) => x.id === g.row), el = rows.current
    if (!k || !g.room || !el) return
    const off = el.scrollTop - (g.scrolled ?? 0)
    const top = k.top - off, bottom = k.bottom - off
    if (top < g.room.top) el.scrollTop -= g.room.top - top
    else if (bottom > g.room.bottom) el.scrollTop += Math.min(bottom - g.room.bottom, top - g.room.top)
  }
  // what a kept clip's handlers read when they run (Kept, below): the state and the gestures as they are now
  const api = useRef({ press, move, lift, catchUp, s })
  api.current = { press, move, lift, catchUp, s }

  const ticks = useMemo(() => {
    // a tick about every 80 px, on a round number of frames or seconds
    const steps = [1, 2, 5, 10, t.fps / 2, t.fps, 2 * t.fps, 5 * t.fps, 10 * t.fps, 30 * t.fps, 60 * t.fps, 300 * t.fps].map(Math.round)
    const step = steps.find((n) => n * ppf >= 80) ?? steps[steps.length - 1]
    return Array.from({ length: Math.floor(total / step) + 1 }, (_, i) => i * step)
  }, [t.fps, ppf, total])
  const wide = Math.max(width, total * ppf + 24)
  // the tracks area has a height of its own (navigate.ts): many tracks scroll inside it instead of growing the panel
  // until the picture above is squeezed away. Set in px from the model, not by flex, so Chrome and raea's window agree
  const [vh, setVh] = useState(() => (typeof window === "undefined" ? 900 : window.innerHeight))
  useEffect(() => {
    const on = () => setVh(window.innerHeight)
    window.addEventListener("resize", on)
    return () => window.removeEventListener("resize", on)
  }, [])
  const contentH = collapsed ? 0 : t.tracks.reduce((n, k) => n + hOf(k), 0) + (lanes ?? []).reduce((n, l) => n + l.height, 0)
  const tracksH = tracksHeight({ content: contentH, saved: panelH.height, vh, collapsed, rows: [...t.tracks.map(hOf), ...(lanes ?? []).map((l) => l.height)] })
  const rowsId = useId()
  // tracks hidden above or below: a soft fade at that edge says there are more
  const [hidden, setHidden] = useState({ above: false, below: false })
  const rowsMoved = () => {
    const el = rows.current
    if (!el) return
    if (heads.current && heads.current.scrollTop !== el.scrollTop) heads.current.scrollTop = el.scrollTop
    const above = el.scrollTop > 0.5
    const below = el.scrollTop + el.clientHeight < el.scrollHeight - 0.5
    setHidden((h) => (h.above === above && h.below === below ? h : { above, below }))
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- read again only when the tracks' room or their heights change
  useLayoutEffect(rowsMoved, [tracksH, contentH])
  // a tool that can't act now isn't drawn
  // (`why`: one that keeps its place while it can't, the zoom's three, and says why)
  const tool = (a: Action, icon: React.ReactNode, o: { active?: boolean; off?: boolean; why?: string; className?: string } = {}) =>
    o.off && !o.why ? null : (
      <IconButton key={a} label={KEYS[a].label} kbd={KEYS[a].hint} active={o.active} disabled={o.off} why={o.why} onClick={() => act(a)} data-testid={`tl-${a}`} className={o.className}>
        {icon}
      </IconButton>
    )
  const sep = <span className="mx-1 h-4 w-px bg-line" />
  const play = transport && onToggle && (
    <IconButton kit label={playing ? "Pause" : "Play"} kbd="Space" onClick={onToggle} data-testid="play-toggle">
      {playing ? <PauseIcon /> : <PlayIcon />}
    </IconButton>
  )
  // what the clip under the playhead and the picked clips take, each only while it can. Split comes with the playhead
  // inside a clip; the rest with a clip picked (11-15: at rest the bar showed a lone freeze, for the clip the playhead
  // sat on, which read as noise). Every key still works without them showing
  const none = !s.picked.length
  const clipTools = [
    tool("split", <SplitIcon />, { off: !able("split") }),
    tool("delete-left", <CutIcon side="left" />, { off: none || !able("delete-left") }),
    tool("delete-right", <CutIcon side="right" />, { off: none || !able("delete-right") }),
    tool("delete", <Trash />, { off: none }),
    tool("freeze", <FreezeIcon />, { off: none || !able("freeze") || !s.real.tracks.some((k) => k.clips.some((c) => c.in !== undefined && c.start <= time && time < c.start + c.length)) }),
    tool("reverse", <ReverseIcon />, { off: none || !able("reverse"), active: s.picked.some((id) => find(t, id)?.clip.reverse) }),
    tool("extract", <ExtractIcon />, { off: none || !able("extract") }),
    tool("mirror", <MirrorIcon />, { off: none || !able("mirror"), active: s.picked.some((id) => find(t, id)?.clip.props?.mirror === true) }),
    tool("rotate", <RotateIcon />, { off: none || !able("rotate") }),
  ].filter(Boolean)
  // collapse and open: the bar's first control open or collapsed, the same size in the same place, so it doesn't jump
  const toggle = collapsed ? (
    <IconButton label="Show the timeline's tracks" onClick={() => collapse(false)} data-testid="tl-collapse" aria-expanded={false}>
      <ExpandIcon />
    </IconButton>
  ) : (
    <IconButton label="Collapse the timeline to its scrubber" onClick={() => collapse(true)} data-testid="tl-collapse" aria-expanded>
      <CollapseIcon />
    </IconButton>
  )

  return (
    // the curves saved in the item's workspace are offered in this timeline's curve editors (TL5c)
    <CurvesWorkspace.Provider value={item?.project ? workspaceNameOf(item.project) : project ? workspaceNameOf(project) : undefined}>
    <div ref={box} tabIndex={-1} className={cn("relative flex min-h-0 flex-col outline-none", className)} data-testid="timeline" data-collapsed={collapsed || undefined} data-tool={s.tool} data-clips={t.tracks.reduce((n, k) => n + k.clips.length, 0)}>
      <PanelEdge height={tracksH} max={maxPanel(vh)} collapsed={collapsed} onLive={(h) => (h !== null && take(), panelH.setDragging(h))} onSave={panelH.save} onCollapse={collapse} />
      {media && files && project && !collapsed && <MediaPanel project={project} onAdd={addMedia} onClose={() => setMedia(false)} />}
      {/* (collapsed, there is no bar: its toggle stands at the start of the scrubber's row, below) */}
      {!collapsed && still("bar", () => (
      // (it wraps onto a second row when the window is narrow: at 900 px it cut off its right end, collapse and all)
      // the bar at rest is a few things: the two ways to point, what to add, the time. A tool that can't act now isn't
      // drawn (Shane 11-15: "remove cruft, excess buttons"): undo and redo come with something to take back, a clip's
      // tools with a clip under the playhead or picked. What is added (media, words, an effect, captions, a voice, a
      // marker) is one menu, and how clips sit and move (magnet, snapping, linkage) another. Every key still works
      <div role="toolbar" aria-label="Timeline tools" className="flex min-h-8 shrink-0 flex-wrap items-center gap-0.5 px-1" data-testid="timeline-bar">
        {play}
        {toggle}
        {sep}
        {/* the blade alone, lit while it cuts: pressed again (or V) it's back to selecting, which is where the timeline
            rests (11-16: a lit Select beside it only said that nothing else was on) */}
        <IconButton label={KEYS.blade.label} kbd={KEYS.blade.hint} active={s.tool === "blade"} onClick={() => act(s.tool === "blade" ? "select" : "blade")} data-testid="tl-blade">
          <Blade />
        </IconButton>
        {(s.canUndo || s.canRedo) && sep}
        {tool("undo", <Undo />, { off: !s.canUndo })}
        {tool("redo", <Redo />, { off: !s.canRedo })}
        {clipTools.length > 0 && sep}
        {clipTools}
        {presets.length > 0 && s.picked.length > 0 && (
          <select
            value=""
            onChange={(e) => {
              const p = presets.find((x) => x.id === e.target.value)
              e.target.value = ""
              if (p) s.run(s.picked.map((id): Op => ({ op: "set", id, set: p.set })))
            }}
            aria-label="Put a plugin's preset on the picked clips"
            title="Put a preset on the picked clips"
            className="h-6 w-[4.2rem] rounded-sm bg-transparent px-1 text-2xs text-ink-3 outline-none hover:bg-hover hover:text-ink"
            data-testid="tl-preset"
          >
            <option value="">Preset…</option>
            {presets.map((x) => (
              <option key={x.id} value={x.id}>
                {x.title}
              </option>
            ))}
          </select>
        )}
        {sep}
        <DropdownMenu.Root modal={false}>
          <Tip label="Add to the film at the playhead">
            <DropdownMenu.Trigger aria-label="Add to the film" className="grid size-7 shrink-0 place-items-center rounded-md text-ink-3 outline-none hover:bg-hover hover:text-ink data-[state=open]:bg-hover data-[state=open]:text-ink [&>svg]:size-4" data-testid="tl-add">
              <AddIcon />
            </DropdownMenu.Trigger>
          </Tip>
          <DropdownMenu.Portal container={portalRoot()}>
            <DropdownMenu.Content align="start" sideOffset={4} collisionPadding={8} className={cn(menu, "max-h-[min(70vh,var(--radix-dropdown-menu-content-available-height))] overflow-y-auto")} data-testid="tl-add-menu">
              {files && project && (
                <DropdownMenu.Item className={menuRow} onSelect={() => act("media")} data-testid="tl-media">
                  <GalleryIcon />
                  <span className="flex-1">Media</span>
                  <span className="text-2xs text-ink-4">{KEYS.media.hint}</span>
                </DropdownMenu.Item>
              )}
              <DropdownMenu.Item className={menuRow} onSelect={() => act("text")} data-testid="tl-text">
                <TextIcon />
                <span className="flex-1">Text</span>
                <span className="text-2xs text-ink-4">{KEYS.text.hint}</span>
              </DropdownMenu.Item>
              {speech && (
                <DropdownMenu.Item className={cn(menuRow, "data-[disabled]:opacity-50")} disabled={madeCaptions || ownCaptions} onSelect={captions} aria-busy={captionsWanted || undefined} data-testid="tl-captions" data-on={captionsWanted || undefined}>
                  <CaptionsIcon />
                  <span className="flex-1">{ownCaptions ? "Captions: the film has its own" : madeCaptions ? "Captions: made" : captionsWanted && speech.transcribing ? "Captions: transcribing…" : speech.failed ? "Captions: try again" : "Captions from what is said"}</span>
                </DropdownMenu.Item>
              )}
              {project && (
                <DropdownMenu.Item className={cn(menuRow, "data-[disabled]:opacity-50")} disabled={voice.state.kind === "hearing"} onSelect={record} data-testid="tl-record" data-state={voice.state.kind}>
                  <span className="grid size-3.5 place-items-center">
                    <span className="size-2 rounded-full bg-fail/80" />
                  </span>
                  <span className="flex-1">Record your voice</span>
                </DropdownMenu.Item>
              )}
              <DropdownMenu.Item className={menuRow} onSelect={() => act("marker")} data-testid="tl-marker">
                <Flag />
                <span className="flex-1">Marker</span>
                <span className="text-2xs text-ink-4">{KEYS.marker.hint}</span>
              </DropdownMenu.Item>
              {/* the styles and the effects are lists of their own, a step in: the menu stays seven rows however many
                  a plugin adds */}
              {texts.length > 0 && (
                <DropdownMenu.Sub>
                  <DropdownMenu.SubTrigger className={cn(menuRow, "data-[state=open]:bg-hover data-[state=open]:text-ink")} data-testid="tl-text-styles">
                    <TextIcon />
                    <span className="flex-1">Text in a style</span>
                    <Chevron className="text-ink-4" />
                  </DropdownMenu.SubTrigger>
                  <DropdownMenu.Portal container={portalRoot()}>
                    <DropdownMenu.SubContent sideOffset={4} collisionPadding={8} className={cn(menu, "max-h-[min(70vh,var(--radix-dropdown-menu-content-available-height))] overflow-y-auto")}>
                      {texts.map((x) => (
                        <DropdownMenu.Item key={x.kind} className={menuRow} onSelect={() => addText(x.kind)} data-testid={`tl-text-style-${x.kind}`}>
                          <span className="flex-1">{x.title}</span>
                        </DropdownMenu.Item>
                      ))}
                    </DropdownMenu.SubContent>
                  </DropdownMenu.Portal>
                </DropdownMenu.Sub>
              )}
              {effects.length > 0 && (
                <DropdownMenu.Sub>
                  <DropdownMenu.SubTrigger className={cn(menuRow, "data-[state=open]:bg-hover data-[state=open]:text-ink")} data-testid="tl-effects">
                    <EffectIcon />
                    <span className="flex-1">Effect</span>
                    <Chevron className="text-ink-4" />
                  </DropdownMenu.SubTrigger>
                  <DropdownMenu.Portal container={portalRoot()}>
                    <DropdownMenu.SubContent sideOffset={4} collisionPadding={8} className={cn(menu, "max-h-[min(70vh,var(--radix-dropdown-menu-content-available-height))] overflow-y-auto")}>
                      {effects.map((e) => (
                        <DropdownMenu.Item key={e.kind} className={menuRow} onSelect={() => addEffect(e.kind)} data-testid={`tl-effect-${e.kind}`}>
                          <span className="flex-1">{e.title}</span>
                        </DropdownMenu.Item>
                      ))}
                    </DropdownMenu.SubContent>
                  </DropdownMenu.Portal>
                </DropdownMenu.Sub>
              )}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
        {/* a voice being recorded: its stop and its time, here while it runs */}
        {(recording || voice.state.kind === "hearing") && (
          <IconButton label={recording ? "Stop recording" : "Listening to what was said…"} active={recording} disabled={!recording} onClick={record} data-testid="tl-record" data-state={voice.state.kind}>
            <span className={cn("size-2.5 rounded-full", recording ? "animate-pulse bg-fail" : "bg-fail/70")} />
          </IconButton>
        )}
        {recording && (
          <span className="tabular font-mono text-2xs text-fail" data-testid="record-time">
            {voice.state.kind === "recording" ? voice.state.seconds.toFixed(1) : "0.0"} s
          </span>
        )}
        {/* voice set up the first time it's used on this computer (host/voice-setup.ts): a click stops waiting */}
        {voice.state.kind === "setup" && (
          <button type="button" onClick={voice.cancel} className="max-w-64 truncate text-2xs text-ink-3 hover:text-ink" title="Stop waiting: it keeps downloading" data-testid="record-setup" data-phase={voice.state.phase}>
            {voice.state.phase === "downloading" ? "Downloading the speech model" : "Installing voice"}
            {voice.state.total ? ` ${Math.min(100, Math.round(((voice.state.got ?? 0) / voice.state.total) * 100))}%` : ""}
          </button>
        )}
        {voice.state.kind === "error" && (
          <button type="button" onClick={voice.dismiss} className="max-w-56 truncate text-2xs text-warn" title={voice.state.error} data-testid="record-error">
            {voice.state.error}
          </button>
        )}
        {/* the playhead's time alone: the ruler ends at the film's length (11-16), which the tooltip also says */}
        <span className="tabular ml-2 shrink-0 font-mono text-2xs whitespace-nowrap text-ink-3" title={`of ${timecode(total, t.fps)}`} data-testid="timeline-time">
          {timecode(time, t.fps)}
        </span>
        {(s.said ?? notice) && (
          <span className="ml-2 truncate text-2xs text-warn" role="status" title={s.said ?? notice} data-testid="timeline-said">
            {s.said ?? notice}
          </span>
        )}
        {agentDid && !(s.said ?? notice) && (
          <span className="ml-2 flex min-w-0 items-center gap-1.5 text-2xs text-ink-2" role="status" title={agentDid.line} data-testid="timeline-agent" data-n={agentDid.n}>
            <span className="shrink-0 font-medium text-accent">Agent</span>
            <span className="truncate">{agentDid.line}</span>
            {s.canUndo && (
              <button type="button" onClick={() => (s.undo(), setAgentDid(undefined))} className="shrink-0 rounded-sm px-1 text-ink-3 hover:bg-hover hover:text-ink" data-testid="timeline-agent-undo">
                Undo
              </button>
            )}
          </span>
        )}
        <span className="flex-1" />
        {onSend && (unsent.length > 0 || sending) && (
          <button
            type="button"
            onClick={() => void send()}
            disabled={sending === "going" || !unsent.length}
            title={sending && sending !== "going" ? sending : "Apply these edits and tell the agent they were made"}
            className={cn("mr-2 h-6 shrink-0 rounded-md px-2.5 text-2xs font-medium whitespace-nowrap transition-colors", sending && sending !== "going" ? "bg-warn/20 text-warn" : "bg-accent text-accent-ink hover:bg-accent/90", sending === "going" && "opacity-60")}
            data-testid="tl-send"
            data-unsent={unsent.length}
          >
            {sending === "going" ? "Sending…" : sending ? "Couldn't send · try again" : `Send ${unsent.length} edit${unsent.length === 1 ? "" : "s"}`}
          </button>
        )}
        {transport?.tail}
        {/* the bar's one ⋯, last: how clips sit and move, then the item's own rows (its folder, CapCut). Two menus side by
            side, a magnet's and the film's ⋯, were one too many (11-16) */}
        <DropdownMenu.Root modal={false}>
          <Tip label={transport?.more ? "More: magnet, snapping, linkage, its file" : "More: magnet, snapping, linkage"}>
            <DropdownMenu.Trigger aria-label="More" className="grid size-7 shrink-0 place-items-center rounded-md text-ink-3 outline-none hover:bg-hover hover:text-ink data-[state=open]:bg-hover data-[state=open]:text-ink [&>svg]:size-4" data-testid="tl-modes">
              <More />
            </DropdownMenu.Trigger>
          </Tip>
          <DropdownMenu.Portal container={portalRoot()}>
            <DropdownMenu.Content align="end" sideOffset={4} collisionPadding={8} className={menu} data-testid="tl-modes-menu">
              {(
                [
                  ["magnet", <Magnet key="i" />, t.magnet],
                  ["snapping", <Ruler key="i" />, t.snapping],
                  ["linkage", <Link key="i" />, t.linkage],
                  ...(onPreview ? ([["preview-axis", <Eye key="i" />, axis]] as const) : []),
                ] as [Action, ReactNode, boolean][]
              ).map(([a, icon, on]) => (
                <DropdownMenu.CheckboxItem key={a} className={menuRow} checked={on} onSelect={() => act(a)} data-testid={`tl-${a}`} aria-pressed={on}>
                  {icon}
                  <span className="flex-1">{KEYS[a].label}</span>
                  <span className="text-2xs text-ink-4">{KEYS[a].hint}</span>
                  <span className="grid size-3.5 place-items-center">{on && <Check className="size-3.5" />}</span>
                </DropdownMenu.CheckboxItem>
              ))}
              {transport?.more && <DropdownMenu.Separator className="my-1 h-px bg-line" />}
              {transport?.more}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </div>
      ))}
      {/* a transition picked: what it is and how long (TL7a) */}
      {!collapsed && theX && (
        <div className="flex items-center gap-2 border-t border-line/60 px-2 py-1" data-testid="transition-row">
          <span className="text-2xs text-ink-4">transition</span>
          <select value={theX.kind} onChange={(e) => s.run([{ op: "transition", transition: { ...theX, kind: e.target.value } }])} aria-label="transition" className="h-5 rounded-sm bg-raised px-1 text-2xs text-ink-2 outline-none focus:ring-1 focus:ring-accent" data-testid="transition-kind">
            {kinds.map((k) => (
              <option key={k.kind} value={k.kind}>
                {k.title}
              </option>
            ))}
            {!kinds.some((k) => k.kind === theX.kind) && <option value={theX.kind}>{theX.kind}</option>}
          </select>
          <span className="text-2xs text-ink-4">frames</span>
          <input type="number" min={1} step={1} value={theX.length} onChange={(e) => Number(e.target.value) >= 1 && s.run([{ op: "transition", transition: { ...theX, length: Math.round(Number(e.target.value)) } }])} aria-label="transition length" className="tabular h-5 w-12 rounded-sm bg-raised px-1 font-mono text-2xs text-ink outline-none focus:ring-1 focus:ring-accent" data-testid="transition-length" />
          <button type="button" onClick={() => (s.run([{ op: "untransition", id: theX.id }]), setPickedX(undefined))} className="rounded-sm px-1.5 text-2xs text-ink-3 hover:bg-hover hover:text-ink" data-testid="transition-remove">
            Remove
          </button>
        </div>
      )}
      {/* one clip picked: its properties, each keyed at the playhead (TL5) */}
      {still("row", () =>
        !collapsed && s.picked.length === 1 &&
        (() => {
          const at = find(t, s.picked[0])
          return at && !at.clip.locked ? <KeysRow clip={at.clip} sound={at.track.kind === "sound"} frame={time - at.clip.start} run={(ops) => void s.run(ops)} show={s.show} onSeek={(f) => onSeek(at.clip.start + f)} size={size} onReadAloud={readAloud} onVoice={voiceOf(at.clip, at.track)} onStabilise={stabiliseOf(at.clip, at.track)} onMatte={matteOf(at.clip, at.track)} onBrush={brushOf(at.clip, at.track)} onRetouch={retouchOf(at.clip, at.track)} /> : null
        })(),
      )}
      <div ref={body} className="relative flex min-h-0 shrink-0" data-testid="timeline-body">
        {/* the tracks' heads: what each is, its lock, and whether it is seen or heard. A corner as high as the ruler,
            then the heads in a box of the tracks' height, scrolled with them (rowsMoved): not sticky, which raea's
            window (Blitz) lays out as static. Collapsed there are none: the toggle and the scrubber share one row */}
        {!collapsed && (
        <div className="flex shrink-0 flex-col border-r border-line" style={{ width: HEAD }} data-testid="timeline-heads">
          <div className="shrink-0" style={{ height: RULER }} />
          <div
            ref={heads}
            className="overflow-hidden"
            style={{ height: tracksH }}
            // The tracks lead and the heads follow them (rowsMoved), never the other way: the heads' box is
            // overflow-hidden, so nothing but this scrolls it. A sync both ways went round for good in raea's window
            // (a scroll event carries the offset as the host last had it, older than one written since, so each box
            // put the other back a step, every frame). A head that takes the focus (Tab to its lock) brings its track
            // into view with it, both moved here at once
            onFocus={(e) => {
              const head = (e.target as HTMLElement).closest<HTMLElement>("[data-testid^='head-']")
              const box = heads.current, el = rows.current
              if (!head || !box || !el) return
              const top = head.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop
              const to = top < el.scrollTop ? top : top + head.offsetHeight > el.scrollTop + el.clientHeight ? top + head.offsetHeight - el.clientHeight : el.scrollTop
              if (to !== el.scrollTop) el.scrollTop = to
              if (box.scrollTop !== to) box.scrollTop = to
            }}
          >
          {(collapsed ? [] : t.tracks).map((k) => {
            const Icon = ICON[k.kind] ?? PictureIcon
            // a kind that stacks under the picture is heard, not seen: its head mutes
            const sound = k.kind === "sound" || !!trackKinds.find((x) => x.kind === k.kind)?.under
            const set = (v: Partial<Pick<Track, "locked" | "hidden" | "muted">>) => s.run([{ op: "track", id: k.id, set: v }])
            const view = viewOf(k)
            return (
              <div
                key={k.id}
                className="group/head relative flex items-center gap-0.5 border-b border-line/60 pr-1 pl-2 text-ink-3"
                style={{ height: hOf(k) }}
                data-testid={`head-${k.id}`}
                data-height={hOf(k)}
                title="Double-click to make this track taller or shorter"
                onDoubleClick={(e) => !(e.target as HTMLElement).closest("button") && setHeight(k.id, hOf(k) >= TALL ? ROW : TALL)}
              >
                {/* its lower edge: dragged, this track alone grows or shrinks */}
                <span
                  role="separator"
                  aria-orientation="horizontal"
                  aria-label={`Resize the ${k.name ?? k.kind} track`}
                  className="absolute inset-x-0 -bottom-1 z-10 h-2 cursor-ns-resize touch-none"
                  data-testid={`resize-${k.id}`}
                  onPointerDown={(e) => {
                    if (e.button !== 0) return
                    e.preventDefault()
                    e.stopPropagation()
                    e.currentTarget.setPointerCapture(e.pointerId)
                    sizing.current = { id: k.id, y: e.clientY, from: hOf(k) }
                  }}
                  // (the track's height is the view's own: set as it goes, never an edit)
                  onPointerMove={(e) => {
                    const g = sizing.current
                    if (g) setHeight(g.id, Math.round(Math.min(HIGH, Math.max(LOW, g.from + e.clientY - g.y))))
                  }}
                  onPointerUp={(e) => {
                    const g = sizing.current
                    sizing.current = undefined
                    if (g) setHeight(g.id, Math.round(Math.min(HIGH, Math.max(LOW, g.from + e.clientY - g.y))))
                  }}
                  onPointerCancel={() => (sizing.current = undefined)}
                  onDoubleClick={(e) => e.stopPropagation()}
                />
                {k.kind === "main" && cover ? (
                  <button type="button" onClick={cover.set} title="The film's poster. Click to use the frame at the playhead" aria-label="Use the frame at the playhead as the poster" className="h-5 w-8 shrink-0 overflow-hidden rounded-sm bg-raised ring-1 ring-line hover:ring-accent" data-testid="tl-cover" data-src={cover.src ?? ""}>
                    {cover.src ? <img src={cover.src} alt="" className="size-full object-cover" /> : null}
                  </button>
                ) : (
                  !view && <Icon className="size-3.5 shrink-0" />
                )}
                {/* the switcher on the left (TL1c): what this track's clips show */}
                {view && <ViewPicker track={k.id} name={titleOf(k)} views={view.all} current={view.now} onPick={(id) => pickView(k, id)} />}
                {/* the film's own track is its poster, which says it; another track its name (11-15: the main track
                    read "M…", cut short beside the poster) */}
                <span className="min-w-0 flex-1 truncate text-2xs" title={titleOf(k)}>
                  {k.kind === "main" && cover ? "" : titleOf(k)}
                </span>
                {/* its lock and whether it's seen or heard: on the head's hover or focus, or while one is on (a locked
                    or muted track says so at rest). Faded, not taken out, so they stay where the pointer expects */}
                <span className={cn("flex shrink-0 items-center transition-opacity duration-150", !(k.locked || k.muted || k.hidden) && "opacity-0 group-hover/head:opacity-100 group-focus-within/head:opacity-100")}>
                  <IconButton label={k.locked ? "Unlock the track" : "Lock the track"} active={k.locked} onClick={() => set({ locked: !k.locked })} data-testid={`lock-${k.id}`} className="size-5 [&_svg]:size-3">
                    {k.locked ? <Lock /> : <Unlocked />}
                  </IconButton>
                  {sound ? (
                    <IconButton label={k.muted ? "Unmute the track" : "Mute the track"} active={k.muted} onClick={() => set({ muted: !k.muted })} data-testid={`mute-${k.id}`} className="size-5 [&_svg]:size-3">
                      {k.muted ? <Muted /> : <Loud />}
                    </IconButton>
                  ) : (
                    <IconButton label={k.hidden ? "Show the track" : "Hide the track"} active={k.hidden} onClick={() => set({ hidden: !k.hidden })} data-testid={`hide-${k.id}`} className="size-5 [&_svg]:size-3">
                      {k.hidden ? <EyeOff /> : <Eye />}
                    </IconButton>
                  )}
                </span>
              </div>
            )
          })}
          {!collapsed &&
            lanes?.map((l) => (
              <div key={l.id} className="flex items-center gap-1 border-b border-line/60 pr-1 pl-2 text-ink-3" style={{ height: l.height }} data-testid={`lane-head-${l.id}`}>
                <EffectIcon className="size-3.5 shrink-0" />
                <span className="min-w-0 flex-1 truncate text-2xs" title={l.title}>
                  {l.title}
                </span>
              </div>
            ))}
          </div>
        </div>
        )}
        {/* collapsed: one row, the toggle in the bar's place and the scrubber beside it (Shane 11-14: "the timelines
            dont expand and collapse well or its confusing how"). It was a row of the toggle and a second clock, in
            another format from the player's just above, over what looked like an empty ruler */}
        {collapsed && (
          <div className="flex shrink-0 items-center gap-0.5 px-1" data-testid="timeline-bar">
            {play}
            {toggle}
            {transport && (
              <span className="tabular mx-1 shrink-0 font-mono text-2xs whitespace-nowrap text-ink-3" title={`of ${timecode(total, t.fps)}`} data-testid="timeline-time">
                {timecode(time, t.fps)}
              </span>
            )}
            {transport?.tail}
            {transport?.more && (
              <DropdownMenu.Root modal={false}>
                <Tip label="More: its file">
                  <DropdownMenu.Trigger aria-label="More" className="grid size-7 shrink-0 place-items-center rounded-md text-ink-3 outline-none hover:bg-hover hover:text-ink data-[state=open]:bg-hover data-[state=open]:text-ink [&>svg]:size-4" data-testid="tl-more">
                    <More />
                  </DropdownMenu.Trigger>
                </Tip>
                <DropdownMenu.Portal container={portalRoot()}>
                  <DropdownMenu.Content align="end" sideOffset={4} collisionPadding={8} className={menu}>
                    {transport.more}
                  </DropdownMenu.Content>
                </DropdownMenu.Portal>
              </DropdownMenu.Root>
            )}
          </div>
        )}
        <div
          ref={scroller}
          className="relative min-w-0 flex-1 overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          data-testid="timeline-tracks"
        >
          {/* (clipped to its width: the last tick's label ran 24 px past it, so a fitted film could still scroll) */}
          <div
            className="relative flex flex-col overflow-clip"
            style={{ width: wide }}
            onPointerMove={(e) => axis && !drag.current && !scrub.current && e.buttons === 0 && hover(frameAt(e.clientX))}
            onPointerLeave={() => axis && hover(undefined)}
          >
            {/* the ruler: a press or a drag on it moves the playhead and nothing else */}
            <div
              role="slider"
              aria-label="Timeline ruler"
              aria-valuemin={0}
              aria-valuemax={total}
              aria-valuenow={time}
              aria-valuetext={timecode(time, t.fps)}
              tabIndex={0}
              className="relative cursor-ew-resize touch-none border-b border-line select-none"
              style={{ height: collapsed ? SCRUB : RULER }}
              data-testid="timeline-ruler"
              onPointerDown={(e) => {
                if (e.button !== 0) return
                e.currentTarget.setPointerCapture(e.pointerId)
                scrub.current = true
                onSeek(frameAt(e.clientX))
              }}
              onPointerMove={(e) => scrub.current && (take(), onSeek(frameAt(e.clientX)))}
              onPointerUp={() => (scrub.current = false)}
              onPointerCancel={() => (scrub.current = false)}
            >
              {ticks.map((f) => (
                <span key={f} className="tabular pointer-events-none absolute top-0 bottom-0 border-l border-line pl-1 font-mono text-[9px] leading-[20px] text-ink-4" style={{ left: f * ppf }}>
                  {rulerLabel(f, t.fps)}
                </span>
              ))}
              {beats?.map((f) => (
                <button
                  key={`beat-${f}`}
                  type="button"
                  aria-pressed={!beatsOff.has(f)}
                  title={beatsOff.has(f) ? "A beat turned off: click to snap to it again" : "A beat: edges snap to it. Click to turn it off"}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation()
                    setBeatsOff((was) => {
                      const now = new Set(was)
                      if (!now.delete(f)) now.add(f)
                      return now
                    })
                  }}
                  className="absolute bottom-0 h-2 w-[5px] -translate-x-1/2 cursor-pointer"
                  style={{ left: f * ppf }}
                  data-testid={`beat-${f}`}
                >
                  <span className={cn("mx-auto block h-full w-px", beatsOff.has(f) ? "bg-ink-4/40" : "bg-amber-300/70")} />
                </button>
              ))}
              {/* collapsed, a scrubber: its rail, filled up to the playhead (whose knob is on it, below) */}
              {collapsed && (
                <>
                  <span className="pointer-events-none absolute inset-x-0 bottom-2 h-1 rounded-full bg-line" />
                  <span ref={head.played} className="pointer-events-none absolute bottom-2 left-0 h-1 rounded-full bg-accent/70" data-testid="timeline-played" />
                </>
              )}
              {ready && (
                <span className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5" data-testid="ready-bar" data-ranges={ready.map((r) => r.join("-")).join(",")}>
                  {ready.map(([a, b]) => (
                    <span key={a} className="absolute inset-y-0 bg-emerald-400/70" style={{ left: a * ppf, width: Math.max(1, (b - a) * ppf) }} />
                  ))}
                </span>
              )}
              {/* the range an export renders (TL2f): its ends dragged; I, O and Shift+X mark it, Option+X clears it */}
              {marked && item && (
                <span
                  className="pointer-events-none absolute inset-y-0 bg-accent/15 ring-1 ring-accent/60 ring-inset"
                  style={{ left: marked.from * ppf, width: Math.max(1, (marked.to - marked.from) * ppf) }}
                  title={osWords(`Export renders ${timecode(marked.from, t.fps)} to ${timecode(marked.to, t.fps)}. ⌥X clears it`)}
                  data-testid="range"
                  data-from={marked.from}
                  data-to={marked.to}
                >
                  {(["from", "to"] as const).map((side) => (
                    <span
                      key={side}
                      role="separator"
                      aria-orientation="vertical"
                      aria-label={side === "from" ? "The export's In: drag to move it" : "The export's Out: drag to move it"}
                      className={cn("pointer-events-auto absolute inset-y-0 w-1.5 cursor-ew-resize bg-accent/80", side === "from" ? "-left-0.5 rounded-l-sm" : "-right-0.5 rounded-r-sm")}
                      data-testid={side === "from" ? "range-in" : "range-out"}
                      onPointerDown={(e) => {
                        if (e.button !== 0) return
                        e.stopPropagation()
                        e.currentTarget.setPointerCapture(e.pointerId)
                        rangeDrag.current = side
                      }}
                      onPointerMove={(e) => {
                        if (rangeDrag.current !== side) return
                        const f = frameAt(e.clientX)
                        setRange(item.id, side === "from" ? { from: Math.max(0, Math.min(f, marked.to - 1)) / t.fps, to: range?.to } : { from: range?.from, to: Math.min(total, Math.max(f, marked.from + 1)) / t.fps })
                      }}
                      onPointerUp={() => (rangeDrag.current = undefined)}
                      onPointerCancel={() => (rangeDrag.current = undefined)}
                    />
                  ))}
                </span>
              )}
              {comments?.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  title={c.line}
                  aria-label={`Open the comment at ${timecode(c.at, t.fps)}: ${c.line}`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => onComment?.(c.id)}
                  className="absolute bottom-0 z-10 flex h-3 w-3 -translate-x-1/2 items-end justify-center"
                  style={{ left: c.at * ppf }}
                  data-testid={`mark-${c.id}`}
                >
                  <span className="size-1.5 rounded-full ring-1 ring-side" style={{ background: c.color }} />
                </button>
              ))}
              {t.markers.map((m) => (
                <span key={m.id} title={m.name ?? `Marker at ${timecode(m.at, t.fps)}`} className="absolute bottom-0 size-2 -translate-x-1/2 rotate-45 rounded-[1px]" style={{ left: m.at * ppf, background: m.color ?? "var(--accent)" }} data-testid={`marker-${m.id}`} />
              ))}
            </div>
            {/* the tracks and the plugins' lanes, scrolled up and down under the ruler in a height of their own */}
            <div
              ref={rows}
              id={rowsId}
              className="relative shrink-0 overflow-x-hidden overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              style={{ height: tracksH }}
              onScroll={rowsMoved}
              data-testid="timeline-panel"
              data-height={tracksH}
              data-auto={panelH.height === undefined}
            >
            {(collapsed ? [] : t.tracks).map((k) => (
              <div
                key={k.id}
                data-track={k.id}
                data-testid={`track-${k.id}`}
                className={cn("relative border-b border-line/60", k.locked && "bg-[repeating-linear-gradient(135deg,transparent_0_6px,rgb(255_255_255/0.03)_6px_12px)]", (k.hidden || k.muted) && "opacity-50")}
                style={{ height: hOf(k) }}
                // empty track: the playhead comes here and nothing is picked
                onPointerDown={(e) => {
                  if (e.button !== 0) return
                  s.setPicked([])
                  onSeek(frameAt(e.clientX))
                }}
              >
                {/* a track none of whose clips changed is not gone through again at all (TL13a) */}
                <Kept
                  deps={[...k.clips, k.clips.filter((c) => s.picked.includes(c.id)).map((c) => c.id).join(), ppf, k.kind, k.locked, hOf(k), s.tool, k.clips.some((c) => c.id === wording) ? wording : undefined, content, viewOf(k)?.now, !!controller, agentDid && k.clips.filter((c) => agentDid.ids.has(c.id)).map((c) => c.id).join() + agentDid.n]}
                  draw={() =>
                k.clips.map((c) => {
                  const shows = viewOf(k)?.now
                  const on = s.picked.includes(c.id)
                  const tool = s.tool
                  // the agent's last edit touched it: a ring plays once (keyed by the edit, so the next one plays again)
                  const rung = agentDid?.ids.has(c.id) ? agentDid.n : 0
                  return (
                    <Kept
                      key={c.id}
                      deps={[c, on, ppf, k.kind, k.locked, hOf(k), tool, wording === c.id, content, shows, !!controller, rung]}
                      draw={() => (
                    <div
                      key={rung}
                      ref={(el) => api.current.catchUp(el, c.id)}
                      data-testid={`clip-${c.id}`}
                      data-start={c.start}
                      data-length={c.length}
                      data-track={k.kind}
                      data-view={shows}
                      data-picked={on || undefined}
                      data-agent={rung || undefined}
                      data-freeze={c.freeze || undefined}
                      data-reverse={c.reverse || undefined}
                      title={c.locked ? `${c.name ?? c.id}: ${c.locked}` : undefined}
                      onPointerDown={(e) => api.current.press(e, api.current.s.real.tracks.find((x) => x.id === k.id) ?? k, c.id)}
                      onPointerMove={(e) => api.current.move(e)}
                      onPointerUp={(e) => api.current.lift(e)}
                      onPointerCancel={(e) => api.current.lift(e)}
                      onDoubleClick={() => (k.kind === "text" || c.kind === "text") && !k.locked && !c.locked && setWording(c.id)}
                      className={cn(
                        "group/clip absolute top-1 bottom-1 touch-none overflow-hidden rounded-md ring-1 select-none ring-inset",
                        HUE[k.kind] ?? HUE.overlay,
                        on && "ring-2 ring-ink",
                        rung > 0 && "agent-edit",
                        c.off && "opacity-40",
                        c.freeze && "[background-image:repeating-linear-gradient(90deg,transparent_0_6px,rgb(255_255_255/0.08)_6px_7px)]",
                        c.locked && "opacity-70 [background-image:repeating-linear-gradient(135deg,transparent_0_5px,rgb(0_0_0/0.25)_5px_10px)]",
                        tool === "blade" ? "cursor-col-resize" : "cursor-grab active:cursor-grabbing",
                      )}
                      style={{ left: c.start * ppf, width: Math.max(2, c.length * ppf) }}
                    >
                      {content && <span className="pointer-events-none absolute inset-0">{content(c, k, Math.max(2, c.length * ppf), hOf(k) - 8, shows)}</span>}
                      {wording === c.id ? (
                        <input
                          autoFocus
                          defaultValue={c.name ?? ""}
                          aria-label="The clip's words"
                          onPointerDown={(e) => e.stopPropagation()}
                          onBlur={() => setWording(undefined)}
                          onKeyDown={(e) => {
                            e.stopPropagation()
                            if (e.key === "Escape") setWording(undefined)
                            if (e.key !== "Enter") return
                            const words = e.currentTarget.value.trim()
                            // Enter with the caret inside a caption's words splits it there (TL7c): the words before
                            // in the first half, the rest in the second, the time shared by their lengths
                            const caret = e.currentTarget.selectionStart ?? 0
                            const [head, tail] = [e.currentTarget.value.slice(0, caret).trim(), e.currentTarget.value.slice(caret).trim()]
                            if (!controller && k.kind === "text" && head && tail && c.length >= 2) {
                              const at = c.start + Math.min(c.length - 1, Math.max(1, Math.round((c.length * head.length) / (head.length + tail.length))))
                              const cut = applyOp(api.current.s.real, { op: "split", at, ids: [c.id] })
                              const second = cut.ok ? cut.timeline.tracks.flatMap((x) => x.clips).find((x) => x.start === at && x.id !== c.id && x.id.startsWith(c.id)) : undefined
                              if (second) api.current.s.run([{ op: "split", at, ids: [c.id] }, { op: "set", id: c.id, set: { name: head } }, { op: "set", id: second.id, set: { name: tail } }])
                              return setWording(undefined)
                            }
                            if (words && words !== c.name) api.current.s.run([{ op: "set", id: c.id, set: { name: words } }])
                            setWording(undefined)
                          }}
                          className="absolute inset-x-1 top-0.5 h-5 rounded-sm bg-raised px-1 text-2xs text-ink outline-none ring-1 ring-accent"
                          data-testid={`words-${c.id}`}
                        />
                      ) : (
                        // a cut's own name only: a film's scenes as read off it are called "Scene 3" by their order, which the
                        // frames under it and where it sits already say (11-16, a real film: a tag on every other clip).
                        // A double-click still names one. Nor a clip named as its track: a sound's stems said "bass" in the
                        // head and again on the clip (11-16), nor a lone clip named as the item, which the header says
                        !autoNamed(c) && !namedAsTrack(c, k) && c.name !== item?.title && <span className="pointer-events-none absolute top-0.5 left-1.5 max-w-[calc(100%-12px)] truncate rounded-sm bg-black/45 px-1 text-2xs text-ink">{c.name ?? c.id}</span>
                      )}
                      {/* footage whose sound was taken out (TL4c) plays silent: said on the clip */}
                      {c.muted && (
                        <span title="Its sound is a clip of its own on a sound track" className="pointer-events-none absolute top-0.5 right-1 rounded-sm bg-black/45 p-0.5 text-ink-2 [&_svg]:size-2.5" data-testid={`muted-${c.id}`}>
                          <Muted />
                        </span>
                      )}
                      {/* a sound whose noise is reduced or voice changed (TL8d) plays its copy: said on the clip */}
                      {typeof c.props?.voiced === "string" && c.props.voiced && (
                        <span title={[c.props.denoise === true && "Noise reduced", typeof c.props.voice === "string" && c.props.voice && `Voice: ${c.props.voice}`].filter(Boolean).join(" · ")} className="pointer-events-none absolute top-0.5 right-1 rounded-sm bg-black/45 p-0.5 text-ink-2 [&_svg]:size-2.5" data-testid={`voiced-${c.id}`} data-voiced={c.props.voiced}>
                          <SoundIcon />
                        </span>
                      )}
                      {on && !k.locked && tool === "select" && (
                        <>
                          <span className="absolute inset-y-0 left-0 w-1.5 cursor-ew-resize rounded-l-md bg-ink/80" data-testid={`trim-start-${c.id}`} />
                          <span className="absolute inset-y-0 right-0 w-1.5 cursor-ew-resize rounded-r-md bg-ink/80" data-testid={`trim-end-${c.id}`} />
                        </>
                      )}
                      {/* a sound's level: a line across the clip, dragged up and down (TL8a); twice as loud at the top */}
                      {/* (on a picked clip only, as its trim handles are: an unpicked clip's middle stays the place to press it) */}
                      {on && (k.kind === "sound" || c.kind === "audio") && !k.locked && !c.locked && tool === "select" && (
                        <span
                          role="slider"
                          aria-label={`${c.name ?? c.id}: level`}
                          aria-valuemin={0}
                          aria-valuemax={2}
                          aria-valuenow={Math.round((c.volume ?? 1) * 100) / 100}
                          title={`Level ${Math.round((c.volume ?? 1) * 100)}%: drag up or down`}
                          className="absolute inset-x-2 z-[5] h-1.5 -translate-y-1/2 cursor-ns-resize touch-none after:absolute after:inset-x-0 after:top-1/2 after:h-px after:bg-ink/80"
                          style={{ top: `${(1 - Math.min(2, c.volume ?? 1) / 2) * 100}%` }}
                          data-testid={`level-${c.id}`}
                          data-level={Math.round((c.volume ?? 1) * 100) / 100}
                          onPointerDown={(e) => {
                            if (e.button !== 0) return
                            e.stopPropagation()
                            e.currentTarget.setPointerCapture(e.pointerId)
                            leveling.current = { id: c.id, y: e.clientY, from: c.volume ?? 1, h: hOf(k) - 8 }
                          }}
                          onPointerMove={(e) => {
                            const g = leveling.current
                            if (g) api.current.s.show([{ op: "set", id: g.id, set: { volume: levelAt(g, e.clientY) } }])
                          }}
                          onPointerUp={(e) => {
                            const g = leveling.current
                            leveling.current = undefined
                            if (!g) return
                            const volume = levelAt(g, e.clientY)
                            if (volume !== g.from) api.current.s.run([{ op: "set", id: g.id, set: { volume } }])
                            else api.current.s.show(undefined)
                          }}
                        />
                      )}
                      {/* a sound's fades: its level's slope at each end (TL8a) */}
                      {!!c.fadeIn && <span className="pointer-events-none absolute inset-y-0 left-0 bg-black/50 [clip-path:polygon(0_0,100%_0,0_100%)]" style={{ width: c.fadeIn * ppf }} data-testid={`fade-in-${c.id}`} />}
                      {!!c.fadeOut && <span className="pointer-events-none absolute inset-y-0 right-0 bg-black/50 [clip-path:polygon(0_0,100%_0,100%_100%)]" style={{ width: c.fadeOut * ppf }} data-testid={`fade-out-${c.id}`} />}
                      {/* its own In and Out animations: a ramp over the frames each takes (TL7d) */}
                      {/* a Combo (TL7e): a line along the whole clip, a tick where each cycle starts */}
                      {c.combo && <span title={`Combo: ${c.combo.kind}, a cycle every ${c.combo.length} frames`} className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] bg-accent/30" style={{ backgroundImage: `repeating-linear-gradient(90deg, var(--color-accent) 0 1px, transparent 1px ${Math.max(2, c.combo.length * ppf)}px)` }} data-testid={`anim-combo-${c.id}`} data-kind={c.combo.kind} />}
                      {c.enter && <span title={`In: ${c.enter.kind}, ${c.enter.length} frames`} className="pointer-events-none absolute bottom-0 left-0 h-1.5 border-r border-accent bg-accent/40 [clip-path:polygon(0_100%,100%_0,100%_100%)]" style={{ width: Math.min(c.enter.length, c.length) * ppf }} data-testid={`anim-in-${c.id}`} data-kind={c.enter.kind} />}
                      {c.exit && <span title={`Out: ${c.exit.kind}, ${c.exit.length} frames`} className="pointer-events-none absolute right-0 bottom-0 h-1.5 border-l border-accent bg-accent/40 [clip-path:polygon(0_0,100%_100%,0_100%)]" style={{ width: Math.min(c.exit.length, c.length) * ppf }} data-testid={`anim-out-${c.id}`} data-kind={c.exit.kind} />}
                      {/* its keys, a diamond each (TL5b) */}
                      {[...new Set(Object.values(c.keys ?? {}).flatMap((ks) => ks.map((x) => x.at)))].map((f) => (
                        <span key={f} className="pointer-events-none absolute bottom-1 size-1.5 -translate-x-1/2 rotate-45 bg-ink" style={{ left: f * ppf }} />
                      ))}
                    </div>
                      )}
                    />
                  )
                })
                  }
                />
                {/* each cut where two clips touch: a transition is put on it, or taken off (TL7a) */}
                {!k.locked &&
                  k.clips.map((c) => {
                    if (!k.clips.some((o) => o.start === end(c))) return null
                    const has = t.transitions.find((x) => x.after === c.id)
                    return (
                      <button
                        key={`cut-${c.id}`}
                        type="button"
                        title={has ? `The ${has.kind} on this cut: its kind and length` : "Add a transition on this cut"}
                        aria-label={has ? `The ${has.kind} after ${c.name ?? c.id}` : `Add a transition after ${c.name ?? c.id}`}
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={() => {
                          if (!has) s.run([{ op: "transition", transition: { id: `x-${c.id}`, kind: kinds[0].kind, after: c.id, length: Math.round(t.fps / 2) } }])
                          s.setPicked([])
                          setPickedX(has?.id ?? `x-${c.id}`)
                        }}
                        className={cn("absolute -top-1 z-10 grid size-3.5 -translate-x-1/2 place-items-center rounded-sm text-[10px] leading-none ring-1 transition-opacity", has ? "bg-ink text-ground ring-ink" : "bg-overlay text-ink-2 opacity-0 ring-line-strong hover:opacity-100 focus-visible:opacity-100")}
                        style={{ left: end(c) * ppf }}
                        data-testid={`cut-${c.id}`}
                        data-on={has ? "true" : undefined}
                      >
                        {has ? "⋈" : "+"}
                      </button>
                    )
                  })}
                {t.transitions.map((x) => {
                  const c = k.clips.find((o) => o.id === x.after)
                  return c ? <span key={x.id} title={x.kind} className="pointer-events-none absolute top-2 bottom-2 rounded-sm bg-ink/30 ring-1 ring-ink/50" style={{ left: (end(c) - x.length / 2) * ppf, width: Math.max(4, x.length * ppf) }} data-testid={`transition-${x.id}`} /> : null
                })}
              </div>
            ))}
            {!collapsed &&
              lanes?.map((l) => (
                <div
                  key={l.id}
                  className="relative border-b border-line/60"
                  style={{ height: l.height, width: total * ppf }}
                  data-testid={`lane-${l.id}`}
                  onPointerDown={(e) => e.button === 0 && onSeek(frameAt(e.clientX))}
                >
                  {l.render(total * ppf)}
                </div>
              ))}
            </div>
            {/* where an edge snapped, and the playhead across every track */}
            {axis && under !== undefined && <span className="pointer-events-none absolute top-0 bottom-0 z-10 w-px bg-ink/60" style={{ left: under * ppf }} data-testid="preview-axis" />}
            {line && <span className="pointer-events-none absolute top-0 bottom-0 z-10 w-px bg-warn" style={{ left: line.at * ppf }} data-testid="snap-line" data-what={line.what} />}
            <span ref={head.line} className="pointer-events-none absolute top-0 bottom-0 z-20 w-px bg-accent" data-testid="timeline-playhead">
              {collapsed ? (
                <span className="absolute bottom-[5px] left-1/2 size-2.5 -translate-x-1/2 rounded-full bg-accent shadow-[0_0_0_2px_var(--side)]" data-testid="timeline-knob" />
              ) : (
                <span className="absolute -top-0 left-1/2 h-2.5 w-2 -translate-x-1/2 rounded-b-sm bg-accent" />
              )}
            </span>
          </div>
        </div>
        {/* (a timeline with no player of its own, an item's, has no other clock: it keeps its own collapsed) */}
        {collapsed && !onToggle && (
          <span className="tabular flex shrink-0 items-center px-2 font-mono text-2xs whitespace-nowrap text-ink-3" title={`of ${timecode(total, t.fps)}`} data-testid="timeline-time">
            {timecode(time, t.fps)}
          </span>
        )}
        {/* tracks hidden above or below: a fade at that edge (tall enough to be seen over dark clips), and a thumb on
            the right edge that says where in them you are and scrolls them when dragged */}
        {hidden.above && <span className="pointer-events-none absolute inset-x-0 z-[21] h-6" style={{ top: RULER, background: "linear-gradient(to bottom, var(--side), transparent)" }} data-testid="timeline-more-above" />}
        {hidden.below && <span className="pointer-events-none absolute inset-x-0 bottom-0 z-[21] h-8" style={{ background: "linear-gradient(to top, var(--side), transparent)" }} data-testid="timeline-more-below" />}
        {!collapsed && <TracksBar rows={rows} controls={rowsId} top={RULER} height={tracksH} content={contentH} />}
      </div>
      {/* under the tracks: Fit under the heads and the bar of the whole film beside them, in place of the strip's own
          scrollbar (hidden until a scroll on a Mac and in raea's window). Zooming in and out is the bar's ends, the wheel
          and Cmd/Ctrl and + or −, as a still's is: its − and + buttons went in the reduction pass (Shane 11-15) */}
      {!collapsed && (
        <div className="flex h-6 shrink-0 items-center" data-testid="timeline-zoom">
          <div className="flex shrink-0 items-center justify-center gap-0.5 border-r border-line" style={{ width: HEAD }}>
            {tool("fit", <Fit />, { active: zoom === undefined, className: "size-6 [&_svg]:size-3.5" })}
          </div>
          <ZoomBar scroller={scroller} wide={wide} shows={width} ppf={ppf} fit={fit} most={MOST_ZOOM} time={time} api={barApi} className="mx-1 min-w-0 flex-1" />
        </div>
      )}
      <span className="sr-only" aria-live="polite">
        {playing ? "Playing" : ""}
      </span>
    </div>
    </CurvesWorkspace.Provider>
  )
}

/** A drawing kept while what it shows stands (TL13a): with hundreds of clips, a drag redraws the clips it moves and
 *  no others. What `draw` reads when it draws is in `deps`; what its handlers need they read when they run. */
const Kept = memo(
  function Kept({ draw }: { deps: unknown[]; draw: () => React.ReactNode }) {
    return <>{draw()}</>
  },
  (a, b) => a.deps.length === b.deps.length && a.deps.every((d, i) => Object.is(d, b.deps[i])),
)

function FreezeIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden>
      <path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9" />
    </svg>
  )
}
function ReverseIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M11 6l-6 6 6 6M19 6l-6 6 6 6" />
    </svg>
  )
}
function MirrorIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 3v18M9 7 4 17h5zM15 7l5 10h-5z" />
    </svg>
  )
}
function RotateIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M20 12a8 8 0 1 1-2.6-5.9M20 4v5h-5" />
    </svg>
  )
}
function CollapseIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M6 9l6 6 6-6" />
    </svg>
  )
}
function ExpandIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M6 15l6-6 6 6" />
    </svg>
  )
}
/** Split: a line through a clip. */
function SplitIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden>
      <rect x="3" y="7" width="18" height="10" rx="2" />
      <path d="M12 3v18" />
    </svg>
  )
}
/** Delete left or right of the playhead: the clip, the side that goes hatched. */
function CutIcon({ side }: { side: "left" | "right" }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden style={side === "right" ? { transform: "scaleX(-1)" } : undefined}>
      <rect x="3" y="7" width="18" height="10" rx="2" />
      <path d="M12 3v18M5.5 14.5l4-5M8 15.5l2.5-3" />
    </svg>
  )
}
