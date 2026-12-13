// A picture clip's mask, blend and chroma key under the bar (raea docs/timeline.feature TL7f; CapCut's Mask tab,
// Basic's Blend and Cutout's Chroma key). The blend is a menu in the row; mask and key each open a panel under it. A
// mask starts round in the middle of the film, half its shorter side across, and keeps its place and size when its
// shape changes. Values typed are an edit each; a slider shows its value as it is dragged and makes the edit when let
// go. Each number has its keys beside it, as the row's placement has (TL5a): keyed, it shows its value at the playhead
// and a change is a key there. What the SDK can't draw (a grey key colour) is said, not made. The key's colour is
// picked from the picture (TL7h): pick asks the player's picture, and a press there sets it. While the mask panel is
// open its handles are on the picture too (TL7i, maskDrag.ts): a drag there is this panel's edit.
import { type ReactNode, useEffect, useRef, useState } from "react"
import { cn } from "@/lib/cn"
import { KeyButtons } from "./KeyButtons"
import { editMask } from "./maskDrag"
import { askColour, useColourAsk } from "./pick"
import { Slider } from "./Slider"
import { BLENDS, type Clip, type Cutout, cutoutError, cutoutOf, cutoutProps, type Frames, KEY_PROPS, MASK_KINDS, MASK_PROPS, type Mask, type MaskKind, maskPlain, type Op, valueAt } from "./sdk"

const SHAPES: Record<MaskKind, string> = { line: "Line", mirror: "Mirror", circle: "Circle", rect: "Rectangle", heart: "Heart", star: "Star" }
// a mask's numbers, which its handles on the picture drag (TL7i)
const MASK_NUMBERS = ["x", "y", "w", "h", "rotate", "feather", "round"] as const
// CapCut's green and blue screens
const SCREENS = [["green", "#00b140"], ["blue", "#0047bb"]] as const
const field = "tabular h-5 w-12 rounded-sm bg-raised px-1 font-mono text-2xs text-ink outline-none focus:ring-1 focus:ring-accent"
const toggle = (on: boolean) => cn("rounded-sm px-1 text-2xs text-ink-3 hover:bg-hover hover:text-ink", on && "bg-selected text-ink")

