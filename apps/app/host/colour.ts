// A colour picked from the picture (raea docs/timeline.feature TL7h): CapCut's chroma key takes its colour from the
// clip's frame where the picker is put. The player's picture is the film, or a project's file laid over it, so the
// frame is read from that file where the player is in it (`raea media still`), never from the screen (raea's window
// has no canvas to read), and before the key is drawn. The colour is the mean of a small round patch, so one noisy
// pixel of a green screen doesn't set it.
import { existsSync, mkdtempSync, rmSync, statSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { inside } from "./assets.ts"
import { pngPixels, raea } from "./media.ts"
import { existingProjectDir } from "./projects.ts"
import { osWords } from "../src/lib/machine.ts"

/** The file a picture or a sound the player plays comes from, by its URL there: the feed's media (/media/...), a
 *  project's file (/host/asset?workspace&project&path) or a recording attached in it (/host/attachment?...&name);
 *  null for anything else. */
export async function fileOfUrl(url: string, media: string, dirOf: (workspace: string, project: string) => Promise<string | null> = existingProjectDir): Promise<string | null> {
  const u = new URL(url, "http://host")
  // on the web the page reaches this computer through the relay (src/host.ts hostUrl): its path is this host's after that
  const at = u.pathname.replace(/^\/v1\/nodes\/[^/]+(?=\/(?:host|media)\/)/, "")
  const isFile = (f: string) => existsSync(f) && statSync(f).isFile()
  if (at.startsWith("/media/")) {
    // the feed's own media: a file under its folder, never outside it
    const file = path.resolve(media, decodeURIComponent(at.slice("/media/".length)))
    return file.startsWith(path.resolve(media) + path.sep) && isFile(file) ? file : null
  }
  if (at !== "/host/asset" && at !== "/host/attachment") return null
  const q = u.searchParams
  const dir = await dirOf(q.get("workspace") ?? "", q.get("project") ?? "").catch(() => null)
  if (!dir) return null
  if (at === "/host/asset") return inside(dir, q.get("path") ?? "")
  // a recording: by its name in attachments/, never a path
  const name = path.basename(q.get("name") ?? "")
  const file = path.join(dir, "attachments", name)
  return name && !name.startsWith(".") && isFile(file) ? file : null
}

const hex = (n: number) => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, "0")

/** The mean colour of a picture's pixels within `r` of the point at (`x`, `y`), each a share of its width and height
 *  (0 to 1), as #rrggbb. */
export function colourOfPixels(p: { w: number; h: number; ch: number; data: Buffer }, x: number, y: number, r: number): string {
  const cx = Math.min(p.w - 1, Math.max(0, Math.floor(x * p.w))), cy = Math.min(p.h - 1, Math.max(0, Math.floor(y * p.h)))
  const sum = [0, 0, 0]
  let n = 0
  for (let j = Math.max(0, cy - r); j <= Math.min(p.h - 1, cy + r); j++)
    for (let i = Math.max(0, cx - r); i <= Math.min(p.w - 1, cx + r); i++) {
      if ((i - cx) ** 2 + (j - cy) ** 2 > r * r) continue
      const at = (j * p.w + i) * p.ch
      // grey has one value for all three
      for (let c = 0; c < 3; c++) sum[c] += p.data[at + (p.ch < 3 ? 0 : c)]
      n++
    }
  return `#${sum.map((s) => hex(s / n)).join("")}`
}

export interface ColourAsk {
  /** the picture's URL in the player (its video's or still's src) */
  url: string
  /** where the player is in it, in seconds (a still: 0) */
  at: number
  /** the point, a share of the picture's width from its left */
  x: number
  /** and of its height from its top */
  y: number
}

/** POST /host/colour: the colour of the picture at a point, where the player is in it. */
export async function colourAt(b: ColourAsk, media: string, deps: { fileOf?: typeof fileOfUrl; still?: (file: string, at: number, out: string) => Promise<unknown> } = {}): Promise<{ color: string }> {
  const { url, at, x, y } = b ?? ({} as ColourAsk)
  if (typeof url !== "string" || ![at, x, y].every((n) => typeof n === "number" && Number.isFinite(n))) throw new Error("a colour is asked as { url, at, x, y }")
  if (x < 0 || x > 1 || y < 0 || y > 1) throw new Error(`that point (${x}, ${y}) is off the picture`)
  const file = await (deps.fileOf ?? fileOfUrl)(url, media)
  if (!file) throw new Error(osWords(`${url} isn't a picture on this Mac`))
  const dir = mkdtempSync(path.join(os.tmpdir(), "raea-colour-"))
  try {
    const png = path.join(dir, "frame.png")
    await (deps.still ?? ((f, s, o) => raea(["media", "still", f, "--at", s.toFixed(3), "-o", o])))(file, Math.max(0, at), png)
    const p = pngPixels(png)
    // CapCut's picker is a small ring: about a 90th of the picture's shorter side across
    return { color: colourOfPixels(p, x, y, Math.max(1, Math.round(Math.min(p.w, p.h) / 180))) }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
