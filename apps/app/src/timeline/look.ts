// How a film's clip looks while it plays (raea docs/timeline.feature TL3h, TL5a): its scale, place, turn and
// opacity (keyed or still), mirrored or not, and its crop, put on the player's picture at once, so an edit made
// here is seen before the agent makes it in the film. A composition's sequences draw theirs in the engine.
import { type RefObject, useEffect } from "react"
import { adjustLook, adjustOf, animStyle, type Clip, type ComboKind, cutoutLook, cutoutOf, type EdgeStyle, effectFilter, effectParts, end, type FilterStep, partsFilter, type Frames, propsAt, showing, type Timeline, valueAt } from "./sdk"
import { steadyPath, steadyStyle, useSteadies } from "./steady"
import { fetchAhead, matteFile, mattePath, useMattes, withMatte } from "./mattes"
import { fileUrl } from "./sounds"

/** A clip's mask, blend and chroma key on the player (TL7f), drawn as a composition's <Nudge> draws them: CSS for its
 *  picture, React's names, and its key's SVG filter put in the page once (keyFilter). */
export function cutoutStyle(clip: Clip | undefined, size: { w: number; h: number }): Record<string, string> {
  const look = cutoutLook(clip?.props, size.w, size.h)
  if (look.key) keyFilter(look.key)
  return look.style
}

const SVG = "http://www.w3.org/2000/svg"
const step = (s: FilterStep): Element => {
  const el = document.createElementNS(SVG, s.tag)
  for (const [k, v] of Object.entries(s.attrs)) el.setAttribute(k, v)
  el.append(...(s.children ?? []).map(step))
  return el
}

/** An SVG filter of these steps in one hidden SVG of the page's, added once by its id (which says all it does). */
function pageFilter(id: string, steps: FilterStep[]) {
  if (typeof document === "undefined" || document.getElementById(id)) return
  let defs: Element | null = document.getElementById("raea-key-filters")
  if (!defs) {
    const svg = document.createElementNS(SVG, "svg")
    svg.setAttribute("width", "0")
    svg.setAttribute("height", "0")
    svg.setAttribute("aria-hidden", "true")
    svg.style.position = "absolute"
    const made = document.createElementNS(SVG, "defs")
    made.id = "raea-key-filters"
    svg.appendChild(made)
    document.body.appendChild(svg)
    defs = made
  }
  const filter = document.createElementNS(SVG, "filter")
  filter.id = id
  for (const [k, v] of Object.entries({ "color-interpolation-filters": "sRGB", x: "0", y: "0", width: "1", height: "1" })) filter.setAttribute(k, v)
  filter.append(...steps.map(step))
  defs.appendChild(filter)
}

/** A chroma key's filter, in the page once. */
export function keyFilter(key: { id: string; matrix: string }) {
  pageFilter(key.id, [
    { tag: "feColorMatrix", attrs: { type: "matrix", in: "SourceGraphic", result: "keyed", values: key.matrix } },
    { tag: "feComposite", attrs: { in: "keyed", in2: "SourceGraphic", operator: "in" } },
  ])
}

/** A clip's own Adjust on the player (TL7g), drawn as <Nudge adjust> draws it: its filter, put in the page once, as
 *  CSS, and its vignette's background for a layer over the picture. Grain holds still here (its seed 0); a render's
 *  moves with the frame. */
export function adjustStyle(clip: Clip | undefined): { filter?: string; vignette?: string } {
  const look = adjustLook(clip?.props)
  if (look.filter) pageFilter(look.filter.id, look.filter.steps)
  return { ...(look.filter && { filter: `url(#${look.filter.id})` }), ...(look.vignette && { vignette: look.vignette }) }
}

/** An adjustment said short, for the picture's data-look: each kind not 0, in hundredths. */
export function adjustWords(clip: Clip | undefined): string[] {
  const a = Object.entries(adjustOf(clip?.props))
  return a.length ? [`adjust ${a.map(([k, v]) => `${k} ${Math.round(v * 100)}`).join(", ")}`] : []
}

// the vignette layer laid over each player's picture, while it has one
const vignettes = new WeakMap<HTMLVideoElement, HTMLDivElement>()

/** A vignette over the player's picture (TL7g): a layer after the video, its box and its placement, the darkening
 *  drawn over the picture inside that box (a video's picture is contained in it). Taken away with no vignette. */
