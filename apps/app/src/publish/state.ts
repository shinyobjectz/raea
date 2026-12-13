// @deprecated 2026-11-29: nothing raea.app ships reaches this file; only its tests import it. It was v2's Publish view (PublishView.tsx, deleted 11-29).
// Delete it together with its test, or mount it again and drop this note.
import { networkTitle, settled, type Post } from "./client"
import type { Put } from "./hidden"

export interface Shown {
  title: string
  poster?: string
}

export type State = "scheduled" | "sending" | "out" | "failed" | "canceled" | "quiet" | "removed"

/** Where a post stands; `how` it's put away on this computer (hidden.ts): removed, or its failure kept quiet. */
export function stateOf(p: Post, now = Date.now(), how?: Put): State {
  if (how === "removed") return "removed"
  if (p.canceled_at) return "canceled"
  if (p.targets.some((t) => t.status === "failed")) return how === "quiet" ? "quiet" : "failed"
  if (p.at > now + 30_000 && p.targets.every((t) => t.status === "queued")) return "scheduled"
  if (!p.targets.every(settled)) return "sending"
  return "out"
}

/** what the words find a post by */
export const postWords = (p: Post, shown: Shown) => [shown.title, p.caption, ...p.targets.flatMap((t) => [networkTitle(t.network), t.account, t.caption])]

/** The board's two columns of posts: what's ahead, soonest first (one going out now is first), and what's behind, a post
 *  to retry first and then newest first. */
export function columns(posts: Post[], hidden: Record<string, Put>, now = Date.now()) {
  const state = (p: Post) => stateOf(p, now, hidden[p.id])
  const ahead = posts.filter((p) => ["scheduled", "sending"].includes(state(p))).sort((a, b) => a.at - b.at)
  const behind = posts
    .filter((p) => !["scheduled", "sending"].includes(state(p)))
    .sort((a, b) => Number(state(b) === "failed") - Number(state(a) === "failed") || b.at - a.at)
  return { ahead, behind }
}
