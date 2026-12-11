// The render pack: what the render itself found as it drew (its manifest's `findings`: a missing font, clipping, a part
// out of place or under its planned detail, light that jumps, a frame drawn empty), held to the deliverable it made.
// Read, never measured again: the render's end checks saw every frame as it was drawn, which nothing after it can do
// as cheaply (12-04, Shane: "fix how every agent checks its work": one check, after the render, everything else
// reusing it). One line a kind of finding: its first, and how many more like it.
import { check, type Finding, found, readFinding } from "raea/check"
import type { FileFacts } from "../facts.ts"
import { bookkeeping } from "./naming.ts"

/** what the floor pack measures again on the video itself (the app's UI zones): read there, not twice, when the floor
 *  pack runs; a goal without it (rules, a scene, a playable) keeps the render's own line (12-06: a desktop title card's
 *  render found SUNMELT in the right-hand button zone, and its kept check said nothing) */
const MEASURED_AGAIN = new Set(["safe-area"])

/** the manifest's findings (a farm on an older raea writes them flat: readFinding reads both), one a kind: the first
 *  of each (by source and severity), with how many more there were */
export function renderFindings(manifest: unknown, floorRuns = true): Finding[] {
  const kept = (manifest as { findings?: unknown[] } | null)?.findings ?? []
  const all = kept.map((x) => readFinding(x, "raea render")).filter((x): x is Finding => !!x && x.severity !== "note")
  const firsts = new Map<string, { x: Finding; more: number }>()
  for (const x of all) {
    const k = x.source || "render"
    if (floorRuns && MEASURED_AGAIN.has(k)) continue
    const key = `${k} ${x.severity}`
    const had = firsts.get(key)
    if (had) had.more++
    else firsts.set(key, { x, more: 0 })
  }
  return [...firsts.values()].map(({ x, more }) => ({ ...x, what: `${x.source || "render"}: ${x.what}${more ? ` (and ${more} more like it)` : ""}` }))
}

const renderPack = (floorRuns: boolean) =>
  check<FileFacts>({ id: "render", text: "nothing the render's own end checks found", over: "file", at: ["render", "publish", "done"] }, async (f) => {
    if (!f.made || bookkeeping(f.path) || !f.manifest) return
    for (const x of renderFindings(f.manifest, floorRuns))
      found({ level: x.severity, says: x.what, fix: x.fix ?? undefined, frames: x.where.frames ?? undefined })
  })

/** beside the floor pack, which measures the app's UI zones on the video itself */
export default renderPack(true)
/** with no floor pack to measure them: the render's own UI-zone lines kept */
export const renderAlone = renderPack(false)
