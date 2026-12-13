// A plugin stage tool's marks over the picture (protocol.ts StageMark): lines and boxes drawn as hairlines that keep
// their width as the picture scales, dots and labels as small tags. Laid exactly over the picture; never takes the
// pointer.
import type { StageMark } from "@/artifacts/protocol"

const pct = (n: number) => `${Math.min(1, Math.max(0, n)) * 100}%`
/** where a mark's words go: a label's point, a line's middle, a box's top left */
const textAt = (m: StageMark): [number, number] => {
  if (m.kind === "line" && m.points.length > 1) {
    const a = m.points[0]
    const b = m.points[m.points.length - 1]
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  }
  return m.points[0]
}

export function Marks({ marks }: { marks: StageMark[] }) {
  if (!marks.length) return null
  return (
    <div className="pointer-events-none absolute inset-0" data-testid="tool-marks" data-count={marks.length}>
      <svg className="absolute inset-0 size-full overflow-visible" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden>
        {marks.map((m, i) => {
          if (m.kind === "line") return <polyline key={i} points={m.points.map((p) => p.join(",")).join(" ")} fill="none" stroke="var(--color-accent)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
          if (m.kind === "box" && m.points.length > 1) {
            const [[x0, y0], [x1, y1]] = m.points
            return <rect key={i} x={Math.min(x0, x1)} y={Math.min(y0, y1)} width={Math.abs(x1 - x0)} height={Math.abs(y1 - y0)} fill="color-mix(in oklch, var(--color-accent) 12%, transparent)" stroke="var(--color-accent)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
          }
          return null
        })}
      </svg>
      {marks.flatMap((m, i) => (m.kind === "dot" ? m.points.map((p, j) => <span key={`d${i}-${j}`} className="absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-stage bg-accent" style={{ left: pct(p[0]), top: pct(p[1]) }} />) : []))}
      {marks.map((m, i) => {
        if (!m.text) return null
        const [x, y] = textAt(m)
        return (
          <span key={`t${i}`} className="absolute -translate-x-1/2 -translate-y-[140%] rounded-sm bg-accent px-1.5 text-[11px] leading-5 whitespace-nowrap text-white tabular-nums" style={{ left: pct(x), top: pct(y) }}>
            {m.text}
          </span>
        )
      })}
    </div>
  )
}
