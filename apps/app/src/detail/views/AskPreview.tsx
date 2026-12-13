// What a question or one of its choices is, to play or read while answering (Shane 11-10: "a single thing that allows
// me to actually preview things while answering questions and all in one feed item"): a sound plays from a button
// beside its choice, over its own waveform; a video plays in place; a still is shown; a script or a .md reads in a panel
// above its question. One preview plays at a time. raea's window draws no native media controls, so these are drawn
// here, as the Listen view's are.
import { useEffect, useRef, useState } from "react"
import Pause from "~icons/solar/pause-bold"
import Play from "~icons/solar/play-bold"
import { aspectOf, useAspect } from "@/lib/aspect"
import { cn } from "@/lib/cn"
import { timecode } from "@/lib/format"
import { usePoster } from "@/lib/frames"
import { usePeaks } from "@/lib/peaks"
import { mediaUrl } from "@/model/data"
import type { Preview } from "@/model/types"
import { IconButton } from "@/ui/primitives"
import { useLevel, useVolume } from "@/ui/Volume"
import { ProsePage, ScriptPage } from "./Script"

// the one playing: a new one stops it
let playing: HTMLMediaElement | null = null
const claim = (el: HTMLMediaElement) => {
  if (playing && playing !== el) playing.pause()
  playing = el
}

const BARS = 90

/** A sound: play and pause, its waveform to scrub, and where it is. */
export function SoundPreview({ preview, label }: { preview: Preview; label: string }) {
  const url = preview.media ? mediaUrl(preview.media) : undefined
  const peaks = usePeaks(url, BARS)
  const a = useRef<HTMLAudioElement>(null)
  useLevel([a], useVolume())
  const box = useRef<HTMLDivElement>(null)
  const [on, setOn] = useState(false)
  const [t, setT] = useState(0)
  const length = preview.duration ?? a.current?.duration ?? 0
  useEffect(() => () => a.current?.pause(), [])
  const toggle = () => {
    const el = a.current
    if (!el) return
    if (el.paused) {
      claim(el)
      void el.play()
    } else el.pause()
  }
  const seekAt = (x: number) => {
    const el = a.current
    const r = box.current?.getBoundingClientRect()
    if (!el || !r || !length) return
    el.currentTime = Math.min(length, Math.max(0, ((x - r.left) / r.width) * length))
    setT(el.currentTime)
  }
  const played = length ? t / length : 0
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2" data-testid={`preview-sound-${label}`}>
      <IconButton label={on ? `Pause ${label}` : `Play ${label}`} onClick={toggle}>
        {on ? <Pause /> : <Play />}
      </IconButton>
      <div
        ref={box}
        role="slider"
        aria-label={`${label}: where it plays from`}
        aria-valuemin={0}
        aria-valuemax={Math.round(length)}
        aria-valuenow={Math.round(t)}
        tabIndex={0}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          seekAt(e.clientX)
        }}
        onPointerMove={(e) => e.buttons === 1 && seekAt(e.clientX)}
        className="relative h-8 min-w-0 flex-1 cursor-pointer"
      >
        <svg viewBox={`0 0 ${BARS} 100`} preserveAspectRatio="none" className="absolute inset-0 size-full" aria-hidden>
          {(peaks ?? Array.from({ length: BARS }, () => 0.06)).map((p, i) => {
            const h = Math.max(2, p * 92)
            return <rect key={i} x={i + 0.2} y={(100 - h) / 2} width={0.6} height={h} fill={i / BARS < played ? "var(--ink)" : "var(--ink-4)"} />
          })}
        </svg>
      </div>
      <span className="tabular w-20 shrink-0 text-right font-mono text-2xs text-ink-3">
        {timecode(t)} / {timecode(length)}
      </span>
      {url && (
        <audio
          ref={a}
          src={url}
          preload="metadata"
          onPlay={() => setOn(true)}
          onPause={() => setOn(false)}
          onEnded={() => setOn(false)}
          onTimeUpdate={(e) => setT(e.currentTarget.currentTime)}
        />
      )}
    </div>
  )
}


/** A video: its poster until it plays, a click plays or pauses it in place, a line under it shows where it is. It
 *  takes the video's own shape (a 9:16 take stands tall, whole), or with `fill` fills a box already sized to it (a
 *  canvas card), telling `onAspect` the shape once the file says it. */
