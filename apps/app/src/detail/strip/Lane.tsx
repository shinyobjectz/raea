// One lane of the timeline, drawn by its kind: the filmstrip, the sound's loudness (a centred waveform) or its pitches (a
// spectrogram that takes a box, strip/Spectrogram.tsx), the picture's motion (bars from the floor), the scenes as
// numbered clips, the captions and the words as blocks of text, and the
// critique's findings as marks. Tall, a lane carries its labels; thin, only its shape. Every kind reads the same way:
// the scene under the pointer lights, the cuts run through as hairlines, and what has played is dimmed.
import type { ReactNode } from "react"
import { cn } from "@/lib/cn"
import { cluster, merge, MIN, type Span } from "../timeline/lod"
import type { Film, Mark } from "./film"
import { barsOf, joinOverlaps, scenesOf, tileFill, tilesAcross } from "./geometry"
import { isPluginKind, type LaneKind } from "./lanes"
import type { SoundBox } from "../marks"
import { type ShownBox, Spectrogram } from "./Spectrogram"

export const TALL = 56
export const THIN = 24
/** the row between the lanes where the comments' pins sit */
export const PINS = 12
const BARS = 240
/** a block shows its words from this width */
const LABEL = 30
/** tall, a words block merges until it holds a phrase this wide */
const PHRASE = 56

export interface LaneProps {
  kind: LaneKind
  /** a plugin's lane, drawn in its own frame (strip/PluginLane.tsx), when `kind` is one */
  plugin?: ReactNode
  tall: boolean
  film: Film
  marks: Mark[]
  duration: number
  /** the strip's width in px: how many frames fit, which words merge */
  width: number
  /** how far the piece has played, 0..100 */
  at: number
  /** the scene under the pointer */
  scene?: { from: number; to: number }
  /** a moment as a percentage across the strip */
  pct: (s: number) => number
  onSeek: (t: number) => void
  /** the boxes drawn on the sound (FP11c), on the Spectrogram lane */
  boxes?: ShownBox[]
  /** whether a drag on the Spectrogram lane draws a box (the Comment tool), and what it gives */
  drawBox?: boolean
  onBox?: (b: SoundBox | number) => void
}

export function Lane(p: LaneProps) {
  const h = p.tall ? TALL : THIN
  const cuts = p.film.cuts ?? []
  const blocks = p.kind === "scenes" || p.kind === "captions" || p.kind === "words"
  return (
    <div
      className={cn("relative overflow-hidden rounded-md transition-[height] duration-200 ease-out", (p.kind === "frames" || blocks) && "bg-raised", p.kind === "frames" && !p.film.thumbs && "animate-pulse")}
      style={{ height: h }}
      data-testid={`lane-${p.kind}`}
      data-tall={p.tall || undefined}
    >
      {p.kind === "frames" && <Frames {...p} h={h} />}
      {(p.kind === "sound" || p.kind === "motion") && <Bars {...p} />}
      {p.kind === "scenes" && <Scenes {...p} />}
      {(p.kind === "captions" || p.kind === "words") && <Runs {...p} />}
      {p.kind === "checks" && <Checks {...p} />}
      {p.kind === "beats" && <BeatTicks {...p} />}
      {p.kind === "spectrum" && <Spectrogram spectrum={p.film.spectrum} duration={p.duration} boxes={p.boxes} drawing={p.drawBox} onBox={p.onBox} />}
      {isPluginKind(p.kind) && p.plugin}
      {/* the cuts, through every lane but the one made of them */}
      {p.kind !== "scenes" &&
        cuts.map((c) => (
          <span
            key={c}
            className={cn("absolute inset-y-0 w-px", p.kind === "frames" ? "bg-black/70 shadow-[1px_0_0_rgb(255_255_255/0.22)]" : "bg-line-strong")}
            style={{ left: `${p.pct(c)}%` }}
          />
        ))}
      {p.scene && <span className="pointer-events-none absolute inset-y-0 bg-ink/8 ring-1 ring-ink/25 ring-inset transition-opacity duration-150" style={{ left: `${p.pct(p.scene.from)}%`, width: `${p.pct(p.scene.to) - p.pct(p.scene.from)}%` }} data-testid={p.tall ? "filmstrip-scene" : undefined} />}
      {/* a dark veil over what's gone by, so the played part reads as played; the bars say it in their ink */}
      {p.kind !== "sound" && p.kind !== "motion" && p.kind !== "beats" && !isPluginKind(p.kind) && <span className="pointer-events-none absolute inset-y-0 left-0 bg-black/35" style={{ width: `${p.at}%` }} />}
    </div>
  )
}

