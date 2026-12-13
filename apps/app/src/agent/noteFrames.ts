// The picture each note was written on, for the agent it goes to (Shane 11-16: "links or references to the timecodes
// with the note or annotation drawn on screen is available to the agent with a cache and delete when possible or at
// request"): the frame at the note's moment, with its marks and pin drawn on it, made by the host
// (host/note-frames.ts) and named in the note's message by its path. Only a note on the picture gets one: a pin in a
// scene's space, a box on the sound, or an item with no picture has none. Made in a few seconds or not at all: a note
// never waits longer for its picture.
import type { Item, NoteMark, Pin } from "@/model/types"

export interface Framed {
  path: string
  /** marks or a pin were drawn on it */
  drawn: boolean
}

const WAIT_MS = 3000

/** What the host is asked for a pin, or nothing when the pin isn't on the picture. */
export function frameAsk(item: Pick<Item, "type" | "media">, pin: Pin | undefined): { media: string; at: number; marks: NoteMark[]; pin?: [number, number] } | null {
  if (!pin) return null
  const shot = item.type === "look" && pin.t !== undefined ? item.media?.[pin.t] : undefined
  const m = shot ?? item.media?.[0]
  if (!m?.path || m.kind === "audio") return null
  const at = shot || m.kind === "image" ? 0 : (pin.t ?? 0)
  if (pin.kind === "time") return pin.marks?.some((k) => k.on === "sound") ? null : { media: m.path, at, marks: [] }
  if (pin.space) return null
  return { media: m.path, at, marks: (pin.marks ?? []).filter((k) => k.on !== "sound"), pin: [pin.x, pin.y] }
}

/** Each note's picture, by its id (a comment's or the note's own), for those on the picture; the rest are left out. */
export async function framesFor(item: Pick<Item, "id" | "type" | "media">, asks: { id: string; pin?: Pin }[], wait = WAIT_MS): Promise<Record<string, Framed>> {
  const out: Record<string, Framed> = {}
  await Promise.all(
    asks.map(async ({ id, pin }) => {
      const a = frameAsk(item, pin)
      if (!a) return
      const made = fetch("/host/make", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "note-frame", item: item.id, comment: id, ...a }) })
        .then((r) => (r.ok ? (r.json() as Promise<{ path?: string }>) : undefined))
        .catch(() => undefined)
      const r = await Promise.race([made, new Promise<undefined>((ok) => setTimeout(ok, wait))])
      if (r?.path) out[id] = { path: r.path, drawn: a.marks.length > 0 || !!a.pin }
    }),
  )
  return out
}

/** How the agent is told where a note's picture is, by its id */
export function frameRefs(frames: Record<string, Framed>): Record<string, string> {
  return Object.fromEntries(Object.entries(frames).map(([id, f]) => [id, `${f.drawn ? "the picture there, with what was drawn on it" : "the frame there"}: ${f.path}`]))
}

/** Settled comments' pictures removed (store.tsx): their item and comment ids. */
export function forgetFrames(frames: { item: string; comment: string }[]) {
  if (!frames.length) return
  void fetch("/host/make", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "note-frames-forget", frames }) }).catch(() => {})
}
