// The sound's spectrogram (raea docs/fingerprint.feature FP11c): its pitches over time on a mel scale, low at the
// bottom, drawn from host/spectrum.ts's bytes. It's the timeline's Spectrogram lane under a video's picture, and the
// sound itself's view in Listen. Drawing on, a drag is a box around the part of the sound meant (a hiss up high, a hum
// down low): the note keeps its span and its pitch band (detail/marks.ts soundMark), and a click is a moment. Drawing
// off, the pointer goes through to the strip under it, which scrubs. Notes' boxes stay drawn on it in their hue.
import { useEffect, useRef, useState } from "react"
import { cn } from "@/lib/cn"
import { bandLabel, type SoundBox, soundBoxOf } from "../marks"
import { type Spectrum, spectrumOf } from "./film"

/** a box drawn on the spectrogram: a note's (its author's hue) or the one being drawn or written */
export interface ShownBox extends SoundBox {
  key: string
  color?: string
}

/** A media file's spectrogram, from the host; null when it has none */
export function useSpectrum(media: string | undefined): Spectrum | null | undefined {
  const [s, setS] = useState<Spectrum | null>()
  useEffect(() => {
    setS(undefined)
    if (!media) return
    let live = true
    fetch("/host/spectrogram", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ media }) })
      .then((r) => (r.ok ? r.json() : null))
      .then((v: unknown) => live && setS(spectrumOf(v)))
      .catch(() => live && setS(null))
    return () => {
      live = false
    }
  }, [media])
  return s
}

/** a theme colour as rgb, read off a pixel so any CSS colour (oklch too) works */
function rgbOf(ctx: CanvasRenderingContext2D, css: string): [number, number, number] {
  ctx.clearRect(0, 0, 1, 1)
  ctx.fillStyle = css
  ctx.fillRect(0, 0, 1, 1)
  const d = ctx.getImageData(0, 0, 1, 1).data
  return [d[0], d[1], d[2]]
}

/** The spectrogram's picture: quiet transparent, the accent's hue rising into ink as it gets louder */
function Picture({ spectrum }: { spectrum: Spectrum }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current
    const ctx = c?.getContext("2d", { willReadFrequently: true })
    if (!c || !ctx) return
    const css = getComputedStyle(c)
    const lo = rgbOf(ctx, css.getPropertyValue("--accent").trim() || "rgb(140 130 255)")
    const hi = rgbOf(ctx, css.getPropertyValue("--ink").trim() || "white")
    const { cols, bands, bytes } = spectrum
    const img = ctx.createImageData(cols, bands)
    for (let x = 0; x < cols; x++)
      for (let b = 0; b < bands; b++) {
        const v = bytes[x * bands + b] / 255
        const i = ((bands - 1 - b) * cols + x) * 4
        const k = v * v
        img.data[i] = lo[0] + (hi[0] - lo[0]) * k
        img.data[i + 1] = lo[1] + (hi[1] - lo[1]) * k
        img.data[i + 2] = lo[2] + (hi[2] - lo[2]) * k
        img.data[i + 3] = Math.min(255, 255 * Math.pow(v, 1.4) * 1.15)
      }
    ctx.putImageData(img, 0, 0)
  }, [spectrum])
  return <canvas ref={ref} width={spectrum.cols} height={spectrum.bands} className="absolute inset-0 size-full [image-rendering:auto]" aria-hidden data-testid="spectrogram-picture" />
}

export function Spectrogram({
  spectrum,
  duration,
  boxes = [],
  drawing,
  onBox,
  className,
}: {
  spectrum: Spectrum | null | undefined
  duration: number
  boxes?: ShownBox[]
  /** whether a drag draws a box here (else the pointer goes through) */
  drawing?: boolean
  /** a box drawn, or a click's moment (seconds) */
  onBox?: (b: SoundBox | number) => void
  className?: string
}) {
  const el = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<{ t0: number; m0: number; t1: number; m1: number }>()
  const at = (e: { clientX: number; clientY: number }) => {
    const r = el.current!.getBoundingClientRect()
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width))
    const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))
    return { t: x * duration, m: 1 - y }
  }
  const live = drag && soundBoxOf(drag.t0, drag.m0, drag.t1, drag.m1, duration)
  const shown: ShownBox[] = live ? [...boxes, { ...live, key: "drawing" }] : boxes
  const pct = (s: number) => (duration ? Math.min(100, Math.max(0, (s / duration) * 100)) : 0)
  return (
    <div
      ref={el}
      className={cn("relative size-full overflow-hidden", spectrum === undefined && "animate-pulse bg-raised", drawing && "cursor-crosshair", className)}
      data-testid="spectrogram"
      data-drawing={drawing || undefined}
      onPointerDown={(e) => {
        if (!drawing || e.button !== 0 || !duration) return
        e.stopPropagation()
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        const p = at(e)
        setDrag({ t0: p.t, m0: p.m, t1: p.t, m1: p.m })
      }}
      onPointerMove={(e) => {
        if (!drag) return
        e.stopPropagation()
        const p = at(e)
        setDrag({ ...drag, t1: p.t, m1: p.m })
      }}
      onPointerUp={(e) => {
        if (!drag) return
        e.stopPropagation()
        setDrag(undefined)
        onBox?.(soundBoxOf(drag.t0, drag.m0, drag.t1, drag.m1, duration) ?? drag.t0)
      }}
      onPointerCancel={() => setDrag(undefined)}
    >
      {spectrum && <Picture spectrum={spectrum} />}
      {shown.map((b) => (
        <span
          key={b.key}
          className={cn("pointer-events-none absolute rounded-[3px]", b.color ? "bg-white/5" : "bg-accent/15 ring-1 ring-accent ring-inset")}
          style={{ left: `${pct(b.from)}%`, width: `${pct(b.to) - pct(b.from)}%`, bottom: `${b.band[0] * 100}%`, height: `${(b.band[1] - b.band[0]) * 100}%`, ...(b.color && { boxShadow: `inset 0 0 0 1px ${b.color}` }) }}
          title={bandLabel(b.band)}
          data-testid={b.key === "drawing" ? "sound-box-drawing" : `sound-box-${b.key}`}
        />
      ))}
    </div>
  )
}