function Frames({ film, width, h }: LaneProps & { h: number }) {
  const t = film.thumbs
  if (!t) return null
  const tiles = width ? tilesAcross(t.count, Math.round(width / (h * (t.w / t.h)))) : []
  return (
    <div className="flex size-full" data-testid="filmstrip-frames">
      {tiles.map((n, i) => (
        <div key={i} className="h-full min-w-0 flex-1 border-r border-black/40 last:border-r-0" style={tileFill(t, n)} />
      ))}
    </div>
  )
}

/** Sound as a waveform about the middle; motion as bars standing on the floor. Played bars in brighter ink. */
function Bars({ kind, film, tall, at }: LaneProps) {
  const values = kind === "sound" ? film.peaks : film.motion
  const bars = values?.length ? barsOf(values, BARS) : null
  const floor = kind === "motion"
  return (
    <svg viewBox={`0 0 ${BARS} 100`} preserveAspectRatio="none" className="block size-full" aria-hidden data-testid={`filmstrip-${kind}`}>
      {(bars ?? []).map((v, i) => {
        const h = Math.max(tall ? 2 : 4, v * 96)
        return <rect key={i} x={i + 0.15} y={floor ? 100 - h : (100 - h) / 2} width={0.7} height={h} fill={i / BARS < at / 100 ? "var(--ink-2)" : "var(--ink-4)"} />
      })}
      {bars && bars.every((v) => v < 0.01) && <line x1={0} x2={BARS} y1={floor ? 99 : 50} y2={floor ? 99 : 50} stroke="var(--ink-4)" strokeWidth={2} vectorEffect="non-scaling-stroke" />}
    </svg>
  )
}

/** The beat as ticks where each falls, the bar's first beat full height and the rest under it; tall, the tempo in the
 *  corner. Played ticks in brighter ink, as the bars are. */
function BeatTicks({ film, duration, tall, at }: LaneProps) {
  const b = film.beats
  if (!b || !duration) return null
  const per = Math.max(1, b.perBar)
  return (
    <>
      <svg viewBox="0 0 1000 100" preserveAspectRatio="none" className="block size-full" aria-hidden data-testid="filmstrip-beats">
        {b.beats.map((s, i) => {
          const x = (s / duration) * 1000
          if (x < 0 || x > 1000) return null
          const down = i % per === 0
          const h = down ? 84 : tall ? 40 : 48
          return <line key={i} x1={x} x2={x} y1={100 - h} y2={100} stroke={x / 10 < at ? "var(--ink-2)" : down ? "var(--ink-3)" : "var(--ink-4)"} strokeWidth={down ? 2 : 1} vectorEffect="non-scaling-stroke" />
        })}
      </svg>
      {tall && <span className="tabular pointer-events-none absolute top-1 right-1.5 font-mono text-2xs text-ink-4">{Math.round(b.tempo)} bpm</span>}
    </>
  )
}

const seconds = (s: number) => (s >= 10 ? `${Math.round(s)}s` : `${Math.round(s * 10) / 10}s`)

/** Each scene a clip: numbered, with its length when there's room, neighbours told apart by a step of tone. */
function Scenes({ film, duration, width, tall, pct, onSeek }: LaneProps) {
  const px = duration ? width / duration : 0
  return (
    <>
      {scenesOf(film.cuts ?? [], duration).map((s) => {
        const w = (s.to - s.from) * px
        return (
          <button
            key={s.n}
            type="button"
            tabIndex={-1}
            aria-label={`Scene ${s.n}`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation()
              onSeek(s.from)
            }}
            className={cn("absolute inset-y-0 flex items-center overflow-hidden text-left outline-none", s.n % 2 ? "bg-ink/4" : "bg-ink/8", tall ? "px-2" : "px-1")}
            style={{ left: `calc(${pct(s.from)}% + ${s.n > 1 ? 1 : 0}px)`, width: `calc(${pct(s.to) - pct(s.from)}% - ${s.n > 1 ? 1 : 0}px)` }}
            data-testid={`scene-${s.n}`}
          >
            {w >= LABEL && (
              <span className="tabular flex w-full items-baseline gap-1.5 font-mono text-2xs whitespace-nowrap">
                <span className="text-ink-2">{s.n}</span>
                {tall && w >= 72 && <span className="ml-auto text-ink-4">{seconds(s.to - s.from)}</span>}
              </span>
            )}
          </button>
        )
      })}
    </>
  )
}

