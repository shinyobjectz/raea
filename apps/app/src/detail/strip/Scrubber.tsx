import { useRef, useState } from "react"
import { cn } from "@/lib/cn"
import { timecode } from "@/lib/format"
import type { Note } from "@/model/types"
import { authorInfo } from "@/ui/primitives"

// The timeline's scrubber (Shane 11-13: "collapse to a custom scrubber timeline ... scrub using this without
// leaving a note on the timeline"): one thin bar over the lanes that only ever seeks. A press or a drag on it moves
// the playhead whatever tool is on, so with the Comment tool on (when a press on the lanes pins a comment) there is
// still a place to move through the film. With the lanes collapsed it is the whole timeline, and carries the
// comments' pins.

export const SCRUB = 16

export function Scrubber({ duration, time, onSeek, pins, onOpen }: { duration: number; time: number; onSeek: (t: number) => void; /** the comments' pins, when the lanes that carry them are collapsed */ pins?: (Note & { resolved?: boolean })[]; onOpen?: (id: string) => void }) {
  const box = useRef<HTMLDivElement>(null)
  const [dragging, setDragging] = useState(false)
  const [hover, setHover] = useState<number>()
  const timeAt = (clientX: number) => {
    const r = box.current?.getBoundingClientRect()
    if (!r || !r.width || !duration) return undefined
    return Math.min(duration, Math.max(0, ((clientX - r.left) / r.width) * duration))
  }
  const pct = (s: number) => (duration ? Math.min(1, Math.max(0, s / duration)) * 100 : 0)
  return (
    <div
      ref={box}
      role="slider"
      aria-label="Scrub"
      aria-valuemin={0}
      aria-valuemax={duration}
      aria-valuenow={Math.round(time * 10) / 10}
      aria-valuetext={timecode(time, true)}
      tabIndex={0}
      title="Drag to move through the film. It never leaves a comment."
      data-testid="scrubber"
      // the caret stays where it is (a comment being written keeps it)
      onMouseDown={(e) => e.button === 0 && e.preventDefault()}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        const at = timeAt(e.clientX)
        if (at === undefined) return
        e.currentTarget.setPointerCapture(e.pointerId)
        setDragging(true)
        onSeek(at)
      }}
      onPointerMove={(e) => {
        const at = timeAt(e.clientX)
        setHover(at)
        if (e.buttons === 1 && dragging && at !== undefined) onSeek(at)
      }}
      onPointerUp={() => setDragging(false)}
      onPointerCancel={() => setDragging(false)}
      onPointerLeave={() => setHover(undefined)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 1 : 0.1
        if (e.key === "ArrowRight") onSeek(Math.min(duration, time + step))
        if (e.key === "ArrowLeft") onSeek(Math.max(0, time - step))
      }}
      className="group/scrub relative w-full cursor-ew-resize touch-none select-none outline-none"
      style={{ height: SCRUB }}
    >
      <span className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 overflow-hidden rounded-full bg-line-strong transition-[height] duration-150 group-hover/scrub:h-1.5 group-focus-visible/scrub:ring-1 group-focus-visible/scrub:ring-accent">
        <span className="absolute inset-y-0 left-0 bg-accent/70" style={{ width: `${pct(time)}%` }} data-testid="scrubber-fill" />
      </span>
      {hover !== undefined && (
        <span className="tabular pointer-events-none absolute bottom-full z-30 mb-1 -translate-x-1/2 rounded-sm bg-overlay px-1.5 py-0.5 font-mono text-2xs whitespace-nowrap text-ink shadow-md" style={{ left: `${pct(hover)}%` }} aria-hidden>
          {timecode(hover, true)}
        </span>
      )}
      {pins?.map((n) => {
        const pt = n.pin?.t
        if (pt === undefined) return null
        const line = n.text.split("\n")[0]
        return (
          <button
            key={n.id}
            type="button"
            data-testid={`mark-${n.id}`}
            aria-label={`Open the comment at ${pt.toFixed(1)} s: ${line}`}
            title={line}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation()
              onOpen?.(n.id)
            }}
            className={cn("absolute inset-y-0 z-10 flex w-3 -translate-x-1/2 items-center justify-center", n.resolved && "opacity-40")}
            style={{ left: `${pct(pt)}%` }}
          >
            <span className="size-1.5 rounded-full ring-2 ring-side" style={{ background: authorInfo(n.author).color }} />
          </button>
        )
      })}
      <span className={cn("pointer-events-none absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent shadow-[0_0_0_2px_var(--accent-soft)]", !dragging && "transition-[left] duration-100 ease-linear")} style={{ left: `${pct(time)}%` }} data-testid="scrubber-handle" />
    </div>
  )
}
