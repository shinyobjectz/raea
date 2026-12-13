// A session started outside raea, in the feed (docs/feed-tasks.feature FT3): which projects' feeds it is in, the
// bubble it is there (a SessionItem with `outside`), how the bubble follows what the host reads of it (host/outside.ts)
// and how it closes. Pure: the keeper (OutsideKeeper.tsx) asks the host and writes; the bubble (OutsideBubble.tsx) and
// the to-do list read.
import type { Item, OutsideSession, SessionItem } from "@/model/types"
import type { Todo } from "./todo"

/** The projects a session is in: the ones whose folder it works in, and the ones it has posted to (its posts carry
 *  its inbox). A session that is neither anywhere is in no feed. */
export function projectsOf(s: OutsideSession, items: readonly Item[]): string[] {
  return [...new Set([...s.projects, ...items.filter((i) => i.by?.inbox === s.inbox && i.type !== "session").map((i) => i.project)])]
}

export const outsideId = (s: Pick<OutsideSession, "id">, project: string) => `s-out-${s.id.replace(/[^\w]/g, "").slice(0, 8)}-${project}`

export const isOutside = (i: Item): i is SessionItem & { outside: NonNullable<SessionItem["outside"]> } => i.type === "session" && !!i.outside

const facts = (s: OutsideSession) => ({ id: s.id, harness: s.harness, name: s.name, cwd: s.cwd, inbox: s.inbox, state: s.state, ...(s.topic ? { topic: s.topic } : {}), ...(s.subagents?.length ? { subagents: s.subagents, subagentsDone: s.subagentsDone ?? 0 } : {}) })
const shown = (s: OutsideSession) => ({ ...(s.said ? { said: s.said } : {}), ...(s.doing ? { did: s.doing } : {}), ...(s.todos?.length ? { todos: s.todos } : {}) })

/** A new bubble for an open session, at now: it is news in this feed from the moment it's seen. */
export function outsideItem(s: OutsideSession, project: string, now: string): SessionItem {
  return {
    id: outsideId(s, project),
    type: "session",
    title: s.name,
    asked: "",
    started: s.started,
    since: s.state === "working" ? s.updated : now,
    when: now,
    turns: 1,
    steps: 0,
    failed: 0,
    project,
    status: "making",
    about: [],
    notes: [],
    media: [],
    component: { template: "session" },
    connection: "",
    by: { name: s.name, inbox: s.inbox },
    outside: facts(s),
    ...shown(s),
  }
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** The bubble following its session: nothing (null) while what it shows is unchanged. Starting to work again brings
 *  it back up the feed (as one of the app's own sessions' next turn does); its words changing does not. */
export function followed(item: SessionItem, s: OutsideSession, now: string): SessionItem | null {
  const was = item.outside
  const again = !!item.ended || (was?.state !== "working" && s.state === "working")
  const next: SessionItem = {
    ...item,
    title: s.name,
    outside: facts(s),
    said: s.said ?? item.said,
    did: s.doing,
    todos: s.todos ?? item.todos,
    ...(again ? { ended: undefined, outcome: undefined, status: "making" as const, since: now, when: now, turns: item.turns + (item.ended || was?.state !== "working" ? 1 : 0) } : {}),
  }
  return same(next, item) ? null : next
}

/** The bubble once its session is no longer open: ended at now, its last words and plan kept. */
export const closed = (item: SessionItem, now: string): SessionItem => ({ ...item, ended: now, when: now, status: "posted", outcome: "done", did: undefined, outside: item.outside && { ...item.outside, state: "idle", ...(item.outside.subagents && { subagents: item.outside.subagents.map(({ doing: _, ...a }) => ({ ...a, running: false })) }) } })

/** A name as a task @names it. */
export const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")

/** Whether a to-do row is this session's: a plan task whose :AGENT: names it (@the-name, as a typed @mention of no
 *  agent is kept, or its inbox, as the session writes itself in), or an edit on an item it posted (those are its to
 *  answer: what the person sends on the item goes to its inbox). */
export function holds(o: NonNullable<SessionItem["outside"]>, row: Todo): boolean {
  if (row.kind === "task") return row.task.agents.some((a) => a === o.inbox || slug(a) === slug(o.name))
  return row.on.by?.inbox === o.inbox
}

/** Whether the session that follows `inbox` is still open, asked of the host now (host/outside.ts). Only a harness
 *  the host can see is ever said to be gone: Claude Code's sessions, whose inbox `raea show` names claude-code-<id>.
 *  Any other inbox is taken to be followed, as is every inbox when the host can't say; no inbox at all is nobody. */
export async function posterOpen(inbox: string | undefined): Promise<boolean> {
  if (!inbox) return false
  if (!/^claude-code-/.test(inbox)) return true
  try {
    const r = await fetch("/host/outside", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })
    if (!r.ok) return true
    const { sessions } = (await r.json()) as { sessions?: { inbox: string }[] }
    return !sessions || sessions.some((s) => s.inbox === inbox)
  } catch {
    return true
  }
}
