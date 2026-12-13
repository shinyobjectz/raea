import { useState } from "react"
import Pass from "~icons/solar/check-circle-linear"
import Fail from "~icons/solar/danger-circle-linear"
import Chevron from "~icons/solar/alt-arrow-right-linear"
import { cn } from "@/lib/cn"
import { ago } from "@/lib/format"
import { mediaUrl } from "@/model/data"
import { foldTestRuns, passes, rankSummary } from "@/model/rules"
import type { Check, TestData, TestItem } from "@/model/types"
import { useStore } from "@/store"
import { PinLayer } from "../blocks/PinLayer"
import { Toolbar, useCommonTools } from "../blocks/Toolbar"
import { Button } from "@/ui/primitives"

/** A line per series over the run, the budget dashed; points over budget marked as failures. */
function SeriesChart({ data }: { data: Extract<TestData, { kind: "series" }> }) {
  const w = 560
  const h = 200
  const pad = { l: 36, r: 12, t: 12, b: 24 }
  const all = data.series.flatMap((s) => s.points)
  const max = Math.max(...all, data.budget ?? 0) * 1.08
  const n = Math.max(...data.series.map((s) => s.points.length))
  const x = (i: number) => pad.l + (i / (n - 1)) * (w - pad.l - pad.r)
  const y = (v: number) => pad.t + (1 - v / max) * (h - pad.t - pad.b)
  const ticks = [0, max / 2, max].map((v) => Math.round(v))
  return (
    <figure data-testid="chart-series">
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full" role="img" aria-label={`Frame time per frame, ${data.unit}`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={w - pad.r} y1={y(t)} y2={y(t)} stroke="var(--line)" />
            <text x={pad.l - 6} y={y(t) + 3} textAnchor="end" className="fill-[var(--ink-4)] font-mono text-[9px]">
              {t}
            </text>
          </g>
        ))}
        {data.budget && (
          <g>
            <line x1={pad.l} x2={w - pad.r} y1={y(data.budget)} y2={y(data.budget)} stroke="var(--ink-3)" strokeDasharray="4 3" />
            <text x={w - pad.r} y={y(data.budget) - 4} textAnchor="end" className="fill-[var(--ink-3)] font-mono text-[9px]">
              budget {data.budget} {data.unit}
            </text>
          </g>
        )}
        {data.series.map((s, si) => {
          const latest = si === data.series.length - 1
          return (
            <g key={s.name}>
              <polyline points={s.points.map((v, i) => `${x(i)},${y(v)}`).join(" ")} fill="none" stroke={latest ? "var(--ink)" : "var(--ink-4)"} strokeWidth={latest ? 1.5 : 1} />
              {latest &&
                s.points.map((v, i) => (data.budget && v > data.budget * 2 ? <circle key={i} cx={x(i)} cy={y(v)} r="3.5" fill="var(--fail)" /> : null))}
            </g>
          )
        })}
        <text x={pad.l} y={h - 6} className="fill-[var(--ink-4)] font-mono text-[9px]">
          frame 0
        </text>
        <text x={w - pad.r} y={h - 6} textAnchor="end" className="fill-[var(--ink-4)] font-mono text-[9px]">
          frame {n - 1}
        </text>
      </svg>
      <figcaption className="mt-2 flex gap-4 text-2xs text-ink-3">
        {data.series.map((s, si) => (
          <span key={s.name} className="flex items-center gap-1.5">
            <span className="h-0.5 w-3" style={{ background: si === data.series.length - 1 ? "var(--ink)" : "var(--ink-4)" }} />
            {s.name}
          </span>
        ))}
      </figcaption>
    </figure>
  )
}

