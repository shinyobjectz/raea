import { createContext, useContext } from "react"
import type { Item, Part, Pin } from "@/model/types"
import type { DockTool } from "@/tools/Dock"
import type { PluginRun } from "@/tools/PluginTool"
import type { Tools } from "@/tools/state"
import type { PartEdit, Values } from "./adjust"
import type { Clock } from "./clock"

/** a mode of the picture's toolbar (src/tools/model.ts): the built-in ones, or a plugin's stage tool by its id */
export type ToolId = "comment" | "pen" | "arrow" | "box" | "edit" | "pick" | "hand" | "zoom-in" | "zoom-out" | "fit" | "orbit" | "draw" | "path" | `plugin:${string}`
export type RailTab = "review" | "layers" | "controls"

/** What every block in a detail view shares: one comment system, one toolbar, one clock, one selection. */
export interface DetailCtx {
  item: Item
  /** the version chain, oldest first, ending with the item shown */
  versions: Item[]
  /** the parts Layers lists and Controls moves, when they aren't the item's own (the editor's: the render's text boxes) */
  parts?: Part[]
  tool: ToolId | null
  setTool: (t: ToolId | null) => void
  /** the pin the next review comment will carry: set by the stage (a place) or by the clock (a time) */
  draft: Pin | undefined
  setDraft: (p: Pin | undefined) => void
  /** the comment in focus: its pin is highlighted on the stage */
  focus: string | null
  setFocus: (id: string | null) => void
  /** the view's clock (clock.ts): read with useTime(), so a tick renders only what shows the time */
  clock: Clock
  setTime: (t: number) => void
  /** players register how to seek, so a time note can jump there */
  seekRef: { current: ((t: number) => void) | null }

  /** the picked part, by id: the frame outlines it, Layers highlights it, Controls adjusts it, a note pins to it */
  selected: string | null
  setSelected: (id: string | null) => void
  /** the part under the pointer, in the frame or in Layers: each shows the other's hover */
  hovered: string | null
  setHovered: (id: string | null) => void
  /** every part drawn as a faint wireframe */
  outlines: boolean
  setOutlines: (on: boolean) => void
  /** moves, scales and fades the person has tried, by part id: previews until the agent renders them */
  edits: Record<string, PartEdit>
  setEdit: (id: string, fn: (e: PartEdit) => PartEdit) => void
  /** every edit at once: undo and redo put back a whole state */
  setEdits: (all: Record<string, PartEdit>) => void
  /** the agent-declared controls' values, by control id; absent means the default */
  values: Values
  setValue: (id: string, v: number | boolean) => void
  /** forget every edit and value */
  resetAdjust: () => void
  rail: RailTab
  setRail: (t: RailTab) => void

  /** the toolbar's state (src/tools/state.ts): `tool` is its mode and `outlines` its toggle */
  tools: Tools
  /** where the picture's toolbar floats: the stage's own slot (Frame.tsx Stage), once it is drawn */
  dock: HTMLElement | null
  setDock: (el: HTMLElement | null) => void
  /** the plugins' tools for this item, for the toolbar's last group (DetailView) */
  pluginTools: DockTool[]
  /** a plugin stage tool that is on: its panel, its marks and where the picture's pointer goes (Frame.tsx) */
  pluginRun?: PluginRun
  /** how a tool writes into the review's composer (Review.tsx sets it while it is shown) */
  compose: { current: ((text: string) => void) | null }
  /** a picture opened from a chat (agent/ChatStills.tsx), which has no review to keep a comment on: a pin's words go to
   *  that chat's agent at once, with where the pin is, and `to` names the agent in the composer */
  chat?: { send: (text: string, pin: Extract<Pin, { kind: "place" }>) => void; to?: string }
}

export const Detail = createContext<DetailCtx | null>(null)

export function useDetail(): DetailCtx {
  const d = useContext(Detail)
  if (!d) throw new Error("useDetail outside a detail view")
  return d
}
