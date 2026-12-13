// A clip's auto cutout (raea docs/timeline.feature TL7l, CapCut's Auto cutout): the mattes Vision made of its frames
// (host/matte.ts), each a PNG of the project's whose alpha is what is kept, worn as the top layer of its picture's mask,
// so it cuts into the clip's own mask (TL7f) and never adds to it. The next few are fetched ahead while it plays.
import { useKept } from "./kept"
import type { Clip, Frames, Timeline } from "./sdk"
import { fileUrl } from "./sounds"
import { sourceSeconds } from "./steady"

/** As host/matte.ts writes it: matte i is `${dir}/m{i + 1, five digits}.png`, for frame from + i * every at `fps`. */
export interface Mattes {
  kind: string
  fps: number
  from: number
  every: number
  count: number
  dir: string
}

/** What can be cut out: a person (macOS 12), the picture's subject, whatever it is (macOS 14), or what is brushed
 *  over on the picture, followed through the clip (TL7m, macOS 14). */
export const MATTE_KINDS = [
  { kind: "person", title: "Person", says: "the people in it, hair and all" },
  { kind: "subject", title: "Subject", says: "what the picture is of: a person, a pet, a thing" },
  { kind: "brushed", title: "Brushed…", says: "what you brush over on the picture, followed through the clip" },
] as const

/** The index of a clip's mattes, when it is cut out. */
export const mattePath = (c: Clip): string | undefined => (typeof c.props?.matted === "string" && c.props.matted ? c.props.matted : undefined)

const isMattes = (x: unknown): x is Mattes => !!x && typeof x === "object" && typeof (x as Mattes).dir === "string" && (x as Mattes).count > 0

/** The mattes' index of every clip cut out in `t`, each read once. */
export function useMattes(project: string | undefined, t: Timeline | undefined): Map<string, Mattes> {
  return useKept(project, t ? t.tracks.flatMap((k) => k.clips.map(mattePath).filter((p): p is string => !!p)) : [], isMattes)
}

/** The matte the clip wears `into` frames from its start (a timeline at `fps`): its source frame's, or the nearest
 *  one matted. */
export function matteFile(c: Clip, into: Frames, fps: number, m: Mattes): string {
  const f = Math.round(sourceSeconds(c, into, fps) * m.fps) - m.from
  const i = Math.max(0, Math.min(m.count - 1, Math.round(f / Math.max(1, m.every))))
  return `${m.dir}/m${String(i + 1).padStart(5, "0")}.png`
}

/** A clip's mask style (TL7f's CSS, in React's names) with its matte as the top layer, cutting into what is under it:
 *  intersected with its shape, or with its shape taken out of a solid layer when that is inverted. */
export function withMatte(s: Record<string, string>, url: string | undefined): Record<string, string> {
  if (!url) return s
  const m = `url("${url}")`
  const under = s.maskImage
  const inverted = s.maskComposite === "exclude"
  return {
    ...s,
    WebkitMaskImage: under ? `${m}, ${s.WebkitMaskImage ?? under}` : m,
    maskImage: under ? `${m}, ${under}` : m,
    WebkitMaskSize: "100% 100%",
    maskSize: "100% 100%",
    WebkitMaskRepeat: "no-repeat",
    maskRepeat: "no-repeat",
    ...(under ? { WebkitMaskComposite: inverted ? "source-in, xor" : "source-in", maskComposite: inverted ? "intersect, exclude" : "intersect" } : {}),
  }
}

// mattes fetched ahead, the newest kept (an <img> each, made as raea's window makes elements, never in the page)
const ahead: HTMLImageElement[] = []
const AHEAD = 12, HELD = 48

/** The next mattes the clip will wear from `into`, fetched now so the picture doesn't wait for them. */
export function fetchAhead(project: string, c: Clip, into: Frames, fps: number, m: Mattes) {
  if (typeof document === "undefined") return
  for (let k = 1; k <= AHEAD; k++) {
    if (into + k >= c.length) break
    const src = fileUrl(project, matteFile(c, into + k, fps, m))
    if (ahead.some((img) => img.dataset.src === src)) continue
    try {
      const img = document.createElement("img")
      img.dataset.src = src
      img.src = src
      ahead.push(img)
      if (ahead.length > HELD) ahead.shift()
    } catch {
      // where none can be made, each matte is fetched when it is worn
    }
  }
}
