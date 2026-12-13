import { settled, type Post } from "./client"

// Publish's day arithmetic, in the viewer's time zone: the line of time groups posts by day and labels each one.

export const DAY = 86_400_000

export const startOfDay = (ms: number) => {
  const d = new Date(ms)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}
export const anyMoving = (posts: Post[]) => posts.some((p) => !p.canceled_at && p.at <= Date.now() && !p.targets.every(settled))
/** "2026-11-12": a day's date where the viewer is (toISOString would give UTC's) */
export const ymd = (ms: number) => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}
/** "just now", "12m ago", "3h ago", "2d ago", then "4 Nov" in the viewer's own order */
export function ago(ms: number, now = Date.now()) {
  const m = Math.floor(Math.max(0, now - ms) / 60_000)
  if (m < 1) return "just now"
  if (m < 60) return `${m}m ago`
  if (m < 24 * 60) return `${Math.floor(m / 60)}h ago`
  if (m < 7 * 24 * 60) return `${Math.floor(m / 1440)}d ago`
  return new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short", ...(new Date(ms).getFullYear() === new Date(now).getFullYear() ? {} : { year: "numeric" }) })
}