/** Perception results drawn over the frame they were measured on. */
function BoxesChart({ data }: { data: Extract<TestData, { kind: "boxes" }> }) {
  return (
    <figure data-testid="chart-boxes" className="relative aspect-video overflow-hidden rounded-lg bg-stage">
      <img src={mediaUrl(data.frame)} alt="" className="size-full object-contain opacity-80" />
      {data.boxes.map((b) => (
        <div
          key={b.label}
          className="absolute rounded-[3px] border-2"
          style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%`, borderColor: b.ok ? "var(--pass)" : "var(--fail)" }}
        >
          <span className="absolute -top-5 left-0 rounded-sm px-1 text-2xs leading-4 whitespace-nowrap text-[var(--stage)]" style={{ background: b.ok ? "var(--pass)" : "var(--fail)" }}>
            {b.label}
          </span>
        </div>
      ))}
    </figure>
  )
}

/** One bar per measured value, the target marked: e.g. loudness per mix. */
function CountsChart({ data }: { data: Extract<TestData, { kind: "counts" }> }) {
  const max = Math.max(...data.bars.map((b) => Math.abs(b.value)))
  return (
    <figure data-testid="chart-counts" className="space-y-2">
      {data.bars.map((b) => (
        <div key={b.label} className="grid grid-cols-[72px_1fr_auto] items-center gap-3 text-xs">
          <span className="text-ink-3">{b.label}</span>
          <span className="h-2 rounded-full bg-line">
            <span className="block h-2 rounded-full" style={{ width: `${(Math.abs(b.value) / max) * 100}%`, background: b.label === "Target" ? "var(--ink-4)" : "var(--ink-2)" }} />
          </span>
          <span className="tabular min-w-20 text-right font-mono whitespace-nowrap text-ink-2">
            {b.value} {data.unit}
          </span>
        </div>
      ))}
    </figure>
  )
}

function Chart({ data }: { data: TestData }) {
  if (data.kind === "series") return <SeriesChart data={data} />
  if (data.kind === "boxes") return <BoxesChart data={data} />
  return <CountsChart data={data} />
}

/** P0 and P1 hold a gate; P2 and P3 are polish */
const serious = (c: Check) => !c.rank || c.rank === "P0" || c.rank === "P1"
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`

function CheckRow({ check, open, onToggle }: { check: Check; open: boolean; onToggle: () => void }) {
  return (
    <li className="border-b border-line last:border-0">
      <button
        type="button"
        data-testid={`check-${check.id}`}
        disabled={check.pass || (!check.debug && !check.fix)}
        onClick={onToggle}
        aria-expanded={check.pass ? undefined : open}
        className={cn("flex h-10 w-full items-center gap-3 px-3 text-left text-sm", !check.pass && "hover:bg-hover")}
      >
        {check.pass ? <Pass className="size-4 shrink-0 text-pass" /> : <Fail className={cn("size-4 shrink-0", serious(check) ? "text-fail" : "text-ink-3")} />}
        {check.rank && !check.pass && (
          <span data-testid="rank" className={cn("tabular rounded-sm px-1 font-mono text-2xs leading-4", serious(check) ? "bg-fail-soft text-fail" : "bg-hover text-ink-3")}>
            {check.rank}
          </span>
        )}
        <span className={cn("min-w-0 flex-1 truncate", check.pass ? "text-ink-3" : "text-ink")}>{check.name}</span>
        {check.at !== undefined && !check.pass && <span className="tabular font-mono text-2xs text-ink-4">{clock(check.at)}</span>}
        {!check.pass && <Chevron className={cn("size-3.5 text-ink-3 transition-transform duration-150", open && "rotate-90")} />}
      </button>
      {open && !check.debug && check.fix && (
        <div data-testid={`fix-${check.id}`} className="mx-3 mb-3 space-y-1.5 rounded-lg border border-line bg-hover p-3 text-xs">
          <p className="text-ink-2">{check.fix}</p>
          <p className="text-ink-4">
            {check.source === "judged" ? "Judged by watching the export" : "Measured by raea check"}
            {check.verb && <> · the fix: {check.verb}</>}
          </p>
        </div>
      )}
      {open && check.debug && (
        <div data-testid={`debug-${check.id}`} className="mx-3 mb-3 rounded-lg border border-line bg-fail-soft p-3">
          {/* (its frame, part and log say what failed: the "Debugging" heading over them went in the reduction pass) */}
          <dl className="grid grid-cols-[64px_1fr] gap-x-3 gap-y-1.5 text-xs">
            {check.debug.frame !== undefined && (
              <>
                <dt className="text-ink-3">Frame</dt>
                <dd className="tabular font-mono text-ink-2">{check.debug.frame}</dd>
              </>
            )}
            {check.debug.part && (
              <>
                <dt className="text-ink-3">Part</dt>
                <dd className="text-ink-2">{check.debug.part}</dd>
              </>
            )}
            {check.debug.log && (
              <>
                <dt className="text-ink-3">Log</dt>
                <dd className="font-mono break-words text-ink-2">{check.debug.log}</dd>
              </>
            )}
          </dl>
        </div>
      )}
    </li>
  )
}

/** test: one run's checks, pass or fail; a failure opens for debugging; the chart is chosen by the result's data. */
export function Test({ item }: { item: TestItem }) {
  const { items, byId, polish } = useStore()
  const common = useCommonTools({ pick: false })
  const firstFail = item.checks.find((c) => !c.pass)
  const [open, setOpen] = useState<string | null>(firstFail?.id ?? null)
  const passed = item.checks.filter((c) => c.pass).length
  const ranked = !!item.of || item.checks.some((c) => c.rank)
  // polish works from the newest critique of a render an agent made from a composition
  const of = item.of ? byId.get(item.of) : undefined
  const newest = !items.some((i) => i.replaces === item.id)
  const working = item.status === "making" || items.some((i) => i.replaces === item.of)
  const canPolish = ranked && newest && of?.type === "watch" && !!of.source && item.checks.some((c) => !c.pass)
  const rows = foldTestRuns(items.filter((i): i is TestItem => i.type === "test" && i.suite === item.suite && i.project === item.project))
  const row = rows.find((r) => r.runs.some((x) => x.id === item.id))

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex-1 overflow-y-auto bg-ground">
        <PinLayer className="mx-auto grid max-w-[1100px] gap-8 px-8 pt-8 pb-20 lg:grid-cols-[1fr_1fr]" testid="test-page">
          <section>
            {ranked && item.status === "making" ? (
              <div className="mb-4 flex items-baseline gap-3" data-testid="critiquing">
                <span className="text-xl font-semibold text-ink-2">Critiquing…</span>
                <span className="text-sm text-ink-3">measuring the export, then watching it</span>
              </div>
            ) : ranked ? (
              <div className="mb-4 space-y-2">
                <div className="flex items-baseline gap-3" data-testid="critique-head">
                  <span className={cn("tabular text-xl font-semibold", passes(item) ? "text-pass" : "text-fail")}>{passes(item) ? "Passes" : "Holds"}</span>
                  <span className="text-sm text-ink-3">
                    {rankSummary(item) || "nothing to fix"}
                  </span>
                </div>
                {item.strongest && <p className="text-sm text-ink-2" data-testid="strongest">Keep: {item.strongest}</p>}
              </div>
            ) : (
              <div className="mb-4 flex items-baseline gap-3">
                <span className={cn("tabular text-xl font-semibold", passed === item.checks.length ? "text-pass" : "text-fail")}>
                  {passed} of {item.checks.length}
                </span>
                <span className="text-sm text-ink-3">checks passed</span>
              </div>
            )}
            <ul className="rounded-xl border border-line" data-testid="checks">
              {item.checks.map((c) => (
                <CheckRow key={c.id} check={c} open={open === c.id} onToggle={() => setOpen(open === c.id ? null : c.id)} />
              ))}
            </ul>
          </section>
          <section className="space-y-8">
            {item.data && (
              <div>
                {/* (no "Result" heading: the chart is the result) */}
                <Chart data={item.data} />
              </div>
            )}
            {/* other runs with this result: not drawn when this run is the only one */}
            {row && row.runs.length > 1 && (
              <div>
                <h2 className="mb-3 text-xs font-medium text-ink-2">Runs with this result</h2>
                <ol className="space-y-1 text-xs" data-testid="runs">
                  {[...row.runs].reverse().map((r) => (
                    <li key={r.id} className="tabular flex items-center gap-3 font-mono text-ink-3">
                      <span className={cn("size-1.5 rounded-full", r.checks.every((c) => c.pass) ? "bg-pass" : "bg-fail")} />
                      {r.id === item.id ? <span className="text-ink">this run</span> : r.id}
                      <span className="ml-auto">{ago(r.when)} ago</span>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </section>
        </PinLayer>
      </div>
      <Toolbar
        common={common}
        right={
          <>
            {canPolish && (
              <Button variant="primary" data-testid="polish" disabled={working} onClick={() => polish(of!.id)}>
                {working ? "Working…" : "Polish"}
              </Button>
            )}
          </>
        }
      />
    </div>
  )
}
