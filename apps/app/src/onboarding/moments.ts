// Pro, offered after onboarding only where it's earned (raea docs/onboarding.feature OB8): once each, dismissible,
// never a modal over the feed, never during a render, at most one a day. The moments that exist today: this computer's own
// disk running low (under 10 GB free), and a second Mac on Free (raea-api refused linking it). Not raea storage: Free
// includes none, so a share of it means nothing (Shane, 11-09, retiring the "raea storage is almost full" card). The Mac asleep while on the web waits for
// cloud machines (AP4), and a second person mentioned waits for Team (ND5); they join this list when those ship.

export type Moment = "disk" | "second-mac"

export interface Facts {
  plan: "free" | "pro" | "team"
  /** this computer's free disk, in bytes; unknown when the host couldn't read it */
  diskFree?: number
  /** linking another computer was refused for the plan's one device */
  macRefused: boolean
  /** something is rendering right now */
  rendering: boolean
  /** onboarding finished (moments come after it) */
  onboarded: boolean
}

export interface Shown {
  /** each moment's last showing (ms); a moment is offered once */
  seen: Partial<Record<Moment, number>>
}

const DAY = 24 * 60 * 60 * 1000
/** under this much free on this computer, its disk is running low */
export const DISK_LOW = 10 * 1024 ** 3

/** The one moment to offer now, or none. */
export function moment(f: Facts, shown: Shown, now: number): Moment | null {
  if (f.plan !== "free" || !f.onboarded || f.rendering) return null
  const last = Math.max(0, ...Object.values(shown.seen).map((t) => t ?? 0))
  if (now - last < DAY) return null
  const earned: Moment[] = []
  if (f.diskFree !== undefined && f.diskFree < DISK_LOW) earned.push("disk")
  if (f.macRefused) earned.push("second-mac")
  return earned.find((m) => shown.seen[m] === undefined) ?? null
}
