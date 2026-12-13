// The agent's thinking as a map (stage.tsx): each thought a dot in its kind's colour, each link a line, laid out so
// that what is linked sits near and the rest keeps apart. Find one by typing, zoom and drag the view, press a thought
// to read it and what it joins to, and narrow the map to it and its neighbours.
import { useEffect, useMemo, useRef, useState } from "react"
import { Minus, Network, Plus, Scan, Search, X } from "lucide-react"
import { cn } from "@/lib/utils"
import { Head, Surface } from "./base"

export interface Thought { id: string; label: string; kind: string; note?: string }
export interface ThoughtLink { from: string; to: string; why?: string }
export interface ThoughtKind { id: string; color: string; label: string; plural: string }
export interface LinkWord { id: string; label: string; inverse: string }
export interface ThoughtMapProps { thoughts: Thought[]; links: ThoughtLink[]; kinds: ThoughtKind[]; words?: LinkWord[]; title: string; findLabel?: string; height?: string }

type P = { x: number; y: number }
/** Where each thought sits: every pair pushes apart, a link pulls its two ends together, and everything leans to the
 *  middle, cooled over a fixed number of rounds. `before` is where they sat last time, so a map that grows doesn't
 *  rearrange what was already there more than it must. The same thoughts and links always give the same map. */
export function layout(ids: string[], links: [string, string][], before: Map<string, P> = new Map(), rounds = 260): Map<string, P> {
  const n = ids.length, at = new Map<string, P>()
  ids.forEach((id, i) => {
    const a = (i / Math.max(1, n)) * Math.PI * 2 + i * 0.7, r = 60 + 22 * Math.sqrt(i)
    at.set(id, before.get(id) ? { ...before.get(id)! } : { x: Math.cos(a) * r, y: Math.sin(a) * r })
  })
  if (n < 2) return at
  const rest = 110
  const pairs = links.filter(([a, b]) => a !== b && at.has(a) && at.has(b))
  for (let k = 0; k < rounds; k++) {
    const heat = 14 * (1 - k / rounds) + 0.4, move = new Map(ids.map((id) => [id, { x: 0, y: 0 }]))
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const a = at.get(ids[i])!, b = at.get(ids[j])!
      let dx = a.x - b.x, dy = a.y - b.y
      if (!dx && !dy) { dx = (i - j) * 0.01; dy = 0.01 }
      // a label is far wider than it is tall, so two thoughts side by side count as nearer than two stacked
      const d = Math.max(8, Math.hypot(dx * 0.55, dy)), f = (rest * rest) / d / d
      move.get(ids[i])!.x += dx / d * f * rest * 0.5; move.get(ids[i])!.y += dy / d * f * rest * 0.5
      move.get(ids[j])!.x -= dx / d * f * rest * 0.5; move.get(ids[j])!.y -= dy / d * f * rest * 0.5
    }
    for (const [s, t] of pairs) {
      const a = at.get(s)!, b = at.get(t)!, dx = b.x - a.x, dy = b.y - a.y, d = Math.max(1, Math.hypot(dx, dy)), f = (d - rest) * 0.5
      move.get(s)!.x += dx / d * f; move.get(s)!.y += dy / d * f
      move.get(t)!.x -= dx / d * f; move.get(t)!.y -= dy / d * f
    }
    for (const id of ids) {
      const p = at.get(id)!, m = move.get(id)!
      m.x -= p.x * 0.06; m.y -= p.y * 0.1 // the lean to the middle, more down than across: the map is wider than tall
      const d = Math.hypot(m.x, m.y)
      if (d > 0) { const step = Math.min(d, heat); p.x += m.x / d * step; p.y += m.y / d * step }
    }
  }
  return at
}

