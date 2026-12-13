// What a "head" avatar holds (docs/avatars.md): path data for its parts in a 100 x 100 box, chin near y 88, lit from
// the top left. Face.tsx shades it from the tone and the rig turns it by depth: ears and the highlight behind, the head,
// its fur, eyes and nose in front.
import { z } from "zod"

const PATH = /^[MmLlHhVvCcSsQqTtAaZz0-9eE.,\s+-]+$/
const path = z.string().max(4000).regex(PATH, "is SVG path data (M, L, C, Q, A, Z and numbers)")
const at = z.tuple([z.number().min(-50).max(150), z.number().min(-50).max(150)])

/** an ear (behind the head, twitching about `at`) or a flap (hanging in front, swinging about `at`) */
const ear = z.object({
  d: path,
  /** its lighter inside */
  inner: path.optional(),
  /** a dark tip */
  tip: path.optional(),
  at,
})

export const shapeDef = z.object({
  /** the head's outline */
  head: path,
  ears: z.array(ear).max(2).optional(),
  flaps: z.array(ear).max(2).optional(),
  /** the lighter fur on the face, clipped to the head */
  patch: path.optional(),
  /** where the eyes are and how big: pills w x h, or pupils in whites of radius sclera */
  eyes: z.object({ at: z.array(at).min(1).max(4), w: z.number().positive().max(30), h: z.number().positive().max(30), sclera: z.number().positive().max(20).optional() }),
  nose: z.object({ d: path, fill: z.enum(["deep", "pink", "beak"]) }).optional(),
  mouth: path.optional(),
  whiskers: path.optional(),
  /** shown when it's pleased (done) */
  tongue: path.optional(),
  /** where it blushes when pleased */
  cheeks: z.array(at).max(4).default([]),
  /** the highlight: x, y, rx, ry */
  spec: z.tuple([z.number(), z.number(), z.number().positive(), z.number().positive()]).default([34, 41, 11, 6]),
  /** its ears' insides pink rather than the lighter fur */
  pinkEars: z.boolean().optional(),
})

export type ShapeIn = z.input<typeof shapeDef>
export type Shape = z.output<typeof shapeDef>
