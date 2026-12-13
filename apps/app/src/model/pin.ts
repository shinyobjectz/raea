import { timecode } from "@/lib/format"
import { bandLabel } from "./sound"
import type { Item, NoteMark, Pin } from "./types"

const ISSUE = { mesh: "Mesh", shader: "Shader", clipping: "Clipping", artifact: "Artifact" } as const

/** A pin in a scene's space as its agent reads it: the point, the part's code, what it marks, the frame's moment,
 *  and a path's points. One line each; none for a pin that isn't in a scene. */
export function spaceLines(pin: Pin | undefined): string[] {
  if (pin?.kind !== "place" || !pin.space) return []
  const s = pin.space
  const v = (p: [number, number, number]) => `[${p.map((n) => Math.round(n * 1000) / 1000).join(", ")}]`
  return [
    `In the scene's space at ${v(s.point)} (metres)${s.radius ? `, a region ${s.radius} m around it` : ""}${pin.part ? `, on ${pin.part}` : ""}${s.key ? ` (written at ${s.key.split(/[#|]/)[0]})` : ""}.`,
    ...(s.issue ? [`It marks a problem with ${s.issue === "mesh" ? "the mesh itself (its shape, a hole, faces the wrong way)" : s.issue === "shader" ? "how it is shaded (its material, light or texture)" : s.issue === "clipping" ? "clipping (things passing through each other, floating or sunk)" : "an artifact in the picture (flicker, noise, banding)"}.`] : []),
    ...(s.path ? [`A path drawn through the scene, in order: ${s.path.map(v).join(" → ")}.`] : []),
    ...(s.view ? [`Seen from an orbit about ${v(s.view.target)}: yaw ${s.view.yaw.toFixed(2)}, pitch ${s.view.pitch.toFixed(2)}, ${s.view.distance.toFixed(2)} m out.`] : []),
  ]
}

/** What the person changed by hand in a scene since the last round, as its agent reads it; "" with none. */
export function byHandLines(item: Pick<Item, "type"> & { byHand?: { line: string }[] }): string {
  if (item.type !== "scene" || !item.byHand?.length) return ""
  return ["Already changed by hand in the scene's code since your last version (they are in the files: keep them, and build on them):", ...item.byHand.map((h) => `- ${h.line}`)].join("\n")
}

/** Where a note or comment is pinned, as a person reads it: a time, a place or part on the frame, a shot. */
export function pinLabel(pin: Pin, item: Pick<Item, "type">): string {
  if (pin.kind === "time") {
    const when = pin.to !== undefined ? `${timecode(pin.t, true)} to ${timecode(pin.to, true)}` : timecode(pin.t, true)
    const band = soundBand(pin)
    return band ? `${when} · ${bandLabel(band)}` : when
  }
  // in a scene's space (docs/scene-feed.feature SF3): what it marks, and the part it is on
  if (pin.space) {
    const on = [pin.space.issue ? ISSUE[pin.space.issue] : "", pin.space.path ? `a path of ${pin.space.path.length} points` : (pin.part ?? "a point"), pin.space.radius ? `${pin.space.radius >= 1 ? `${pin.space.radius.toFixed(1)} m` : `${Math.round(pin.space.radius * 100)} cm`} around` : ""].filter(Boolean).join(" · ")
    return pin.t === undefined ? on : `${timecode(pin.t, true)} · ${on}`
  }
  // on a document's words (detail/blocks/PinLayer.tsx), the words it is on, quoted
  const where = pin.part ? (pin.layer?.key.startsWith("text:") ? `“${pin.part}”` : pin.part) : `${Math.round(pin.x * 100)}%, ${Math.round(pin.y * 100)}%`
  if (pin.t === undefined) return where
  return item.type === "look" ? `Shot ${pin.t + 1} · ${where}` : `${timecode(pin.t, true)} · ${where}`
}

/** A note's marks as the agent reads them (raea docs/fingerprint.feature FP11b): an arrow is a direction (the thing it
 *  starts on, moved toward where it ends), a strike asks for what it crosses to go, and a mark, box or lasso says
 *  which thing the words are about. One line each; none without marks. */
export function marksLines(pin: Pin | undefined): string[] {
  // a box on the sound (FP11c): the span it covers and its pitch
  if (pin?.kind === "time") {
    const band = soundBand(pin)
    return band ? [`Marked on the sound (box, ${timecode(pin.t, true)} to ${timecode(pin.to ?? pin.t, true)}, ${bandLabel(band)}): the sound there`] : []
  }
  if (pin?.kind !== "place") return []
  // a pin in a scene says where in its space it is, before any marks
  if (!pin.marks?.length) return spaceLines(pin)
  const pt = ([x, y]: [number, number]) => `${Math.round(x * 100)}%, ${Math.round(y * 100)}%`
  const what = (m: NoteMark, i = 0) => (m.layers?.length ? m.layers.join(", ") : `the thing at ${pt(m.points[i])}`)
  const at = (m: NoteMark) => (m.t === undefined ? "" : ` (at ${timecode(m.t, true)})`)
  return [...spaceLines(pin), ...pin.marks.map(line)]
  function line(m: NoteMark): string {
    if (m.kind === "arrow") return `Arrow: move ${m.layers?.[0] ?? `the thing at ${pt(m.points[0])}`} toward ${pt(m.points[1])}${at(m)}`
    if (m.kind === "strike") return `Struck through: remove ${what(m)}${at(m)}`
    if (m.kind === "pen") return `Drawn over (a line from ${pt(m.points[0])} to ${pt(m.points[m.points.length - 1])}): ${what(m)}${at(m)}`
    const [x0, y0, x1, y1] = [Math.min(...m.points.map((p) => p[0])), Math.min(...m.points.map((p) => p[1])), Math.max(...m.points.map((p) => p[0])), Math.max(...m.points.map((p) => p[1]))]
    const region = m.kind === "mark" ? pt(m.points[0]) : `${pt([x0, y0])} to ${pt([x1, y1])}`
    return `Marked (${m.kind}, ${region}): ${what(m)}${at(m)}`
  }
}

/** The pitch band a time pin's box on the sound covers (FP11c), 0-1 of the mel scale, low then high */
export function soundBand(pin: Pin): [number, number] | undefined {
  const m = pin.marks?.find((x) => x.on === "sound" && x.kind === "box" && x.points.length === 2)
  return m && [Math.min(m.points[0][1], m.points[1][1]), Math.max(m.points[0][1], m.points[1][1])]
}
