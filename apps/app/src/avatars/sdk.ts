// raea's avatar SDK (docs/avatars.md; raea docs/agents.feature A8; Shane 11-14: "an sdk for authoring your own avatar
// types and collections ... keep it open and extensible"). Two things make an agent's look:
//
//   a type        how a face is drawn and how it moves: code, added with defineAvatarType. raea ships three: "object"
//                 (raea's own, a shape rendered in a material with eyes drawn over it: objects/), "head" (a layered
//                 head drawn from path data, turning by depth: head/) and "svg" (a drawing of your own, its named parts
//                 moved by the same rig: svg/). Each says what one avatar of it holds, as a
//                 zod object, so every collection of it is checked before it's drawn
//   a collection  avatars of one type and the tones they come in: a JSON file (format.ts), the same format whoever
//                 made it: raea's own objects, a file in ~/.raea/avatars on this computer, one in the workspace's avatars/
//                 folder (it travels with the workspace and its team), or one a plugin ships (raea.app.avatars)
//
// An agent's look names a collection, one of its avatars and a tone. A look whose collection has gone (a plugin
// removed) draws raea's orb until it's back, and keeps what it named. A look from before the objects (raea's
// animals, raea/animals) draws the object it maps to (objects/table.ts FROM_ANIMAL, FROM_TONE).
import { useSyncExternalStore, type ComponentType } from "react"
import type { z } from "zod"
import type { HeadState } from "./head/motion"
import { FROM_ANIMAL, FROM_TONE, isMaterial, isShape } from "./objects/table"
import { toneOf, type Tone } from "./tones"

export type { HeadState }

/** What an agent looks like: a collection's avatar in one of its tones. */
export interface Look {
  /** "owner/name"; when absent, a look saved before collections had ids: raea's animals, read as its objects */
  collection?: string
  avatar: string
  tone?: string
}

/** raea's own collection (objects/table.ts): a look without one is of it, and anything unknown falls back to it. */
export const RAEA_OBJECTS = "raea/objects"
/** raea's collection before 11-14 (animal heads): a look of it draws the object it maps to. */
export const RAEA_ANIMALS = "raea/animals"

/** What a type's Face is given. Its root <svg> carries data-state (tests and the ui tool read it). */
export interface FaceProps<D = unknown> {
  /** the avatar, as its type's def checked and prepared it */
  def: D
  /** the tone it's drawn in; null in a collection without tones */
  tone: Tone | null
  size: number
  state: HeadState
  /** looks at the pointer, else glances about on its own */
  follow: boolean
  /** someone is writing to it */
  listen: boolean
  /** holds still but for blinks */
  still: boolean
  /** an agent's own state: its first seconds working read as thinking, and done shows for a moment after */
  live: boolean
  /** drawn in the app's own flat look (Shane 11-14: "simple like they are ... it will look better solid"): solid in its
   *  tone, its parts joined, its eyes the face, with more drawn the larger it is (raea's heads: head/Solid.tsx). Every face is, at
   *  any size, unless its place asks for the lit one; a type without a flat drawing may ignore it */
  icon: boolean
  /** the element the face is in, for where it is on screen (off screen, it isn't redrawn) */
  box: () => HTMLElement | null
}

export interface AvatarType<D = unknown> {
  /** lowercase letters, digits and dashes; what a collection's "type" names */
  id: string
  name: string
  /** what it's for, in a line (Settings → Agents, docs) */
  line: string
  /** what one avatar holds in a collection file, beside its id and name */
  def: z.ZodObject
  /** turns a checked avatar into what Face draws (svg parses its drawing once); throws an Error saying what's wrong */
  prepare?: (def: Record<string, unknown>) => D
  Face: ComponentType<FaceProps<D>>
  /** how a tone of it shows in a look picker (raea's objects: the orb in that material); a colour swatch without */
  Swatch?: ComponentType<{ tone: Tone; size: number }>
  /** what a picker calls its avatars and its tones (raea's objects: Shape and Material); Face and Colour without */
  labels?: { avatar: string; tone: string }
}

/** Where a collection came from. */
export type Source = { kind: "raea" } | { kind: "mac"; file: string } | { kind: "workspace"; file: string } | { kind: "plugin"; plugin: string; file: string }

export interface Avatar<D = unknown> {
  id: string
  name: string
  def: D
}