function placeVignette(v: HTMLVideoElement, background: string | undefined) {
  let layer = vignettes.get(v)
  if (!background) {
    layer?.remove()
    vignettes.delete(v)
    return
  }
  if (!layer) {
    layer = document.createElement("div")
    layer.dataset.vignette = ""
    layer.style.position = "absolute"
    layer.style.pointerEvents = "none"
    v.after(layer)
    vignettes.set(v, layer)
  }
  const bw = v.offsetWidth, bh = v.offsetHeight
  const k = Math.min(bw / (v.videoWidth || bw || 1), bh / (v.videoHeight || bh || 1))
  const pw = (v.videoWidth || bw) * k, ph = (v.videoHeight || bh) * k
  Object.assign(layer.style, {
    left: `${v.offsetLeft}px`,
    top: `${v.offsetTop}px`,
    width: `${bw}px`,
    height: `${bh}px`,
    backgroundImage: background,
    backgroundSize: `${pw}px ${ph}px`,
    backgroundPosition: `${(bw - pw) / 2}px ${(bh - ph) / 2}px`,
    backgroundRepeat: "no-repeat",
    transform: v.style.transform,
    opacity: v.style.opacity,
    clipPath: v.style.clipPath,
  })
  layer.dataset.vignette = background
  // and the picture's mask, so the darkening is seen where the picture is
  for (const p of CUTOUT_CSS) if (p !== "mixBlendMode") layer.style.setProperty(kebab(p), v.style.getPropertyValue(kebab(p)))
}

/** A cutout said short, for the picture's data-look: its mask's kind, its blend, its key's colour. */
export function cutoutWords(clip: Clip | undefined): string[] {
  const c = cutoutOf(clip?.props)
  return [c.mask && `mask ${c.mask.kind}${c.mask.invert ? " inverted" : ""}`, c.blend && `blend ${c.blend}`, c.chroma && `key ${c.chroma.color}`].filter((x): x is string => !!x)
}

// the CSS a cutout sets, as the picture's style names them (React's WebkitMaskImage is -webkit-mask-image); the
// prefixed first, since Chrome takes -webkit-mask-composite as mask-composite and the standard one is to win
const CUTOUT_CSS = ["WebkitMaskImage", "maskImage", "WebkitMaskSize", "maskSize", "WebkitMaskRepeat", "maskRepeat", "WebkitMaskComposite", "maskComposite", "mixBlendMode"]
const kebab = (k: string) => k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)

export interface Look {
  scale: number
  x: number
  y: number
  rotate: number
  opacity: number
  mirror: boolean
  /** how much is cut off the left, top, right and bottom, each a share of that side (0 to 0.9) */
  crop: [number, number, number, number]
}

export const PLAIN: Look = { scale: 1, x: 0, y: 0, rotate: 0, opacity: 1, mirror: false, crop: [0, 0, 0, 0] }
export const CROP = ["cropLeft", "cropTop", "cropRight", "cropBottom"] as const

/** The clip's look `into` frames from its start. */
export function lookOf(clip: Clip, into: Frames): Look {
  const num = (prop: string, still: number): number => {
    const keys = clip.keys?.[prop]
    const v = keys?.length ? valueAt(keys, into) : clip.props?.[prop]
    return typeof v === "number" && Number.isFinite(v) ? v : still
  }
  const side = (prop: string) => Math.min(0.9, Math.max(0, num(prop, 0)))
  return { scale: num("scale", 1), x: num("x", 0), y: num("y", 0), rotate: num("rotate", 0), opacity: Math.min(1, Math.max(0, num("opacity", 1))), mirror: clip.props?.mirror === true, crop: [side(CROP[0]), side(CROP[1]), side(CROP[2]), side(CROP[3])] }
}

/** The look as the picture's style; `size` is the film's own, the x and y being its pixels. Empty strings for a plain one. */
export function styleOf(l: Look, size: { w: number; h: number }): { transform: string; opacity: string; clipPath: string } {
  const pct = (v: number, of: number) => `${Math.round((v / Math.max(1, of)) * 10000) / 100}%`
  const parts = [
    (l.x || l.y) && `translate(${pct(l.x, size.w)}, ${pct(l.y, size.h)})`,
    l.rotate && `rotate(${l.rotate}deg)`,
    (l.scale !== 1 || l.mirror) && `scale(${l.mirror ? -l.scale : l.scale}, ${l.scale})`,
  ].filter(Boolean)
  const [left, top, right, bottom] = l.crop.map((v) => `${Math.round(v * 10000) / 100}%`)
  return { transform: parts.join(" "), opacity: l.opacity === 1 ? "" : String(l.opacity), clipPath: l.crop.some((v) => v > 0) ? `inset(${top} ${right} ${bottom} ${left})` : "" }
}

/** A look's style with a clip's In or Out over it (TL7d): the animation's move outside the placement, as a
 *  composition's <Transition> wraps its <Nudge>, the fades multiplied, and its cover in place of a crop while it plays. */
export function withAnim(s: { transform: string; opacity: string; clipPath: string }, a: EdgeStyle): { transform: string; opacity: string; clipPath: string } {
  const opacity = (s.opacity ? Number(s.opacity) : 1) * (a.opacity ?? 1)
  return { transform: [a.transform, s.transform].filter(Boolean).join(" "), opacity: opacity === 1 ? "" : String(opacity), clipPath: a.clipPath ?? s.clipPath }
}

