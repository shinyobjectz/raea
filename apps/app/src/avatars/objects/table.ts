// raea's agent objects (docs/avatars.md; Shane 11-14: "material swatches with grokbot eyes and maybe a few different 3d
// shapes"): five shapes in sixteen materials, rendered by raea (render/objects.tsx, render/render.sh) and given eyes by
// the app (Face.tsx). An agent's look names a shape as its avatar and a material as its tone, so a look keeps working
// as {collection, avatar, tone}. Coordinates are in the face's 100 x 100 box, which the rendered picture fills: the
// render's camera is fixed, so where each shape sits in its picture is measured once, here.
import type { Tone } from "../tones"

export const OBJECT_SHAPES = ["orb", "block", "pill", "donut", "drop"] as const
export type ObjectShape = (typeof OBJECT_SHAPES)[number]
// the second eight (Shane 11-14: "more diverse material options"), in render/objects.tsx's order
export const OBJECT_MATERIALS = ["chrome", "glass", "brushed", "clay", "iridescent", "ceramic", "rubber", "gold", "obsidian", "jade", "copper", "candy", "velvet", "pearl", "marble", "wood"] as const
export type ObjectMaterial = (typeof OBJECT_MATERIALS)[number]

/** steps of the studio's light round each object in its strip (render/objects.tsx TURN) */
export const TURN = 12

export interface ShapeInfo {
  id: ObjectShape
  name: string
  /** its outline as the picture shows it: what's drawn, flat, at 24 px and under, and where a rim light goes */
  outline: string
  /** where its eyes sit on it, and how big (an oval w x h) */
  eyes: { at: [[number, number], [number, number]]; w: number; h: number }
  /** where it meets the ground (its shadow's centre) and its shadow's half width */
  ground: [number, number, number]
  /** where the key light's glint is on it (done's sparkle) */
  glint: [number, number]
}

/** the outline of two circles joined by their outer tangents (the drop: a round base, a round tip) */
function joined(x: number, y1: number, r1: number, y2: number, r2: number) {
  // the tangent's angle from the line of centres: the sides touch each circle at that angle either side
  const d = y1 - y2
  const a = Math.acos((r1 - r2) / d)
  const p = (cy: number, r: number, s: number) => [x + s * r * Math.sin(a), cy - r * Math.cos(a)].map((v) => +v.toFixed(2)).join(" ")
  return `M${p(y1, r1, -1)} A${r1} ${r1} 0 1 0 ${p(y1, r1, 1)} L${p(y2, r2, 1)} A${r2} ${r2} 0 0 0 ${p(y2, r2, -1)} Z`
}

export const SHAPE_INFO: Record<ObjectShape, ShapeInfo> = {
  orb: {
    id: "orb",
    name: "Orb",
    outline: "M50 15.6 a35.4 35.4 0 1 1 0 70.8 a35.4 35.4 0 1 1 0 -70.8 Z",
    eyes: { at: [[38.5, 47], [61.5, 47]], w: 13, h: 19 },
    ground: [50, 85.5, 24],
    glint: [36, 28],
  },
  block: {
    id: "block",
    name: "Block",
    outline: "M35 19.8 H65 A17.3 17.3 0 0 1 82.3 37.1 V67.6 A17.3 17.3 0 0 1 65 84.9 H35 A17.3 17.3 0 0 1 17.7 67.6 V37.1 A17.3 17.3 0 0 1 35 19.8 Z",
    eyes: { at: [[38.5, 49], [61.5, 49]], w: 13, h: 19 },
    ground: [50, 84, 29],
    glint: [29, 29],
  },
  pill: {
    id: "pill",
    name: "Pill",
    outline: "M50 12 A24.5 24.5 0 0 1 74.5 36.5 V65.1 A24.5 24.5 0 0 1 25.5 65.1 V36.5 A24.5 24.5 0 0 1 50 12 Z",
    eyes: { at: [[40, 39], [60, 39]], w: 12, h: 18 },
    ground: [50, 88.5, 17],
    glint: [39, 21],
  },
  donut: {
    id: "donut",
    name: "Donut",
    // the ring and its hole (drawn even-odd)
    outline: "M50 14 a38 37.8 0 1 1 0 75.6 a38 37.8 0 1 1 0 -75.6 Z M50 40.6 a10.9 10.7 0 1 0 0 21.4 a10.9 10.7 0 1 0 0 -21.4 Z",
    eyes: { at: [[39.5, 28], [60.5, 28]], w: 11.5, h: 16 },
    ground: [50, 88.5, 24],
    glint: [31, 25],
  },
  drop: {
    id: "drop",
    name: "Drop",
    outline: joined(50, 59.5, 33.2, 21.1, 13.3),
    eyes: { at: [[38.5, 58], [61.5, 58]], w: 13, h: 19 },
    ground: [50, 91.5, 21],
    glint: [41, 20],
  },
}

