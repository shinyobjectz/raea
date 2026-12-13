// A clip's picture held steady (raea docs/timeline.feature TL7k, CapCut's Stabilize): the moves the host found for it
// (host/stabilise.ts), a file of the project's read once, worn by the player under the clip's own placement, so its
// position, scale, turn and keys move the steadied picture.
import { useKept } from "./kept"
import { type Clip, type Frames, speedOf, type Timeline } from "./sdk"

/** As host/shake.ts writes it: for each frame of the source from `from`, [x, y, turn] (shares of the frame, degrees),
 *  and one zoom for the whole clip. */
export interface Steady {
  level: string
  fps: number
  from: number
  at: [number, number, number][]
  zoom: number
}

export { STEADY_LEVELS } from "./steadyLevels"

/** The file of a clip's kept moves, when it is held steady. */
export const steadyPath = (c: Clip): string | undefined => (typeof c.props?.stabilised === "string" && c.props.stabilised ? c.props.stabilised : undefined)

const isSteady = (x: unknown): x is Steady => !!x && typeof x === "object" && Array.isArray((x as Steady).at) && typeof (x as Steady).zoom === "number"

/** The kept moves of every clip held steady in `t`, each read once; the map fills as they come. */
export function useSteadies(project: string | undefined, t: Timeline | undefined): Map<string, Steady> {
  return useKept(project, t ? t.tracks.flatMap((k) => k.clips.map(steadyPath).filter((p): p is string => !!p)) : [], isSteady)
}

/** Where a clip is in its source `into` frames from its start, in seconds, a timeline at `fps` (backward from its end
 *  when it plays reversed). */
export function sourceSeconds(c: Clip, into: Frames, fps: number): number {
  const pace = c.curve ? 1 : speedOf(c)
  const shows = c.shows ?? c.length * pace
  return ((c.in ?? 0) + (c.reverse ? Math.max(0, shows - 1 - into * pace) : into * pace)) / fps
}

/** The move that holds the clip's picture steady `into` frames from its start, as CSS to put after its own placement
 *  (so it is applied first); "" with none. A frame outside what was read holds the nearest one's move. */
export function steadyStyle(c: Clip, into: Frames, fps: number, st: Steady | undefined): string {
  if (!st || !Array.isArray(st.at) || !st.at.length) return ""
  const f = Math.round(sourceSeconds(c, into, fps) * st.fps) - st.from
  const [x, y, deg] = st.at[Math.max(0, Math.min(st.at.length - 1, f))]
  const r = (v: number) => Math.round(v * 1e4) / 1e4
  return `scale(${st.zoom}) translate(${r(x * 100)}%, ${r(y * 100)}%) rotate(${r(deg)}deg)`
}