export function useCutout({ clip, run, show, size, frame, onSeek, curveOf }: {
  clip: Clip
  run: (ops: Op[]) => void
  show: (ops?: Op[]) => void
  size: { w: number; h: number }
  /** the playhead, in frames from the clip's start: a keyed number shows and takes its value there (TL5a) */
  frame: Frames
  onSeek: (clipFrame: Frames) => void
  /** a keyed number's curve panel, the row's */
  curveOf: (prop: string) => { open: boolean; toggle: () => void }
}): { buttons: ReactNode; panel: ReactNode } {
  const [open, setOpen] = useState<"mask" | "key">()
  const [wrong, setWrong] = useState<string>()
  const c = cutoutOf(clip.props)
  // the key's colour picked from the picture (TL7h): asked of the player, taken by the latest put; the ask stops when
  // the key panel closes or the clip goes
  const asked = useColourAsk()
  const picking = asked?.clip === clip.id
  const take = useRef<(color: string) => void>(undefined)
  take.current = (color) => put({ ...c, chroma: { strength: 0.5, shadow: 0.2, ...c.chroma, color } })
  const pick = () => askColour(picking ? undefined : { clip: clip.id, over: typeof clip.props?.path === "string", done: (color) => take.current?.(color) })
  useEffect(() => {
    if (open !== "key") askColour(undefined)
  }, [open])
  useEffect(() => () => askColour(undefined), [clip.id])
  const inside = frame >= 0 && frame <= clip.length
  const op = (next: Cutout): Op => ({ op: "set", id: clip.id, set: { props: cutoutProps(next) } })
  const put = (next: Cutout) => {
    const why = cutoutError(cutoutProps(next))
    setWrong(why)
    if (!why) run([op(next)])
  }
  // a number's keys (TL5a): keyed, it shows its value at the playhead and a change is a key there
  const keyed = (prop: string) => !!clip.keys?.[prop]?.length
  const at = (prop: string, still: number) => (keyed(prop) ? (valueAt(clip.keys![prop], frame) as number) : still)
  const keyOp = (prop: string, value: number): Op => ({ op: "key", id: clip.id, prop, at: frame, value })
  const change = (prop: string, value: number, whole: Cutout) => (keyed(prop) ? run([keyOp(prop, value)]) : put(whole))
  const diamond = (prop: string, now: number) => <KeyButtons clip={clip} prop={prop} frame={frame} now={now} run={run} onSeek={onSeek} curve={curveOf(prop)} />
  const mask = (name: keyof typeof MASK_PROPS, v: number) => c.mask && change(MASK_PROPS[name], v, { ...c, mask: { ...c.mask, [name]: v } })
  // its handles on the picture (TL7i): the mask's numbers at the playhead for the player to draw, and a drag's change
  // as the panel's own, each number keyed or still as it is: shown as it moves, one edit when let go
  const drag = (next: Partial<Mask>, done: boolean) => {
    if (!c.mask) return
    const names = MASK_NUMBERS.filter((n) => typeof next[n] === "number")
    const keys = names.filter((n) => keyed(MASK_PROPS[n])).map((n) => keyOp(MASK_PROPS[n], next[n] as number))
    const still = names.filter((n) => !keyed(MASK_PROPS[n]))
    const whole: Cutout = { ...c, mask: { ...c.mask, ...Object.fromEntries(still.map((n) => [n, next[n]])) } }
    const ops = [...(still.length ? [op(whole)] : []), ...keys]
    // (nothing moved: the preview put back)
    if (!done) return show(ops.length ? ops : undefined)
    const why = still.length ? cutoutError(cutoutProps(whole)) : undefined
    setWrong(why)
    if (why) return show()
    if (ops.length) run(ops)
  }
  const dragging = useRef(drag)
  dragging.current = drag
  const plain = c.mask && { ...maskPlain(c.mask.kind, size.w, size.h), ...c.mask }
  const drawn = JSON.stringify(open === "mask" && plain && inside ? { ...plain, ...Object.fromEntries(MASK_NUMBERS.map((n) => [n, at(MASK_PROPS[n], plain[n])])) } : null)
  useEffect(() => {
    const m = JSON.parse(drawn) as Required<Mask> | null
    editMask(m ? { clip: clip.id, over: typeof clip.props?.path === "string", mask: m, put: (next, done) => dragging.current(next, done) } : undefined)
  }, [drawn, clip.id, clip.props?.path])
  useEffect(() => () => editMask(undefined), [clip.id])
  const said = wrong && (
    <span className="text-2xs text-fail" data-testid="cutout-error">
      {wrong}
    </span>
  )
  // a slider: shown as it moves, made when let go
  const slider = (name: string, prop: string, still: number, to: (v: number) => Cutout, title: string) => {
    const now = at(prop, still)
    return (
      <span key={name} className="flex items-center gap-1">
        <Slider
          name={name}
          value={now}
          title={title}
          disabled={keyed(prop) && !inside}
          onMove={(v) => show([keyed(prop) ? keyOp(prop, v) : op(to(v))])}
          onPut={(v) => change(prop, v, to(v))}
          testid={`${open === "key" ? "chroma" : "mask"}-${name}`}
        />
        {diamond(prop, now)}
      </span>
    )
  }
  const number = (name: "x" | "y" | "w" | "h" | "rotate", still: number, scale: number, title: string) => {
    const prop = MASK_PROPS[name]
    const now = at(prop, still)
    return (
      <span key={name} className="flex items-center gap-1 text-2xs text-ink-4">
        <label className="flex items-center gap-1" title={title}>
          {name}
          <input
            type="number"
            step={1}
            value={Math.round(now * scale * 10) / 10}
            disabled={keyed(prop) && !inside}
            onChange={(e) => {
              const v = Number(e.target.value) / scale
              // a size is never below none
              if (Number.isFinite(v)) mask(name, name === "w" || name === "h" ? Math.max(0, v) : v)
            }}
            aria-label={`mask ${name}`}
            className={cn(field, "disabled:opacity-40")}
            data-testid={`mask-${name}`}
          />
          {scale === 100 ? "%" : "°"}
        </label>
        {diamond(prop, now)}
      </span>
    )
  }

  const buttons = (
    <>
      <select
        value={c.blend ?? "normal"}
        onChange={(e) => put({ ...c, blend: e.target.value === "normal" ? undefined : (e.target.value as Cutout["blend"]) })}
        aria-label="blend"
        title="How it is drawn over what is under it (CapCut's Blend)"
        className="h-5 rounded-sm bg-raised px-1 text-2xs text-ink-2 outline-none focus:ring-1 focus:ring-accent"
        data-testid="cutout-blend"
      >
        {BLENDS.map((b) => (
          <option key={b.kind} value={b.kind}>
            {b.kind === "normal" ? "no blend" : b.title}
          </option>
        ))}
      </select>
      <button type="button" onClick={() => setOpen(open === "mask" ? undefined : "mask")} aria-expanded={open === "mask"} title="Mask: a shape it is seen through" className={toggle(open === "mask" || !!c.mask)} data-testid="mask-open">
        mask
      </button>
      <button type="button" onClick={() => setOpen(open === "key" ? undefined : "key")} aria-expanded={open === "key"} title="Chroma key: a colour taken out of it, as a green screen is" className={toggle(open === "key" || !!c.chroma)} data-testid="chroma-open">
        key
      </button>
    </>
  )

  const m = c.mask
  const k = c.chroma
  const panel =
    open === "mask" ? (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pb-1" data-testid="mask-panel">
        <select
          value={m?.kind ?? ""}
          onChange={(e) => {
            const kind = e.target.value as MaskKind | ""
            // a shape chosen from none starts in the middle, round; a new shape keeps the old one's place and size
            put({ ...c, mask: kind ? (m ? { ...m, kind } : maskPlain(kind, size.w, size.h)) : undefined })
          }}
          aria-label="mask shape"
          className="h-5 rounded-sm bg-raised px-1 text-2xs text-ink-2 outline-none focus:ring-1 focus:ring-accent"
          data-testid="mask-kind"
        >
          <option value="">no mask</option>
          {MASK_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {SHAPES[kind]}
            </option>
          ))}
        </select>
        {m && (
          <>
            {number("x", m.x ?? 0.5, 100, "Its centre, from the film's left")}
            {number("y", m.y ?? 0.5, 100, "Its centre, from the film's top")}
            {m.kind !== "line" && number("w", m.w ?? 0.5, 100, "Its width, of the film's")}
            {m.kind !== "line" && number("h", m.h ?? 0.5, 100, "Its height, of the film's")}
            {number("rotate", m.rotate ?? 0, 1, "A turn, in degrees")}
            {slider("feather", MASK_PROPS.feather, m.feather ?? 0, (v) => ({ ...c, mask: { ...m, feather: v } }), "How soft its edge is")}
            {m.kind === "rect" && slider("round", MASK_PROPS.round, m.round ?? 0, (v) => ({ ...c, mask: { ...m, round: v } }), "How round its corners are")}
            <label className="flex items-center gap-1 text-2xs text-ink-4" title="Keep what is outside it instead">
              <input type="checkbox" checked={!!m.invert} onChange={(e) => put({ ...c, mask: { ...m, invert: e.target.checked } })} className="accent-accent" data-testid="mask-invert" />
              invert
            </label>
          </>
        )}
        {said}
      </div>
    ) : open === "key" ? (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pb-1" data-testid="chroma-panel">
        {SCREENS.map(([name, color]) => (
          <button key={name} type="button" onClick={() => put({ ...c, chroma: { strength: 0.5, shadow: 0.2, ...k, color } })} className={toggle(k?.color === color)} data-testid={`chroma-${name}`}>
            <span className="mr-1 inline-block size-2 rounded-full align-middle" style={{ background: color }} />
            {name} screen
          </button>
        ))}
        <label className="flex items-center gap-1 text-2xs text-ink-4" title="The colour taken out, as #rrggbb">
          colour
          <input
            key={k?.color ?? "none"}
            defaultValue={k?.color ?? ""}
            placeholder="#00b140"
            onKeyDown={(e) => e.key === "Enter" && put({ ...c, chroma: { strength: 0.5, shadow: 0.2, ...k, color: e.currentTarget.value.trim() } })}
            onBlur={(e) => e.currentTarget.value.trim() && e.currentTarget.value.trim() !== k?.color && put({ ...c, chroma: { strength: 0.5, shadow: 0.2, ...k, color: e.currentTarget.value.trim() } })}
            aria-label="key colour"
            className={cn(field, "w-16")}
            data-testid="chroma-color"
          />
        </label>
        <button type="button" onClick={pick} aria-pressed={picking} title="Pick the colour from the picture: press on it there (Esc stops)" className={toggle(picking)} data-testid="chroma-pick">
          {k?.color && <span className="mr-1 inline-block size-2 rounded-full align-middle" style={{ background: k.color }} />}
          {picking ? "picking…" : "pick"}
        </button>
        {k && (
          <>
            {slider("strength", KEY_PROPS.strength, k.strength ?? 0.5, (v) => ({ ...c, chroma: { ...k, strength: v } }), "How much of what is near the colour goes")}
            {slider("shadow", KEY_PROPS.shadow, k.shadow ?? 0.2, (v) => ({ ...c, chroma: { ...k, shadow: v } }), "How much of the screen's shadows is let through half seen")}
            <button type="button" onClick={() => put({ ...c, chroma: undefined })} className={toggle(false)} data-testid="chroma-off">
              off
            </button>
          </>
        )}
        {said}
      </div>
    ) : null
  return { buttons, panel }
}
