import { host } from "@/settings/ui"

// Review links and collaborators as the page asks for them: host/share.ts's ops on /host/share, which holds the
// device token. Shapes are raea-api's (review.ts ownerView, collaborators.ts list); times are milliseconds.

export type LinkState = "live" | "expired" | "stopped"

export interface Link {
  id: string
  url: string
  title: string
  item: string | null
  project: string | null
  state: LinkState
  created_at: number
  expires_at: number | null
  stopped_at: number | null
  download: boolean
  password: boolean
  views: number
  last_viewed_at: number | null
  approved: { by: string | null; at: number; version: number } | null
  version: { n: number; sha256: string; size: number; type: string } | null
  versions_count: number
  comments_count: number
  guest_comments: number
  last_guest_comment_at: number | null
  by_agent: string | null
}

export interface ReviewComment {
  id: string
  version: number
  parent: string | null
  name: string
  /** a reviewer on the page (true) or the link's owner answering from raea (false) */
  guest: boolean
  body: string
  /** seconds into a video or a sound; null on a still or a general comment */
  t: number | null
  x: number | null
  y: number | null
  created_at: number
  resolved: boolean
}

export interface FullLink extends Link {
  versions: { n: number; sha256: string; size: number; type: string; note: string | null; created_at: number }[]
  comments: ReviewComment[]
  viewers: { name: string | null; at: number }[]
}

/** the account's plan as it bears on sharing; unknown (signed out, offline) leaves raea-api to decide */
export async function sharingPlan(): Promise<{ share?: boolean; collaborators?: boolean; signedOut: boolean }> {
  const s = await host<{ state: string; included?: { share?: boolean; collaborators?: boolean } }>("/host/billing", { op: "status" }).catch(() => ({ state: "unavailable" }) as { state: string; included?: undefined })
  return { share: s.included?.share, collaborators: s.included?.collaborators, signedOut: s.state === "signed-out" }
}

/** 0:42 or 1:03:07: a comment's moment, as the review page labels it to the second */
export function at(t: number): string {
  const s = Math.max(0, Math.floor(t))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, "0")
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`
}

export interface Collaborator {
  user_id: string
  email: string
  login: string | null
  github: string | null
  created_at: number
  accepted_at: number | null
  state: "joined" | "invited"
}

export interface Invite {
  owner_id: string
  owner: string
  repo: string
  github: string | null
  created_at: number
}

export interface SharedProject extends Invite {
  accepted_at: number
  lfs: string
  live: boolean
  /** its workspace on this computer, once it's opened in raea (host/clone.ts), else null */
  here?: string | null
}

/** a plan without the feature: raea-api's 402, answered by the host as data so the page can offer the upgrade */
export interface PlanRequired {
  plan_required: true
  message: string
}

export const planRequired = (v: unknown): v is PlanRequired => typeof v === "object" && v !== null && (v as PlanRequired).plan_required === true

export const share = <T>(op: string, body: Record<string, unknown> = {}) => host<T | PlanRequired>("/host/share", { op, ...body })

export const DAY_MS = 86_400_000

/** "in 29 days", "in 5 h", "ended 3 days ago": a link's expiry against now */
export function expiry(at: number | null, now = Date.now()): string {
  if (at === null) return "never ends"
  const ms = at - now
  const abs = Math.abs(ms)
  const n = abs >= DAY_MS ? Math.round(abs / DAY_MS) : Math.max(1, Math.round(abs / 3_600_000))
  const unit = abs >= DAY_MS ? (n === 1 ? "day" : "days") : "h"
  return ms > 0 ? `ends in ${n} ${unit}` : `ended ${n} ${unit} ago`
}

/** "3 views · 2 comments · v2": what a link has gathered, in one short line */
export function tally(l: Pick<Link, "views" | "comments_count" | "versions_count" | "approved">): string {
  const parts = [`${l.views} view${l.views === 1 ? "" : "s"}`, `${l.comments_count} comment${l.comments_count === 1 ? "" : "s"}`]
  if (l.versions_count > 1) parts.push(`v${l.versions_count}`)
  if (l.approved) parts.push(`approved${l.approved.by ? ` by ${l.approved.by}` : ""}`)
  return parts.join(" · ")
}

/** the addresses typed into a link's Email field: split on commas, semicolons, spaces and new lines, each once */
export const addresses = (text: string) => [...new Set(text.split(/[\s,;]+/).filter(Boolean))]

/** what raea-api answers a review link sent by email (mail/review-send.ts) */
export interface Sent {
  sent: number
  suppressed: number
  results: { to: string; status: "sent" | "suppressed" | "failed" }[]
}

const names = (l: string[]) => (l.length < 3 ? l.join(" and ") : `${l.slice(0, -1).join(", ")} and ${l[l.length - 1]}`)

/** "Sent to ana@example.com." or "Sent to 3 people.", then who got nothing and why */
export function sentLine(r: Sent): string {
  const of = (s: string) => r.results.filter((x) => x.status === s).map((x) => x.to)
  const [ok, off, failed] = [of("sent"), of("suppressed"), of("failed")]
  const out: string[] = []
  if (ok.length) out.push(`Sent to ${ok.length === 1 ? ok[0] : `${ok.length} people`}.`)
  if (off.length) out.push(`raea can't mail ${names(off)} (${off.length === 1 ? "they've" : "they've each"} turned off review links by email, or mail there bounced): send ${off.length === 1 ? "them" : "those"} the link yourself.`)
  if (failed.length) out.push(`${names(failed)} didn't go out. Try ${failed.length === 1 ? "it" : "them"} again.`)
  return out.join(" ")
}

/** a collaborator by the name they're known by: their GitHub login, or the email they were invited with */
export const whoIs = (c: Pick<Collaborator, "login" | "email">) => (c.login ? `@${c.login}` : c.email)
