// The detail view's shared state (context.tsx) as one hook: the feed's DetailView and the composition editor hold the
// same comment system, clock, selection and tried edits, so the blocks (Frame, the strip, Layers, Controls) work in both.
import { useCallback, useRef, useState } from "react"
import type { Item, Part, Pin } from "@/model/types"
import { useToolState } from "@/tools/state"
import { NO_EDIT, type PartEdit, type Values } from "./adjust"
import { type Clock, createClock } from "./clock"
import type { DetailCtx, RailTab, ToolId } from "./context"

export function useDetailState(item: Item, versions: Item[], parts?: Part[]): DetailCtx {
  // the toolbar's state, one model with every preview's (src/tools): its mode is the tool, its toggle the outlines
  const tools = useToolState(null)
  const tool = tools.state.mode as ToolId | null
  const setTool = tools.setMode as (t: ToolId | null) => void
  const outlines = !!tools.state.toggles.outlines
  const { setToggle } = tools
  const setOutlines = useCallback((on: boolean) => setToggle("outlines", on), [setToggle])
  const [dock, setDock] = useState<HTMLElement | null>(null)
  const compose = useRef<((text: string) => void) | null>(null)
  const [draft, setDraft] = useState<Pin | undefined>()
  const [focus, setFocus] = useState<string | null>(null)
  const clock = useRef<Clock | null>(null)
  clock.current ??= createClock()
  const setTime = clock.current.set
  const seekRef = useRef<((t: number) => void) | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [hovered, setHovered] = useState<string | null>(null)
  const [edits, setEdits] = useState<Record<string, PartEdit>>({})
  const [values, setValues] = useState<Values>({})
  const [rail, setRail] = useState<RailTab>("review")
  const setEdit = useCallback((id: string, fn: (e: PartEdit) => PartEdit) => setEdits((all) => ({ ...all, [id]: fn(all[id] ?? NO_EDIT) })), [])
  const setValue = useCallback((id: string, v: number | boolean) => setValues((all) => ({ ...all, [id]: v })), [])
  const resetAdjust = useCallback(() => {
    setEdits({})
    setValues({})
  }, [])
  return { item, versions, parts, tool, setTool, draft, setDraft, focus, setFocus, clock: clock.current, setTime, seekRef, selected, setSelected, hovered, setHovered, outlines, setOutlines, edits, setEdit, setEdits, values, setValue, resetAdjust, rail, setRail, tools, dock, setDock, pluginTools: [], compose }
}
