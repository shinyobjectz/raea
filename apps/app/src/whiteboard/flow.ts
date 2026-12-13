// A ComfyUI flow drawn as a board (docs/whiteboards.feature CF1), and the board's edits read back (CF2). The graph
// comes from raea gen (flowTypes.ts); this lays it out as Excalidraw skeletons and reads the edited elements back
// into changes for the workflow. Pure, so it's tested without Excalidraw.
//
// Each node is a card: its title, then a row per setting ("steps: 20") and one for its mode ("mode: on"), each row a
// box whose label a person edits in place; a Note node is a yellow card whose text is the note. Links are arrows from
// the node that makes a value to the one that takes it, groups are frames, and a node's images (what a Load node
// reads, what the last run made) sit under its card. Every element's id comes from the graph, so laying the flow
// out again replaces it.
import type { Changes, FlowNode, Graph, Mode } from "./flowTypes"

const W = 300
const GAP = { x: 140, y: 48 }
const HEAD = 40
const ROW = { h: 30, gap: 6, size: 14, chars: 34 }
const IMG = { w: W - 20, gap: 12 }
const MODES: Mode[] = ["on", "bypass", "mute"]
const FILL: Record<Mode, string> = { on: "#f8f9fa", bypass: "#d0bfff", mute: "#e9ecef" }

/** A setting's value as its row shows it, and as an edit is read back against. */
export const shown = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v))

const rowHeight = (text: string) => Math.max(ROW.h, Math.ceil(text.length / ROW.chars) * 18 + 12)

/** A node's rows: its mode, then its settings, each with the label text a person edits. */
const rowsOf = (n: FlowNode) => [
  { id: `n${n.id}-mode`, text: `mode: ${n.mode}` },
  ...n.widgets.map((w) => ({ id: `n${n.id}-w-${w.name}`, text: `${w.name}: ${shown(w.value)}` })),
]

const cardHeight = (n: FlowNode) => (n.note ? Math.max(96, rowHeight(shown(n.widgets[0]?.value ?? "")) + 24) : HEAD + rowsOf(n).reduce((h, r) => h + rowHeight(r.text) + ROW.gap, 0) + 8)

/** Where each node goes: a UI workflow's own places, else columns by how far each node is from the flow's start. */
function places(g: Graph): Map<string, { x: number; y: number }> {
  const at = new Map<string, { x: number; y: number }>()
  if (g.nodes.every((n) => n.pos)) {
    for (const n of g.nodes) at.set(n.id, { x: n.pos![0], y: n.pos![1] })
    return at
  }
  const depth = new Map<string, number>()
  const of = (id: string, seen = new Set<string>()): number => {
    if (depth.has(id)) return depth.get(id)!
    if (seen.has(id)) return 0
    seen.add(id)
    const ins = g.links.filter((l) => l.to === id)
    const d = ins.length ? Math.max(...ins.map((l) => of(l.from, seen) + 1)) : 0
    depth.set(id, d)
    return d
  }
  const ys: number[] = []
  for (const n of g.nodes) {
    const d = of(n.id)
    at.set(n.id, { x: d * (W + GAP.x), y: ys[d] ?? 0 })
    ys[d] = (ys[d] ?? 0) + cardHeight(n) + imagesHeight(g, n) + GAP.y
  }
  return at
}

const imagesHeight = (g: Graph, n: FlowNode) => (g.images[n.id] ?? []).length * (IMG.w * (9 / 16) + IMG.gap)

/** A short, stable id for an image's bytes, so a new run's image is a new file (Excalidraw keeps files by id). */
const fileKey = (s: string) => {
  let h = 5381
  for (let i = 0; i < s.length; i += Math.max(1, Math.floor(s.length / 4096))) h = ((h << 5) + h + s.charCodeAt(i)) | 0
  return (h >>> 0).toString(36) + s.length.toString(36)
}