export interface Collection {
  id: string
  name: string
  type: string
  author?: string
  line?: string
  /** none: its drawings keep their own colours */
  tones: Tone[]
  avatars: Avatar[]
  source: Source
}

/** A file that isn't a collection, or an avatar in one that can't be drawn: where, and what's wrong, in words. */
export interface Problem {
  source: Source
  message: string
}

const types = new Map<string, AvatarType>()
const builtIn = new Map<string, Collection>()
let added: Collection[] = []
let problems: Problem[] = []
let snapshot = { rev: 0 }
const subs = new Set<() => void>()
const changed = () => ((snapshot = { rev: snapshot.rev + 1 }), subs.forEach((f) => f()))

/** Adds a type of avatar. Its id is taken once: a second type with it is a mistake, said at once. */
export function defineAvatarType<D>(t: AvatarType<D>): AvatarType<D> {
  if (!/^[a-z0-9][a-z0-9-]{0,40}$/.test(t.id)) throw new Error(`avatar type id "${t.id}" is lowercase letters, digits and dashes`)
  if (types.has(t.id) && types.get(t.id) !== t) throw new Error(`avatar type "${t.id}" is already defined`)
  types.set(t.id, t as AvatarType)
  changed()
  return t
}

export const avatarType = (id: string): AvatarType | undefined => types.get(id)
export const avatarTypes = (): AvatarType[] => [...types.values()]

/** One of raea's own collections (index.ts adds them). */
export function addBuiltIn(c: Collection) {
  builtIn.set(c.id, c)
  changed()
}

/** The collections read from files (load.ts), replacing the last read. An id already taken is the first one's: the
 *  later file is a problem, not a replacement, so a file can't pass itself off as raea's or another's. */
export function setCollections(list: Collection[], found: Problem[]) {
  const seen = new Set(builtIn.keys())
  added = []
  problems = [...found]
  for (const c of list) {
    if (seen.has(c.id)) problems.push({ source: c.source, message: `${c.id} is already a collection; give this one another id` })
    else (seen.add(c.id), added.push(c))
  }
  changed()
}

/** Every collection: raea's first, then the rest as read. */
export const collections = (): Collection[] => [...builtIn.values(), ...added]
export const collectionOf = (id: string | undefined): Collection | undefined => collections().find((c) => c.id === (id ?? RAEA_OBJECTS))
export const avatarProblems = (): Problem[] => problems

const subscribe = (f: () => void) => (subs.add(f), () => void subs.delete(f))
/** The collections and their problems, again whenever they change (a file read, a plugin added). */
export function useAvatars() {
  useSyncExternalStore(subscribe, () => snapshot)
  return { collections: collections(), problems }
}

export interface Resolved {
  collection: Collection
  avatar: Avatar
  type: AvatarType
  tone: Tone | null
  /** the look named something not here (yet): this is the fallback */
  missing: boolean
}

/** A look from before raea's objects (raea's animals) as the object it is now; any other look as it is. */
export function upgradeLook(look: Look): Look {
  if (look.collection && look.collection !== RAEA_ANIMALS) return look
  const avatar = isShape(look.avatar) ? look.avatar : (FROM_ANIMAL[look.avatar] ?? "orb")
  const tone = isMaterial(look.tone) ? look.tone : look.tone ? FROM_TONE[look.tone] : undefined
  return { collection: RAEA_OBJECTS, avatar, ...(tone && { tone }) }
}

/** What a look draws: its collection's avatar and tone, else raea's orb in the material nearest the look's tone. */
export function resolve(look: Look): Resolved {
  look = upgradeLook(look)
  const c = collectionOf(look.collection)
  const a = c?.avatars.find((x) => x.id === look.avatar)
  const t = c && avatarType(c.type)
  if (c && a && t) return { collection: c, avatar: a, type: t, tone: c.tones.length ? toneOf(look.tone, c.tones) : null, missing: false }
  const raea = builtIn.get(RAEA_OBJECTS)
  if (!raea) throw new Error("raea's objects aren't loaded: import @/avatars, not ./sdk")
  const near = isMaterial(look.tone) ? look.tone : look.tone ? FROM_TONE[look.tone] : undefined
  return { collection: raea, avatar: raea.avatars[0], type: avatarType(raea.type)!, tone: toneOf(near, raea.tones), missing: true }
}
