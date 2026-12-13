// A sound placed on the timeline plays where it was placed (raea docs/timeline.feature TL8b, TL4c): each clip that
// carries a project attachment (a recording made here), a sound file of the project's added from Media (TL3j) or a
// film's own sound taken out onto a sound track is a player of its own, in step with the playhead, at the clip's level and pace. Footage whose sound was taken out
// plays silent. A composition's sounds are in its draft, so this is for a film cut here.
import { useEffect, useRef } from "react"
import { hostUrl } from "@/host"
import { mediaUrl } from "@/model/data"
import { hushed } from "@/ui/Volume"
import { workspaceNameOf } from "@/model/workspace"
import { type Clip, end, type Frames, speedOf, type Timeline } from "./sdk"

/** The clips that play a sound of their own: on a track that isn't muted, not turned off, with a recording's
 *  attachment, a sound file of the project's, or (with the film there to play it from) the film's own sound taken
 *  out of footage. */
export function recorded(t: Timeline | undefined, film?: string): Clip[] {
  return t ? t.tracks.filter((k) => !k.muted).flatMap((k) => k.clips.filter((c) => !c.off && (typeof c.props?.attachment === "string" || (c.kind === "audio" && typeof c.props?.path === "string") || (!!film && typeof c.props?.of === "string" && c.in !== undefined)))) : []
}

/** Where a file of the project's is served from (host/assets.ts). */
export const fileUrl = (project: string, rel: string) => hostUrl(`/host/asset?${new URLSearchParams({ workspace: workspaceNameOf(project), project, path: rel })}`)

/** Where a clip's own sound is served from, before anything done to it here: the film's (taken out of its footage),
 *  a sound file of the project's, or a recording attached in it; null where it has none this page can play. */
export function ownSoundUrl(c: Clip, project: string | undefined, film: string | undefined): string | null {
  if (typeof c.props?.of === "string") return film ? mediaUrl(film) : null
  if (!project) return null
  if (typeof c.props?.path === "string") return fileUrl(project, c.props.path)
  if (typeof c.props?.attachment === "string") return hostUrl(`/host/attachment?${new URLSearchParams({ workspace: workspaceNameOf(project), project, name: c.props.attachment })}`)
  return null
}

/** What a clip's sound plays: its copy with the noise reduced or the voice changed (TL8d), when it has one; else its own. */
export function soundUrl(c: Clip, project: string | undefined, film: string | undefined): string | null {
  return project && typeof c.props?.voiced === "string" && c.props.voiced ? fileUrl(project, c.props.voiced) : ownSoundUrl(c, project, film)
}

/** Where in its file a clip's sound is at `frame` of the timeline, in seconds; null while it plays backward (an
 *  audio element plays forward only, so a reversed sound is left silent). */
export function soundAt(c: Clip, frame: Frames, fps: number): number | null {
  if (c.reverse) return null
  return ((c.in ?? 0) + (frame - c.start) * (c.curve ? 1 : speedOf(c))) / fps
}

/** Whether the footage under `frame` on the main track had its sound taken out: the film's own player is silent there. */
export const silentAt = (t: Timeline | undefined, frame: Frames): boolean =>
  !!t?.tracks.some((k) => k.kind === "main" && k.clips.some((c) => c.muted && c.start <= frame && frame < end(c)))

export function useClipSounds(t: Timeline | undefined, frame: Frames, playing: boolean, project: string | undefined, film?: { media: string | undefined; video?: React.RefObject<HTMLVideoElement | null> }) {
  // each clip's player and what it plays: a clip whose sound is changed (TL8d) gets a new one
  const els = useRef(new Map<string, { el: HTMLAudioElement; src: string }>())
  const clips = recorded(t, film?.media).filter((c) => typeof c.props?.of === "string" || !!project)
  const fps = t?.fps ?? 30
  // the film's own sound off over footage whose sound was taken out, and back as the person set it after: the
  // player keeps its level and reads the hush each time it sets it (ui/Volume.tsx)
  const held = useRef<{ el: HTMLMediaElement; was: boolean } | null>(null)
  const quiet = silentAt(t, frame)
  useEffect(() => {
    const v = film?.video?.current
    if (quiet && v && !held.current) {
      held.current = { el: v, was: v.muted }
      hushed.add(v)
      v.muted = true
    } else if (!quiet && held.current) {
      hushed.delete(held.current.el)
      held.current.el.muted = held.current.was
      held.current = null
    }
  }, [quiet, film?.video])
  useEffect(() => {
    const src = new Map(clips.map((c) => [c.id, soundUrl(c, project, film?.media)]))
    for (const [id, had] of els.current) {
      if (src.get(id) === had.src) continue
      had.el.pause()
      els.current.delete(id)
    }
    for (const c of clips) {
      const inside = frame >= c.start && frame < end(c)
      const at = soundAt(c, frame, fps)
      let el = els.current.get(c.id)?.el
      if (!inside || !playing || at === null) {
        if (el && !el.paused) el.pause()
        continue
      }
      // made when it first plays, as an <audio> element (raea's window has no Audio constructor); where none can be
      // made, the timeline plays on without that sound rather than failing
      if (!el) {
        const url = src.get(c.id)
        const made = url ? soundElement(url) : null
        if (!made) continue
        el = made
        els.current.set(c.id, { el, src: url! })
      }
      try {
        el.volume = Math.min(1, Math.max(0, c.volume ?? 1))
        el.playbackRate = c.curve ? 1 : Math.min(4, Math.max(0.25, speedOf(c)))
        if (Math.abs(el.currentTime - at) > 0.25) el.currentTime = at
        if (el.paused) void el.play()?.catch(() => undefined)
      } catch {
        // a player that can't take these leaves this sound out
      }
    }
  })
  useEffect(
    () => () => {
      for (const { el } of els.current.values()) el.pause()
      els.current.clear()
      if (held.current) {
        hushed.delete(held.current.el)
        held.current.el.muted = held.current.was
        held.current = null
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )
}

/** An <audio> element playing `src`, or none where the page can't make one. */
function soundElement(src: string): HTMLAudioElement | null {
  try {
    const el = document.createElement("audio")
    el.preload = "auto"
    el.src = src
    return el
  } catch {
    return null
  }
}