const W = 900
export function ThoughtMap({ thoughts, links, kinds, words = [], title, findLabel = "Find", height = "min(46vh, 420px)" }: ThoughtMapProps) {
  const [picked, setPicked] = useState<string | null>(null)
  const [near, setNear] = useState(false)
  const [q, setQ] = useState("")
  const [view, setView] = useState({ k: 1, x: 0, y: 0 })
  const box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: W, h: 400 })
  const kept = useRef(new Map<string, P>())
  const sig = `${thoughts.map((t) => t.id).join("|")}#${links.map((l) => `${l.from}>${l.to}`).join("|")}`
  const at = useMemo(() => (kept.current = layout(thoughts.map((t) => t.id), links.map((l) => [l.from, l.to]), kept.current)), [sig]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = box.current
    if (!el || typeof ResizeObserver !== "function") return
    const ro = new ResizeObserver(() => setSize({ w: Math.max(200, el.clientWidth), h: Math.max(160, el.clientHeight) }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const byId = new Map(thoughts.map((t) => [t.id, t]))
  const here = picked && byId.has(picked) ? picked : null
  const joined = (id: string) => links.filter((l) => l.from === id || l.to === id)
  const nearby = here ? new Set([here, ...joined(here).map((l) => (l.from === here ? l.to : l.from))]) : null
  const shown = thoughts.filter((t) => !near || !nearby || nearby.has(t.id))
  const shownIds = new Set(shown.map((t) => t.id))
  const found = q.trim() ? new Set(thoughts.filter((t) => `${t.label} ${t.note ?? ""}`.toLowerCase().includes(q.trim().toLowerCase())).map((t) => t.id)) : null
  // the map's own box, with room for the labels, fitted to the element and then moved by the view
  const xs = shown.map((t) => at.get(t.id)?.x ?? 0), ys = shown.map((t) => at.get(t.id)?.y ?? 0)
  const minX = Math.min(0, ...xs) - 110, maxX = Math.max(0, ...xs) + 110, minY = Math.min(0, ...ys) - 40, maxY = Math.max(0, ...ys) + 56
  const fit = Math.min(1.4, size.w / (maxX - minX), size.h / (maxY - minY))
  const k = fit * view.k, ox = size.w / 2 - ((minX + maxX) / 2) * k + view.x, oy = size.h / 2 - ((minY + maxY) / 2) * k + view.y
  const color = (kind: string) => kinds.find((x) => x.id === kind)?.color ?? "var(--ink-3)"
  const drag = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null)
  const zoom = (by: number) => setView((v) => ({ ...v, k: Math.min(4, Math.max(0.4, v.k * by)) }))
  const tool = "inline-flex size-7 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground [&>svg]:size-3.5"
  const seg = (v: boolean, label: string) => <button type="button" role="tab" aria-selected={near === v} disabled={v && !here} title={v && !here ? "Press a thought first" : undefined} onClick={() => setNear(v)} className={cn("h-6 cursor-pointer rounded-full px-2.5 text-[12.5px] disabled:cursor-default disabled:opacity-50", near === v ? "bg-card font-medium text-foreground shadow-[0_0_0_1px_var(--border)]" : "text-muted-foreground enabled:hover:text-foreground")}>{label}</button>
  const sel = here ? byId.get(here)! : null
  const word = (l: ThoughtLink, out: boolean) => { const w = words.find((x) => x.id === l.why); return w ? (out ? w.label : w.inverse) : out ? l.why || "Joins" : "Joined by" }
  return (
    <Surface data-testid="thought-map" className="flex flex-col gap-2.5">
      <Head icon={<Network />} tone="violet" title={title} aside={<span role="tablist" aria-label="How much of the map" className="inline-flex rounded-full bg-muted p-0.5">{seg(false, "All")}{seg(true, "Nearby")}</span>} />
      <div ref={box} style={{ height }} className="relative overflow-hidden rounded-xl bg-muted">
        <svg width="100%" height="100%" role="group" aria-label={title} className={cn("block touch-none select-none", drag.current ? "cursor-grabbing" : "cursor-grab")}
          onPointerDown={(e) => { if ((e.target as Element).closest("[data-thought]")) return; drag.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y }; e.currentTarget.setPointerCapture(e.pointerId) }}
          onPointerMove={(e) => { const d = drag.current; if (d) setView((v) => ({ ...v, x: d.vx + e.clientX - d.x, y: d.vy + e.clientY - d.y })) }}
          onPointerUp={() => { drag.current = null }} onPointerCancel={() => { drag.current = null }}>
          <g transform={`translate(${ox} ${oy}) scale(${k})`}>
            {links.filter((l) => shownIds.has(l.from) && shownIds.has(l.to) && at.has(l.from) && at.has(l.to)).map((l, i) => {
              const a = at.get(l.from)!, b = at.get(l.to)!, lit = here && (l.from === here || l.to === here)
              return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="var(--ink-3)" strokeOpacity={lit ? 0.9 : here ? 0.18 : 0.4} strokeWidth={(lit ? 1.6 : 1) / k} />
            })}
            {shown.map((t) => {
              const p = at.get(t.id) ?? { x: 0, y: 0 }, dim = found ? !found.has(t.id) : !!nearby && !near && !nearby.has(t.id)
              return (
                <g key={t.id} data-thought={t.id} role="button" tabIndex={0} aria-label={`${t.label}${t.note ? `: ${t.note}` : ""}`} aria-pressed={t.id === here} opacity={dim ? 0.3 : 1} transform={`translate(${p.x} ${p.y})`} className="cursor-pointer outline-none [&:focus-visible>circle]:stroke-[var(--ring)]"
                  onClick={() => setPicked(t.id === here ? null : t.id)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setPicked(t.id === here ? null : t.id) } }}>
                  {/* the dot and its label are one target, the gap between them included */}
                  <rect x={-44 / Math.sqrt(k)} y={-12 / Math.sqrt(k)} width={88 / Math.sqrt(k)} height={40 / Math.sqrt(k)} fill="transparent" />
                  <circle r={(t.id === here ? 10 : 8) / Math.sqrt(k)} fill={color(t.kind)} stroke="var(--card)" strokeWidth={(t.id === here ? 3 : 1.5) / k} />
                  <text y={(8 + 14) / Math.sqrt(k)} textAnchor="middle" fontSize={11.5 / Math.sqrt(k)} fill={t.id === here ? "var(--ink)" : "var(--ink-3)"} fontWeight={t.id === here ? 600 : 400} style={{ paintOrder: "stroke", stroke: "var(--col)", strokeWidth: 3 / Math.sqrt(k), letterSpacing: "0.02em" }}>{t.label.length > 44 ? `${t.label.slice(0, 43)}…` : t.label}</text>
                </g>
              )
            })}
          </g>
        </svg>
        <label className="absolute top-2 left-2 flex h-7 w-44 items-center gap-2 rounded-full bg-card px-2.5 text-[12.5px] text-muted-foreground shadow-[0_0_0_1px_var(--border)]">
          <Search aria-hidden="true" className="size-3.5 flex-none" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={findLabel} aria-label={findLabel} className="min-w-0 flex-1 text-foreground outline-none"
            onKeyDown={(e) => { if (e.key === "Enter" && found?.size) setPicked([...found][0]); else if (e.key === "Escape" && q) { e.stopPropagation(); setQ("") } }} />
        </label>
        <div className="absolute top-2 right-2 flex items-center rounded-full bg-card shadow-[0_0_0_1px_var(--border)]">
          <button type="button" className={tool} aria-label="Zoom out" title="Zoom out" onClick={() => zoom(1 / 1.3)}><Minus /></button>
          <button type="button" className={tool} aria-label="Zoom in" title="Zoom in" onClick={() => zoom(1.3)}><Plus /></button>
          <button type="button" className={tool} aria-label="Fit the map" title="Fit the map" onClick={() => setView({ k: 1, x: 0, y: 0 })}><Scan /></button>
        </div>
        {sel ? (
          <div role="complementary" data-testid="thought-read" aria-label={sel.label} className="absolute right-2 bottom-2 flex max-h-[70%] w-[min(19rem,calc(100%-1rem))] flex-col gap-1.5 overflow-auto rounded-xl bg-card p-3 text-[12.5px] shadow-[0_0_0_1px_var(--border),0_8px_24px_-10px_rgba(0,0,0,0.25)]">
            <div className="flex items-start gap-2">
              <span className="mt-[5px] size-2 flex-none rounded-full" style={{ background: color(sel.kind) }} />
              <span className="min-w-0 flex-1 text-[13.5px] font-medium">{sel.label}</span>
              <button type="button" aria-label="Close" onClick={() => setPicked(null)} className="inline-flex size-5 flex-none cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"><X className="size-3" /></button>
            </div>
            <span className="text-muted-foreground">{kinds.find((x) => x.id === sel.kind)?.label ?? sel.kind}</span>
            {sel.note ? <p>{sel.note}</p> : null}
            {joined(sel.id).length ? (
              <ul className="flex flex-col gap-0.5 border-t border-border pt-1.5">
                {joined(sel.id).map((l, i) => {
                  const out = l.from === sel.id, other = byId.get(out ? l.to : l.from)
                  return other ? <li key={i}><button type="button" onClick={() => setPicked(other.id)} className="flex w-full cursor-pointer items-baseline gap-1.5 rounded-md px-1 py-0.5 text-left hover:bg-accent"><span className="flex-none text-muted-foreground">{word(l, out)}</span><span className="min-w-0 truncate">{other.label}</span></button></li> : null
                })}
              </ul>
            ) : null}
          </div>
        ) : null}
      </div>
      <ul className="flex flex-wrap gap-x-5 gap-y-1 px-1 text-[12.5px]">
        {kinds.map((kind) => (
          <li key={kind.id} className="flex items-center gap-1.5"><span className="size-2 rounded-full" style={{ background: kind.color }} />{kind.plural}<span className="text-muted-foreground tabular-nums">{thoughts.filter((t) => t.kind === kind.id).length}</span></li>
        ))}
      </ul>
    </Surface>
  )
}
