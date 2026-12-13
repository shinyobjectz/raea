// A change to an item's comment tasks (docs/review.feature R3), apart from the page's helpers so the host can make it
// too (host/tasks.ts, for `raea show --on ITEM --done ID` from outside raea): type imports only.
import type { AskClip, Comment, CommentTask, Item, NoteStatus } from "./types.ts"

/** A change to some of an item's comments, as an agent asks for it. */
export interface TaskChange {
  comments: string[]
  state: CommentTask["state"]
  by: string
  sub?: string
  version?: string
  note?: string
  /** the comment restated as asks (DR5): new asks take the place of the old, and of the corrections sent on them */
  asks?: string[]
  /** the note's state for its badge, and each ask's (DR6): given, they replace the last; not given, they're kept
   *  unless new asks came (they were the old asks') */
  status?: NoteStatus
  states?: NoteStatus[]
  /** a clip for the person to sign under one ask (DR6) */
  sign?: Omit<AskClip, "signed">
}

export const NOTE_STATUSES: readonly NoteStatus[] = ["to restate", "to check", "failing", "to sign", "passing", "signed"]
const isStatus = (v: unknown): v is NoteStatus => typeof v === "string" && (NOTE_STATUSES as readonly string[]).includes(v.trim())

/** A note's state as a session sends it; nothing, undefined; a word that isn't one throws, naming them. */
export function statusOf(v: unknown): NoteStatus | undefined {
  if (v === undefined || v === null || v === "") return undefined
  if (!isStatus(v)) throw new Error(`--status is one of ${NOTE_STATUSES.join(", ")}, not ${JSON.stringify(v)}`)
  return v.trim() as NoteStatus
}

/** Each ask's state, as a list or a comma-separated line ("to check,failing"); a word that isn't one throws. */
export function statesOf(v: unknown): NoteStatus[] | undefined {
  if (v === undefined || v === null || v === "") return undefined
  const list = (Array.isArray(v) ? v : String(v).split(",")).map((s) => String(s).trim())
  const bad = list.filter((s) => !isStatus(s))
  if (bad.length) throw new Error(`--states are each one of ${NOTE_STATUSES.join(", ")}, not ${bad.map((b) => JSON.stringify(b)).join(", ")}`)
  return list.slice(0, 12) as NoteStatus[]
}

/** A clip to sign as a session sends it: {ask, clip, render, frames?}; what's missing or wrong throws. */
export function clipOf(v: unknown): Omit<AskClip, "signed"> | undefined {
  if (v === undefined || v === null) return undefined
  const s = v as Record<string, unknown>
  const ask = Number(s.ask)
  if (!Number.isInteger(ask) || ask < 1 || ask > 12) throw new Error("--sign N: the ask's number, from 1")
  const clip = typeof s.clip === "string" ? s.clip.trim() : ""
  if (!clip.startsWith("/")) throw new Error("--clip FILE: the clip's absolute path")
  const render = typeof s.render === "string" ? s.render.trim().toLowerCase() : ""
  if (!/^[0-9a-f]{64}$/.test(render)) throw new Error("--render HASH: the sha256 of the render the clip was cut from")
  const f = Array.isArray(s.frames) ? s.frames.map(Number) : []
  const frames = f.length === 2 && f.every((n) => Number.isFinite(n) && n >= 0) && f[0] <= f[1] ? ([f[0], f[1]] as [number, number]) : undefined
  return { ask, clip, render, ...(frames ? { frames } : {}) }
}

/** The task once the person signs ask `ask`'s clip of `render` (DR6): the clip signed, the ask's state "signed", and,
 *  when that was the last ask waiting on a signature, the badge on to what's left: failing or to check while an ask
 *  still is, signed when every ask is, passing otherwise. The session's next post confirms or corrects it. */
