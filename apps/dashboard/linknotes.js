// A client's comments on a project's review link come back to the project, on the desktop (docs/review.feature R4c;
// it came back to the app in 11-11's feed, share/sync.ts, and was lost when v3 retired that shell, 11-27): the link
// is one of raea's own (sharelink.js, raeaDesktop.reviewLink, made for this project), and what the client writes on
// its page shows in the project's review by "<name> (guest)", pinned where they clicked.
//   - at a stop (needs you), each goes into the stop's comments once, as an edit, so Send edits takes it to the agent
//     with the person's own; they can delete it or make it a note first, as their own
//   - delivered, they're listed under the agent's message, with Reopen to send them
// The desktop answers raeaDesktop.linkComments({project}) -> {comments} (the newest live link's, raea-api's shape).
// Asked when the review opens and every minute while it stays open.
import { fileKey } from "/notes.js"

const D = () => globalThis.raeaDesktop
export const MINUTE = 60_000

/** a reviewer's Approve, as raea-api writes it ("Approved vN", on no moment or place): news, not an edit */
export const isApproval = (c) => !c.parent && c.t == null && c.x == null && c.y == null && /^Approved v\d+$/.test(String(c.body ?? "").trim())

/** the guests' own comments (not their replies, not the owner's answers, not an Approve), oldest first */
export const guestComments = (comments) =>
  (comments || []).filter((c) => c && c.guest && !c.parent && !isApproval(c) && String(c.body ?? "").trim()).sort((a, b) => (a.created_at ?? 0) - (b.created_at ?? 0))

/** whether this computer can say: only the desktop, for a project on it */
export const canAsk = () => typeof D()?.linkComments === "function"

/** the project's link's guest comments; none when there's no link, or it can't be read now */
export async function fetchFor(p) {
  if (!canAsk() || !p?.id) return []
  try {
    const r = await D().linkComments({ project: p.id })
    return guestComments(r?.comments)
  } catch {
    return []
  }
}

/** a guest's comment as a note of the review's (notes.js's shape), on the first cut in the player */
export function asNote(c, files) {
  const v = (files || []).find((f) => f && (f.key || f.src)) ?? null
  return {
    id: `rv-${c.id}`,
    file: v ? (v.key ?? fileKey(v.src)) : null,
    t: v && typeof c.t === "number" ? c.t : 0,
    text: String(c.body).trim(),
    pin: c.x != null && c.y != null ? [c.x, c.y] : null,
    kind: "edit",
    name: `${String(c.name || "A reviewer").trim()} (guest)`,
    mine: false,
    guest: true,
    at: c.created_at ?? null,
  }
}

const seenKey = (p) => `rv-link-seen:${p}`
const seen = (p) => { try { return new Set(JSON.parse(localStorage.getItem(seenKey(p)) || "[]")) } catch { return new Set() } }
const keep = (p, s) => { try { localStorage.setItem(seenKey(p), JSON.stringify([...s].slice(-500))) } catch {} }

/** a stop's comments get each guest comment once: one the person deleted or sent stays gone. Answers how many came */
export function merge(store, p, comments, files) {
  if (!store?.add || !comments.length) return 0
  const had = seen(p.id)
  const here = new Set((store.notes || []).map((n) => n.id))
  let n = 0
  for (const c of comments) {
    const note = asNote(c, files)
    if (had.has(note.id) || here.has(note.id)) continue
    const { file, t, text, ...extra } = note
    store.add(file, t, text, extra)
    had.add(note.id)
    n++
  }
  keep(p.id, had)
  return n
}
