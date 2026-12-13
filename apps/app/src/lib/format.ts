import demo from "virtual:raea-demo"

// the clock times are said against: a demo folder's (its world.json "now"), the mock world's in dev and tests (its
// items are dated around it), else this computer's. The fixed clock was once the only one, and every card the shipped app
// showed from after 24 Oct said "now".
// raea's window in development (blitz/dev.mjs) shows this computer's real items, so it keeps this computer's clock.
const FIXED = demo?.now
  ? Date.parse(demo.now)
  : import.meta.env.VITE_RAEA_CLOCK !== "real" && (import.meta.env.DEV || import.meta.env.MODE === "test")
    ? Date.parse("2026-10-24T12:00:00Z")
    : null
export const now = () => FIXED ?? Date.now()

/** "4m", "2h", "3d": how long ago, against the mock world's clock. */
export function ago(iso: string): string {
  const s = Math.max(0, (now() - Date.parse(iso)) / 1000)
  if (s < 60) return "now"
  if (s < 3600) return `${Math.floor(s / 60)}m`
  if (s < 86400) return `${Math.floor(s / 3600)}h`
  return `${Math.floor(s / 86400)}d`
}

/** 0:03.2 style timecode. */
export function timecode(t: number, tenths = false): string {
  const m = Math.floor(t / 60)
  const s = t - m * 60
  const whole = Math.floor(s)
  const tail = tenths ? `.${Math.floor((s - whole) * 10)}` : ""
  return `${m}:${String(whole).padStart(2, "0")}${tail}`
}

export function bytes(n: number): string {
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}
