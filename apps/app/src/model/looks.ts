// What an agent looks like (raea docs/agents.feature A8, Shane 11-14): a look from the avatar SDK (src/avatars,
// docs/avatars.md), a collection, one of its avatars and a tone; for raea's own objects, a shape and a material. A
// template keeps its look in its own file (agents/<id>.json, saved-agents.ts); the primary's look is the workspace's,
// in settings.looks.primary, so it stays when the AI under it changes; any other AI a chat runs on keeps its look in
// settings.looks by its id. With none set, the primary is raea's chrome orb and every other agent gets one of raea's
// other shapes from its id and a material from its hue, the same on every machine. A look saved before the objects
// (raea's animals) reads as the object it maps to (avatars/sdk.ts upgradeLook).
import { MATERIALS, OBJECT_SHAPES, RAEA_OBJECTS, upgradeLook, type Look } from "@/avatars"
import type { Agent } from "./types"

export type { Look }

/** The primary's key in settings.looks. */
export const PRIMARY_LOOK = "primary"

/** raea's own look: the chrome orb. */
export const RAEA_LOOK: Look = { collection: RAEA_OBJECTS, avatar: "orb", tone: "chrome" }

const ID = /^[a-z0-9][a-z0-9-]{0,40}$/
const COLLECTION = /^[a-z0-9][a-z0-9-]{0,40}\/[a-z0-9][a-z0-9-]{0,40}$/

/** A look as kept (a file, settings), checked for shape only: whether its collection is here is the drawing's business
 *  (sdk.ts resolve), so a look from a plugin not loaded yet is kept, not lost. Before the SDK (11-14) a look was
 *  {animal, tone}, raea's animals; those, and looks of raea/animals since, read as the objects they map to. */
export function cleanLook(l: { collection?: string; avatar?: string; animal?: string; tone?: string } | undefined): Look | undefined {
  const avatar = l?.avatar ?? l?.animal
  if (!l || typeof avatar !== "string" || !ID.test(avatar)) return undefined
  const collection = typeof l.collection === "string" && COLLECTION.test(l.collection) ? l.collection : undefined
  return upgradeLook({ ...(collection && { collection }), avatar, ...(typeof l.tone === "string" && ID.test(l.tone) && { tone: l.tone }) })
}

const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)

/** An agent's look when none was picked: one of raea's shapes but the orb (the primary's), from its id; its material
 *  from its hue. */
export function defaultLook(a: Pick<Agent, "id" | "hue">): Look {
  const others = OBJECT_SHAPES.filter((x) => x !== "orb")
  return { collection: RAEA_OBJECTS, avatar: others[hash(a.id) % others.length], tone: MATERIALS[((a.hue % MATERIALS.length) + MATERIALS.length) % MATERIALS.length].id }
}

/** What the agent looks like: its own look, else what settings keep for it (the primary's under PRIMARY_LOOK), else
 *  raea's chrome orb for the primary and a default for the rest. */
export function lookOf(a: Pick<Agent, "id" | "hue" | "look">, looks: Record<string, Look> | undefined, primary: boolean): Look {
  return cleanLook(a.look) ?? cleanLook(looks?.[primary ? PRIMARY_LOOK : a.id]) ?? (primary ? RAEA_LOOK : defaultLook(a))
}

// ---- faces (Shane 11-15: "lets remove the avatars actually and just use the provider icon or you can give it one of
// the emojis which composites the icon fo the provider with it"): an agent is drawn as its provider's icon, or as an
// emoji the person gave it with that icon on its corner (ui/AgentFace.tsx). The emoji is kept as a look of the
// collection raea/emoji, its avatar the emoji's code points (so it rides every place a look is kept: an agent's file,
// settings.looks); any other look, an object or an animal from before, reads as none: the provider's icon.

/** The looks that are an emoji. */
export const EMOJI_LOOKS = "raea/emoji"
/** No emoji: the provider's icon alone. */
export const NO_EMOJI: Look = { collection: EMOJI_LOOKS, avatar: "none" }

/** An emoji as a look: its code points in lowercase hex, joined by "-". */
export const emojiLook = (emoji: string): Look => ({ collection: EMOJI_LOOKS, avatar: [...emoji].map((c) => c.codePointAt(0)!.toString(16)).join("-") })

/** The emoji a look is, if it's one. */
export function emojiOfLook(look: Look | undefined): string | undefined {
  if (look?.collection !== EMOJI_LOOKS || look.avatar === "none") return undefined
  const cps = look.avatar.split("-").map((h) => Number.parseInt(h, 16))
  return cps.every((n) => Number.isInteger(n) && n > 0 && n <= 0x10ffff) ? String.fromCodePoint(...cps) : undefined
}

/** The provider whose icon an agent wears: what it runs on bare, or the registry agent it's launched from. */
export const providerOfAgent = (a: Pick<Agent, "provider" | "launch">): string | undefined => a.provider ?? a.launch?.registry
