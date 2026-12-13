// A property's keys beside its value (raea docs/timeline.feature TL5a, TL5b): the key before, the diamond that keys it
// at the playhead (or takes the key there off), the key after, and with two keys or more its curve. The row's
// placement and a mask's, a key's and a crop's numbers all wear it.
import { cn } from "@/lib/cn"
import { type Clip, type Frames, type Op, sorted } from "./sdk"

export function KeyButtons({ clip, prop, frame, now, run, onSeek, curve }: {
  clip: Clip
  prop: string
  /** the playhead, in frames from the clip's start */
  frame: Frames
  /** the value at the playhead, what a new key holds */
  now: number
  run: (ops: Op[]) => void
  onSeek: (clipFrame: Frames) => void
  /** its curve's panel: open or not, and the toggle */
  curve?: { open: boolean; toggle: () => void }
}) {
  const keys = sorted(clip.keys?.[prop] ?? [])
  const inside = frame >= 0 && frame <= clip.length
  const here = keys.find((k) => k.at === frame)
  const before = [...keys].reverse().find((k) => k.at < frame)
  const after = keys.find((k) => k.at > frame)
  return (
    <>
      <button type="button" disabled={!before} onClick={() => before && onSeek(before.at)} title="The key before" aria-label={`The ${prop} key before`} className="text-ink-4 hover:text-ink disabled:opacity-30" data-testid={`key-before-${prop}`}>
        <svg viewBox="0 0 8 8" className="size-2" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden><path d="M5.5 1 2.5 4l3 3" /></svg>
      </button>
      <button
        type="button"
        disabled={!inside}
        onClick={() => run([here ? { op: "unkey", id: clip.id, prop, at: frame } : { op: "key", id: clip.id, prop, at: frame, value: now }])}
        title={!inside ? "Move the playhead onto the clip to key it" : here ? `Remove this ${prop} key` : `Key ${prop} here`}
        aria-label={here ? `Remove the ${prop} key here` : `Key ${prop} here`}
        aria-pressed={!!here}
        className="grid size-4 place-items-center disabled:opacity-30"
        data-testid={`key-${prop}`}
        data-keys={keys.length}
      >
        <span className={cn("size-2 rotate-45 ring-1", here ? "bg-accent ring-accent" : keys.length ? "ring-accent" : "ring-ink-4")} />
      </button>
      <button type="button" disabled={!after} onClick={() => after && onSeek(after.at)} title="The key after" aria-label={`The ${prop} key after`} className="text-ink-4 hover:text-ink disabled:opacity-30" data-testid={`key-after-${prop}`}>
        <svg viewBox="0 0 8 8" className="size-2" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden><path d="M2.5 1l3 3-3 3" /></svg>
      </button>
      {curve && keys.length > 1 && (
        <button type="button" onClick={curve.toggle} title="Shape how the value travels between its keys" aria-expanded={curve.open} className={cn("rounded-sm px-1 text-2xs text-ink-3 hover:bg-hover hover:text-ink", curve.open && "bg-selected text-ink")} data-testid={`curve-open-${prop}`}>
          curve
        </button>
      )}
    </>
  )
}
