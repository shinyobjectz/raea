// The picked clip's properties under the bar (docs/timeline.feature TL5): each a value at the playhead and a diamond
// that keys it there; with keys, changing the value at another frame makes a key there, the arrows step to the key
// before and after, and the span the playhead is in opens its curve to be dragged (Curve.tsx).
import { useState } from "react"
import { cn } from "@/lib/cn"
import { CROP } from "./look"
import { Anims } from "./Anims"
import { CurveEditor } from "./Curve"
import { useAdjust } from "./Adjust"
import { useCutout } from "./Cutout"
import { KeyButtons } from "./KeyButtons"
import { usePalette } from "./palette"
import { ReadAloud } from "./ReadAloud"
import { VoiceControls, type VoiceWant } from "./Voice"
import { MatteControl, StabiliseControl } from "./Stabilise"
import { BrushPanel } from "./Brush"
import { useRetouch } from "./Retouch"
import type { Retouch } from "./retouching"
import type { Stroke } from "./strokes"
import { ADJUST_PROP_LIST, type Clip, CUTOUT_PROPS, type Ease, type Frames, type Op, sorted, speedOf, valueAt } from "./sdk"

/** The properties every picture clip has, and every sound clip (TL5a); a clip's own keyed props are listed after. */
const PICTURE: [string, number, number][] = [["scale", 1, 0.01], ["x", 0, 1], ["y", 0, 1], ["rotate", 0, 1], ["opacity", 1, 0.01]]
const SOUND: [string, number, number][] = [["volume", 1, 0.01]]

