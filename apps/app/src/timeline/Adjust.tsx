// A picture clip's own Adjust under the bar (raea docs/timeline.feature TL7g; CapCut's Adjust tab): twelve sliders
// from as shot, each an edit when let go and shown on the picture as it moves, each keyed as any number is (TL5a).
// Reset puts them all back as shot and takes their keys off.
import { type ReactNode, useState } from "react"
import { cn } from "@/lib/cn"
import { KeyButtons } from "./KeyButtons"
import { Slider } from "./Slider"
import { ADJUST_PROP_LIST, ADJUST_PROPS, ADJUSTS, adjustOf, adjustProps, type Clip, type Frames, type Op, valueAt } from "./sdk"

const toggle = (on: boolean) => cn("rounded-sm px-1 text-2xs text-ink-3 hover:bg-hover hover:text-ink", on && "bg-selected text-ink")
const TITLES: Record<string, string> = {
  brightness: "Lifts or lowers the mids, the blacks and whites held",
  contrast: "Spreads or gathers the tones about the middle grey",
  saturation: "More colour, or less down to grey",
  exposure: "Up to a stop brighter or darker, all of it",
  sharpen: "Crisper edges",
  highlights: "The bright parts brighter or darker",
  shadows: "The dark parts lighter or darker",
  temperature: "Warmer (orange) or cooler (blue)",
  tint: "Toward magenta or green",
  fade: "Washed out: the blacks lifted, the whites lowered",
  vignette: "The edges darkened",
  grain: "Film grain",
}

export function useAdjust({ clip, run, show, frame, onSeek, curveOf }: {
  clip: Clip
  run: (ops: Op[]) => void
  show: (ops?: Op[]) => void
  /** the playhead, in frames from the clip's start: a keyed number shows and takes its value there */
  frame: Frames
  onSeek: (clipFrame: Frames) => void
  curveOf: (prop: string) => { open: boolean; toggle: () => void }
}): { button: ReactNode; panel: ReactNode } {
  const [open, setOpen] = useState(false)
  const a = adjustOf(clip.props)
  const inside = frame >= 0 && frame <= clip.length
  const keyed = (prop: string) => !!clip.keys?.[prop]?.length
  const changed = Object.keys(a).length > 0 || ADJUST_PROP_LIST.some(keyed)
  // keyed, a key at the playhead; else its still value
  const opFor = (prop: string, value: number): Op => (keyed(prop) ? { op: "key", id: clip.id, prop, at: frame, value } : { op: "set", id: clip.id, set: { props: { [prop]: value } } })

  const button = (
    <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} title="Adjust: its brightness, contrast, colour and the rest" className={toggle(open || changed)} data-testid="adjust-open">
      adjust
    </button>
  )
  const panel = open && (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(17rem,1fr))] items-center gap-x-4 gap-y-1 pb-1" data-testid="adjust-panel">
      {ADJUSTS.map((spec) => {
        const prop = ADJUST_PROPS[spec.kind]
        const now = keyed(prop) ? (valueAt(clip.keys![prop], frame) as number) : (a[spec.kind] ?? 0)
        return (
          <span key={spec.kind} className="flex items-center gap-1">
            <Slider
              name={spec.title.toLowerCase()}
              value={now}
              min={spec.min}
              title={TITLES[spec.kind]}
              disabled={keyed(prop) && !inside}
              onMove={(v) => show([opFor(prop, v)])}
              onPut={(v) => run([opFor(prop, v)])}
              testid={`adjust-${spec.kind}`}
              nameClass="w-16"
            />
            <KeyButtons clip={clip} prop={prop} frame={frame} now={now} run={run} onSeek={onSeek} curve={curveOf(prop)} />
          </span>
        )
      })}
      <button
        type="button"
        disabled={!changed}
        onClick={() => run([{ op: "set", id: clip.id, set: { props: adjustProps({}) } }, ...ADJUST_PROP_LIST.flatMap((p) => (clip.keys?.[p] ?? []).map((k): Op => ({ op: "unkey", id: clip.id, prop: p, at: k.at })))])}
        className="justify-self-start rounded-sm px-1 text-2xs text-ink-3 hover:bg-hover hover:text-ink disabled:opacity-30"
        data-testid="adjust-reset"
      >
        reset
      </button>
    </div>
  )
  return { button, panel }
}
