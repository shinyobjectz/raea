// What a track's clips show, picked on its head (raea docs/timeline.feature TL1c; Shane 11-13: "the switcher on the
// left for video/audio and we should basically allow those to expand"): the frames, the waveform, the spectrogram,
// the words said, how much the picture moves. One not worked out yet is offered with what working it out is called,
// and shows once it is done. The track grows and shrinks by its lower edge, and what it shows gains detail with it.
// Each drawing is of the clip's own stretch of its source, so a clip moved, trimmed or split keeps its own.
import { type ComponentType, useEffect, useRef, useState } from "react"
import { DropdownMenu } from "radix-ui"
import Check from "~icons/solar/check-read-linear"
import { cn } from "@/lib/cn"
import { menu, menuRow } from "@/shell/rows"
import type { Spectrum } from "../detail/strip/film"
import type { Word } from "../detail/timeline/Strip"

/** One thing a track's clips can show. */
export interface TrackView {
  id: string
  label: string
  /** what it is, for the tooltip */
  hint?: string
  Icon: ComponentType<{ className?: string }>
  /** not worked out yet: what pressing it does, and how that is going */
  make?: { verb: string; doing: string; running: boolean; failed?: string; run: () => void }
}

export function ViewPicker({ track, name, views, current, onPick }: { track: string; name: string; views: TrackView[]; current: string; onPick: (id: string) => void }) {
  const now = views.find((v) => v.id === current && !v.make) ?? views.find((v) => !v.make) ?? views[0]
  const busy = views.some((v) => v.make?.running)
  // open while one is being worked out, saying how it goes; shut once it is there (the track shows it then), and
  // left open on a failure, saying why
  const [open, setOpen] = useState(false)
  const [waiting, setWaiting] = useState<string>()
  const ready = !!waiting && views.some((v) => v.id === waiting && !v.make)
  useEffect(() => {
    if (ready) (setOpen(false), setWaiting(undefined))
  }, [ready])
  if (!now) return null
  return (
    <DropdownMenu.Root modal={false} open={open} onOpenChange={(o) => (setOpen(o), o || setWaiting(undefined))}>
      <DropdownMenu.Trigger
        aria-label={`${name}: ${now.label}. Pick what its clips show`}
        title={`${now.label}${now.hint ? `: ${now.hint}` : ""} (click for another)`}
        className="relative grid size-5 shrink-0 place-items-center rounded-sm text-ink-3 outline-none hover:bg-hover hover:text-ink focus-visible:ring-1 focus-visible:ring-accent data-[state=open]:bg-selected data-[state=open]:text-ink"
        data-testid={`view-pick-${track}`}
        data-view={now.id}
      >
        <now.Icon className="size-3.5" />
        {busy && <span className="absolute top-0 right-0 size-1.5 animate-pulse rounded-full bg-ink-2" />}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content side="right" align="start" sideOffset={4} collisionPadding={12} className={`${menu} min-w-44`}>
          <DropdownMenu.Label className="px-2 py-1 text-2xs text-ink-4">{name} shows</DropdownMenu.Label>
          {views.map((v) =>
            v.make ? (
              <DropdownMenu.Item
                key={v.id}
                className={cn(menuRow, "text-ink-3")}
                disabled={v.make.running}
                onSelect={(e) => {
                  // the menu stays open on how it is going; once worked out, the track shows it
                  e.preventDefault()
                  v.make!.run()
                  onPick(v.id)
                  setWaiting(v.id)
                }}
                title={v.make.failed ? `It didn't work: ${v.make.failed}` : `${v.make.verb}: ${v.hint ?? v.label}`}
                data-testid={`view-make-${track}-${v.id}`}
                data-running={v.make.running || undefined}
              >
                <v.Icon />
                <span className="flex-1">{v.label}</span>
                <span className="rounded-sm px-1 text-2xs text-ink-4 ring-1 ring-line-strong ring-inset">{v.make.running ? v.make.doing : v.make.failed ? "Try again" : v.make.verb}</span>
              </DropdownMenu.Item>
            ) : (
              <DropdownMenu.Item key={v.id} className={menuRow} onSelect={() => onPick(v.id)} title={v.hint} data-testid={`view-${track}-${v.id}`} data-current={v.id === now.id || undefined}>
                <v.Icon />
                <span className="flex-1">{v.label}</span>
                {v.id === now.id && <Check />}
              </DropdownMenu.Item>
            ),
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}

/** A stretch of the source, in seconds: what a clip shows of it. */
export interface Span {
  from: number
  to: number
}

/** How loud the clip's stretch is: `peaks` 0..1 at even steps through its whole source, `span` the stretch as
 *  fractions of it. */
export function WaveSpan({ peaks, span, w, h, id, className }: { peaks: number[]; span: Span; w: number; h: number; id: string; className?: string }) {
  if (!peaks.length) return null
  const n = Math.max(1, Math.min(Math.floor(w / 3), 400))
  return (
    <svg width={w} height={h} viewBox={`0 0 ${n} 1`} preserveAspectRatio="none" className={className} aria-hidden data-testid={`wave-${id}`}>
      {Array.from({ length: n }, (_, i) => {
        const at = Math.floor((span.from + ((span.to - span.from) * (i + 0.5)) / n) * peaks.length)
        const v = Math.max(0.04, peaks[Math.min(peaks.length - 1, Math.max(0, at))] ?? 0)
        return <rect key={i} x={i + 0.15} y={0.5 - v / 2} width={0.7} height={v} className="fill-emerald-300/70" />
      })}
    </svg>
  )
}

/** The spectrogram of the clip's stretch: pitch up the clip's height, low at the bottom, loud as bright. */
export function SpectrumSpan({ spectrum, span, w, h, id }: { spectrum: Spectrum; span: Span; w: number; h: number; id: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const cols = Math.max(1, Math.min(Math.round(w), 600))
  useEffect(() => {
    const ctx = ref.current?.getContext("2d")
    if (!ctx) return
    const { bands, perSecond, bytes } = spectrum
    const img = ctx.createImageData(cols, bands)
    for (let x = 0; x < cols; x++) {
      const col = Math.floor((span.from + ((span.to - span.from) * (x + 0.5)) / cols) * perSecond)
      if (col < 0 || col >= spectrum.cols) continue
      for (let b = 0; b < bands; b++) {
        const v = bytes[col * bands + b]
        const at = ((bands - 1 - b) * cols + x) * 4
        // the theme's green, brighter where it is louder
        img.data[at] = Math.round(v * 0.35)
        img.data[at + 1] = v
        img.data[at + 2] = Math.round(v * 0.6)
        img.data[at + 3] = Math.round(40 + v * 0.84)
      }
    }
    ctx.putImageData(img, 0, 0)
  }, [spectrum, span.from, span.to, cols])
  return <canvas ref={ref} width={cols} height={spectrum.bands} style={{ width: w, height: h }} className="block opacity-90" aria-hidden data-testid={`spectrum-${id}`} />
}

/** The words said in the clip's stretch, each where it is said and as wide as it lasts. */
export function WordsSpan({ words, span, w, h, id }: { words: Word[]; span: Span; w: number; h: number; id: string }) {
  const len = Math.max(0.001, span.to - span.from)
  const on = words.filter((x) => x.end > span.from && x.start < span.to)
  return (
    <span className="relative block overflow-hidden" style={{ width: w, height: h }} aria-hidden data-testid={`words-${id}`} data-words={on.length}>
      {on.map((x, i) => {
        const left = ((Math.max(x.start, span.from) - span.from) / len) * w
        const width = Math.max(2, ((Math.min(x.end, span.to) - Math.max(x.start, span.from)) / len) * w)
        return (
          <span key={i} className="absolute top-1/2 -translate-y-1/2 truncate rounded-[2px] bg-amber-300/20 px-0.5 text-[10px] leading-tight text-amber-100" style={{ left, width, fontSize: Math.min(13, Math.max(9, h * 0.32)) }}>
            {x.text}
          </span>
        )
      })}
    </span>
  )
}

/** How much the picture moves across the clip's stretch, as an area: `motion` is 0 to 1 at even steps through the
 *  whole film (one a filmstrip frame, detail/strip/motion.ts), and `span` is the stretch as fractions of the film. */
export function EnergySpan({ motion, span, w, h, id }: { motion: number[]; span: Span; w: number; h: number; id: string }) {
  const n = Math.max(2, Math.min(Math.floor(w / 4), 200))
  const at = (f: number) => motion[Math.min(motion.length - 1, Math.max(0, Math.floor(f * motion.length)))] ?? 0
  const pts = Array.from({ length: n }, (_, i) => {
    const v = Math.min(1, Math.max(0, at(span.from + ((span.to - span.from) * i) / (n - 1))))
    return `${(i / (n - 1)) * 100},${100 - v * 92}`
  })
  return (
    <svg width={w} height={h} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden data-testid={`energy-${id}`}>
      <polygon points={`0,100 ${pts.join(" ")} 100,100`} className="fill-sky-300/35" />
      <polyline points={pts.join(" ")} className="fill-none stroke-sky-200/80" strokeWidth={1.2} vectorEffect="non-scaling-stroke" />
    </svg>
  )
}
