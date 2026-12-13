// A plugin's lane on the timeline (Shane 11-12: "make sure the timeline in watch mode has an SDK for building plugins
// and new ways to visualize things"). A package's manifest names a "lane" contribution (plugins/manifest.ts); once it's
// installed and on, both lanes' pickers offer it beside Frames, Sound and the rest, and picked, its .tsx runs in its
// own sandboxed frame the size of the lane. It reads the render through @raea/app's useLane() (artifacts/bridge.ts):
// the length, the filmstrip, the loudness, the motion, the cuts, the captions, the words, the critique's checks and
// the comments, the same data the built-in lanes draw, and the playhead as it moves. It only draws: the strip over it
// keeps the pointer, so scrubbing, the menu and comments work the same on every lane.
import { useEffect, useMemo, useRef } from "react"
import type { LaneFilm, PageMessage } from "@/artifacts/protocol"
import { mediaUrl } from "@/model/data"
import type { Note } from "@/model/types"
import type { Contributed } from "@/plugins/installed"
import { PluginFrame } from "@/plugins/PluginFrame"
import type { Item } from "@/model/types"
import type { Film, Mark } from "./film"

const absolute = (u: string) => new URL(u, location.href).href

export interface PluginLaneProps {
  c: Contributed
  item: Item
  project: { id: string; name: string }
  media: string
  film: Film
  marks: Mark[]
  notes: (Note & { resolved?: boolean })[]
  duration: number
  width: number
  height: number
  tall: boolean
  time: number
  playing: boolean
}

/** What a lane plugin is given: the film as the host has read it so far, in the protocol's terms. */
export function laneFilm(p: Omit<PluginLaneProps, "c" | "item" | "project" | "time" | "playing">): LaneFilm {
  const f = p.film
  return {
    url: absolute(mediaUrl(p.media)),
    duration: p.duration,
    size: { width: Math.round(p.width), height: p.height, tall: p.tall },
    ...(f.thumbs && { frames: { url: absolute(f.thumbs.url), count: f.thumbs.count, w: f.thumbs.w, h: f.thumbs.h, cols: f.thumbs.cols ?? f.thumbs.count } }),
    ...(f.peaks && { peaks: f.peaks }),
    ...(f.motion && { motion: f.motion }),
    ...(f.cuts && { cuts: f.cuts }),
    ...(f.captions && { captions: f.captions.map(({ text, start, end }) => ({ text, start, end })) }),
    ...(f.words && { words: f.words.map(({ text, start, end }) => ({ text, start, end })) }),
    checks: p.marks,
    notes: p.notes.flatMap((n) => (n.pin?.kind === "time" ? [{ t: n.pin.t, ...(n.pin.to !== undefined && { to: n.pin.to }), text: n.text, resolved: !!n.resolved }] : n.pin?.t !== undefined ? [{ t: n.pin.t, text: n.text, resolved: !!n.resolved }] : [])),
  }
}

export function PluginLane({ c, item, project, time, playing, ...rest }: PluginLaneProps) {
  const inbox = useRef<((m: PageMessage) => void) | null>(null)
  const film = useMemo(() => laneFilm(rest), [rest.media, rest.film, rest.marks, rest.notes, rest.duration, rest.width, rest.height, rest.tall]) // eslint-disable-line react-hooks/exhaustive-deps -- the parts, not the object
  const latest = useRef(film)
  latest.current = film
  const answer = useMemo(() => () => latest.current, [])
  // the frame is told as more is read, as it resizes, and as the playhead moves
  useEffect(() => inbox.current?.({ type: "raea:lane", film }), [film])
  useEffect(() => inbox.current?.({ type: "raea:lane", t: time, playing }), [time, playing])
  return (
    <div className="pointer-events-none absolute inset-0" data-testid={`plugin-lane-${c.plugin}-${c.id}`}>
      <PluginFrame c={c} project={project} item={item} lane={answer} inbox={inbox} className="size-full" />
    </div>
  )
}
