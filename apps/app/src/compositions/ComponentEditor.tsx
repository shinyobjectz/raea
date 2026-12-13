// A component's page (docs/organize.md, 11-07), opened from its row on the Compositions page: the component alone in
// the middle, a still rendered by the host (host/props.ts: a throwaway one-frame composition around it), its props on
// the right as controls read from its TypeScript (number → slider, boolean → switch, a set of strings → a choice, a
// colour → a swatch, a string → a field), and on the left the compositions that use it. Two ways to save: a new
// default, written into the component (every composition that leaves the prop out changes, and the page says how
// many), or one use's values, written into that composition's next version, rendered, and posted to the feed as a
// small update. A prop with no default previews with the value its first use passes.
import { cn } from "@/lib/cn"
import type { WatchItem } from "@/model/types"
import { workspaceNameOf } from "@/model/workspace"
import { Slider, Toggle } from "@/ui/controls"
import { Segmented } from "@/ui/primitives"
import type { Composition } from "./data"

export type Literal = string | number | boolean | Fields
/** An object prop's value, field by field (host/props.ts) */
export type Fields = { [field: string]: string | number | boolean }
export interface PropDef {
  name: string
  kind: "number" | "boolean" | "choice" | "color" | "string" | "fields" | "other"
  optional: boolean
  default?: Literal
  options?: string[]
  type: string
  /** an object's fields, each with the value it has when the object gives none */
  fields?: PropDef[]
  doc?: string
}
/** Two values the same: an object's by its fields. */
export const same = (a: Literal | undefined, b: Literal | undefined) => (typeof a === "object" || typeof b === "object" ? JSON.stringify(a) === JSON.stringify(b) : a === b)
export interface Use {
  file: string
  line: number
  props: Record<string, Literal>
  computed: string[]
}
export interface Read {
  export: string
  props: PropDef[]
  uses: Use[]
  destructured: boolean
}
const base = (p: string) => p.split("/").pop() ?? p

export function ask<T>(body: Record<string, unknown>): Promise<T> {
  return fetch("/host/component", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) =>
    r.ok ? (r.json() as Promise<T>) : r.text().then((t) => Promise.reject(new Error(t || `the host answered ${r.status}`))),
  )
}

/** Writes one use's new values into its composition's next version, rendered, and the feed item that says so. */
export async function writeUse(a: { project: string; component: string; exp: string; use: Pick<Use, "file" | "line">; set: Record<string, Literal | null>; compositions: Composition[] }) {
  const { project, component, exp, use, set, compositions } = a
  const out = await ask<{ file: string; tsx: string; media: string; duration: number }>({ op: "use", workspace: workspaceNameOf(project), project, file: component, export: exp, use: { file: use.file, line: use.line }, set })
  const c = compositions.find((x) => x.versions.some((v) => v.path === use.file))
  const name = c?.name ?? base(use.file).replace(/(-v\d+)?\.tsx$/, "")
  const said = `${base(component).replace(/\.tsx$/, "")}: ${Object.entries(set)
    .map(([k, v]) => (v === null ? `${k} removed` : `${k} → ${String(v)}`))
    .join(", ")}`
  const item: WatchItem = {
    id: `${project}-${base(out.file).replace(/\.tsx$/, "")}`,
    type: "watch",
    title: name,
    project,
    status: "posted",
    about: [{ composition: name, sequence: base(out.file) }],
    when: new Date().toISOString(),
    notes: [],
    comments: [],
    media: [{ kind: "video", path: out.media, library: "renders", storage: "local", raeaMade: true }],
    component: { template: "review" },
    connection: "",
    duration: out.duration,
    source: out.tsx,
    edited: { by: "person", said },
  }
  return { out, item }
}

/** A number's slider range, guessed from its value: whole numbers for whole values, room either side. */
function rangeOf(v: number) {
  const whole = Number.isInteger(v)
  const span = Math.max(whole ? 10 : 1, Math.abs(v) * 3)
  return { min: v < 0 ? -span : 0, max: span, step: whole ? 1 : 0.01, default: v }
}