/** A style with the picture's steadying move (TL7k) applied before everything else on it: last in its transform. */
export function withSteady<S extends { transform: string }>(s: S, held: string): S {
  return held ? { ...s, transform: [s.transform, held].filter(Boolean).join(" ") } : s
}

/** The effects on at `frame` (every effect clip over it that isn't turned off), as one CSS filter; "" with none. */
export function filtersAt(t: Timeline, frame: Frames): string {
  return t.tracks
    .filter((k) => !k.hidden)
    .flatMap((k) => k.clips.filter((c) => c.kind === "effect" && !c.off && c.start <= frame && frame < end(c)))
    .map((c) => {
      const amount = typeof c.props?.amount === "number" ? c.props.amount : 1
      // a plugin's effect is drawn by its parts; raea's own by its kind
      const parts = effectParts(c.props?.parts)
      return parts ? partsFilter(parts, amount) : (effectFilter(String(c.props?.effect ?? ""), amount) ?? "")
    })
    .filter(Boolean)
    .join(" ")
}

/** The player's picture wears the look of the clip under `frame`; nothing is left on it after. */
export function useClipLook(video: RefObject<HTMLVideoElement | null> | undefined, t: Timeline | undefined, frame: Frames, combos?: ComboKind[], project?: string) {
  const here = t ? showing(t, Math.round(frame)) : undefined
  const look = here ? lookOf(here.clip, Math.round(frame) - here.clip.start) : PLAIN
  // held steady (TL7k): its move here, under its placement
  const steadies = useSteadies(project, t)
  const held = here && t ? steadyStyle(here.clip, Math.round(frame) - here.clip.start, t.fps, steadies.get(steadyPath(here.clip) ?? "")) : ""
  // cut out (TL7l): its matte here, the next few fetched ahead
  const mattes = useMattes(project, t)
  const cutFrom = here && t ? mattes.get(mattePath(here.clip) ?? "") : undefined
  const matte = here && t && cutFrom && project ? fileUrl(project, matteFile(here.clip, Math.round(frame) - here.clip.start, t.fps, cutFrom)) : undefined
  if (here && t && cutFrom && project) fetchAhead(project, here.clip, Math.round(frame) - here.clip.start, t.fps, cutFrom)
  const key = JSON.stringify([look, held])
  // coming in or going out by its own animation (TL7d) and moving by its Combo (TL7e), outside its placement as
  // <Transition> is around <Nudge>
  const anim = JSON.stringify(here ? animStyle(here.clip, Math.round(frame) - here.clip.start, combos) : {})
  // and the effects over it there (TL7b)
  const filter = t ? filtersAt(t, Math.round(frame)) : ""
  // its mask, blend and key (TL7f) and its Adjust (TL7g), by the props that make them as they stand here: their
  // numbers may be keyed (TL5a)
  const cut = JSON.stringify(here ? Object.fromEntries(Object.entries(propsAt(here.clip, Math.round(frame) - here.clip.start)).filter(([k]) => /^(mask|blend|key|adjust)/.test(k))) : {})
  useEffect(() => {
    const v = video?.current
    if (!v) return
    const size = { w: v.videoWidth || 1920, h: v.videoHeight || 1080 }
    const [look, held] = JSON.parse(key) as [Look, string]
    const s = withSteady(withAnim(styleOf(look, size), JSON.parse(anim) as EdgeStyle), held)
    const clip = { id: "", kind: "video", start: 0, length: 1, props: JSON.parse(cut) } as Clip
    const c = withMatte(cutoutStyle(clip, size), matte)
    const ad = adjustStyle(clip)
    v.style.transform = s.transform
    v.style.opacity = s.opacity
    v.style.clipPath = s.clipPath
    // the key's filter, then the adjustment's, before the effects', as <Nudge> sits inside the effects over it
    v.style.filter = [c.filter, ad.filter, filter].filter(Boolean).join(" ")
    for (const k of CUTOUT_CSS) v.style.setProperty(kebab(k), c[k] ?? "")
    v.dataset.look = [s.transform, s.opacity && `opacity ${s.opacity}`, s.clipPath, filter, ...cutoutWords(clip), ...adjustWords(clip), matte && `cut out by ${new URL(matte, "http://page").searchParams.get("path")}`].filter(Boolean).join("; ")
    // its vignette, a layer over the picture, kept on it as the player's box changes size
    placeVignette(v, ad.vignette)
    if (!ad.vignette || typeof ResizeObserver === "undefined") return
    const seen = new ResizeObserver(() => placeVignette(v, ad.vignette))
    seen.observe(v)
    return () => seen.disconnect()
  }, [video, key, anim, filter, cut, matte])
  useEffect(
    () => () => {
      const v = video?.current
      if (!v) return
      v.style.transform = v.style.opacity = v.style.clipPath = v.style.filter = ""
      for (const k of CUTOUT_CSS) v.style.removeProperty(kebab(k))
      delete v.dataset.look
      placeVignette(v, undefined)
    },
    [video],
  )
}
