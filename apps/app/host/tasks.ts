// Comment tasks marked from outside raea (docs/review.feature R3): `raea show --on ITEM --working ID` and `--done ID`
// (engine/cli/src/show.ts) post here. The host finds the item among the projects' kept feeds, marks its comments,
// saves it, and keeps the change for the page, which asks what's new (POST /host/tasks {after}) while an outside
// session's sent edits are open, and shows who's on each and which are done.
import { existsSync, readFileSync } from "node:fs"
import { asksOf, clipOf, statesOf, statusOf, withTask } from "../src/model/taskChange.ts"
import type { CommentTask, Item } from "../src/model/types.ts"
import { fileOf, saveItem } from "./feed-items.ts"
import { places, poster, type Place } from "./show.ts"
import { osWords } from "../src/lib/machine.ts"

/** A marking the page hasn't read yet: the item, its project, and each comment's task as it is now. */
export interface Mark {
  seq: number
  item: string
  project: string
  tasks: Record<string, CommentTask>
}

const marks: Mark[] = []
let seq = 0

const said = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined)

/** Marks an outside session's comments working or done on its item; throws what's wrong, saying the verb. */
export async function markTask(b: Record<string, unknown>, all?: Place[]): Promise<{ item: string; project: string; comments: string[]; state: string }> {
  const item = said(b.item) ?? ""
  if (!/^[\w.-]{1,200}$/.test(item)) throw new Error("raea show: which item the comments are on: --on ITEM")
  const state = b.state === "working" || b.state === "done" ? b.state : undefined
  if (!state) throw new Error("raea show: --working ID or --done ID")
  const comments = (Array.isArray(b.comments) ? b.comments : []).map(String).filter(Boolean)
  const by = poster(b.by)
  const place = (all ?? (await places())).find((p) => existsSync(fileOf(p.dir, item)))
  if (!place) throw new Error(osWords(`raea show: no item ${item} in this Mac's workspaces`))
  const it = JSON.parse(readFileSync(fileOf(place.dir, item), "utf8")) as Item
  let next: Item
  try {
    next = withTask(it, { comments, state, by: by.name, sub: said(b.sub), version: said(b.version), note: said(b.note), asks: asksOf(b.asks), status: statusOf(b.status), states: statesOf(b.states), sign: clipOf(b.sign) })
  } catch (e) {
    throw new Error(`raea show: ${(e as Error).message}`)
  }
  saveItem(place.dir, next)
  const tasks = Object.fromEntries((next.comments ?? []).flatMap((c) => (comments.includes(c.id) && c.task ? [[c.id, c.task]] : [])))
  marks.push({ seq: ++seq, item, project: place.project, tasks })
  if (marks.length > 500) marks.splice(0, marks.length - 500)
  return { item, project: place.project, comments, state }
}

/** The markings after the page's last one: {seq, marks}; `after` past the host's seq (a restarted host) reads all. */
export function marksAfter(after: unknown): { seq: number; marks: Mark[] } {
  const n = Number(after) || 0
  return { seq, marks: n > seq ? marks : marks.filter((m) => m.seq > n) }
}
