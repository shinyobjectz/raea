import type { ControlDef, Part } from "@/model/types"

// Picking, moving and adjusting: the pure half. Parts are boxes in frame fractions; moves are kept as offsets in the
// same fractions and shown in composition pixels, because that's what the agent will change.

/** raea compositions are laid out at this size and scaled uniformly (never responsive) */
export const COMP = { w: 1920, h: 1080 }

export interface PartEdit {
  /** offset, as a fraction of the frame */
  dx: number
  dy: number
  /** 1 = as rendered */
  scale: number
  opacity: number
}
export const NO_EDIT: PartEdit = { dx: 0, dy: 0, scale: 1, opacity: 1 }
export const isEdited = (e?: PartEdit) => !!e && (e.dx !== 0 || e.dy !== 0 || e.scale !== 1 || e.opacity !== 1)

export type Values = Record<string, number | boolean>

export const byPartId = (parts: Part[]) => new Map(parts.map((p) => [p.id, p]))

/** The part and its parents, root first. */
export function lineage(part: Part, parts: Part[]): Part[] {
  const by = byPartId(parts)
  const out: Part[] = []
  for (let p: Part | undefined = part; p; p = p.parent ? by.get(p.parent) : undefined) out.unshift(p)
  return out
}

export const childrenOf = (parts: Part[], id?: string) => parts.filter((p) => p.parent === id)

/** The deepest part under a point: the smallest box that holds it. Root groups only when nothing else does. */
export function partAt(parts: Part[], x: number, y: number): Part | null {
  return (
    parts
      .filter((p) => x >= p.box[0] && x <= p.box[0] + p.box[2] && y >= p.box[1] && y <= p.box[1] + p.box[3])
      .sort((a, b) => Number(!a.parent) - Number(!b.parent) || a.box[2] * a.box[3] - b.box[2] * b.box[3])[0] ?? null
  )
}

/** A box after its edit: moved, and scaled about its centre. */
export function editedBox(part: Part, e: PartEdit = NO_EDIT): [number, number, number, number] {
  const [x, y, w, h] = part.box
  const sw = w * e.scale
  const sh = h * e.scale
  return [x + e.dx + (w - sw) / 2, y + e.dy + (h - sh) / 2, sw, sh]
}

export const toPx = (fx: number, axis: "x" | "y") => Math.round(fx * (axis === "x" ? COMP.w : COMP.h))
const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n)}`

export function describeEdit(part: Part, e: PartEdit): string {
  const bits: string[] = []
  if (e.dx || e.dy) bits.push(`move ${signed(toPx(e.dx, "x"))}, ${signed(toPx(e.dy, "y"))} px`)
  if (e.scale !== 1) bits.push(`scale to ${Math.round(e.scale * 100)}%`)
  if (e.opacity !== 1) bits.push(`opacity ${Math.round(e.opacity * 100)}%`)
  return `${part.name}: ${bits.join(", ")}`
}

export const defaultOf = (c: ControlDef) => (c.kind === "toggle" ? c.default : c.range.default)
export const valueOf = (c: ControlDef, values: Values) => values[c.id] ?? defaultOf(c)
export const changedControls = (controls: ControlDef[], values: Values) => controls.filter((c) => values[c.id] !== undefined && values[c.id] !== defaultOf(c))

export function describeControl(c: ControlDef, values: Values): string {
  const v = valueOf(c, values)
  if (c.kind === "toggle") return `${c.label} ${v ? "on" : "off"}`
  const n = v as number
  const r = c.range
  const shown = `${n > 0 && r.min < 0 ? "+" : ""}${n.toFixed(r.step >= 1 ? 0 : Math.min(3, Math.ceil(-Math.log10(r.step))))}${r.unit ?? ""}`
  return `${c.label} ${shown}`
}

/** The preview of a grade: CSS stands in for raea's look until the agent renders it for real. */
export function gradeFilter(values: Values): string | undefined {
  const n = (id: string) => (typeof values[id] === "number" ? (values[id] as number) : 0)
  const parts = [
    n("exposure") && `brightness(${Math.pow(2, n("exposure")).toFixed(3)})`,
    n("contrast") && `contrast(${1 + n("contrast") / 100})`,
    n("saturation") && `saturate(${1 + n("saturation") / 100})`,
  ].filter(Boolean)
  return parts.length ? parts.join(" ") : undefined
}
