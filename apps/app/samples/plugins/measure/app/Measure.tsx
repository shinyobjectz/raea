// A stage tool (src/tools/PluginTool.tsx): two clicks on the picture, a line between them with its length, and Send
// puts the measure into the note you're writing. On a 3D part the length is in metres (where the pointer's ray met
// each part); on a frame, in its pixels.
import { useCallback, useEffect, useState } from "react"
import { app, type StageEvent, useStageEvents } from "@raea/app"

interface At {
  x: number
  y: number
  point?: [number, number, number]
  name?: string
  size?: [number, number]
}

function length(a: At, b: At): string {
  if (a.point && b.point) return `${Math.hypot(b.point[0] - a.point[0], b.point[1] - a.point[1], b.point[2] - a.point[2]).toFixed(2)} m`
  const [w, h] = a.size ?? [0, 0]
  if (w && h) return `${Math.round(Math.hypot((b.x - a.x) * w, (b.y - a.y) * h))} px`
  return `${Math.round(Math.hypot(b.x - a.x, b.y - a.y) * 100)}% of the frame`
}

export default function Measure() {
  const [at, setAt] = useState<At[]>([])
  useEffect(() => {
    void app.cursor("crosshair")
    void app.size(92)
  }, [])
  useStageEvents(
    useCallback((e: StageEvent) => {
      if (e.kind !== "down") return
      const p: At = { x: e.x, y: e.y, point: e.part?.point, name: e.part?.name, size: e.size }
      setAt((was) => (was.length >= 2 ? [p] : [...was, p]))
    }, []),
  )
  const said = at.length === 2 ? length(at[0], at[1]) : null
  useEffect(() => {
    const xy = at.map((p) => [p.x, p.y] as [number, number])
    void app.marks(at.length ? [{ kind: "dot", points: xy }, ...(said ? [{ kind: "line" as const, points: xy, text: said }] : [])] : [])
  }, [at, said])
  const send = () => {
    if (!said) return
    const names = at.every((p) => p.name) ? ` from ${at[0].name} to ${at[1].name}` : ""
    void app.compose(`Measured ${said}${names}.`)
  }
  return (
    <div style={{ font: "12px/1.5 system-ui, sans-serif", color: "#d4d4d4", padding: "10px 12px", display: "flex", flexDirection: "column", gap: 8 }}>
      <div data-testid="measure-says">{said ?? (at.length ? "Now the second point" : "Click two points on the picture")}</div>
      <div style={{ display: "flex", gap: 6 }}>
        <button type="button" onClick={send} disabled={!said} data-testid="measure-send" style={{ font: "inherit", padding: "2px 10px", borderRadius: 6, border: "1px solid #444", background: said ? "#2a2a2a" : "transparent", color: said ? "#eee" : "#777" }}>
          Send to the note
        </button>
        <button type="button" onClick={() => setAt([])} style={{ font: "inherit", padding: "2px 10px", borderRadius: 6, border: "1px solid #333", background: "transparent", color: "#aaa" }}>
          Clear
        </button>
        <button type="button" onClick={() => void app.done()} style={{ font: "inherit", padding: "2px 10px", borderRadius: 6, border: "1px solid #333", background: "transparent", color: "#aaa", marginLeft: "auto" }}>
          Done
        </button>
      </div>
    </div>
  )
}
