// @deprecated 2026-11-29: nothing raea.app ships reaches this file; only its tests import it. It was v2's Shares list (Shares.tsx, deleted 11-29).
// Delete it together with its test, or mount it again and drop this note.
import type { Item, Status } from "@/model/types"
import type { Link } from "./api"

// Where a review link stands with its reviewers (docs/review.feature R6), the way Frame.io marks an asset: approved,
// comments to address, waiting on them, or ended. Approval is the link's own (a reviewer pressed Approve on the version
// it shows now); what's to address is counted from the reviewers' comments synced to the item here (sync.ts), so
// resolving or finishing one in raea moves the link on. A link whose item isn't on this computer counts its reviewers'
// comments as the service has them.

export type ReviewState = "approved" | "address" | "waiting" | "ended"

/** each state as the status glyph draws it: the only place its colour shows (DESIGN.md "What state is this in?") */
export const REVIEW_GLYPH: Record<ReviewState, Status> = { approved: "done", address: "making", waiting: "posted", ended: "planned" }

export const REVIEW_LABEL: Record<ReviewState, string> = { approved: "Approved", address: "To address", waiting: "Waiting", ended: "Ended" }

/** what needs the person first, then what's still out, then approved, then ended */
export const REVIEW_ORDER: ReviewState[] = ["address", "waiting", "approved", "ended"]

/** The reviewers' comments on a link still open here (neither resolved nor done), or null when none of its items is
 *  on this computer, so nothing is known here. Ones the service has that haven't come here yet (sync.ts brings them within
 *  a minute) are new, so they count as open: a link never reads "All addressed" before its comments arrive. */
export function openOn(link: Pick<Link, "id" | "item" | "guest_comments">, items: Item[]): number | null {
  let n = 0
  let known = 0
  let here = !!link.item && items.some((i) => i.id === link.item)
  for (const i of items)
    for (const c of i.comments ?? [])
      if (c.review?.link === link.id) {
        here = true
        known += 1 + (c.replies ?? []).filter((r) => r.id.startsWith("rv-") && r.author.kind === "person" && r.author.name.endsWith(" (guest)")).length
        if (!c.resolved && c.task?.state !== "done") n++
      }
  return here ? n + Math.max(0, (link.guest_comments ?? 0) - known) : null
}

export function reviewState(l: Pick<Link, "state" | "approved" | "version" | "guest_comments">, open: number | null): ReviewState {
  if (l.state !== "live") return "ended"
  if (l.approved && l.version && l.approved.version === l.version.n) return "approved"
  if (open === null ? l.guest_comments > 0 : open > 0) return "address"
  return "waiting"
}

/** The state in a few words, under a link's title. */
export function stateLine(l: Pick<Link, "state" | "approved" | "version" | "guest_comments" | "views">, open: number | null): string {
  switch (reviewState(l, open)) {
    case "approved":
      return `Approved${l.approved?.by ? ` by ${l.approved.by}` : ""}`
    case "address":
      return open === null ? `${l.guest_comments} comment${l.guest_comments === 1 ? "" : "s"}` : `${open} to address`
    case "waiting":
      return l.guest_comments > 0 ? "All addressed" : l.views > 0 ? "Watched, no comments yet" : "Not opened yet"
    case "ended":
      return l.state === "expired" ? "Expired" : "Stopped"
  }
}

export interface Review {
  link: Link
  state: ReviewState
  line: string
}

/** What's out for review, by file: the version each live link shows now, keyed by its sha256, so a library's tile or a
 *  search hit of that file says where it stands. Two links showing one file give the one that needs the person most. */
export function reviewsBySha(links: Link[], items: Item[]): Map<string, Review> {
  const by = new Map<string, Review>()
  for (const link of links) {
    if (link.state !== "live" || !link.version) continue
    const open = openOn(link, items)
    const r: Review = { link, state: reviewState(link, open), line: stateLine(link, open) }
    const was = by.get(link.version.sha256)
    if (!was || REVIEW_ORDER.indexOf(r.state) < REVIEW_ORDER.indexOf(was.state)) by.set(link.version.sha256, r)
  }
  return by
}

/** Every reviewer comment still open across the items here: the Library's count in the sidebar. */
export function openReviewComments(items: Item[]): number {
  let n = 0
  for (const i of items) for (const c of i.comments ?? []) if (c.review && !c.resolved && c.task?.state !== "done") n++
  return n
}

/** The open reviewers' comments not yet marked read (feed/seen.ts, by the comment's id): the Library's badge counts
 *  these, and its row's Mark as read marks them. A comment stays open to answer either way. */
export function unreadReviewComments(items: Item[], seen: (id: string) => boolean): string[] {
  const out: string[] = []
  for (const i of items) for (const c of i.comments ?? []) if (c.review && !c.resolved && c.task?.state !== "done" && !seen(c.id)) out.push(c.id)
  return out
}
