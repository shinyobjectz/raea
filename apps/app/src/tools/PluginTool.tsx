// Plugins' tools in a preview's toolbar (plugins/manifest.ts, a "tool" contribution). A panel tool opens its .tsx
// beside the picture, as before. A stage tool is one of the picture's own: while it is on, its .tsx runs in a small
// panel just over the toolbar, the pointer's presses, moves and let-gos on the picture go to it with the part under
// them (protocol.ts StageEvent), and it can draw marks over the picture, set the pointer, write into the preview's
// composer and hand back to Select (protocol.ts: marks, cursor, compose, size, done). That is how a plugin makes a
// new composer tool: a measure, a colour pick, a region to ask about, anything that turns a place on the picture into
// words for the agent.
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react"
import type { PageMessage, StageEvent, StageMark } from "@/artifacts/protocol"
import type { Item } from "@/model/types"
import { contributions, type Contributed, useInstalled } from "@/plugins/installed"
import { PluginFrame } from "@/plugins/PluginFrame"
import { BUILT_IN, pluginTool, type ToolSpec } from "./model"

/** The plugins' tools for what a preview shows (an item's type, or composition, component, model). */
export function usePluginTools(shows: string): { specs: ToolSpec[]; byId: Map<string, Contributed> } {
  const installed = useInstalled()
  return useMemo(() => {
    const list = contributions(installed.plugins, "tool", shows)
    const taken = new Set(BUILT_IN.flatMap((t) => (t.key ? [t.key] : [])))
    const specs = list.map((c) => pluginTool({ plugin: c.plugin, pluginTitle: c.pluginTitle, id: c.id, title: c.title, hint: c.hint, icon: c.icon, key: c.key, runs: c.runs }, taken))
    return { specs, byId: new Map(specs.map((s, i) => [s.id, list[i]])) }
  }, [installed.plugins, shows])
}

export interface PluginRun {
  /** the stage tool's panel, for the toolbar to show over itself */
  panel: ReactNode
  /** a press, move or let-go on the picture, to the tool */
  send: (e: StageEvent) => void
  marks: StageMark[]
  /** the pointer the tool asked for over the picture */
  cursor: string | null
}

/** The stage tool that is on (null: none), running. `compose`: where its words go (the preview's composer), when the
 *  preview has one; `done`: Select on again. */
export function usePluginRun(on: Contributed | null, o: { project: { id: string; name: string }; item?: Item; compose?: (text: string) => void; done: () => void }): PluginRun {
  const inbox = useRef<((m: PageMessage) => void) | null>(null)
  const [marks, setMarks] = useState<StageMark[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [height, setHeight] = useState(120)
  const key = on ? `${on.plugin}#${on.id}` : ""
  useEffect(() => {
    setMarks([])
    setCursor(null)
    setHeight(120)
  }, [key])
  const latest = useRef(o)
  latest.current = o
  const send = useCallback((e: StageEvent) => inbox.current?.({ type: "raea:event", event: e }), [])
  const stage = useMemo(
    () => ({
      marks: setMarks,
      cursor: setCursor,
      size: setHeight,
      done: () => latest.current.done(),
      ...(o.compose && { compose: (t: string) => latest.current.compose?.(t) }),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- whether there is a composer, not which function
    [!!o.compose],
  )
  const panel = on ? (
    <div
      className={height ? "pointer-events-auto w-[320px] overflow-hidden rounded-xl border border-line bg-overlay shadow-lg" : "pointer-events-none h-0 w-0 overflow-hidden"}
      style={height ? { height } : undefined}
      data-testid="tool-panel"
      data-tool={key}
    >
      <PluginFrame key={key} c={on} project={o.project} item={o.item} stage={stage} inbox={inbox} className="h-full" />
    </div>
  ) : null
  return { panel, send, marks, cursor }
}

