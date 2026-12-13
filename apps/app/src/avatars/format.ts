// A collection file (docs/avatars.md), format 1: who it is, its type, its tones and its avatars, each checked against
// its type's def. One format for all of them: raea's animals, a file in ~/.raea/avatars, one in a workspace's avatars/
// folder, one a plugin ships. A file with a mistake says where and what, in words; its good avatars are still drawn.
//
//   {
//     "$schema": "https://raea.io/schemas/avatars-1.json",
//     "format": 1,
//     "id": "you/robots",              owner/name, lowercase; raea/ is raea's own
//     "name": "Robots",
//     "type": "head",                  a type raea knows: head, svg (sdk.ts defineAvatarType adds more)
//     "author": "You",
//     "tones": "raea",                 raea's eight, "none" (the drawing's own colours), or a list of your own
//     "avatars": [{ "id": "bolt", "name": "Bolt", "head": "M50 28 C..." , "eyes": { ... } }]
//   }
import { z } from "zod"
import { avatarType, avatarTypes, type Avatar, type Collection, type Source } from "./sdk"
import { TONES, type Tone } from "./tones"

export const FORMAT = 1
const ID = /^[a-z0-9][a-z0-9-]{0,40}$/
const COLLECTION_ID = /^[a-z0-9][a-z0-9-]{0,40}\/[a-z0-9][a-z0-9-]{0,40}$/

export const toneDef = z.object({
  id: z.string().regex(ID, "is lowercase letters, digits and dashes"),
  name: z.string().trim().min(1).max(24),
  /** OKLCH lightness, 0-1 */
  l: z.number().min(0).max(1),
  /** OKLCH chroma, 0-0.4 */
  c: z.number().min(0).max(0.4),
  /** OKLCH hue, 0-360 */
  h: z.number().min(0).max(360),
})

export const collectionDef = z.object({
  $schema: z.string().optional(),
  format: z.literal(FORMAT),
  id: z.string().regex(COLLECTION_ID, 'is "owner/name": lowercase letters, digits and dashes either side of one /'),
  name: z.string().trim().min(1).max(40),
  type: z.string().regex(ID, "is a type's id"),
  author: z.string().trim().max(60).optional(),
  line: z.string().trim().max(160).optional(),
  tones: z.union([z.literal("raea"), z.literal("none"), z.array(toneDef).min(1).max(24)]).default("raea"),
  avatars: z.array(z.looseObject({ id: z.string().regex(ID, "is lowercase letters, digits and dashes"), name: z.string().trim().min(1).max(24) })).min(1).max(64),
})

const where = (path: PropertyKey[]) => path.reduce<string>((s, k) => (typeof k === "number" ? `${s}[${k}]` : s ? `${s}.${String(k)}` : String(k)), "")
const said = (e: z.ZodError, under = "") => e.issues.map((i) => `${[under, where(i.path)].filter(Boolean).join(".")}: ${i.message}`)

/** A collection file read: the collection (with every avatar that could be drawn), and what's wrong, in words. */
export function readCollection(raw: unknown, source: Source): { collection?: Collection; problems: string[] } {
  const file = collectionDef.safeParse(raw)
  if (!file.success) return { problems: said(file.error) }
  const f = file.data
  if (f.id.startsWith("raea/") && source.kind !== "raea") return { problems: [`id: ${f.id} is in raea/, which is raea's own; use your own name before the /`] }
  const type = avatarType(f.type)
  if (!type) return { problems: [`type: "${f.type}" isn't a type this raea draws (${avatarTypes().map((t) => t.id).join(", ")}); it may need a newer raea`] }
  const problems: string[] = []
  const entry = type.def.extend({ id: z.string(), name: z.string() })
  const avatars: Avatar[] = []
  const seen = new Set<string>()
  f.avatars.forEach((a, i) => {
    const at = `avatars[${i}] (${a.id})`
    if (seen.has(a.id)) return void problems.push(`${at}: id ${a.id} is used twice`)
    seen.add(a.id)
    const checked = entry.safeParse(a)
    if (!checked.success) return void problems.push(...said(checked.error, at))
    const { id, name, ...def } = checked.data as Record<string, unknown> & { id: string; name: string }
    try {
      avatars.push({ id, name, def: type.prepare ? type.prepare(def) : def })
    } catch (e) {
      problems.push(`${at}: ${(e as Error).message}`)
    }
  })
  if (!avatars.length) return { problems: [...problems, "none of its avatars can be drawn"] }
  const tones: Tone[] = f.tones === "raea" ? TONES : f.tones === "none" ? [] : f.tones
  return {
    collection: { id: f.id, name: f.name, type: f.type, ...(f.author && { author: f.author }), ...(f.line && { line: f.line }), tones, avatars, source },
    problems,
  }
}

/** The format as JSON Schema, every type's avatar a choice (docs/avatars.schema.json; an editor completes a file from it). */
export function jsonSchema(): Record<string, unknown> {
  const avatar = z.union(avatarTypes().map((t) => t.def.extend({ id: z.string().regex(ID), name: z.string().min(1).max(24) }).describe(`an avatar of type "${t.id}": ${t.line}`)) as unknown as [z.ZodObject, z.ZodObject])
  const file = collectionDef.extend({ avatars: z.array(avatar).min(1).max(64) })
  return { $id: "https://raea.io/schemas/avatars-1.json", title: "raea avatar collection, format 1", ...z.toJSONSchema(file, { io: "input" }) }
}