/** One prop's control, by its type. */
export function PropControl({ def, value, changed, reach, computed, onChange }: { def: PropDef; value: Literal | undefined; changed: boolean; reach?: number; computed?: boolean; onChange: (v: Literal) => void }) {
  const label = (
    <span className="flex items-center gap-1.5">
      <span className={cn("font-mono text-2xs", changed ? "text-accent" : "text-ink-2")}>{def.name}</span>
      {!def.optional && def.default === undefined && <span className="text-2xs text-ink-4">required</span>}
      {reach !== undefined && changed && <span className="tabular ml-auto text-2xs text-ink-4">{reach} use{reach === 1 ? "" : "s"}</span>}
    </span>
  )
  const body = (() => {
    if (computed) return <p className="text-2xs text-ink-4">This use passes it as an expression; change it in the file.</p>
    switch (def.kind) {
      case "number": {
        const v = typeof value === "number" ? value : 0
        return <Slider label={def.name} value={v} range={rangeOf(typeof def.default === "number" ? def.default : v)} onChange={onChange} />
      }
      case "boolean":
        return <Toggle label={def.name} checked={value === true} onChange={onChange} />
      case "choice":
        return def.options!.length <= 4 ? (
          <Segmented label={def.name} value={String(value ?? def.options![0])} onChange={(v) => onChange(v)} options={def.options!.map((o) => ({ value: o, label: o }))} />
        ) : (
          <select value={String(value ?? "")} onChange={(e) => onChange(e.target.value)} className="h-7 w-full rounded-md border border-line bg-raised px-2 text-xs text-ink">
            {def.options!.map((o) => (
              <option key={o}>{o}</option>
            ))}
          </select>
        )
      case "color": {
        const v = typeof value === "string" ? value : ""
        return (
          <span className="flex items-center gap-2">
            <label className="relative size-7 shrink-0 overflow-hidden rounded-md ring-1 ring-line-strong" style={{ background: v || "transparent" }}>
              <input type="color" value={/^#[0-9a-f]{6}$/i.test(v) ? v : "#000000"} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 cursor-pointer opacity-0" aria-label={`${def.name} colour`} />
            </label>
            <input value={v} onChange={(e) => onChange(e.target.value)} className="h-7 min-w-0 flex-1 rounded-md border border-line bg-raised px-2 font-mono text-2xs text-ink" />
          </span>
        )
      }
      case "string":
        return <input value={typeof value === "string" ? value : ""} onChange={(e) => onChange(e.target.value)} placeholder={def.optional ? "unset" : ""} className="h-7 w-full rounded-md border border-line bg-raised px-2 text-xs text-ink" />
      case "fields": {
        // the object written whole each time: its values over the default's over a stand-in's for each required field;
        // an optional field the object leaves out shows its stand-in but isn't written until it's changed
        const seeds = (all: boolean) => Object.fromEntries(def.fields!.filter((f) => all || !f.optional).map((f) => [f.name, f.default as string | number | boolean]))
        const cur: Fields = { ...seeds(false), ...(typeof def.default === "object" ? def.default : {}), ...(typeof value === "object" ? value : {}) }
        const shown: Fields = { ...seeds(true), ...cur }
        return (
          <div className="space-y-3 rounded-md border border-line px-3 py-2.5" data-testid={`prop-fields-${def.name}`}>
            {def.fields!.map((f) => (
              <PropControl key={f.name} def={{ ...f, optional: true, default: shown[f.name] }} value={shown[f.name]} changed={false} onChange={(v) => onChange({ ...cur, [f.name]: v as string | number | boolean })} />
            ))}
          </div>
        )
      }
      default:
        return <p className="truncate font-mono text-2xs text-ink-4" title={def.type}>{def.type}</p>
    }
  })()
  return (
    <div className="space-y-1.5" data-testid={`prop-${def.name}`}>
      {def.kind !== "number" && def.kind !== "boolean" && label}
      {(def.kind === "number" || def.kind === "boolean") && reach !== undefined && changed && label}
      {body}
      {def.doc && <p className="text-2xs leading-4 text-ink-4">{def.doc}</p>}
    </div>
  )
}