export interface MaterialInfo extends Tone {
  id: ObjectMaterial
  /** the colour of its solid pill eyes (Shane 11-14: "solid pills, no whites of the eyes", then of white ones: "white
   *  eyes look weird"): dark on every material but obsidian, too dark for them, whose eyes are a soft light grey. At 24
   *  px and under the eyes go on its flat colour (l, c, h: the colour it reads as), light on one darker than ICON_LIGHT
   *  and dark on the rest. */
  eyes: "light" | "dark"
}

/** the flat colours light pills go on at an icon's size (below this lightness) */
export const ICON_LIGHT = 0.35

export const MATERIAL_INFO: Record<ObjectMaterial, MaterialInfo> = {
  chrome: { id: "chrome", name: "Chrome", l: 0.765, c: 0.013, h: 260, eyes: "dark" },
  glass: { id: "glass", name: "Glass", l: 0.888, c: 0.039, h: 182, eyes: "dark" },
  brushed: { id: "brushed", name: "Brushed metal", l: 0.714, c: 0.012, h: 257, eyes: "dark" },
  clay: { id: "clay", name: "Clay", l: 0.643, c: 0.121, h: 45, eyes: "dark" },
  iridescent: { id: "iridescent", name: "Iridescent", l: 0.722, c: 0.099, h: 289, eyes: "dark" },
  ceramic: { id: "ceramic", name: "Ceramic", l: 0.932, c: 0.01, h: 82, eyes: "dark" },
  rubber: { id: "rubber", name: "Rubber", l: 0.593, c: 0.154, h: 18, eyes: "dark" },
  gold: { id: "gold", name: "Gold", l: 0.786, c: 0.117, h: 85, eyes: "dark" },
  obsidian: { id: "obsidian", name: "Obsidian", l: 0.3, c: 0.01, h: 285, eyes: "light" },
  jade: { id: "jade", name: "Jade", l: 0.62, c: 0.1, h: 165, eyes: "dark" },
  copper: { id: "copper", name: "Copper", l: 0.5, c: 0.08, h: 50, eyes: "dark" },
  candy: { id: "candy", name: "Candy", l: 0.58, c: 0.17, h: 272, eyes: "dark" },
  velvet: { id: "velvet", name: "Velvet", l: 0.55, c: 0.12, h: 335, eyes: "dark" },
  pearl: { id: "pearl", name: "Pearl", l: 0.93, c: 0.012, h: 100, eyes: "dark" },
  marble: { id: "marble", name: "Marble", l: 0.9, c: 0.004, h: 260, eyes: "dark" },
  wood: { id: "wood", name: "Wood", l: 0.74, c: 0.06, h: 70, eyes: "dark" },
}

export const MATERIALS: MaterialInfo[] = OBJECT_MATERIALS.map((m) => MATERIAL_INFO[m])

export const isShape = (s: string | undefined): s is ObjectShape => (OBJECT_SHAPES as readonly string[]).includes(s ?? "")
export const isMaterial = (m: string | undefined): m is ObjectMaterial => (OBJECT_MATERIALS as readonly string[]).includes(m ?? "")

/** A material's flat colour, as CSS. */
export const flat = (m: Tone, dl = 0) => `oklch(${Math.max(0, Math.min(1, m.l + dl)).toFixed(3)} ${m.c} ${m.h})`

/** Looks saved before the objects (raea's animals, 11-14 and earlier) as the objects they now are: each animal a shape
 *  and each tone the material nearest its colour, the same for everyone, so an agent keeps a look of its own. */
export const FROM_ANIMAL: Record<string, ObjectShape> = { cat: "orb", fox: "drop", bunny: "pill", bear: "block", owl: "donut", frog: "orb", dog: "block", mouse: "drop" }
export const FROM_TONE: Record<string, ObjectMaterial> = { snow: "chrome", periwinkle: "iridescent", tabby: "clay", mint: "ceramic", rose: "rubber", butter: "gold", sky: "glass", slate: "brushed" }
