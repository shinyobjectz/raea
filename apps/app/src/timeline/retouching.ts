// A clip's Retouch as its props hold it (raea docs/timeline.feature TL7n, CapCut's Retouch): the four amounts, and the
// retouched copy the host made of the part of its file it showed (host/retouch.ts), from `retouchFrom` to
// `retouchTo` seconds of that file. The player shows the copy where the clip's picture would be.
import type { Clip, Value } from "./sdk"

type Props = Record<string, Value | boolean>

export type RetouchKind = "smooth" | "brighten" | "slim" | "eyes"
export type Retouch = Record<RetouchKind, number>

export const RETOUCHES: { kind: RetouchKind; prop: string; title: string; says: string }[] = [
  { kind: "smooth", prop: "retouchSmooth", title: "Smooth", says: "evens the skin, its edges (a nostril, a lash line) kept sharp" },
  { kind: "brighten", prop: "retouchBrighten", title: "Brighten", says: "lifts the skin's light, the eyes, brows and lips left as they are" },
  { kind: "slim", prop: "retouchSlim", title: "Slim face", says: "draws the cheeks and jaw in toward the face's middle" },
  { kind: "eyes", prop: "retouchEyes", title: "Bigger eyes", says: "makes each eye a little bigger" },
]

/** The amounts in the clip's props, each 0 to 1 (none set is 0). */
export function retouchOf(p: Props | undefined): Retouch {
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0)
  return Object.fromEntries(RETOUCHES.map((r) => [r.kind, n(p?.[r.prop])])) as Retouch
}

/** The clip's retouched copy and the seconds of its file it holds, if it has one. */
export function retouchedOf(c: Clip): { path: string; from: number; to: number } | undefined {
  const p = c.props
  if (typeof p?.retouched !== "string" || !p.retouched) return undefined
  const from = typeof p.retouchFrom === "number" ? p.retouchFrom : 0
  return { path: p.retouched, from, to: typeof p.retouchTo === "number" ? p.retouchTo : Infinity }
}

/** Where in the copy the clip's file is at `seconds`, or none outside what it holds (the clip trimmed wider since). */
export function inCopy(r: { from: number; to: number }, seconds: number, fps: number): number | null {
  return seconds < r.from - 0.5 / fps || seconds > r.to + 0.5 / fps ? null : Math.max(0, seconds - r.from)
}

/** The props that put a retouch on (from the host's copy) or take it off. */
export function retouchProps(want: Retouch | undefined, made?: { path: string; from: number; to: number }): Props {
  return {
    ...Object.fromEntries(RETOUCHES.map((r) => [r.prop, want?.[r.kind] ?? 0])),
    retouched: made?.path ?? "",
    retouchFrom: made?.from ?? 0,
    retouchTo: made?.to ?? 0,
  }
}

/** The retouch said in words, for the edit sent to the agent. */
export function retouchSaid(p: Props | undefined): string {
  const r = retouchOf(p)
  const on = RETOUCHES.filter((x) => r[x.kind] > 0)
  if (typeof p?.retouched !== "string" || !p.retouched || !on.length) return "not retouched, its faces as shot"
  const amounts = `${on.map((x) => `${x.title.toLowerCase()} ${Math.round(r[x.kind] * 100)}`).join(", ")} (of 100)`
  // a composition's <Video> (its own file in its props): a copy of its whole file, which it now plays
  if (typeof p.file === "string")
    return `retouched (CapCut's Retouch): ${amounts}; its <Video> now plays ${p.retouched}, a copy of ${typeof p.steadied === "string" && p.steadied ? `its steadied copy ${p.steadied}` : p.file} with each frame's faces found by Apple's Vision and retouched by Core Image, the whole file with its own sound (its src says so with data-retouch-of and the amounts)`
  const from = typeof p.retouchFrom === "number" ? p.retouchFrom : 0, to = typeof p.retouchTo === "number" ? p.retouchTo : from
  return `retouched (CapCut's Retouch): ${amounts}; each frame's faces found by Apple's Vision and retouched by Core Image, the clip's picture shown from ${p.retouched}, the part of its file from ${from.toFixed(2)} s to ${to.toFixed(2)} s with its own sound`
}