export function signedTask(task: CommentTask, ask: number, render: string, signed: NonNullable<AskClip["signed"]>): CommentTask {
  const clips = task.clips?.map((x) => (x.ask === ask && x.render === render ? { ...x, signed } : x))
  const states = task.states?.map((st, k) => (k === ask - 1 ? "signed" : st))
  const next = { ...task, ...(clips ? { clips } : {}), ...(states ? { states } : {}) }
  if (task.status !== "to sign" || !states || states.includes("to sign")) return next
  const status: NoteStatus = states.includes("failing") ? "failing" : states.includes("to check") || states.includes("to restate") ? "to check" : states.every((s) => s === "signed") ? "signed" : "passing"
  return { ...next, status }
}

/** Asks as a session sends them: lines with words in, a dozen at most, each cut to 400 characters; none, undefined. */
export function asksOf(v: unknown): string[] | undefined {
  const asks = (Array.isArray(v) ? v : [])
    .filter((a): a is string => typeof a === "string")
    .map((a) => a.trim().slice(0, 400))
    .filter(Boolean)
    .slice(0, 12)
  return asks.length ? asks : undefined
}

/** The item with the change made: each named comment gets the task (done stays in view, checked, until the person
 *  resolves it). Throws, naming them, when a comment isn't on the item or was never sent, so the agent learns which ids
 *  it has. */
export function withTask(item: Item, ch: TaskChange, at = new Date().toISOString()): Item {
  const cs = item.comments ?? []
  const ids = [...new Set(ch.comments.map(String))]
  if (!ids.length) throw new Error("name the comments: their ids, from the note or the inbox line")
  const missing = ids.filter((id) => !cs.some((c) => c.id === id))
  if (missing.length) throw new Error(`no comment ${missing.join(", ")} on ${item.id}; its comments are ${cs.map((c) => c.id).join(", ") || "none"}`)
  const unsent = ids.filter((id) => !cs.find((c) => c.id === id)?.sent)
  if (unsent.length) throw new Error(`${unsent.join(", ")} ${unsent.length === 1 ? "isn't" : "aren't"} sent: the person hasn't asked for ${unsent.length === 1 ? "it" : "them"} yet`)
  const asks = asksOf(ch.asks)
  // a note (a comment read as asks) closes when the person retires it, never when its agent says done (DR6)
  if (ch.state === "done") {
    const notes = ids.filter((id) => asks || cs.find((c) => c.id === id)?.task?.asks?.length)
    if (notes.length === 1) throw new Error(`${notes[0]} is a note: it closes when the person retires it, not when the agent marks it done`)
    if (notes.length) throw new Error(`${notes.join(", ")} are notes: they close when the person retires them, not when the agent marks them done`)
  }
  const note = ch.note?.trim().slice(0, 300) || undefined
  const sub = ch.sub?.trim().slice(0, 60) || undefined
  const task: CommentTask = { state: ch.state, by: ch.by, at, ...(sub ? { sub } : {}), ...(ch.version ? { version: ch.version } : {}), ...(note ? { note } : {}) }
  // a mark without asks keeps what the comment was read as, the corrections sent on it, its states and its clips;
  // new asks start them over (they were the old asks')
  const kept = (c: Comment): CommentTask => {
    const old = c.task
    const read = asks ? { asks } : { ...(old?.asks ? { asks: old.asks } : {}), ...(old?.corrections?.length ? { corrections: old.corrections } : {}) }
    const status = ch.status ?? (asks ? undefined : old?.status)
    const states = (ch.states ?? (asks ? undefined : old?.states))?.slice(0, (read.asks ?? []).length || 12)
    let clips: AskClip[] = asks ? [] : [...(old?.clips ?? [])]
    if (ch.sign) {
      const s = ch.sign
      // the same render keeps the person's signature; another render's clip is theirs to sign again
      const was = clips.find((x) => x.ask === s.ask)
      clips = [...clips.filter((x) => x.ask !== s.ask), { ...s, ...(was?.signed && was.render === s.render ? { signed: was.signed } : {}) }].sort((x, y) => x.ask - y.ask)
    }
    return { ...task, ...read, ...(status ? { status } : {}), ...(states?.length ? { states } : {}), ...(clips.length ? { clips } : {}) }
  }
  const set = new Set(ids)
  return { ...item, comments: cs.map((c) => (set.has(c.id) ? { ...c, task: kept(c) } : c)) }
}

