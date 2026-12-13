// The picture a note was written on, kept for the agent the note goes to: the frame at its moment with what the person
// drew on it (note-draw.ts), one PNG a comment in the store's note-frames (preview/proxies.ts KEPT "notes"), named by
// item and comment so the next send of the same comment draws it again in place. The agent is given its path with the
// note (src/agent/noteFrames.ts). A comment's picture goes when the comment is settled (done or resolved, src/store.tsx),
// with the store's other kept frames at its limit, or by hand (Settings › General › Light copies › Clear).
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import { raea, pngPixels } from "./media.ts"
import { drawMarks, encodePng, type Mark, type Point } from "./note-draw.ts"
import { keptDir } from "./preview/proxies.ts"

const VIDEO = /\.(mp4|mov|m4v|webm|mkv)$/i
const safe = (s: string) => s.replace(/[^\w.-]+/g, "_").slice(0, 80)
const fileOf = (item: string, comment: string) => path.join(keptDir("notes"), `${safe(item)}--${safe(comment)}.png`)

export interface NoteFrameAsk {
  item: string
  comment: string
  /** seconds into a video; a still is the picture itself */
  at?: number
  marks?: Mark[]
  /** where the note's pin is, 0-1 of the frame */
  pin?: Point
}

/** The note's picture made (again) from `file`: its path, absolute, for the agent to open. */
export async function noteFrame(file: string, b: NoteFrameAsk): Promise<{ path: string }> {
  if (!existsSync(file)) throw new Error(`no picture at ${path.basename(file)}`)
  if (typeof b.item !== "string" || typeof b.comment !== "string" || !b.item || !b.comment) throw new Error("whose note? an item and a comment")
  const out = fileOf(b.item, b.comment)
  mkdirSync(path.dirname(out), { recursive: true })
  // a dot-name the store's listing skips until it's whole
  const part = path.join(path.dirname(out), `.${path.basename(out, ".png")}.${process.pid}`)
  const at = VIDEO.test(file) && Number.isFinite(b.at) && (b.at as number) > 0 ? (b.at as number) : 0
  try {
    await raea(["media", "still", file, "--at", at.toFixed(3), "--width", "960", "-o", `${part}.still.png`])
    const marks = Array.isArray(b.marks) ? b.marks.filter((m) => m && Array.isArray(m.points)) : []
    const pin = Array.isArray(b.pin) && b.pin.length === 2 ? b.pin : undefined
    writeFileSync(`${part}.png`, encodePng(drawMarks(pngPixels(`${part}.still.png`), marks, pin)))
    renameSync(`${part}.png`, out)
  } finally {
    rmSync(`${part}.still.png`, { force: true })
    rmSync(`${part}.png`, { force: true })
  }
  return { path: out }
}

/** Settled notes' pictures removed: how many were there. */
export function forgetNoteFrames(frames: unknown): { removed: number } {
  let removed = 0
  for (const f of Array.isArray(frames) ? frames : []) {
    const { item, comment } = (f ?? {}) as { item?: unknown; comment?: unknown }
    if (typeof item !== "string" || typeof comment !== "string") continue
    const file = fileOf(item, comment)
    if (!existsSync(file)) continue
    rmSync(file, { force: true })
    removed++
  }
  return { removed }
}
