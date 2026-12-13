import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react"
import Redo from "~icons/solar/undo-right-linear"
import Undo from "~icons/solar/undo-left-linear"
import Scissors from "~icons/solar/scissors-linear"
import Trash from "~icons/solar/trash-bin-minimalistic-linear"
import Fit from "~icons/solar/maximize-square-linear"
import PictureIcon from "~icons/solar/video-frame-linear"
import TextIcon from "~icons/solar/text-square-linear"
import WordsIcon from "~icons/solar/subtitles-linear"
import SoundIcon from "~icons/solar/soundwave-linear"
import PartsIcon from "~icons/solar/layers-minimalistic-linear"
import { cn } from "@/lib/cn"
import { timecode } from "@/lib/format"
import { IconButton } from "@/ui/primitives"
import { cluster, LABEL, wordBlocks, type Span } from "./lod"
import { cutRange, move, outLength, remove, same, split, starts, toOutput, toSource, trim, type Seg } from "./segments"
import { osWords } from "@/lib/machine"

export interface Word {
  text: string
  /** seconds, in the render as it stands */
  start: number
  end: number
}
export interface Marker {
  /** seconds, in the render as it stands */
  at: number
  rank?: string
  label: string
}
/** a caption on screen: its words and when (seconds of the render) */
export interface Caption {
  text: string
  start: number
  end: number
}
/** one of the composition's parts (a Hook, a card, the Follow), laid out as the host lays it: frames of the render */
export interface StripPart {
  i: number
  name: string
  label: string
  from: number
  to: number
  /** what its edges snap to: the bed's beats or the take's words */
  by: "beat" | "word" | "frame"
  /** its lane among the parts' (a nested <Sequence> below its parent): 0 when there's one */
  lane?: number
}
/** the render's filmstrip: `count` frames evenly through it, each w x h, in one row */
export interface Thumbs {
  url: string
  count: number
  w: number
  h: number
  /** the sheet's columns: its tiles run left to right, then down (none: one row of `count`) */
  cols?: number
}

/** a tile's background on the sheet: the whole sheet scaled to tiles `tw` wide, moved to tile `n` */
export function tileStyle(t: Thumbs, n: number, tw: number) {
  const cols = t.cols ?? t.count
  const rows = Math.ceil(t.count / cols)
  const [c, r] = [n % cols, Math.floor(n / cols)]
  return { backgroundImage: `url(${t.url})`, backgroundSize: `${cols * tw}px ${rows * 100}%`, backgroundPosition: `${-c * tw}px ${rows > 1 ? (r / (rows - 1)) * 100 : 0}%` }
}

type Drag =
  | { kind: "seek" }
  | { kind: "part"; i: number; edge: "start" | "end" | "both"; x: number; from: number; to: number; moved: boolean }
  | { kind: "trim"; i: number; edge: "start" | "end"; x: number; base: Seg[] }
  | { kind: "move"; i: number; x: number; base: Seg[]; moved: boolean }
type Sel = { track: "picture"; i: number } | { track: "words"; of: number[] } | { track: "parts"; i: number } | undefined

const LANE = 40
const RULER = 24
const GUTTER = 36
/** the closest zoom: two seconds across */
const MIN_SPAN_S = 2
/** room at either end of the lanes, so the playhead's handle and a clip's first edge never sit on the border */
const PAD = 10

/** The timeline strip under the toolbar (docs/craft-system.md, L): a slim header (undo and redo once there is
 *  something to take back, split, delete with a clip picked, the whole piece), a ruler with the playhead's handle and the critique's markers, and one lane per track: captions,
 *  picture (the segments, each a filmstrip), words and sound, in the cut's own time. Drag a clip's edge to trim it or
 *  its body to move it; S splits at the playhead; Delete removes the selected clip or cuts the selected words. Zoom
 *  with the slider, Cmd/Ctrl-scroll or a pinch; scroll to pan. At every zoom each block stays wide enough to see and hit:
 *  words merge into phrases as they narrow (lod.ts), labels show only where they fit, near markers fold into one. */
