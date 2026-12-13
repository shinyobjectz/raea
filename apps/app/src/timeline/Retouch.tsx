// A picture clip's Retouch in its row (raea docs/timeline.feature TL7n, CapCut's Retouch): its button opens four
// sliders (smooth, brighten, slim face, bigger eyes) set as wanted and then applied: the host retouches each frame of
// the part of the clip's file it shows (host/retouch.ts) into a copy, which the player shows in the clip's place. While
// it works the panel says so; what goes wrong is said beside it, and the sliders stay as set to apply again. Off takes
// it away, and the clip shows its picture as shot.
import { type ReactNode, useEffect, useState } from "react"
import { cn } from "@/lib/cn"
import { RETOUCHES, type Retouch, retouchOf } from "./retouching"
import type { Clip } from "./sdk"
import { Slider } from "./Slider"

const toggle = (on: boolean) => cn("rounded-sm px-1 text-2xs text-ink-3 hover:bg-hover hover:text-ink disabled:opacity-40", on && "bg-selected text-ink")

export function useRetouch({ clip, onRetouch }: { clip: Clip; /** none takes it off */ onRetouch?: (clip: Clip, want: Retouch | undefined) => Promise<void> }): { button: ReactNode; panel: ReactNode } {
  const [open, setOpen] = useState(false)
  const kept = retouchOf(clip.props)
  const on = typeof clip.props?.retouched === "string" && !!clip.props.retouched
  const [want, setWant] = useState<Retouch>(kept)
  const [busy, setBusy] = useState(false)
  const [wrong, setWrong] = useState<string>()
  // another clip, or this one's retouch changed by an undo: the sliders start from what it has
  const keptKey = JSON.stringify([clip.id, kept])
  useEffect(() => setWant(JSON.parse(keptKey)[1] as Retouch), [keptKey])
  if (!onRetouch) return { button: null, panel: null }
  const changed = RETOUCHES.some((r) => want[r.kind] !== kept[r.kind])
  const any = RETOUCHES.some((r) => want[r.kind] > 0)
  const ask = async (w: Retouch | undefined) => {
    setBusy(true)
    setWrong(undefined)
    try {
      await onRetouch(clip, w)
    } catch (e) {
      setWrong((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const button = (
    <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} title="Retouch: smooth and brighten the faces in it, slim them, make their eyes bigger" className={toggle(open || on)} data-testid="retouch-open">
      retouch
    </button>
  )
  const panel = open && (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pb-1" data-testid="retouch" data-state={busy ? "working" : undefined}>
      {RETOUCHES.map((r) => (
        <Slider
          key={r.kind}
          name={r.title.toLowerCase()}
          value={want[r.kind]}
          title={`${r.title}: ${r.says}`}
          disabled={busy}
          onMove={(v) => setWant((w) => ({ ...w, [r.kind]: v }))}
          onPut={(v) => setWant((w) => ({ ...w, [r.kind]: v }))}
          testid={`retouch-${r.kind}`}
          nameClass="w-20"
        />
      ))}
      <button type="button" disabled={busy || !any || (on && !changed)} onClick={() => void ask(want)} title="Retouch each frame of the clip as set (the host makes a retouched copy of it)" className={toggle(false)} data-testid="retouch-go">
        {busy ? "retouching…" : on ? "apply" : "retouch"}
      </button>
      {on && (
        <button type="button" disabled={busy} onClick={() => void ask(undefined)} title="Take the retouch off: its faces as shot" className={toggle(false)} data-testid="retouch-off">
          off
        </button>
      )}
      {wrong && (
        <span className="text-2xs text-fail" data-testid="retouch-error">
          {wrong}
        </span>
      )}
    </div>
  )
  return { button, panel }
}
