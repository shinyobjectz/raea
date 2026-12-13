import { useRef, useState, type ReactNode } from "react"

/** Two versions in one frame: the earlier one wiped over the later, the divider dragged across. */
export function Wipe({ before, after, beforeLabel, afterLabel }: { before: ReactNode; after: ReactNode; beforeLabel: string; afterLabel: string }) {
  const [at, setAt] = useState(0.5)
  const box = useRef<HTMLDivElement>(null)
  const move = (clientX: number) => {
    const r = box.current!.getBoundingClientRect()
    setAt(Math.min(1, Math.max(0, (clientX - r.left) / r.width)))
  }
  return (
    <div
      ref={box}
      data-testid="wipe"
      className="absolute inset-0 cursor-ew-resize select-none"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        move(e.clientX)
      }}
      onPointerMove={(e) => e.buttons === 1 && move(e.clientX)}
    >
      <div className="absolute inset-0">{after}</div>
      <div className="absolute inset-0" style={{ clipPath: `inset(0 ${(1 - at) * 100}% 0 0)` }}>
        {before}
      </div>
      <div className="pointer-events-none absolute inset-y-0 w-px bg-ink" style={{ left: `${at * 100}%` }}>
        <span className="absolute top-1/2 left-1/2 h-8 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-ink" />
      </div>
      <span className="pointer-events-none absolute top-3 left-3 rounded-sm bg-stage/75 px-1.5 font-mono text-2xs leading-5 text-ink-2">{beforeLabel}</span>
      <span className="pointer-events-none absolute top-3 right-3 rounded-sm bg-stage/75 px-1.5 font-mono text-2xs leading-5 text-ink-2">{afterLabel}</span>
    </div>
  )
}
