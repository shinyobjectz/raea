// A watch card's picture in a feed and the Inbox (Shane 11-11): its poster, a frame with something in it rather than
// the film's opening black (host/frames.ts posterOf; every render posted without a poster showed its first frame, and
// raea's window draws a video over HTTP as black), and, as the pointer moves across the card from left to right, the
// film scrubbed under it from its first frame to its last, with a line along the bottom saying how far. Nothing plays
// in the feed: a click opens the item.
import { useRef, useState, type CSSProperties, type PointerEvent, type SyntheticEvent } from "react"
import { tileFill } from "@/detail/strip/geometry"
import { cn } from "@/lib/cn"
import { timecode } from "@/lib/format"
import { usePosterOf, useScrub } from "@/lib/frames"
import { mediaUrl } from "@/model/data"
import { cardFit, fitted } from "./media"
import type { WatchItem } from "@/model/types"
import { StatusGlyph } from "@/ui/primitives"

/** how cards.tsx frames a picture at its own shape */
export interface Framing {
  tall: boolean
  box: string
  boxStyle?: CSSProperties
  media: string
  mediaStyle?: CSSProperties
}

const isVideo = (p: string) => /\.(mp4|mov|webm|m4v)$/i.test(p)

export function WatchMedia({ item, f, aspect, onShape, far = false }: { item: WatchItem; f: Framing; aspect: number; onShape: (e: SyntheticEvent<HTMLImageElement | HTMLVideoElement>) => void; far?: boolean }) {
  const m = item.media[0]
  const video = isVideo(m.path)
  const making = item.status === "making"
  const made = usePosterOf(video && !m.poster && !making ? m.path : undefined)
  const poster = m.poster ? mediaUrl(m.poster) : video ? made : mediaUrl(m.path)
  const pic = useRef<HTMLElement | null>(null)
  // where the pointer is across the card (0 to 1) and the picture's box within it, while it's over the card
  const [at, setAt] = useState<{ x: number; rect: [number, number, number, number] } | null>(null)
  const [hovered, setHovered] = useState(false)
  const scrubbable = video && !making && item.duration > 0
  const sheet = useScrub(scrubbable ? m.path : undefined, hovered)
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (!scrubbable) return
    const b = e.currentTarget.getBoundingClientRect()
    const p = pic.current?.getBoundingClientRect()
    const r = p && p.width > 0 && p.height > 0 ? p : b
    setHovered(true)
    setAt({ x: Math.min(1, Math.max(0, (e.clientX - b.left) / Math.max(1, b.width))), rect: [r.left - b.left, r.top - b.top, r.width, r.height] })
  }
  const n = sheet && at ? Math.min(sheet.count - 1, Math.floor(at.x * sheet.count)) : 0
  return (
    <div className={cn("relative overflow-hidden rounded-lg bg-stage", f.box)} style={f.boxStyle} onPointerMove={move} onPointerLeave={() => setAt(null)} data-testid="card-watch">
      {far ? (
        // far off in a long feed: its height held, no picture (media.ts useFar)
        <div aria-hidden className={f.tall ? "h-full" : "w-full"} style={f.tall ? undefined : { paddingBottom: `${100 / aspect}%` }} data-testid="card-media-held" />
      ) : poster ? (
        <img
          ref={(el) => void (pic.current = el)}
          // decoded at the card's size (media.ts), named by the menus as its own file or its film
          src={fitted(poster, cardFit(f.tall))}
          alt=""
          // a vertical ad is shown whole, at its own shape, on the stage
          style={f.mediaStyle}
          onLoad={onShape}
          className={cn(f.media, making && "opacity-40")}
          loading="lazy"
          // a right-click on the poster is on the film (menus/media.tsx)
          data-media-src={video ? mediaUrl(m.path) : poster}
          data-media-kind={video ? "video" : undefined}
          data-testid="card-poster"
        />
      ) : poster === null ? (
        // no poster could be made (an old raea, a file it can't read): the film's first frame, held still
        <video
          ref={(el) => void (pic.current = el)}
          // (no #t= fragment: raea's page reads it as part of the file's name)
          src={mediaUrl(m.path)}
          preload="metadata"
          muted
          playsInline
          aria-hidden
          data-testid="card-frame"
          style={f.mediaStyle}
          onLoadedMetadata={onShape}
          className={cn("pointer-events-none", f.media, making && "opacity-40")}
        />
      ) : (
        // the poster is being made: the card keeps its shape (a padded box: raea's window gives an empty box no
        // height from aspect-ratio)
        <div aria-hidden className={f.tall ? "h-full" : "w-full"} style={f.tall ? undefined : { paddingBottom: `${100 / aspect}%` }} data-testid="card-poster-wait" />
      )}
      {sheet && at && <div aria-hidden className="pointer-events-none absolute" style={{ left: at.rect[0], top: at.rect[1], width: at.rect[2], height: at.rect[3], ...tileFill(sheet, n) }} data-testid="card-scrub" />}
      {making ? (
        <span className="absolute inset-0 grid place-items-center text-xs text-ink-2">
          <span className="flex items-center gap-2 rounded-md bg-stage/70 px-2 py-1">
            <StatusGlyph status="making" size={12} />
            Making
          </span>
        </span>
      ) : (
        <span className="tabular absolute right-2 bottom-2 rounded-sm bg-stage/75 px-1.5 font-mono text-2xs leading-5 text-ink-2" data-testid="card-time">
          {timecode(at ? at.x * item.duration : item.duration)}
        </span>
      )}
      {at && (
        <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 bg-white/15">
          <span className="block h-full bg-accent" style={{ width: `${at.x * 100}%` }} />
        </span>
      )}
    </div>
  )
}
