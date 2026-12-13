// A ComfyUI flow as raea gen hands it to a board (`raea gen comfy view`, io/gen-comfy view.rs), shared by the host
// (host/flows.ts) and the page (flow.ts).

/** A setting by name, and where the workflow keeps it (an index into widgets_values, or an input's name). */
export interface Widget {
  name: string
  value: unknown
  at: number | string
}
export type Mode = "on" | "bypass" | "mute"
export interface FlowNode {
  id: string
  class: string
  title?: string | null
  mode: Mode
  /** a UI workflow's own layout; an API one has none */
  pos?: [number, number] | null
  size?: [number, number] | null
  widgets: Widget[]
  inputs: { name: string; type?: string; linked: boolean }[]
  outputs: { name: string; type: string }[]
  note: boolean
}
export interface Graph {
  format: "ui" | "api"
  nodes: FlowNode[]
  links: { from: string; slot: number; to: string; input: string; type?: string }[]
  groups: { title: string; box: [number, number, number, number]; color?: string }[]
  /** each node's images: what a Load node reads, what the latest run made */
  images: Record<string, { role: "input" | "output"; dataURL: string }[]>
}
/** A board's edits to its flow (`raea gen comfy set`): a note with no node is a new Note node. */
export interface Changes {
  widgets?: { node: string; name: string; value: unknown }[]
  modes?: { node: string; mode: Mode }[]
  notes?: { node?: string; text: string }[]
}
