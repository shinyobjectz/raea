// What the API answers, in the shapes the Worker (src/harness) and the dashboard's stand-in API (mock.ts) both type by.
// They live here, with the dashboard, so the dashboard imports nothing of the Worker: the Worker imports these.
// Plain types and one rule, no imports.

/** an owner or an admin: may change the workspace (the Worker's people.ts exports it from here) */
export const isAdmin = (r: string | null | undefined) => r === "owner" || r === "admin"

/** who something waits on, or who is in a project's loop (the Worker's projects.ts Assignee): an email address, a
 *  person in a tool, one of the workspace's agents, or an outside agent as `<its name>:<the member's email>` */
export interface Party {
  via: "email" | "slack" | "asana" | "linear" | "agent" | "mcp"
  id: string
  name?: string
}
/** who is looking (the Worker's people.ts Viewer, the part the homepage reads) */
export interface Me {
  role: "owner" | "admin" | "member"
  /** "key" a workspace key or the staff key; "session" a person signed in */
  kind: "key" | "session"
  email: string | null
}
/** a file as a page shows it (the Worker's pages.ts Shown) */
export interface Shown {
  url: string
  name: string
  type: "video" | "image" | "audio" | "doc" | "link" | "deck"
}
/** a review comment as an entry lists it (the Worker's reviews.ts Comment, the fields a card draws) */
export interface CommentLine {
  id: string
  name: string
  body: string
  /** its pin: seconds into a video */
  t: number | null
  /** written by the team, not a guest */
  owner: boolean
  created_at: number
}

// ---- the inbox's entries (the Worker's inbox.ts builds them; bands.ts sorts them into the homepage's bands) ----

export type EntryKind = "check" | "drafts" | "failed" | "stopped" | "comments" | "alert" | "delivered" | "working" | "sent" | "round"
export interface Entry {
  id: string
  kind: EntryKind
  /** it needs a person (Needs you); false: Done, or Working */
  open: boolean
  at: number
  project: string | null
  client: string | null
  agent: string | null
  /** shown from outside: the tool that showed it ("Claude Code"), drawn in place of the agent */
  poster?: string
  title: string
  step?: string
  stage?: { key: string; name: string; color: string } | null
  summary?: string
  /** which time it stopped here (v2 is the second) */
  version?: number
  report?: number
  media?: Shown[]
  /** links that aren't files to look at in place (a doc, a page) */
  links?: string[]
  /** what a stop asks of you, from its brief card (the Worker's brief-card.ts): the cut count as raea checked it, and how many of the
   *  brief's rules are short and how many questions are still to answer; the feed's card says it in one line */
  ask?: { count: string | null; countShort: boolean; short: number; open: number }
  comments?: { count: number; open: number; unsent: number; latest: CommentLine[] }
  files?: { id: string; name: string; type: string; url: string | null; status: string }[]
  text?: string
  review_url?: string
  views?: { count: number; last: { name: string; at: number } | null }
  cleared_at?: number | null
  /** a round that was answered (kind "round"): what was said, and by whom */
  answer?: "approved" | "changes" | "seen"
  note?: string
  by?: string[]
  /** a check shown only to be looked at, or one that asks to choose (Report.intent) */
  intent?: "fyi" | "choose"
  /** a choice's options, each with what it shows (apps/dashboard/docs/home.feature HM5b); recommended: the agent's own pick */
  options?: { label: string; recommended: boolean; media: Shown[] }[]
  /** only with ?hidden=1: it's hidden from the feed */
  hidden?: boolean
  /** who it waits on (apps/dashboard/docs/home.feature HM1b): a stop's waiting.on, else the project's assignee; null its owners and admins */
  on?: Party | null
}
