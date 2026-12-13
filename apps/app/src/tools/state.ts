// The tools' state as a hook: which mode is on and each toggle, changed only through the model's press and escape
// (model.ts), so every preview's toolbar behaves the same. The feed's detail views hold it in their shared state
// (detail/state.ts: its tool and outlines are this), a preview stage holds its own.
import { useCallback, useMemo, useState } from "react"
import { escape as back, type Offered, press as pressed, type ToolState } from "./model"

export interface Tools {
  state: ToolState
  /** the mode at rest: what pressing the one that's on, or Escape, goes back to */
  rest: string | null
  setMode: (id: string | null) => void
  setToggle: (id: string, on: boolean) => void
  press: (t: Offered) => void
  /** Escape: true when it changed something (the page's own Escape doesn't run then) */
  escape: () => boolean
}

export function useToolState(rest: string | null): Tools {
  const [state, setState] = useState<ToolState>({ mode: rest, toggles: {} })
  const setMode = useCallback((id: string | null) => setState((s) => (s.mode === id ? s : { ...s, mode: id })), [])
  const setToggle = useCallback((id: string, on: boolean) => setState((s) => (!!s.toggles[id] === on ? s : { ...s, toggles: { ...s.toggles, [id]: on } })), [])
  const press = useCallback((t: Offered) => setState((s) => pressed(s, t, rest)), [rest])
  const escape = useCallback(() => {
    const next = back(state, rest)
    if (next === state) return false
    setState(next)
    return true
  }, [state, rest])
  return useMemo(() => ({ state, rest, setMode, setToggle, press, escape }), [state, rest, setMode, setToggle, press, escape])
}
