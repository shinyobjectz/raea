// The feed's posts, kept in their project's folder so they're there after a reload: one file per item,
// .raea/feed/<id>.json, rewritten whole when the item changes (a comment, a status). The page reads them all when it
// opens and merges them over the built-in items (src/store.tsx).
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync, statSync } from "node:fs"
import path from "node:path"
import { ITEM_TYPES } from "../src/model/types.ts"

const folder = (dir: string) => path.join(dir, ".raea", "feed")
const TYPES: ReadonlySet<unknown> = new Set(ITEM_TYPES)

/** An item id as a file name: letters, digits, dot, dash and underscore; anything else refused. */
export function fileOf(dir: string, id: string): string {
  if (!/^[\w.-]{1,200}$/.test(id) || id.startsWith(".")) throw new Error(`not a feed item id: ${id}`)
  return path.join(folder(dir), `${id}.json`)
}

/** An item as the page can draw it: the lists every item has are there (an agent's own posting left `notes` out on
 *  11-10, and the page, which reads them all at once, drew nothing at all), each of what it's about a named composition,
 *  and it has an id and a title. Null for
 *  what isn't an item, and for an item of a type this raea doesn't know: items are kept in git, so a later raea's new
 *  type reaches a Mac on this one, whose Inbox it blanked (0.1.4 review). Its file stays as it is. */
export function whole(raw: unknown, when = ""): Record<string, unknown> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const i = raw as Record<string, unknown>
  if (typeof i.id !== "string" || !i.id || !TYPES.has(i.type)) return null
  const list = (v: unknown) => (Array.isArray(v) ? v : [])
  // what it's about: each a composition (and its Sequence), by name; anything else left out (11-16: an agent put another
  // item's id there by hand, and the feed's search, naming each, blanked the whole window on every launch)
  const about = list(i.about).filter((a) => !!a && typeof a === "object" && typeof (a as { composition?: unknown }).composition === "string" && ((a as { sequence?: unknown }).sequence === undefined || typeof (a as { sequence?: unknown }).sequence === "string"))
  return { ...i, title: typeof i.title === "string" ? i.title : i.id, status: typeof i.status === "string" ? i.status : "posted", when: typeof i.when === "string" ? i.when : when, about, notes: list(i.notes), media: list(i.media) }
}

/** Every item kept for this project, each made whole; a file that doesn't parse or isn't an item is skipped, not fatal. */
export function listItems(dir: string): unknown[] {
  const f = folder(dir)
  if (!existsSync(f)) return []
  return readdirSync(f)
    .filter((n) => n.endsWith(".json"))
    .flatMap((n) => {
      try {
        const file = path.join(f, n)
        const item = whole(JSON.parse(readFileSync(file, "utf8")), statSync(file).mtime.toISOString())
        return item ? [item] : []
      } catch {
        return []
      }
    })
}

/** Writes the item (an object with a string id), whole, through a temporary file so a reader never sees half. With
 *  `project` (the project `dir` is), an item that says it's another project's is refused: kept only in its own folder,
 *  a card can't come to show in two feeds. */
export function saveItem(dir: string, item: unknown, project?: string): { id: string } {
  const id = (item as { id?: unknown } | null)?.id
  if (typeof id !== "string") throw new Error("a feed item needs an id")
  const says = (item as { project?: unknown }).project
  if (project !== undefined && says !== project) throw new Error(`item ${id} is project ${String(says)}'s, not ${project}'s`)
  const file = fileOf(dir, id)
  mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.tmp`
  writeFileSync(tmp, JSON.stringify(item, null, 2) + "\n")
  renameSync(tmp, file)
  return { id }
}

/** The project's brief as the page has it (its tasks: the board), kept beside its items so the board is there after a
 *  reload or a restart (Shane 11-09: "make sure it saves"). */
const briefFile = (dir: string) => path.join(folder(dir), "brief.md")

export function saveBrief(dir: string, text: unknown): { saved: boolean } {
  if (typeof text !== "string") throw new Error("a brief is text")
  mkdirSync(folder(dir), { recursive: true })
  const file = briefFile(dir)
  const part = `${file}.${process.pid}.part`
  writeFileSync(part, text)
  renameSync(part, file)
  return { saved: true }
}

export function readBrief(dir: string): { text: string | null } {
  const file = briefFile(dir)
  return { text: existsSync(file) ? readFileSync(file, "utf8") : null }
}