export function flowLayout(g: Graph): { skeletons: any[]; files: { id: string; dataURL: string; mimeType: string }[] } {
  const skeletons: any[] = []
  const files: { id: string; dataURL: string; mimeType: string }[] = []
  const at = places(g)
  const box = new Map<string, { x: number; y: number; w: number; h: number }>()
  const members = new Map<string, string[]>()
  for (const n of g.nodes) {
    const { x, y } = at.get(n.id)!
    const w = Math.max(W, n.size?.[0] ?? 0)
    const h = cardHeight(n)
    box.set(n.id, { x, y, w, h })
    const ids: string[] = [`n${n.id}`]
    if (n.note) {
      skeletons.push({ type: "rectangle", id: `n${n.id}`, x, y, width: w, height: h, backgroundColor: "#ffec99", fillStyle: "solid", strokeColor: "#1e1e1e", roundness: { type: 3 }, label: { text: shown(n.widgets[0]?.value ?? ""), fontSize: 16, textAlign: "left", verticalAlign: "top" } })
    } else {
      const muted = n.mode === "mute"
      skeletons.push({ type: "rectangle", id: `n${n.id}`, x, y, width: w, height: h, backgroundColor: FILL[n.mode], fillStyle: "solid", strokeColor: "#1e1e1e", strokeStyle: n.mode === "bypass" ? "dashed" : "solid", roughness: 0, roundness: { type: 3 }, opacity: muted ? 40 : 100 })
      const title = n.title && n.title !== n.class ? `${n.title} · ${n.class}` : n.class
      skeletons.push({ type: "text", id: `n${n.id}-title`, x: x + 12, y: y + 10, text: title, fontSize: 18, opacity: muted ? 40 : 100 })
      ids.push(`n${n.id}-title`)
      let ry = y + HEAD
      for (const r of rowsOf(n)) {
        const rh = rowHeight(r.text)
        skeletons.push({ type: "rectangle", id: r.id, x: x + 10, y: ry, width: w - 20, height: rh, backgroundColor: "#ffffff", fillStyle: "solid", strokeColor: "#ced4da", strokeWidth: 1, roughness: 0, opacity: muted ? 40 : 100, label: { text: r.text, fontSize: ROW.size, textAlign: "left", strokeColor: "#1e1e1e" } })
        ids.push(r.id)
        ry += rh + ROW.gap
      }
    }
    let iy = y + h + IMG.gap
    ;(g.images[n.id] ?? []).forEach((im, k) => {
      const id = `flow-${n.id}-${im.role}-${fileKey(im.dataURL)}`
      files.push({ id, dataURL: im.dataURL, mimeType: im.dataURL.slice(5, im.dataURL.indexOf(";")) })
      const ih = IMG.w * (9 / 16)
      skeletons.push({ type: "image", id: `n${n.id}-img-${k}`, x: x + 10, y: iy, width: IMG.w, height: ih, fileId: id, status: "saved" })
      ids.push(`n${n.id}-img-${k}`)
      iy += ih + IMG.gap
    })
    members.set(n.id, ids)
  }
  // a link from the right of the card that makes the value to the left of the one that takes it, named by the input
  for (const l of g.links) {
    const a = box.get(l.from)
    const b = box.get(l.to)
    if (!a || !b) continue
    const sx = a.x + a.w + 4
    const sy = a.y + 20
    const ex = b.x - 4
    const ey = b.y + 20
    skeletons.push({ type: "arrow", id: `l${l.from}.${l.slot}->${l.to}.${l.input}`, x: sx, y: sy, points: [[0, 0], [ex - sx, ey - sy]], label: { text: l.input, fontSize: 12 }, roughness: 0 })
  }
  // a group is a frame round the nodes inside its box
  g.groups.forEach((gr, i) => {
    const [x, y, w, h] = gr.box
    const inside = g.nodes.filter((n) => {
      const b = box.get(n.id)!
      return b.x >= x && b.y >= y && b.x + b.w <= x + w + 40 && b.y <= y + h
    })
    skeletons.push({ type: "frame", id: `g${i}`, name: gr.title, x, y, width: w, height: Math.max(h, ...inside.map((n) => box.get(n.id)!.y + box.get(n.id)!.h + imagesHeight(g, n) - y + 16)), children: inside.flatMap((n) => members.get(n.id)!) })
  })
  return { skeletons, files }
}

type El = { id: string; type: string; isDeleted?: boolean; containerId?: string | null; text?: string; originalText?: string; customData?: Record<string, unknown> }

/** The board's edits as changes to the workflow: a row's value changed, a node's mode, a note's text, and any text a
 *  person wrote on the board (a new note). `consumed` are the person's texts that became notes, which the flow's next
 *  layout replaces. */
export function flowEdits(elements: El[], g: Graph): { changes: Changes; consumed: string[] } {
  const live = elements.filter((e) => !e.isDeleted)
  const label = new Map(live.filter((e) => e.containerId).map((e) => [String(e.containerId), String(e.originalText ?? e.text ?? "")]))
  const changes: Required<Changes> = { widgets: [], modes: [], notes: [] }
  const after = (text: string | undefined, name: string) => {
    if (text === undefined) return undefined
    const prefix = `${name}:`
    return text.startsWith(prefix) ? text.slice(prefix.length).replace(/^ /, "") : undefined
  }
  for (const n of g.nodes) {
    if (n.note) {
      const t = label.get(`n${n.id}`)
      if (t !== undefined && t !== shown(n.widgets[0]?.value ?? "")) changes.notes.push({ node: n.id, text: t })
      continue
    }
    const m = after(label.get(`n${n.id}-mode`), "mode")?.trim() as Mode | undefined
    if (m && m !== n.mode && MODES.includes(m)) changes.modes.push({ node: n.id, mode: m })
    for (const w of n.widgets) {
      const v = after(label.get(`n${n.id}-w-${w.name}`), w.name)
      if (v !== undefined && v !== shown(w.value)) changes.widgets.push({ node: n.id, name: w.name, value: typeof w.value === "string" ? v : v.trim() })
    }
  }
  // what a person wrote on the board by hand, not in any card: a new note in the workflow (UI format keeps notes)
  const consumed: string[] = []
  if (g.format === "ui") {
    for (const e of live) {
      if (e.type !== "text" || e.containerId || e.customData?.plan) continue
      const text = String(e.originalText ?? e.text ?? "").trim()
      if (!text) continue
      changes.notes.push({ text })
      consumed.push(e.id)
    }
  }
  const out: Changes = {}
  if (changes.widgets.length) out.widgets = changes.widgets
  if (changes.modes.length) out.modes = changes.modes
  if (changes.notes.length) out.notes = changes.notes
  return { changes: out, consumed }
}
