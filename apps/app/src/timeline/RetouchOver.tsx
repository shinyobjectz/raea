// A film cut here shows a retouched clip's copy in its place (raea docs/timeline.feature TL7n): the copy the host made
// (host/retouch.ts) plays over the film's picture, in step with the playhead and silent (the film is heard), in the
// picture's box and wearing the look the player gives the picture (its placement, mask, cutout and Adjust, copied off
// it as they change). Only once the copy has the frame under the playhead does the film's own picture go (its
// data-retouched, src/index.css), so a copy still loading shows the film as shot, never a gap. A clip coming on within
// a second has its copy loaded at its first frame ahead of it.
import { type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { inCopy, retouchedOf } from "./retouching"
import { type Clip, end, type Frames, showing, type Timeline } from "./sdk"
import { fileUrl } from "./sounds"

/** The main track's retouched clips on at `frame` or coming on within `ahead` frames of it. */
export function retouchedNear(t: Timeline | undefined, frame: Frames, ahead: Frames): Clip[] {
  const main = t?.tracks.find((k) => k.kind === "main")
  if (!main || main.hidden) return []
  return main.clips.filter((c) => !c.off && retouchedOf(c) && c.start - ahead <= frame && frame < end(c))
}

export function RetouchOver({ video, t, frame, playing, project }: { video?: RefObject<HTMLVideoElement | null>; t: Timeline | undefined; frame: Frames; playing: boolean; project: string | undefined }) {
  const v = video?.current
  const f = Math.round(frame)
  const near = t ? retouchedNear(t, f, Math.round(t.fps)) : []
  // a box of its own just after the film's picture: over it, under the project's files drawn over the film
  const holder = useMemo(() => (typeof document === "undefined" ? null : document.createElement("div")), [])
  const has = !!(v && holder && near.length && project && t)
  useLayoutEffect(() => {
    if (!has || !v || !holder) return
    holder.className = "pointer-events-none absolute overflow-hidden"
    holder.dataset.testid = "retouch-over"
    v.insertAdjacentElement("afterend", holder)
    // the picture's own box (before its look's transform, which the copy wears too)
    const place = () => Object.assign(holder.style, { left: `${v.offsetLeft}px`, top: `${v.offsetTop}px`, width: `${v.offsetWidth}px`, height: `${v.offsetHeight}px` })
    place()
    const seen = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(place)
    seen?.observe(v)
    return () => {
      seen?.disconnect()
      holder.remove()
    }
  }, [has, v, holder])
  if (!has || !v || !holder || !t || !project) return null
  const here = showing(t, f)
  return createPortal(
    near.map((c) => {
      const on = here?.clip.id === c.id
      return <RetouchCopy key={c.id} v={v} c={c} on={on} source={on ? here!.source / t.fps : (c.in ?? 0) / t.fps} rate={on ? here!.rate : 0} fps={t.fps} playing={playing && on} project={project} />
    }),
    holder,
  )
}

function RetouchCopy({ v, c, on, source, rate, fps, playing, project }: { v: HTMLVideoElement; c: Clip; on: boolean; /** the second of the clip's file to show */ source: number; rate: number; fps: number; playing: boolean; project: string }) {
  const ref = useRef<HTMLVideoElement>(null)
  const r = retouchedOf(c)!
  const at = inCopy(r, source, fps)
  const [has, setHas] = useState(false)
  // seen or not, kept through the look copied over its style
  const seen = useRef(false)
  // the look the player gives the film's picture, as it changes
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const copy = () => {
      el.style.cssText = v.style.cssText
      Object.assign(el.style, { position: "absolute", left: "0", top: "0", width: "100%", height: "100%", objectFit: getComputedStyle(v).objectFit || "contain", visibility: seen.current ? "" : "hidden" })
    }
    copy()
    const changes = new MutationObserver(copy)
    changes.observe(v, { attributes: true, attributeFilter: ["style", "class"] })
    return () => changes.disconnect()
  }, [v])
  // in step with the playhead: seeked to its frame while still or played backward, played at its pace while the film
  // plays; again once it has loaded, since a seek before it knows its length is lost
  const sync = () => {
    const el = ref.current
    if (!el || at === null) return
    try {
      const forward = playing && rate > 0
      el.playbackRate = forward ? Math.min(4, Math.max(0.25, rate)) : 1
      if (!forward) {
        if (!el.paused) el.pause()
        if (Math.abs(el.currentTime - at) > 0.5 / fps) el.currentTime = at
        return
      }
      if (Math.abs(el.currentTime - at) > 0.25) el.currentTime = at
      if (el.paused) void el.play()?.catch(() => undefined)
    } catch {
      // a player that can't take these shows the film as shot
    }
  }
  useEffect(sync)
  // whether it holds the frame under the playhead: only then is it seen instead of the film
  const check = () => {
    const el = ref.current
    setHas(!!el && at !== null && el.readyState >= 2 && (playing || Math.abs(el.currentTime - at) <= 1.5 / fps))
  }
  useEffect(check)
  const shown = on && has && at !== null
  useLayoutEffect(() => {
    seen.current = shown
    if (ref.current) ref.current.style.visibility = shown ? "" : "hidden"
    if (!shown) return
    v.dataset.retouched = r.path
    return () => {
      if (v.dataset.retouched === r.path) delete v.dataset.retouched
    }
  }, [shown, v, r.path])
  useEffect(() => () => ref.current?.pause(), [])
  return (
    <video
      ref={ref}
      src={fileUrl(project, r.path)}
      muted
      playsInline
      preload="auto"
      onLoadedMetadata={sync}
      onLoadedData={() => (sync(), check())}
      onSeeked={check}
      onTimeUpdate={check}
      data-copy={r.path}
      data-at={at === null ? undefined : at.toFixed(3)}
      data-shown={shown ? "" : undefined}
      data-testid={`retouch-copy-${c.id}`}
    />
  )
}