export function VideoPreview({ preview, label, fill, onAspect }: { preview: Preview; label: string; fill?: boolean; onAspect?: (aspect: number) => void }) {
  const v = useRef<HTMLVideoElement>(null)
  const shape = useAspect()
  // the video's metadata or its poster, whichever says the shape first (raea's window reads no video size)
  const said = (e: React.SyntheticEvent<HTMLImageElement | HTMLVideoElement>) => {
    shape.onLoad(e)
    const a = aspectOf(e.currentTarget)
    if (a) onAspect?.(a)
  }
  useLevel([v], useVolume())
  const [on, setOn] = useState(false)
  const [t, setT] = useState(0)
  const poster = usePoster(preview.media)
  const length = preview.duration ?? 0
  useEffect(() => () => v.current?.pause(), [])
  const toggle = () => {
    const el = v.current
    if (!el) return
    if (el.paused) {
      claim(el)
      void el.play()
    } else el.pause()
  }
  return (
    <div className={cn("relative", fill && "size-full")} data-testid={`preview-video-${label}`}>
      <video
        ref={v}
        src={preview.media ? mediaUrl(preview.media) : undefined}
        preload="metadata"
        playsInline
        onClick={toggle}
        onLoadedMetadata={said}
        onPlay={() => setOn(true)}
        onPause={() => setOn(false)}
        onTimeUpdate={(e) => setT(e.currentTarget.currentTime)}
        style={fill ? undefined : { aspectRatio: shape.aspect }}
        className={cn(fill ? "size-full" : "max-h-[70vh] w-full", "cursor-pointer rounded-md bg-black object-contain")}
      />
      {/* an <img> over it, not the video's poster: raea's window reads a poster only from a file path */}
      {poster && !on && t === 0 && <img src={poster} alt="" aria-hidden onClick={toggle} onLoad={said} className="absolute inset-0 size-full cursor-pointer rounded-md object-contain" data-testid={`preview-poster-${label}`} />}
      <div className="absolute bottom-2 left-2">
        <IconButton label={on ? `Pause ${label}` : `Play ${label}`} onClick={toggle}>
          {on ? <Pause /> : <Play />}
        </IconButton>
      </div>
      <span className="absolute inset-x-0 bottom-0 h-0.5 bg-accent" style={{ width: `${length ? (t / length) * 100 : 0}%` }} />
    </div>
  )
}

/** A script or a document on a panel. `whole`: at its full length, in a page that scrolls (a question's own preview:
 *  Shane 11-10, a storyboard in a 60vh box that scrolled inside the scrolling page stopped short of the pane and hid its
 *  last rows). Otherwise capped, scrolling on its own: one option's read beside the others. */
export function ReadPreview({ preview, whole }: { preview: Preview; whole?: boolean }) {
  return (
    <div className={cn("rounded-lg border border-line bg-raised px-6 py-6", !whole && "max-h-[60vh] overflow-auto")} data-testid="preview-read" data-whole={whole ? "" : undefined}>
      {preview.script ? <ScriptPage script={preview.script} /> : <ProsePage text={preview.text ?? ""} />}
    </div>
  )
}

/** A question's own preview, above its choices. */
export function QuestionPreview({ preview }: { preview: Preview }) {
  return (
    <div className="mt-3">
      {preview.kind === "read" ? (
        <ReadPreview preview={preview} whole />
      ) : preview.kind === "sound" ? (
        <div className="rounded-lg border border-line px-2 py-1.5">
          <SoundPreview preview={preview} label={preview.name} />
        </div>
      ) : preview.kind === "video" ? (
        <VideoPreview preview={preview} label={preview.name} />
      ) : preview.media ? (
        <img src={mediaUrl(preview.media)} alt={preview.name} className="max-h-[70vh] w-full rounded-lg border border-line bg-raised object-contain" />
      ) : null}
    </div>
  )
}

/** A choice with a preview that isn't a still: its pick beside its player (a button can't hold another button). */
export function PreviewChoice({
  label,
  preview,
  on,
  sent,
  tag,
  onPick,
}: {
  label: string
  preview: Preview
  on: boolean
  sent: boolean
  tag?: string
  onPick: () => void
}) {
  const pick = (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      disabled={sent}
      data-testid={`pick-${label}`}
      onClick={onPick}
      className="flex w-full min-w-0 items-baseline gap-2 text-left text-sm"
    >
      <span className={cn("mt-0.5 size-3 shrink-0 self-center rounded-full border", on ? "border-accent bg-accent" : "border-line-strong")} aria-hidden />
      <span className="min-w-0 flex-1">{label}</span>
      {tag && <span className="shrink-0 text-2xs text-ink-4">{tag}</span>}
    </button>
  )
  return (
    <div
      className={cn(
        "rounded-md border px-3 py-2 transition-colors duration-150",
        on ? "border-accent/70 bg-accent-soft text-ink" : "border-line text-ink-2 hover:border-line-strong",
        sent && !on && "opacity-50",
      )}
    >
      {preview.kind === "sound" ? (
        // its name on a line of its own, its player under it at the card's width: side by side, the play button, the
        // wave and the time ran over a long name in a narrow card (Shane 11-13, a narrator's four takes)
        <div className="flex flex-col gap-1.5">
          {pick}
          <SoundPreview preview={preview} label={label} />
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {pick}
          {preview.kind === "video" ? <VideoPreview preview={preview} label={label} /> : <ReadPreview preview={preview} />}
        </div>
      )}
    </div>
  )
}