export function Strip({
  fps,
  frames,
  segs,
  onSegs,
  words = [],
  captions = [],
  markers = [],
  peaks,
  thumbs,
  cuts = [],
  time,
  onSeek,
  scope,
  history,
  center,
  lead,
  trail,
  parts = [],
  snaps = [],
  ends = [],
  floor = 0,
  onPart,
  partLanes = 1,
  partsLabel = "Parts",
  onPartSplit,
  onPartDelete,
}: {
  fps: number
  /** the render's length as it stands, in frames */
  frames: number
  segs: Seg[]
  onSegs: (s: Seg[]) => void
  words?: Word[]
  captions?: Caption[]
  markers?: Marker[]
  /** the sound's loudness, one value 0..1 a frame of the render */
  peaks?: number[]
  thumbs?: Thumbs
  /** the frames where the render's scenes change: a clip is named by the scene it starts in */
  cuts?: number[]
  /** the playhead, in seconds of the cut */
  time: number
  onSeek: (t: number) => void
  /** a moment to open zoomed in on (seconds of the render): the scoped form */
  scope?: { at: number }
  history?: { undo: () => void; redo: () => void; canUndo: boolean; canRedo: boolean }
  /** a slot in the header's middle (the picked caption's values) */
  center?: ReactNode
  /** the bar's start: the transport and the picture's tools (the one bar, docs/editing.feature E1) */
  lead?: ReactNode
  /** the bar's end: the document's state, Done and Discard */
  trail?: ReactNode
  /** the composition's parts, and what their edges snap to (frames of the render) */
  parts?: StripPart[]
  snaps?: number[]
  ends?: number[]
  /** the shortest a part on the beats may be, in frames */
  floor?: number
  /** a part moved or trimmed: its new span, in frames of the render */
  onPart?: (i: number, from: number, to: number) => void
  /** how many lanes the parts take (nested sequences), and what the track is called */
  partLanes?: number
  partsLabel?: string
  /** a picked part (a <Sequence>) split at the playhead (frames of the render), or deleted: S and Delete then act on it */
  onPartSplit?: (i: number, at: number) => void
  onPartDelete?: (i: number) => void
}) {
  const lanes = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(800)
  const [sel, setSel] = useState<Sel>()
  const drag = useRef<Drag | null>(null)
  // a part under the pointer, where it would go: shown until the host lays it out again
  const [held, setHeld] = useState<{ i: number; from: number; to: number }>()
  useLayoutEffect(() => {
    const el = lanes.current
    if (!el) return
    const ro = new ResizeObserver(() => setWidth(el.clientWidth))
    ro.observe(el)
    setWidth(el.clientWidth)
    return () => ro.disconnect()
  }, [])

  const length = Math.max(1, outLength(segs))
  // the view: its first frame and how many frames it spans; the whole cut by default
  const [view, setView] = useState<{ start: number; span: number }>({ start: 0, span: length })
  const minSpan = Math.min(length, MIN_SPAN_S * fps)
  const clampView = (start: number, span: number) => {
    const s = Math.max(minSpan, Math.min(length, span))
    return { start: Math.max(0, Math.min(length - s, start)), span: s }
  }
  const fit = () => setView({ start: 0, span: length })
  // a changed length (a cut) keeps the view inside it
  useEffect(() => setView((v) => clampView(v.start, v.span >= length || v.span === 0 ? length : v.span)), [length]) // eslint-disable-line react-hooks/exhaustive-deps
  // the scoped form: a few seconds either side of the moment in question
  const scopedAt = scope?.at
  useEffect(() => {
    if (scopedAt === undefined) return
    const o = toOutput(segs, Math.round(scopedAt * fps)) ?? 0
    setView(clampView(o - 3 * fps, 6 * fps))
  }, [scopedAt]) // eslint-disable-line react-hooks/exhaustive-deps

  const px = (width - 2 * PAD) / view.span
  const x = (f: number) => PAD + (f - view.start) * px
  const v1 = view.start + view.span
  const frameAt = (clientX: number) => {
    const r = lanes.current!.getBoundingClientRect()
    return Math.max(0, Math.min(length, Math.round(view.start + (clientX - r.left - PAD) / px)))
  }
  const at = starts(segs)
  const head = Math.round(time * fps)

  // the playhead stays in view: past either edge, the view pages to it
  useEffect(() => {
    if (drag.current) return
    if (head < view.start || head > v1) setView((v) => clampView(head - v.span * 0.1, v.span))
  }, [head]) // eslint-disable-line react-hooks/exhaustive-deps

  const zoomTo = (span: number, about = head) => {
    const s = Math.max(minSpan, Math.min(length, span))
    const k = Math.max(0, Math.min(1, (about - view.start) / view.span))
    setView(clampView(about - k * s, s))
  }

  // S splits the picked sequence when one is picked (its element is written twice), else the picture at the playhead
  const splitAt = () => {
    if (sel?.track === "parts" && onPartSplit) onPartSplit(sel.i, toSource(segs, head))
    else onSegs(split(segs, head))
  }
  const wordRange = (of: number[]): Seg => [Math.round(words[of[0]].start * fps), Math.round(words[of[of.length - 1]].end * fps)]
  const cutSel = () => {
    if (sel?.track === "words") onSegs(cutRange(segs, wordRange(sel.of)))
    else if (sel?.track === "picture") onSegs(remove(segs, sel.i))
    else if (sel?.track === "parts" && onPartDelete) onPartDelete(sel.i)
    else return false
    setSel(undefined)
    return true
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return
      if ((e.metaKey || e.ctrlKey) && (e.key === "z" || e.key === "Z")) {
        e.preventDefault()
        if (e.shiftKey) history?.redo()
        else history?.undo()
      } else if ((e.key === "s" || e.key === "S") && !e.metaKey && !e.ctrlKey) {
        e.preventDefault()
        splitAt()
      } else if (e.key === "Delete" || e.key === "Backspace") {
        if (cutSel()) e.preventDefault()
      } else if ((e.key === "z" || e.key === "Z") && !e.metaKey && !e.ctrlKey) {
        e.preventDefault()
        if (view.span < length) fit()
        else zoomTo(6 * fps)
      } else if ((e.key === "=" || e.key === "+" || e.key === "-") && !e.metaKey && !e.ctrlKey) {
        // = and − zoom in and out (the bar's zoom buttons and slider went, 11-16: Cmd/Ctrl-scroll, a pinch, Z and these)
        e.preventDefault()
        zoomTo(e.key === "-" ? view.span * 1.6 : view.span / 1.6)
      } else if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && e.altKey) {
        e.preventDefault()
        onSeek(Math.max(0, Math.min(length, head + (e.key === "ArrowLeft" ? -1 : 1))) / fps)
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  })

  // Cmd/Ctrl-scroll or a pinch zooms about the pointer; scrolling pans
  useEffect(() => {
    const el = lanes.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      if (e.ctrlKey || e.metaKey) zoomTo(view.span * Math.exp(e.deltaY * 0.01), frameAt(e.clientX))
      else setView((v) => clampView(v.start + (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) / px, v.span))
    }
    el.addEventListener("wheel", onWheel, { passive: false })
    return () => el.removeEventListener("wheel", onWheel)
  })

  // an edge in the cut's time snapped within 8 px: a start to the nearest beat or word start, an end to the nearest
  // beat or word end
  const startsOut = useMemo(() => snaps.flatMap((f) => toOutput(segs, f) ?? []), [snaps, segs])
  const endsOut = useMemo(
    () =>
      ends.flatMap((f) => {
        const o = toOutput(segs, f - 1)
        return o === undefined ? [] : [o + 1]
      }),
    [ends, segs],
  )
  const snap = (o: number, to: number[]) => {
    let best = o
    for (const s of to) if (Math.abs(s - o) * px <= 8 && Math.abs(s - o) < Math.abs(best - o)) best = s
    return best
  }
  const partMove = (d: Extract<Drag, { kind: "part" }>, clientX: number) => {
    const by = Math.round((clientX - d.x) / px)
    const len = d.to - d.from
    const min = Math.max(1, parts.find((p) => p.i === d.i)?.by === "beat" ? floor : 1)
    if (d.edge === "both") {
      const a = Math.max(0, Math.min(length - len, snap(d.from + by, startsOut)))
      return { from: a, to: a + len }
    }
    if (d.edge === "start") return { from: Math.max(0, Math.min(d.to - min, snap(d.from + by, startsOut))), to: d.to }
    return { from: d.from, to: Math.min(length, Math.max(d.from + min, snap(d.to + by, endsOut))) }
  }

  const onMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) return
    if (d.kind === "seek") return onSeek(frameAt(e.clientX) / fps)
    if (d.kind === "part") {
      if (Math.abs(e.clientX - d.x) > 3) d.moved = true
      if (d.moved) setHeld({ i: d.i, ...partMove(d, e.clientX) })
      return
    }
    const by = Math.round((e.clientX - d.x) / px)
    if (d.kind === "trim") onSegs(trim(d.base, d.i, d.edge, by, frames))
    if (d.kind === "move" && Math.abs(e.clientX - d.x) > 4) d.moved = true
  }
  const onUp = (e: React.PointerEvent) => {
    const d = drag.current
    drag.current = null
    if (d?.kind === "part") {
      if (!d.moved) return setHeld(undefined)
      const to = partMove(d, e.clientX)
      // back in the render's time, which the parts are laid out in
      onPart?.(d.i, toSource(segs, to.from), toSource(segs, Math.max(to.from + 1, to.to) - 1) + 1)
      return
    }
    if (d?.kind !== "move" || !d.moved) return
    // dropped among the others: it goes before the first segment whose middle is right of the pointer
    const f = frameAt(e.clientX)
    const to = at.findIndex((s, j) => j !== d.i && s + (segs[j][1] - segs[j][0]) / 2 > f)
    const next = move(d.base, d.i, to < 0 ? segs.length : to > d.i ? to - 1 : to)
    if (!same(next, segs)) onSegs(next)
  }
  const seekFrom = (e: React.PointerEvent) => {
    lanes.current!.setPointerCapture(e.pointerId)
    drag.current = { kind: "seek" }
    onSeek(frameAt(e.clientX) / fps)
  }

  // the ruler's ticks: a label at least 72 px from the next
  const step = [0.5, 1, 2, 5, 10, 15, 30, 60, 120].find((s) => s * fps * px >= 72) ?? 300
  const ticks: number[] = []
  for (let s = Math.ceil(view.start / fps / step) * step; s * fps <= v1; s += step) ticks.push(s)

  // words and captions in the cut's time (a word that's been cut is gone)
  const wordsOut = useMemo(
    () =>
      words.flatMap((w, i) => {
        const o = toOutput(segs, Math.round(w.start * fps))
        return o === undefined ? [] : [{ text: w.text, from: o, to: o + Math.max(1, Math.round((w.end - w.start) * fps)), i }]
      }),
    [words, segs, fps],
  )
  const wordSpans = useMemo(() => wordBlocks(wordsOut, px, fps), [wordsOut, px, fps])
  const captionSpans = useMemo(
    () =>
      captions.flatMap((c, i): Span[] => {
        const o = toOutput(segs, Math.round(c.start * fps))
        return o === undefined ? [] : [{ from: o, to: o + Math.max(1, Math.round((c.end - c.start) * fps)), text: c.text, of: [i] }]
      }),
    [captions, segs, fps],
  )
  const markerOut = markers.map((m) => toOutput(segs, Math.round(m.at * fps)))
  const markerSpans = cluster(
    markerOut.map((o) => o ?? -1e9),
    px,
  ).filter((c) => c.from > -1e8 && c.from >= view.start && c.from <= v1)
  const visible = (a: number, b: number) => b >= view.start && a <= v1

  useEffect(() => setHeld(undefined), [parts])
  const partSpans = parts.flatMap((p) => {
    const from = toOutput(segs, p.from)
    if (from === undefined) return []
    const to = (toOutput(segs, p.to - 1) ?? from) + 1
    return [held?.i === p.i ? { ...p, from: held.from, to: held.to } : { ...p, from, to }]
  })

  const tw = thumbs ? Math.round((thumbs.w * (LANE - 4)) / thumbs.h) : 0
  const tracks = [
    ...(parts.length > 0
      ? Array.from({ length: Math.max(1, partLanes) }, (_, k) => ({
          label: k ? `${partsLabel} ${k + 1}` : partsLabel,
          icon: k ? <span className="text-2xs">↳</span> : <PartsIcon />,
        }))
      : []),
    captions.length > 0 && { label: "Captions", icon: <TextIcon /> },
    { label: "Picture", icon: <PictureIcon /> },
    words.length > 0 && { label: "Words", icon: <WordsIcon /> },
    peaks && peaks.length > 0 && { label: "Sound", icon: <SoundIcon /> },
  ].filter((t): t is { label: string; icon: React.JSX.Element } => !!t)

  return (
    <div data-strip data-testid="strip" className="shrink-0 border-t border-line bg-stage select-none">
      {/* the one bar (docs/editing.feature E1): transport and tools, history, the clip tools, the picked part's
          values, zoom, and the document's state */}
      <div role="toolbar" aria-label="Editor" className="flex h-11 items-center gap-0.5 border-b border-line px-2" data-testid="editor-bar">
        {lead && (
          <>
            {lead}
            <Sep />
          </>
        )}
        {/* undo and redo once there's something to take back, as the feed's timeline (11-16: two dimmed arrows otherwise) */}
        {history?.canUndo && (
          <IconButton label="Undo" kbd={osWords("⌘Z")} onClick={() => history.undo()} data-testid="strip-undo">
            <Undo />
          </IconButton>
        )}
        {history?.canRedo && (
          <IconButton label="Redo" kbd={osWords("⇧⌘Z")} onClick={() => history.redo()} data-testid="strip-redo">
            <Redo />
          </IconButton>
        )}
        {(history?.canUndo || history?.canRedo) && <Sep />}
        <IconButton
          label={sel?.track === "parts" && onPartSplit ? "Split the sequence at the playhead" : "Split at the playhead"}
          kbd="S"
          onClick={splitAt}
          data-testid="strip-split"
        >
          <Scissors />
        </IconButton>
        {/* with a clip or words picked (11-16: a dimmed bin otherwise) */}
        {sel && (
          <IconButton label={sel.track === "words" ? "Cut these words" : "Delete the clip"} kbd="Del" onClick={cutSel} data-testid="strip-delete">
            <Trash />
          </IconButton>
        )}
        <div className="flex min-w-0 flex-1 justify-center overflow-hidden px-1">{center}</div>
        {/* zoom: the whole piece, or Cmd/Ctrl-scroll, a pinch, = and − (11-16: two magnifiers and a slider beside it went) */}
        <IconButton label={osWords("The whole piece (= and − zoom, as ⌘-scroll does)")} kbd="Z" onClick={fit} active={view.span >= length} data-testid="strip-fit">
          <Fit />
        </IconButton>
        {trail && (
          <>
            <Sep />
            {trail}
          </>
        )}
      </div>

      <div className="flex">
        {/* track icons */}
        <div className="shrink-0 border-r border-line" style={{ width: GUTTER }}>
          <div style={{ height: RULER }} />
          {tracks.map((t) => (
            <div key={t.label} title={t.label} aria-label={t.label} className="mt-1 grid place-items-center text-ink-4 [&_svg]:size-3.5" style={{ height: LANE - 4 }}>
              {t.icon}
            </div>
          ))}
        </div>

        <div
          ref={lanes}
          className="relative min-w-0 flex-1 overflow-hidden pb-1.5"
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={() => (drag.current = null)}
          tabIndex={0}
          aria-label="Timeline"
        >
          {/* ruler: scrub, ticks, markers */}
          <div className="relative cursor-pointer border-b border-line" style={{ height: RULER }} data-testid="strip-ruler" onPointerDown={seekFrom}>
            {ticks.map((s) => (
              <span key={s} className="absolute bottom-0 h-1.5 w-px bg-line-strong" style={{ left: x(s * fps) }}>
                <span className="tabular absolute bottom-1.5 left-1 font-mono text-[10px] whitespace-nowrap text-ink-4">{timecode(s, step < 1)}</span>
              </span>
            ))}
            {markerSpans.map((c) => {
              const ms = c.of.map((i) => markers[i])
              const serious = ms.some((m) => m.rank === "P0" || m.rank === "P1")
              return (
                <button
                  key={c.of.join("-")}
                  type="button"
                  title={ms.map((m) => `${m.rank ? `${m.rank} ` : ""}${m.label}`).join("\n")}
                  data-testid="strip-marker"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => onSeek(c.from / fps)}
                  className={cn(
                    "absolute top-0.5 flex h-3.5 min-w-1.5 -translate-x-1/2 items-center justify-center rounded-sm px-0.5 font-mono text-[9px] leading-none font-medium text-lane-ink",
                    serious ? "bg-fail" : "bg-ink-3",
                  )}
                  style={{ left: x(c.from) }}
                >
                  {c.of.length > 1 ? c.of.length : ""}
                </button>
              )
            })}
          </div>

          {/* parts: the composition's Hook, cards and ask, moved and trimmed on the words or beats they're cued on */}
          {parts.length > 0 &&
            Array.from({ length: Math.max(1, partLanes) }, (_, lane) => (
              <Lane key={`parts-${lane}`} onPointerDown={seekFrom}>
                {partSpans
                  .filter((p) => (p.lane ?? 0) === lane && visible(p.from, p.to))
                  .map((p) => {
                    const picked = sel?.track === "parts" && sel.i === p.i
                    const w = Math.max(3, (p.to - p.from) * px - 2)
                    const grab = (edge: "start" | "end" | "both") => (e: React.PointerEvent) => {
                      e.stopPropagation()
                      lanes.current!.setPointerCapture(e.pointerId)
                      setSel({ track: "parts", i: p.i })
                      const base = parts.find((q) => q.i === p.i)!
                      const from = toOutput(segs, base.from) ?? p.from
                      drag.current = { kind: "part", i: p.i, edge, x: e.clientX, from, to: (toOutput(segs, base.to - 1) ?? from) + 1, moved: false }
                    }
                    return (
                      <div
                        key={p.i}
                        data-testid={`strip-part-${p.i}`}
                        data-from={p.from}
                        data-to={p.to}
                        title={`${p.name}: ${p.label} (on the ${p.by === "beat" ? "beats" : p.by === "word" ? "words" : "frames"})`}
                        onPointerDown={grab("both")}
                        onDoubleClick={() => onSeek(p.from / fps)}
                        className={cn(
                          "absolute inset-y-0.5 cursor-grab overflow-hidden rounded-md bg-lane-part text-[11px] leading-8 font-medium whitespace-nowrap text-lane-ink",
                          picked && "ring-[1.5px] ring-ink ring-offset-1 ring-offset-stage",
                          held?.i === p.i && "opacity-80",
                        )}
                        style={{ left: x(p.from), width: w }}
                      >
                        {w + Math.min(0, x(p.from)) >= LABEL && (
                          <span className="block truncate px-2" style={{ marginLeft: Math.max(0, -x(p.from)) }}>
                            <span className="font-semibold">{p.name}</span> <span className="opacity-70">{p.label}</span>
                          </span>
                        )}
                        {(["start", "end"] as const).map((edge) => (
                          <span
                            key={edge}
                            data-testid={`strip-part-${p.i}-${edge}`}
                            onPointerDown={grab(edge)}
                            className={cn(
                              "absolute inset-y-0 w-2 cursor-ew-resize transition-colors hover:bg-ink/80",
                              edge === "start" ? "left-0 rounded-l-md" : "right-0 rounded-r-md",
                              picked ? "bg-ink/70" : "bg-transparent",
                            )}
                          />
                        ))}
                      </div>
                    )
                  })}
              </Lane>
            ))}

          {/* captions: what's written on screen */}
          {captions.length > 0 && (
            <Lane onPointerDown={seekFrom}>
              {captionSpans
                .filter((s) => visible(s.from, s.to))
                .map((s) => (
                  <Clip key={s.of[0]} kind="text" left={x(s.from)} width={(s.to - s.from) * px} title={s.text}>
                    {s.text}
                  </Clip>
                ))}
            </Lane>
          )}

          {/* picture: the segments, each a filmstrip */}
          <Lane onPointerDown={seekFrom}>
            {segs.map(([a, b], i) => {
              const left = x(at[i])
              const w = (b - a) * px
              if (!visible(at[i], at[i] + b - a)) return null
              const picked = sel?.track === "picture" && sel.i === i
              // the filmstrip: one tile every tw px across the visible part of the clip, each the frame at its left edge
              const first = Math.max(0, Math.floor(-left / tw))
              const last = thumbs && tw > 0 ? Math.ceil(Math.min(w, width - left) / tw) : 0
              return (
                <div
                  key={`${a}-${b}-${i}`}
                  data-testid={`strip-seg-${i}`}
                  onPointerDown={(e) => {
                    e.stopPropagation()
                    lanes.current!.setPointerCapture(e.pointerId)
                    setSel({ track: "picture", i })
                    drag.current = { kind: "move", i, x: e.clientX, base: segs, moved: false }
                  }}
                  className={cn(
                    "absolute inset-y-0.5 cursor-grab overflow-hidden rounded-md border-2 border-lane-picture bg-lane-picture",
                    picked && "ring-[1.5px] ring-ink ring-offset-1 ring-offset-stage",
                  )}
                  style={{ left, width: Math.max(3, w - 3) }}
                >
                  {thumbs &&
                    Array.from({ length: Math.max(0, last - first) }, (_, k) => {
                      const tx = (first + k) * tw
                      const src = toSource(segs, Math.round(at[i] + tx / px))
                      const n = Math.min(thumbs.count - 1, Math.floor((src / frames) * thumbs.count))
                      return (
                        <span
                          key={first + k}
                          className="absolute inset-y-0 border-r border-black/50"
                          style={{ left: tx, width: tw, ...tileStyle(thumbs, n, tw) }}
                        />
                      )
                    })}
                  {/* (no "Scene 3 0:02" on every clip, 11-16: its frames and where it sits say both, as on the feed's timeline) */}
                  {false && w >= 40 && (
                    <span className="absolute top-1 left-2 flex max-w-[calc(100%-16px)] items-center gap-1 overflow-hidden rounded-sm bg-black/70 px-1 text-[10px] leading-4 whitespace-nowrap text-ink">
                      <span className="font-medium">{cuts.length ? `Scene ${cuts.filter((c) => c <= a).length + 1}` : "Clip"}</span>
                      {w >= 110 && <span className="tabular font-mono text-ink-3">{timecode(a / fps)}</span>}
                    </span>
                  )}
                  {(["start", "end"] as const).map((edge) => (
                    <span
                      key={edge}
                      data-testid={`strip-seg-${i}-${edge}`}
                      onPointerDown={(e) => {
                        e.stopPropagation()
                        lanes.current!.setPointerCapture(e.pointerId)
                        setSel({ track: "picture", i })
                        drag.current = { kind: "trim", i, edge, x: e.clientX, base: segs }
                      }}
                      className={cn(
                        "absolute inset-y-0 w-2 cursor-ew-resize transition-colors hover:bg-ink/80",
                        edge === "start" ? "left-0 rounded-l-md" : "right-0 rounded-r-md",
                        picked ? "bg-ink/70" : "bg-lane-picture/0",
                      )}
                    />
                  ))}
                </div>
              )
            })}
          </Lane>

          {/* words: the transcript in the cut's time, words or phrases by zoom */}
          {words.length > 0 && (
            <Lane onPointerDown={seekFrom}>
              {wordSpans
                .filter((s) => visible(s.from, s.to))
                .map((s) => (
                  <Clip
                    key={s.of.join("-")}
                    kind="words"
                    left={x(s.from)}
                    width={(s.to - s.from) * px}
                    title={s.text}
                    picked={sel?.track === "words" && sel.of.join() === s.of.join()}
                    testid="strip-word"
                    onPointerDown={(e) => {
                      e.stopPropagation()
                      setSel({ track: "words", of: s.of })
                    }}
                    onDoubleClick={() => (s.of.length > 1 ? setView(clampView(s.from - fps, s.to - s.from + 2 * fps)) : onSeek(s.from / fps))}
                  >
                    {s.text}
                  </Clip>
                ))}
            </Lane>
          )}

          {/* sound: loudness through the cut, each bar the loudest frame under it */}
          {peaks && peaks.length > 0 && (
            <Lane onPointerDown={seekFrom}>
              {segs.map(([a, b], i) => {
                const left = x(at[i])
                const w = Math.max(3, (b - a) * px - 3)
                if (!visible(at[i], at[i] + b - a)) return null
                const bars: ReactNode[] = []
                for (let bx = Math.max(0, Math.floor(-left / 3) * 3); bx < Math.min(w, width - left); bx += 3) {
                  const f0 = a + Math.floor(bx / px)
                  const f1 = Math.max(f0 + 1, a + Math.floor((bx + 3) / px))
                  let p = 0
                  for (let f = f0; f < f1 && f < peaks.length; f++) p = Math.max(p, peaks[f] ?? 0)
                  const h = Math.max(1, p * (LANE - 14))
                  bars.push(<rect key={bx} x={bx} y={(LANE - 4 - h) / 2} width={2} height={h} rx={1} />)
                }
                return (
                  <div key={`${a}-${b}-${i}`} className="absolute inset-y-0.5 overflow-hidden rounded-md bg-lane-sound/15 ring-1 ring-lane-sound/45 ring-inset" style={{ left, width: w }}>
                    <svg className="absolute inset-0 h-full fill-lane-sound" style={{ width: w }}>
                      {bars}
                    </svg>
                  </div>
                )
              })}
            </Lane>
          )}

          {/* the playhead: its handle on the ruler drags; its line crosses every lane */}
          {head >= view.start && head <= v1 && (
            <div className="pointer-events-none absolute inset-y-0 z-10" style={{ left: x(head) }} data-testid="strip-head">
              <span className="absolute inset-y-0 -left-px w-0.5 bg-accent" />
              <span
                className="pointer-events-auto absolute top-0.5 -left-[6px] h-4 w-3 cursor-ew-resize bg-accent [clip-path:polygon(0_0,100%_0,100%_68%,50%_100%,0_68%)]"
                onPointerDown={(e) => {
                  e.stopPropagation()
                  seekFrom(e)
                }}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function Lane({ children, onPointerDown }: { children: ReactNode; onPointerDown: (e: React.PointerEvent) => void }) {
  return (
    <div className="relative mt-1" style={{ height: LANE - 4 }} onPointerDown={onPointerDown}>
      {children}
    </div>
  )
}

/** a block on a lane, in its kind's colour; the label shows only when the block can hold it */
function Clip({
  kind,
  left,
  width,
  title,
  picked,
  testid,
  children,
  onPointerDown,
  onDoubleClick,
}: {
  kind: "text" | "words"
  left: number
  width: number
  title: string
  picked?: boolean
  testid?: string
  children: ReactNode
  onPointerDown?: (e: React.PointerEvent) => void
  onDoubleClick?: () => void
}) {
  const w = Math.max(3, width - 2)
  return (
    <button
      type="button"
      title={title}
      data-testid={testid}
      onPointerDown={onPointerDown ?? ((e) => e.stopPropagation())}
      onDoubleClick={onDoubleClick}
      className={cn(
        "absolute inset-y-0.5 overflow-hidden rounded-md px-1.5 text-left text-[11px] leading-8 font-medium whitespace-nowrap text-lane-ink",
        kind === "text" ? "bg-lane-caption" : "bg-lane-words",
        picked && "ring-[1.5px] ring-ink ring-offset-1 ring-offset-stage",
      )}
      style={{ left, width: w }}
    >
      {/* the label keeps to the clip's visible part, so a clip that starts off-screen still says what it is */}
      {w + Math.min(0, left) >= LABEL && (
        <span className="block truncate" style={{ marginLeft: Math.max(0, -left) }}>
          {children}
        </span>
      )}
    </button>
  )
}

const Sep = () => <span className="mx-1.5 h-4 w-px shrink-0 bg-line" aria-hidden />
