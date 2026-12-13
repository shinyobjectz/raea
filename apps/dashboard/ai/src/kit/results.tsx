// A table of data in an answer, drawn as a result (thread.tsx): sorted by a column's press, copied as CSV, a page at a
// time when it is long, and drawn as bars when it is one name and its numbers.
import { useMemo, useState } from "react"
import { ArrowDown, ArrowUp, ChartColumn, Table2 } from "lucide-react"
import { cn } from "@/lib/utils"
import { CopyButton, Head, Pill, Surface } from "./base"

export interface TableData {
  title: string
  head: string[]
  /** each cell as the agent wrote it (1.3×, ~502k, $40) */
  rows: string[][]
  /** the number a cell stands for, in the columns that are numbers (null: no number there) */
  values: (number | null)[][]
  numeric: boolean[]
}
export interface ChartSpec { kind: "bar" | "column"; format: (v: number) => string }

const csv = (d: TableData) => [d.head, ...d.rows].map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(",")).join("\n")
const SERIES = ["bg-blue-500", "bg-emerald-500", "bg-amber-500"]

function Bars({ d, spec }: { d: TableData; spec: ChartSpec }) {
  const series = d.head.slice(1)
  const max = Math.max(1e-9, ...d.values.flatMap((r) => r.slice(1).map((v) => v ?? 0)))
  const pct = (v: number | null) => `${Math.max(0, (v ?? 0) / max) * 100}%`
  const legend = series.length > 1 ? (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 px-1 text-[12px] text-muted-foreground">{series.map((s, i) => <li key={s} className="flex items-center gap-1.5"><span className={cn("size-2 rounded-sm", SERIES[i % 3])} />{s}</li>)}</ul>
  ) : null
  if (spec.kind === "column") return (
    <div className="flex flex-col gap-2" role="img" aria-label={`${d.title}: ${d.rows.map((r) => r.join(" ")).join("; ")}`}>
      <div className="flex h-44 items-stretch gap-2 px-1">
        {d.rows.map((r, i) => (
          <div key={i} className="flex min-w-0 flex-1 flex-col items-center gap-1">
            <div className="flex w-full min-h-0 flex-1 items-end justify-center gap-[3px] border-b border-border">
              {series.map((s, c) => <div key={s} title={`${r[0]} · ${s}: ${r[c + 1]}`} style={{ height: pct(d.values[i][c + 1]) }} className={cn("min-h-px w-full max-w-9 rounded-t-[5px]", SERIES[c % 3])} />)}
            </div>
            {series.length === 1 ? <span className="text-[11.5px] tabular-nums">{r[1]}</span> : null}
            <span className="w-full truncate text-center text-[11.5px] text-muted-foreground" title={r[0]}>{r[0]}</span>
          </div>
        ))}
      </div>
      {legend}
    </div>
  )
  return (
    <div className="flex flex-col gap-2" role="img" aria-label={`${d.title}: ${d.rows.map((r) => r.join(" ")).join("; ")}`}>
      <ul className="grid grid-cols-[minmax(4rem,max-content)_1fr] items-center gap-x-3 gap-y-1.5 px-1">
        {d.rows.map((r, i) => (
          <li key={i} className="col-span-2 grid grid-cols-subgrid items-center">
            <span className="max-w-[14rem] truncate text-[12.5px]" title={r[0]}>{r[0]}</span>
            <span className="flex flex-col gap-[3px]">
              {series.map((s, c) => (
                <span key={s} className="flex items-center gap-2" title={`${s}: ${r[c + 1]}`}>
                  <span style={{ width: pct(d.values[i][c + 1]) }} className={cn("h-3 min-w-px rounded-r-[4px]", SERIES[c % 3])} />
                  <span className="flex-none text-[11.5px] text-muted-foreground tabular-nums">{d.values[i][c + 1] === null ? r[c + 1] : spec.format(d.values[i][c + 1]!)}</span>
                </span>
              ))}
            </span>
          </li>
        ))}
      </ul>
      {legend}
    </div>
  )
}

export function TableResult({ data, chart, pageSize = 25, defaultView = "table" }: { data: TableData; chart?: ChartSpec; pageSize?: number; defaultView?: "table" | "chart" }) {
  const [view, setView] = useState<"table" | "chart">(chart ? defaultView : "table")
  const [sort, setSort] = useState<{ col: number; up: boolean } | null>(null)
  const [page, setPage] = useState(0)
  const order = useMemo(() => {
    const ix = data.rows.map((_, i) => i)
    if (!sort) return ix
    const key = (i: number) => (data.numeric[sort.col] ? data.values[i][sort.col] : data.rows[i][sort.col].toLowerCase())
    return ix.sort((a, b) => {
      const x = key(a), y = key(b)
      const c = x === null ? 1 : y === null ? -1 : typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y))
      return x === null || y === null ? c : sort.up ? c : -c
    })
  }, [data, sort])
  const pages = Math.ceil(order.length / pageSize), at = Math.min(page, Math.max(0, pages - 1))
  const seg = (v: "table" | "chart", label: string) => <button type="button" role="tab" aria-selected={view === v} onClick={() => setView(v)} className={cn("h-6 cursor-pointer rounded-full px-2.5 text-[12.5px]", view === v ? "bg-card font-medium text-foreground shadow-[0_0_0_1px_var(--border)]" : "text-muted-foreground hover:text-foreground")}>{label}</button>
  return (
    <Surface className="flex flex-col gap-2.5">
      <Head icon={chart ? <ChartColumn /> : <Table2 />} tone={chart ? "blue" : "teal"} title={data.title}
        aside={chart ? <span role="tablist" aria-label="How it's shown" className="inline-flex rounded-full bg-muted p-0.5">{seg("chart", "Chart")}{seg("table", "Table")}</span> : undefined} />
      {chart && view === "chart" ? <Bars d={data} spec={chart} /> : (
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr>
                {data.head.map((h, c) => (
                  <th key={c} scope="col" aria-sort={sort?.col === c ? (sort.up ? "ascending" : "descending") : undefined} className={cn("px-2 py-1.5 font-normal text-muted-foreground", data.numeric[c] ? "text-right" : "text-left")}>
                    <button type="button" onClick={() => { setSort(sort?.col !== c ? { col: c, up: !data.numeric[c] } : sort.up === !data.numeric[c] ? { col: c, up: !sort.up } : null); setPage(0) }} className={cn("inline-flex cursor-pointer items-center gap-1 hover:text-foreground", sort?.col === c && "text-foreground")}>
                      {h}{sort?.col === c ? (sort.up ? <ArrowUp aria-hidden="true" className="size-3" /> : <ArrowDown aria-hidden="true" className="size-3" />) : null}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {order.slice(at * pageSize, (at + 1) * pageSize).map((i) => (
                <tr key={i} className="border-t border-border">
                  {data.rows[i].map((cell, c) => <td key={c} className={cn("px-2 py-1.5", data.numeric[c] ? "text-right tabular-nums" : "text-left")}>{cell}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="flex items-center gap-2">
        <span className="flex-1 px-1 text-[12px] text-muted-foreground">{data.rows.length} rows</span>
        {pages > 1 && view === "table" ? <span className="flex items-center gap-1 text-[12px] text-muted-foreground"><Pill disabled={at === 0} onClick={() => setPage(at - 1)}>Back</Pill>{at + 1} of {pages}<Pill disabled={at >= pages - 1} onClick={() => setPage(at + 1)}>More</Pill></span> : null}
        <CopyButton text={() => csv(data)} label="Copy CSV" />
      </div>
    </Surface>
  )
}
