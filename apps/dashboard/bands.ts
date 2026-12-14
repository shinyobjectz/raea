// The homepage's three bands (apps/dashboard/docs/home.feature HM4; Shane 12-03: a stop "should be assigned to you. projects would be
// everyone"), made from the inbox's entries (the Worker's inbox.ts): what waits on me, what is running, and what is new since.
//   waiting   a project waiting on me: its stop, or its failure when it's mine. Newest first, all of them
//   working   a project being worked on, by its agent, or by the agent it waits on to review it: one line each
//   feed      every other project with something in the last 30 days, one card each, newest first, a page at a time
// No project is in two bands, or twice in one: its newest entry is its card and the rest fold into it (`earlier`), so a
// project answered at four rounds is one card with "3 earlier rounds". Pages go by a cursor (the last card's time and
// id), so what arrives while someone pages comes in above, never skipped or shown twice.
// Who "me" is: the viewer's email, and the outside agents signed in over MCP as them. A stop that waits on no one in
// particular (null: the workspace's owners and admins) is an admin's; a workspace key (the raea app's own cloud, one
// person) is everyone, so there every waiting stop is "you".
// Here, with the dashboard, because its stand-in API (mock.ts) makes the bands with this code; the Worker
// (src/harness/review-routes.ts) imports it from here.
import { isAdmin, type Entry, type Me, type Party } from "./shapes"

export const PAGE = 30
export const FEED_DAYS = 30

export type Card = Entry & { earlier?: Entry[] }
export interface Bands {
  object: "home"
  waiting: Card[]
  working: Card[]
  feed: Card[]
  /** the cursor for the next page of the feed; null at its end */
  next: string | null
  counts: { waiting: number; working: number; feed: number }
}

/** is this party the viewer: their email, or an outside agent signed in as them; null (owners and admins) an admin's */
export function isMe(on: Party | null | undefined, v: Me): boolean {
  if (v.kind === "key") return true
  if (on == null) return isAdmin(v.role)
  const email = (v.email ?? "").toLowerCase()
  if (!email) return false
  if (on.via === "email") return on.id.toLowerCase() === email
  if (on.via === "mcp") return on.id.toLowerCase().endsWith(`:${email}`)
  return false
}

// what waits on a person: a stop, files to approve, a failure, something that went wrong. New comments don't: they
// fold into their project's card, quietly (apps/dashboard/docs/home.feature HM6)
const NEEDS_ME = new Set(["check", "drafts", "failed", "stopped", "alert"])
const ORDER: Record<string, number> = { check: 0, drafts: 1, failed: 2, stopped: 3, alert: 4 }

/** the cursor of a card: its time and id, so the next page starts after it whatever came in since */
export const cursorOf = (c: Pick<Entry, "at" | "id">) => `${c.at}.${encodeURIComponent(c.id)}`
const readCursor = (s: string | null): { at: number; id: string } | null => {
  const m = /^(\d+)\.(.+)$/.exec(s ?? "")
  return m ? { at: Number(m[1]), id: decodeURIComponent(m[2]) } : null
}
/** newest first; the same time by id, so the order never changes between pages */
const newestFirst = (a: Pick<Entry, "at" | "id">, b: Pick<Entry, "at" | "id">) => b.at - a.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

export function bands(entries: Entry[], v: Me, o: { cursor?: string | null; limit?: number; now?: number } = {}): Bands {
  const now = o.now ?? Date.now()
  const limit = Math.max(1, Math.min(100, o.limit ?? PAGE))
  // a project's entries together; an entry of no project (a library source that broke) is a card of its own
  const groups = new Map<string, Entry[]>()
  for (const e of entries) {
    const k = e.project ?? e.id
    groups.set(k, [...(groups.get(k) ?? []), e])
  }
  const waiting: Card[] = [], working: Card[] = [], feed: Card[] = []
  for (const es of groups.values()) {
    es.sort(newestFirst)
    // what needs a person, if it's this viewer's: the stop first, then files to approve, a failure, an alert
    const mine = es.filter((e) => e.open && NEEDS_ME.has(e.kind) && isMe(e.on, v)).sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || newestFirst(a, b))[0]
    if (mine) { waiting.push(fold(mine, es)); continue }
    // at work: its agent on it, or the agent it waits on reviewing it
    const busy = es.find((e) => e.kind === "working" || e.kind === "sent" || (e.kind === "check" && e.open && (e.on?.via === "agent")))
    if (busy) { working.push(fold(busy, es)); continue }
    const head = es[0]
    if (now - head.at > FEED_DAYS * 86_400_000) continue
    feed.push(fold(head, es))
  }
  waiting.sort(newestFirst)
  working.sort(newestFirst)
  feed.sort(newestFirst)
  const after = readCursor(o.cursor ?? null)
  const from = after ? feed.findIndex((c) => newestFirst(c, after) > 0) : 0
  const page = from < 0 ? [] : feed.slice(from, from + limit)
  const more = from >= 0 && from + limit < feed.length
  return { object: "home", waiting, working, feed: page, next: more ? cursorOf(page.at(-1)!) : null, counts: { waiting: waiting.length, working: working.length, feed: feed.length } }
}

/** a project's card: the entry it shows, with the rest of its entries folded in, newest first */
function fold(head: Entry, es: Entry[]): Card {
  const earlier = es.filter((e) => e !== head)
  return earlier.length ? { ...head, earlier } : { ...head }
}

/** what a card folds, as its line says it: "3 earlier rounds · 2 comments" */
export function foldedWords(c: Card): string {
  const rounds = (c.earlier ?? []).filter((e) => e.kind === "round" || e.kind === "sent").length
  const comments = (c.earlier ?? []).reduce((n, e) => n + (e.kind === "comments" ? e.comments?.count ?? 0 : 0), 0)
  return [rounds && `${rounds} earlier round${rounds === 1 ? "" : "s"}`, comments && `${comments} comment${comments === 1 ? "" : "s"}`].filter(Boolean).join(" · ")
}