export function KeysRow({ clip, sound, frame, run, show, onSeek, size = { w: 1920, h: 1080 }, onReadAloud, onVoice, onStabilise, onMatte, onBrush, onRetouch }: { clip: Clip; sound: boolean; /** the playhead, in frames from the clip's start (it may be outside the clip) */ frame: Frames; run: (ops: Op[]) => void; /** a change shown as it is dragged, not yet made */ show: (ops?: Op[]) => void; onSeek: (clipFrame: Frames) => void; /** the film's size, in px: a new mask starts round on it */ size?: { w: number; h: number }; /** a text's words read aloud onto a sound track (TL7j), where the project's files can be added */ onReadAloud?: (clip: Clip) => Promise<void>; /** a sound's noise reduced and its voice changed (TL8d): given where the clip's own sound can be read, else none */ onVoice?: (clip: Clip, want: VoiceWant) => Promise<void>; /** footage held steady (TL7k): given where the clip's own picture can be read, else none */ onStabilise?: (clip: Clip, level: string) => Promise<void>; /** footage cut out by Apple's Vision (TL7l), given as onStabilise is */ onMatte?: (clip: Clip, kind: string) => Promise<void>; /** footage cut out by what is brushed over it at `into` frames from its start (TL7m), given as onMatte is */ onBrush?: (clip: Clip, into: Frames, strokes: Stroke[]) => Promise<void>; /** its faces retouched by the host into a copy it shows (TL7n), given as onMatte is; none takes it off */ onRetouch?: (clip: Clip, want: Retouch | undefined) => Promise<void> }) {
  const [open, setOpen] = useState<string>()
  const { effects } = usePalette()
  // its mask, blend and key (TL7f): the row's buttons and the panel each opens
  const [cropping, setCropping] = useState(false)
  const cropped = CROP.some((p) => Number(clip.props?.[p] ?? 0) > 0 || clip.keys?.[p]?.length)
  const { curves: CURVES } = usePalette()
  const inside = frame >= 0 && frame <= clip.length
  const base = sound ? SOUND : PICTURE
  // a clip's own keyed props after the base, but not a mask's, a key's or a crop's: their panels key them
  const panelled = (p: string) => CUTOUT_PROPS.includes(p) || ADJUST_PROP_LIST.includes(p) || (CROP as readonly string[]).includes(p)
  const props: [string, number, number][] = [...base, ...Object.keys(clip.keys ?? {}).filter((p) => !base.some((b) => b[0] === p) && !panelled(p) && typeof clip.keys![p][0]?.value === "number").map((p) => [p, 0, 0.01] as [string, number, number])]
  const curveOf = (prop: string) => ({ open: open === prop, toggle: () => setOpen(open === prop ? undefined : prop) })
  // its mask, blend and key (TL7f), their numbers keyed as these are: the row's buttons and the panel each opens
  const cutout = useCutout({ clip, run, show, size, frame, onSeek, curveOf })
  // its own Adjust (TL7g), keyed the same way
  const adjust = useAdjust({ clip, run, show, frame, onSeek, curveOf })
  // its faces retouched (TL7n), as CapCut has Retouch beside Adjust
  const retouch = useRetouch({ clip, onRetouch: sound ? undefined : onRetouch })
  // a value at the playhead: keyed, its value there; else its still one
  const at = (prop: string, still: number) => (clip.keys?.[prop]?.length ? (valueAt(clip.keys[prop], frame) as number) : Number(clip.props?.[prop] ?? still))
  // an effect clip has its kind and how much of it (TL7b)
  if (clip.kind === "effect")
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line/60 px-2 py-1" data-testid="keys-row" data-clip={clip.id}>
        <span className="max-w-28 truncate text-2xs text-ink-2">{clip.name ?? clip.id}</span>
        <select value={String(clip.props?.effect ?? "")} onChange={(e) => run([{ op: "set", id: clip.id, set: { name: effects.find((x) => x.kind === e.target.value)?.title, props: { effect: e.target.value, parts: JSON.stringify(effects.find((x) => x.kind === e.target.value)?.parts ?? "") } } }])} aria-label="effect" className="h-5 rounded-sm bg-raised px-1 text-2xs text-ink outline-none focus:ring-1 focus:ring-accent" data-testid="effect-kind">
          {effects.map((e) => (
            <option key={e.kind} value={e.kind}>
              {e.title}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1 text-2xs text-ink-4">
          amount
          <input
            type="number"
            min={0}
            max={1}
            step={0.05}
            value={typeof clip.props?.amount === "number" ? clip.props.amount : 1}
            onChange={(e) => Number.isFinite(Number(e.target.value)) && run([{ op: "set", id: clip.id, set: { props: { amount: Math.min(1, Math.max(0, Number(e.target.value))) } } }])}
            aria-label="amount"
            className="tabular h-5 w-14 rounded-sm bg-raised px-1 font-mono text-2xs text-ink outline-none focus:ring-1 focus:ring-accent"
            data-testid="effect-amount"
          />
        </label>
      </div>
    )
  return (
    <div className="flex flex-col gap-1 border-t border-line/60 px-2 py-1" data-testid="keys-row" data-clip={clip.id}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="max-w-28 truncate text-2xs text-ink-2">{clip.name ?? clip.id}</span>
        {props.map(([prop, still, step]) => {
          const keys = sorted(clip.keys?.[prop] ?? [])
          const keyed = keys.length > 0
          // a sound's level is the clip's own (its volume), not one of its props
          const own = prop === "volume"
          const now = (keyed ? valueAt(keys, frame) : own ? (clip.volume ?? still) : (clip.props?.[prop] ?? still)) as number
          const set = (v: number) => {
            if (!Number.isFinite(v)) return
            // a keyed property takes a key at the playhead; a still one is just its value
            run([keyed ? { op: "key", id: clip.id, prop, at: frame, value: v } : { op: "set", id: clip.id, set: own ? { volume: Math.max(0, v) } : { props: { [prop]: v } } }])
          }
          return (
            <span key={prop} className="flex items-center gap-1" data-testid={`prop-${prop}`} data-keys={keys.length}>
              <span className="text-2xs text-ink-4">{prop}</span>
              <input
                type="number"
                step={step}
                value={Math.round(now * 1000) / 1000}
                disabled={keyed && !inside}
                onChange={(e) => set(Number(e.target.value))}
                aria-label={prop}
                className="tabular h-5 w-14 rounded-sm bg-raised px-1 font-mono text-2xs text-ink outline-none focus:ring-1 focus:ring-accent disabled:opacity-40"
                data-testid={`value-${prop}`}
              />
              <KeyButtons clip={clip} prop={prop} frame={frame} now={now} run={run} onSeek={onSeek} curve={curveOf(prop)} />
            </span>
          )
        })}
        {/* a sound's fades (TL8a): how many frames it takes to come up and to go down */}
        {sound &&
          (["fadeIn", "fadeOut"] as const).map((side) => (
            <span key={side} className="flex items-center gap-1" data-testid={`prop-${side}`}>
              <span className="text-2xs text-ink-4">{side === "fadeIn" ? "fade in" : "fade out"}</span>
              <input
                type="number"
                min={0}
                step={1}
                value={clip[side] ?? 0}
                onChange={(e) => Number(e.target.value) >= 0 && run([{ op: "set", id: clip.id, set: { [side]: Math.min(clip.length, Math.round(Number(e.target.value))) } }])}
                aria-label={side === "fadeIn" ? "fade in, in frames" : "fade out, in frames"}
                title="In frames"
                className="tabular h-5 w-12 rounded-sm bg-raised px-1 font-mono text-2xs text-ink outline-none focus:ring-1 focus:ring-accent"
                data-testid={`value-${side}`}
              />
            </span>
          ))}
        {/* crop (TL3h): how much is cut off each side of the picture */}
        {!sound && (
          <button type="button" onClick={() => setCropping(!cropping)} aria-expanded={cropping} title="Crop: cut the picture's sides off" className={cn("rounded-sm px-1 text-2xs text-ink-3 hover:bg-hover hover:text-ink", (cropping || cropped) && "bg-selected text-ink")} data-testid="crop-open">
            crop
          </button>
        )}
        {/* held steady (TL7k), as CapCut's Basic has it after the crop */}
        {!sound && onStabilise && <StabiliseControl clip={clip} onStabilise={onStabilise} />}
        {/* its mask, blend and chroma key (TL7f), and its auto cutout (TL7l) */}
        {!sound && cutout.buttons}
        {!sound && onMatte && <MatteControl clip={clip} onMatte={onMatte} brushes={!!onBrush} />}
        {/* its brush on the picture, while open (TL7m) */}
        {!sound && onBrush && <BrushPanel clip={clip} frame={frame} onBrush={onBrush} />}
        {!sound && adjust.button}
        {!sound && retouch.button}
        {/* its own In, Out and Combo animations (TL7d, TL7e, CapCut's Animation tab) */}
        {!sound && <Anims clip={clip} run={run} />}
        {/* a text's words read aloud (TL7j) */}
        {clip.kind === "text" && onReadAloud && <ReadAloud clip={clip} onRead={onReadAloud} />}
        {/* its noise reduced and its voice changed (TL8d) */}
        {sound && onVoice && <VoiceControls clip={clip} onVoice={onVoice} />}
        {/* speed (TL6): constant, or one of the curves; the clip's length follows */}
        <span className="flex items-center gap-1" data-testid="prop-speed">
          <span className="text-2xs text-ink-4">speed</span>
          <input
            type="number"
            step={0.1}
            min={0.1}
            max={100}
            value={speedOf(clip)}
            disabled={!!clip.curve}
            onChange={(e) => Number(e.target.value) > 0 && run([{ op: "set", id: clip.id, set: { speed: Math.min(100, Math.max(0.1, Number(e.target.value))) } }])}
            aria-label="speed"
            title={clip.curve ? "A speed curve is on: take it off to set one speed" : "How fast the clip plays (1 is as shot)"}
            className="tabular h-5 w-12 rounded-sm bg-raised px-1 font-mono text-2xs text-ink outline-none focus:ring-1 focus:ring-accent disabled:opacity-40"
            data-testid="value-speed"
          />
          <select
            value={Object.entries(CURVES).find(([, c]) => JSON.stringify(c) === JSON.stringify(clip.curve))?.[0] ?? (clip.curve ? "custom" : "")}
            onChange={(e) => run([{ op: "set", id: clip.id, set: { curve: e.target.value ? CURVES[e.target.value] : null } }])}
            aria-label="speed curve"
            title="A speed curve: fast and slow across the clip"
            className="h-5 rounded-sm bg-raised px-1 text-2xs text-ink-2 outline-none focus:ring-1 focus:ring-accent"
            data-testid="speed-curve"
          >
            <option value="">no curve</option>
            {Object.keys(CURVES).map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
            {clip.curve && !Object.values(CURVES).some((c) => JSON.stringify(c) === JSON.stringify(clip.curve)) && <option value="custom">custom</option>}
          </select>
        </span>
      </div>
      {cropping && !sound && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pb-1" data-testid="crop-panel">
          {CROP.map((p) => {
            const keyed = !!clip.keys?.[p]?.length
            const now = at(p, 0)
            return (
              <span key={p} className="flex items-center gap-1 text-2xs text-ink-4">
                <label className="flex items-center gap-1">
                  {p.slice(4).toLowerCase()}
                  <input
                    type="number"
                    min={0}
                    max={90}
                    step={1}
                    value={Math.round(now * 100)}
                    disabled={keyed && !inside}
                    onChange={(e) => {
                      if (!Number.isFinite(Number(e.target.value))) return
                      const v = Math.min(0.9, Math.max(0, Number(e.target.value) / 100))
                      // keyed, a key at the playhead (TL5a); else its still value
                      run([keyed ? { op: "key", id: clip.id, prop: p, at: frame, value: v } : { op: "set", id: clip.id, set: { props: { [p]: v } } }])
                    }}
                    aria-label={`crop off the ${p.slice(4).toLowerCase()}, percent`}
                    className="tabular h-5 w-12 rounded-sm bg-raised px-1 font-mono text-2xs text-ink outline-none focus:ring-1 focus:ring-accent disabled:opacity-40"
                    data-testid={`crop-${p.slice(4).toLowerCase()}`}
                  />
                  %
                </label>
                <KeyButtons clip={clip} prop={p} frame={frame} now={now} run={run} onSeek={onSeek} curve={curveOf(p)} />
              </span>
            )
          })}
          <button type="button" disabled={!cropped} onClick={() => run([{ op: "set", id: clip.id, set: { props: Object.fromEntries(CROP.map((p) => [p, 0])) } }, ...CROP.flatMap((p) => (clip.keys?.[p] ?? []).map((k): Op => ({ op: "unkey", id: clip.id, prop: p, at: k.at })))])} className="rounded-sm px-1 text-2xs text-ink-3 hover:bg-hover hover:text-ink disabled:opacity-30" data-testid="crop-reset">
            reset
          </button>
        </div>
      )}
      {!sound && cutout.panel}
      {!sound && adjust.panel}
      {!sound && retouch.panel}
      {open &&
        (() => {
          const keys = sorted(clip.keys?.[open] ?? [])
          // the span the playhead is in, else the first
          const i = Math.max(0, Math.min(keys.length - 2, keys.findIndex((k) => k.at > frame) - 1))
          const from = keys[i]
          if (!from || keys.length < 2) return null
          const op = (ease: Ease): Op => ({ op: "ease", id: clip.id, prop: open, at: from.at, ease })
          return (
            <div className="flex items-start gap-3 pb-1" data-testid="curve-panel">
              <span className="pt-1 text-2xs text-ink-4">
                {open}, frame {from.at} to {keys[i + 1].at}
              </span>
              <CurveEditor ease={from.ease} onChange={(e) => show([op(e)])} onDone={(e) => run([op(e)])} />
            </div>
          )
        })()}
    </div>
  )
}
