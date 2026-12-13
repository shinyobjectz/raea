// An "svg" avatar drawn (docs/avatars.md): a drawing of your own, in a 100 x 100 box, chin near y 88. Each element it
// names with data-part="..." is wrapped in a group the rig moves (eyes blink about the def's eye centres, ears twitch
// about its ear points, everything turns by depth), its ids are made its own so two faces on a page don't share a
// gradient, and {base}, {light} and the other tone colours become the tone's.
import { createElement, useId, type ReactNode } from "react"
import { Beside, FaceSvg, Shadow, useRig, type Rig } from "../rig"
import type { FaceProps } from "../sdk"
import { paints, type Paints } from "../tones"
import type { Drawing, El } from "./parse"

export interface SvgAvatar {
  drawing: Drawing
  rig: Rig
}

/** an attribute's name as React writes it: stroke-width is strokeWidth; data-* and the rest stay */
const prop = (k: string) => (k === "xlink:href" ? "href" : k.startsWith("data-") ? k : k.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase()))
/** a part's name as the rig writes it: ear-0 is ear0 */
const rigKey = (part: string) => part.replace("-", "")

function draw(els: El[], ids: string, paint: Paints | null, at: (k: string) => (e: Element | null) => void, path: string): ReactNode[] {
  return els.map((el, i) => {
    const key = `${path}${i}`
    const props: Record<string, unknown> = { key }
    for (const [k, raw] of Object.entries(el.attrs)) {
      if (k === "data-part") continue
      let v = raw.replace(/url\(\s*['"]?#([^'")]+)['"]?\s*\)/g, (_, id: string) => `url(#${ids}${id})`)
      if (k === "id") v = `${ids}${v}`
      if ((k === "href" || k === "xlink:href") && v.startsWith("#")) v = `#${ids}${v.slice(1)}`
      if (paint) v = v.replace(/\{(\w+)\}/g, (m, t: string) => paint[t as keyof Paints] ?? m)
      props[prop(k)] = v
    }
    const element = createElement(el.tag, props, ...draw(el.kids, ids, paint, at, `${key}.`))
    const part = el.attrs["data-part"]
    return part ? (
      <g key={key} ref={at(rigKey(part))} data-part={part}>
        {element}
      </g>
    ) : (
      element
    )
  })
}

export function SvgFace(p: FaceProps<SvgAvatar>) {
  const ids = `s${useId().replace(/[^a-zA-Z0-9]/g, "")}`
  const at = useRig(p.def.rig, p)
  const paint = p.tone ? paints(p.tone) : null
  return (
    <FaceSvg size={p.size} state={p.state}>
      <Shadow part={at} id={ids} size={p.size} />
      <g ref={at("body")}>
        {draw(p.def.drawing.kids, ids, paint, at, "")}
        <Beside part={at} size={p.size} dots={paint?.light} />
      </g>
    </FaceSvg>
  )
}
