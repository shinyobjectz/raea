// The scene inspector's asks of the host (host/scene/routes.ts): what the stage plays for an entry, a picked part's
// code, and the writes into it.
import type { Finding } from "../../host/finding.ts"
import type { Vec3 } from "./math"

export interface Channel {
  value?: Vec3
  code?: string
}

export interface Placement {
  tag: string
  form: "transform" | "props" | "none"
  position: Channel
  rotation: Channel
  scale: Channel
}

export type Axis = "x" | "y" | "z"
export interface Motion {
  tracks: Partial<Record<Axis, { keys: [number, number][]; ease: string }>>
  why?: string
}

export type Value = number | string | boolean | number[]
export interface Attr {
  name: string
  kind: "number" | "string" | "color" | "boolean" | "vector" | "expression"
  value?: Value
  text: string
}
export interface Element {
  tag: string
  line: number
  col: number
  attrs: Attr[]
}

/** A component the part was drawn in, where it is used, with the props it was given there. */
export interface Use {
  key: string
  file: string
  element: Element | null
}

export interface Code {
  file: string
  element: Element | null
  place: Placement | null
  motion: Motion | null
  uses: Use[]
  undoable: boolean
}

/** What the stage plays for an entry, and what the entry is. */
export interface Opened {
  description: { kind: string; timed: boolean; seconds?: number; fps?: number; space: "2d" | "3d" | "both" | "none"; weight: { triangles?: number } }
  view: { file: string; size: [number, number]; fps: number; frames: number; timed?: boolean; target?: Vec3; radius?: number }
  root: string
  path: string
  /** a prop entry (a component alone): its export and its props, as controls */
  component?: { export: string; props: PropDef[] }
}

export interface PropDef {
  name: string
  kind: "number" | "boolean" | "choice" | "color" | "string" | "fields" | "other"
  default?: string | number | boolean | Record<string, string | number | boolean>
  type: string
  doc?: string
}

export type Shape = "box" | "sphere" | "cylinder" | "cone" | "plane"
export const SHAPES: { id: Shape; label: string }[] = [
  { id: "box", label: "Box" },
  { id: "sphere", label: "Sphere" },
  { id: "cylinder", label: "Cylinder" },
  { id: "cone", label: "Cone" },
  { id: "plane", label: "Plane" },
]

/** raea check's findings on a scene, as the host reads them whichever raea wrote them (host/finding.ts) */
export type { Finding }

async function ask<T>(body: Record<string, unknown>): Promise<T> {
  const r = await fetch("/host/scene", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  if (!r.ok) throw new Error((await r.text()) || `the host answered ${r.status}`)
  return (await r.json()) as T
}

export const scene = {
  open: (file: string, exp?: string) => ask<Opened>({ op: "open", file, ...(exp ? { export: exp } : {}) }),
  done: (file: string) => ask<{ dropped: boolean }>({ op: "done", file }).catch(() => ({ dropped: false })),
  read: (shown: string, key: string) => ask<Code>({ op: "read", shown, key }),
  place: (shown: string, key: string, to: { position?: Vec3; rotation?: Vec3; scale?: Vec3 }) => ask<{ file: string; place: Placement; shift: number }>({ op: "place", shown, key, to }),
  setKey: (shown: string, key: string, frame: number, to: Partial<Record<Axis, number>>, remove = false) => ask<{ file: string; motion: Motion }>({ op: "key", shown, key, frame, to, remove }),
  draw: (shown: string, key: string | undefined, drawn: { shape: Shape; base: Vec3; size: Vec3; turn?: number }) => ask<{ file: string; key: string; name: string; shift: number }>({ op: "draw", shown, ...(key ? { key } : {}), drawn }),
  remove: (shown: string, key: string) => ask<{ file: string; removed: boolean }>({ op: "remove", shown, key }),
  undo: (shown: string, key: string) => ask<{ file: string; undone: boolean; undoable: boolean }>({ op: "undo", shown, key }),
  film: (file: string) => ask<{ media: string } | null>({ op: "film", file }),
  check: (file: string, frame: number) => ask<{ frame: number; findings: Finding[] }>({ op: "check", file, frame }),
  setDefault: (file: string, exp: string, name: string, value: Value) => ask<{ file: string }>({ op: "default", file, export: exp, name, value }),
  /** a prop of the part's own element, or of a component where it is used */
  setProp: (shown: string, key: string, name: string, value: Value) => ask<{ file: string; element: Element | null }>({ op: "prop", shown, key, name, value }),
}

export const posterUrl = (file: string, rev?: number) => `/host/scene-poster?file=${encodeURIComponent(file)}${rev ? `&r=${rev}` : ""}`

/** A key's stamps moved `shift` lines down in `file` (an import was added above them): every `file:line:col` of the
 *  key that names a file ending as `file` does. */
export function shifted(key: string, file: string, shift: number): string {
  if (!shift) return key
  const base = file.split("/").pop()!
  return key.replace(/([^|#:]+):(\d+):(\d+)/g, (m, f: string, line: string, col: string) => ((f.split("/").pop() ?? f) === base ? `${f}:${Number(line) + shift}:${col}` : m))
}
