// What raea ships of its avatar SDK (docs/avatars.md): the three types, and its objects, written as any collection is.
import { z } from "zod"
import { HeadFace } from "./head/Face"
import { shapeDef, type Shape } from "./head/shape"
import { MaterialSwatch, ObjectFace, type ObjectDef } from "./objects/Face"
import { MATERIALS, OBJECT_SHAPES, SHAPE_INFO } from "./objects/table"
import { addBuiltIn, defineAvatarType, RAEA_OBJECTS, type Collection } from "./sdk"
import { SvgFace, type SvgAvatar } from "./svg/Face"
import { parseDrawing } from "./svg/parse"

export const objectDef = z.object({
  /** one of raea's rendered shapes */
  shape: z.enum(OBJECT_SHAPES),
})

/** raea's own: a shape rendered in a material (its tones are the materials), with eyes drawn over it. */
export const OBJECT = defineAvatarType<ObjectDef>({
  id: "object",
  name: "Object",
  line: "One of raea's rendered shapes in a material: the material is its tone, and its eyes say what it's doing.",
  def: objectDef,
  prepare: (d) => objectDef.parse(d),
  Face: ObjectFace,
  Swatch: MaterialSwatch,
  labels: { avatar: "Shape", tone: "Material" },
})

/** A head drawn from path data: shaded from its tone, turning by depth, every part moved by the rig. */
export const HEAD = defineAvatarType<Shape>({
  id: "head",
  name: "Head",
  line: "A head drawn from path data: raea shades it from its tone and moves its ears, eyes and nose by depth.",
  def: shapeDef,
  prepare: (d) => shapeDef.parse(d),
  Face: HeadFace,
})

const at = z.tuple([z.number().min(-50).max(150), z.number().min(-50).max(150)])

export const svgDef = z.object({
  /** the drawing: one <svg viewBox="0 0 100 100"> */
  svg: z.string().min(1).max(64_000),
  /** where its eyes are, which data-part="eye-0", "eye-1" blink about (raea's are at 37,57 and 63,57) */
  eyes: z.array(at).min(1).max(4).optional(),
  /** where its ears turn, for data-part="ear-0", "ear-1" */
  ears: z.array(at).max(4).optional(),
  /** where its flaps hang from, for data-part="flap-0", "flap-1" */
  flaps: z.array(at).max(2).optional(),
})

/** A drawing of your own: its named parts moved by the same rig, its tone colours filled in. */
export const SVG = defineAvatarType<SvgAvatar>({
  id: "svg",
  name: "Drawing",
  line: "An SVG of your own in a 100 x 100 box: name its parts (data-part) and they move as raea's heads do.",
  def: svgDef,
  prepare: (raw) => {
    const d = svgDef.parse(raw)
    const drawing = parseDrawing(d.svg)
    const pupils = [...drawing.parts].some((p) => p.startsWith("pupil-"))
    return {
      drawing,
      rig: {
        eyes: { at: (d.eyes ?? [[37, 57], [63, 57]]) as [number, number][], ...(pupils && { sclera: 1 }) },
        ears: d.ears?.map((p) => ({ at: p as [number, number] })),
        flaps: d.flaps?.map((p) => ({ at: p as [number, number] })),
      },
    }
  },
  Face: SvgFace,
})

/** raea's objects, as a collection file would hold them (format.test.ts reads them as one). */
export const OBJECTS_FILE = {
  format: 1,
  id: RAEA_OBJECTS,
  name: "Objects",
  type: "object",
  author: "raea",
  line: "raea's own: five shapes in sixteen materials, rendered by raea. The chrome orb is raea's.",
  tones: MATERIALS.map(({ id, name, l, c, h }) => ({ id, name, l, c, h })),
  avatars: OBJECT_SHAPES.map((shape) => ({ id: shape, name: SHAPE_INFO[shape].name, shape })),
} as const

export const OBJECTS: Collection = {
  id: RAEA_OBJECTS,
  name: OBJECTS_FILE.name,
  type: "object",
  author: "raea",
  line: OBJECTS_FILE.line,
  tones: MATERIALS,
  avatars: OBJECT_SHAPES.map((shape) => ({ id: shape, name: SHAPE_INFO[shape].name, def: objectDef.parse({ shape }) })),
  source: { kind: "raea" },
}

addBuiltIn(OBJECTS)