/** Captions, or the words said, as blocks: a run too narrow to see joins its neighbour, within a breath first. */
function Runs({ kind, film, duration, width, tall, pct }: LaneProps) {
  const px = duration ? width / duration : 0
  let spans: Span[]
  // words merge until each block holds a readable phrase (a breath first, then across short silences); tall, the
  // blocks need room for their words, thin only enough to be seen
  if (kind === "words") {
    const words = film.words ?? []
    const one = words.map((w, k) => ({ from: w.start, to: Math.max(w.start + 0.05, Math.min(w.end, words[k + 1]?.start ?? Infinity)), text: w.text, of: [k] }))
    const min = tall ? PHRASE : MIN
    spans = merge(merge(one, px, min, 0.3), px, min, 2)
  } else
    spans = merge(
      joinOverlaps(film.captions ?? []).map((c, i) => ({ from: c.start, to: c.end, text: c.text, of: [i] })),
      px,
      22,
      1,
    )
  return (
    <>
      {spans.map((s) => {
        const w = (s.to - s.from) * px
        return (
          <span
            key={`${s.from}-${s.of[0]}`}
            className={cn("absolute inset-y-[3px] overflow-hidden rounded-sm bg-ink/6 ring-1 ring-ink/8 ring-inset", tall && "flex items-center px-1.5")}
            style={{ left: `${pct(s.from)}%`, width: `calc(${pct(s.to) - pct(s.from)}% - 2px)` }}
            title={s.text}
            data-run={s.text}
            data-testid={`${kind}-block`}
          >
            {tall && w >= LABEL && <span className={cn("min-w-0 truncate text-2xs", kind === "captions" ? "text-ink" : "text-ink-2")}>{s.text}</span>}
          </span>
        )
      })}
    </>
  )
}

/** The critique's findings where they fall: a mark in the fail colour when serious, folded with a count when they'd
 *  touch; tall, each names itself until the next one. A click goes to the moment. */
function Checks({ marks, duration, width, tall, pct, onSeek }: LaneProps) {
  const px = duration ? width / duration : 0
  const spans = cluster(
    marks.map((m) => m.at),
    px,
    8,
  )
  return (
    <>
      {spans.map((c, i) => {
        const ms = c.of.map((k) => marks[k])
        const serious = ms.some((m) => m.rank === "P0" || m.rank === "P1")
        const next = spans[i + 1]?.from ?? duration
        const room = (next - c.from) * px - 14
        const label = ms.length > 1 ? `${ms.length} findings` : ms[0].label
        return (
          <button
            key={c.of.join("-")}
            type="button"
            tabIndex={-1}
            aria-label={ms.map((m) => `${m.rank ? `${m.rank} ` : ""}${m.label}`).join(", ")}
            title={ms.map((m) => `${m.rank ? `${m.rank} ` : ""}${m.label}`).join("\n")}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation()
              onSeek(c.from)
            }}
            className="group/check absolute inset-y-0 flex items-center gap-1.5 outline-none"
            style={{ left: `${pct(c.from)}%` }}
            data-testid="check-mark"
          >
            <span className={cn("absolute inset-y-0 left-0 w-px", serious ? "bg-fail/60" : "bg-line-strong")} />
            <span className={cn("relative flex h-3.5 min-w-1.5 items-center justify-center rounded-sm px-0.5 font-mono text-[9px] leading-none font-medium text-lane-ink", serious ? "bg-fail" : "bg-ink-3")}>{ms.length > 1 ? ms.length : ""}</span>
            {tall && room >= 48 && (
              <span className="truncate text-2xs text-ink-2" style={{ maxWidth: room }}>
                {ms.length === 1 && ms[0].rank && <span className={cn("mr-1 font-mono", serious ? "text-fail" : "text-ink-4")}>{ms[0].rank}</span>}
                {label}
              </span>
            )}
          </button>
        )
      })}
    </>
  )
}
