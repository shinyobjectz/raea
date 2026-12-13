// A clip's brush in its row while it is open (raea docs/timeline.feature TL7m, CapCut's Custom cutout): keep or
// erase, the brush's width, a stroke undone or all cleared, and Cut out, which sends the strokes and the frame under
// the playhead to the host to follow through the clip. While it works the row says so; what goes wrong is said beside
// it, and the strokes stay to brush again.
import { useEffect, useState } from "react"
import { cn } from "@/lib/cn"
import { BRUSH, brush, brushNow, brushWith, type Stroke, strokesOf, useBrush } from "./strokes"
import type { Clip, Frames } from "./sdk"
import { Slider } from "./Slider"

const toggle = (on: boolean) => cn("rounded-sm px-1 text-2xs text-ink-3 hover:bg-hover hover:text-ink disabled:opacity-40", on && "bg-selected text-ink")

/** The clip's brush opened, with the strokes it was last cut out by, if any. */
export function openBrush(clip: Clip) {
  brush({ clip: clip.id, over: typeof clip.props?.path === "string", strokes: strokesOf(clip.props), erase: false, size: BRUSH.start })
}

export function BrushPanel({ clip, frame, onBrush }: {
  clip: Clip
  /** the playhead, in frames from the clip's start */
  frame: Frames
  onBrush: (clip: Clip, into: Frames, strokes: Stroke[]) => Promise<void>
}) {
  const b = useBrush()
  const [busy, setBusy] = useState(false)
  const [wrong, setWrong] = useState<string>()
  // another clip picked, or the row gone: the brush put down
  useEffect(() => () => void (brushNow()?.clip === clip.id && brush(undefined)), [clip.id])
  if (!b || b.clip !== clip.id) return null
  const keeps = b.strokes.some((s) => !s.erase)
  const go = async () => {
    setBusy(true)
    setWrong(undefined)
    try {
      await onBrush(clip, Math.max(0, Math.min(clip.length - 1, frame)), b.strokes)
      brush(undefined)
    } catch (e) {
      setWrong((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const width = (b.size - BRUSH.least) / (BRUSH.most - BRUSH.least)
  return (
    <span className="flex flex-wrap items-center gap-1" data-testid="brush" data-state={busy ? "working" : undefined}>
      <span className="text-2xs text-ink-4" title="Brush over what to keep on the picture, at a frame where it shows well">
        brush
      </span>
      <button type="button" onClick={() => brushWith({ erase: false })} aria-pressed={!b.erase} title="Brush over what to keep" className={toggle(!b.erase)} data-testid="brush-keep">
        keep
      </button>
      <button type="button" onClick={() => brushWith({ erase: true })} aria-pressed={b.erase} title="Brush over what to take out" className={toggle(b.erase)} data-testid="brush-erase">
        erase
      </button>
      <Slider
        name="width"
        value={Math.round(width * 100) / 100}
        title="The brush's width, a share of the frame's"
        shown={(v) => `${Math.round((BRUSH.least + v * (BRUSH.most - BRUSH.least)) * 1000) / 10}%`}
        onMove={(v) => brushWith({ size: BRUSH.least + v * (BRUSH.most - BRUSH.least) })}
        onPut={(v) => brushWith({ size: BRUSH.least + v * (BRUSH.most - BRUSH.least) })}
        testid="brush-size"
      />
      <button type="button" onClick={() => brushWith({ strokes: b.strokes.slice(0, -1) })} disabled={!b.strokes.length || busy} title="Take the last stroke back" className={toggle(false)} data-testid="brush-undo">
        undo
      </button>
      <button type="button" onClick={() => brushWith({ strokes: [] })} disabled={!b.strokes.length || busy} title="Take every stroke off" className={toggle(false)} data-testid="brush-clear">
        clear
      </button>
      <button
        type="button"
        onClick={() => void go()}
        disabled={!keeps || busy}
        title={keeps ? "Cut out what is brushed, followed through the clip" : "Brush over what to keep first"}
        className={cn("h-5 rounded-sm bg-accent px-1.5 text-2xs text-white disabled:opacity-40", busy && "animate-pulse")}
        data-testid="brush-go"
      >
        {busy ? "cutting out…" : "Cut out"}
      </button>
      <button type="button" onClick={() => brush(undefined)} disabled={busy} title="Put the brush down" aria-label="Put the brush down" className={toggle(false)} data-testid="brush-close">
        ×
      </button>
      {wrong && (
        <span className="text-2xs text-fail" data-testid="brush-error">
          {wrong}
        </span>
      )}
    </span>
  )
}
