import { useCallback, useEffect, useRef, useState } from "react"
import { ListenTimeline } from "@/timeline/ListenTimeline"
import { timelineOn } from "@/timeline/WatchTimeline"
import Pause from "~icons/solar/pause-bold"
import Play from "~icons/solar/play-bold"
import { cn } from "@/lib/cn"
import { timecode } from "@/lib/format"
import { usePeaks } from "@/lib/peaks"
import { mediaUrl } from "@/model/data"
import { versionNumber } from "@/model/rules"
import type { ListenItem } from "@/model/types"
import { useNav } from "@/nav"
import { useStore } from "@/store"
import { authorInfo, IconButton } from "@/ui/primitives"
import { Stage } from "../blocks/Frame"
import { PinLayer } from "../blocks/PinLayer"
import { Toolbar, useCommonTools } from "../blocks/Toolbar"
import { useDetail } from "../context"
import { useTime } from "../clock"
import { Tracks } from "./Tracks"
import { CARD, type Moment, MomentComposer } from "../strip/MomentComposer"
import { Spectrogram, type ShownBox, useSpectrum } from "../strip/Spectrogram"
import { soundBoxIn, soundMark } from "../marks"
import { setLevel, useVolume, VolumeControl } from "@/ui/Volume"

const BARS = 240

/** The big waveform: play and scrub in place of a player, notes pinned to moments in their author's hue. */
function Wave({ url, duration, time, onSeek, dim }: { url: string; duration: number; time: number; onSeek: (t: number) => void; dim?: boolean }) {
  const peaks = usePeaks(url, BARS)
  const { item, focus } = useDetail()
  const { byId } = useStore()
  const notes = (byId.get(item.id) ?? item).notes
  const box = useRef<HTMLDivElement>(null)
  const seekAt = (x: number) => {
    const r = box.current!.getBoundingClientRect()
    onSeek(Math.min(duration, Math.max(0, ((x - r.left) / r.width) * duration)))
  }
  const played = time / duration
  return (
    <div
      ref={box}
      data-testid="waveform"
      role="slider"
      aria-label="Waveform"
      aria-valuemin={0}
      aria-valuemax={duration}
      aria-valuenow={Math.round(time)}
      tabIndex={0}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        seekAt(e.clientX)
      }}
      onPointerMove={(e) => e.buttons === 1 && seekAt(e.clientX)}
      className={cn("relative h-48 w-full cursor-pointer transition-opacity duration-150", dim && "opacity-35")}
    >
      <svg viewBox={`0 0 ${BARS} 100`} preserveAspectRatio="none" className="absolute inset-0 size-full" aria-hidden>
        {(peaks ?? Array.from({ length: BARS }, () => 0.04)).map((p, i) => {
          const h = Math.max(1, p * 92)
          return <rect key={i} x={i + 0.2} y={(100 - h) / 2} width={0.6} height={h} fill={i / BARS < played ? "var(--ink)" : "var(--ink-4)"} />
        })}
      </svg>
      {notes.map((n) =>
        n.pin?.kind === "time" ? (
          <span key={n.id} className="absolute -top-3 -translate-x-1/2" style={{ left: `${(n.pin.t / duration) * 100}%` }}>
            <span className={cn("block rounded-full border-2 border-stage", focus === n.id ? "size-3.5" : "size-2.5")} style={{ background: authorInfo(n.author).color }} />
          </span>
        ) : null,
      )}
      <span className="absolute inset-y-0 w-px bg-accent" style={{ left: `${played * 100}%` }} />
    </div>
  )
}

/** listen: sound alone. Templates: review, and compare, which switches between two versions at the same moment so
 *  only the difference is heard. */
export function Listen({ item, template }: { item: ListenItem; template: string }) {
  const { setTime, seekRef, versions } = useDetail()
  const time = useTime()
  const { byId, handEdit } = useStore()
  const { open } = useNav()
  // the new version is posted before the next render knows it: open it through the newest `open`
  const openRef = useRef(open)
  openRef.current = open
  const common = useCommonTools({ pick: false })
  const a = useRef<HTMLAudioElement>(null)
  const b = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)
  // the timeline under it is drawn (the sound has tracks): it is the transport then
  const [timed, setTimed] = useState(false)
  const prev = versions.length > 1 ? (versions[versions.length - 2] as ListenItem) : undefined
  const comparing = template === "compare" && !!prev
  const [side, setSide] = useState<"a" | "b">("b")

  const seek = useCallback((t: number) => {
    for (const el of [a.current, b.current]) if (el) el.currentTime = t
    setTime(t)
  }, [setTime])
  useEffect(() => {
    seekRef.current = seek
    return () => {
      seekRef.current = null
    }
  }, [seek, seekRef])
  // the app's one level (ui/Volume.tsx); comparing, only the side listened to is heard
  const volume = useVolume()
  useEffect(() => {
    setLevel(a.current, volume, side !== "a")
    setLevel(b.current, volume, side !== "b")
  })

  const toggle = useCallback(() => {
    const main = b.current
    if (!main) return
    if (main.paused) {
      void main.play()
      if (comparing) void a.current?.play()
    } else {
      main.pause()
      a.current?.pause()
    }
  }, [comparing])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLTextAreaElement) return
      if (e.key === " ") {
        e.preventDefault()
        toggle()
      }
      if (comparing && (e.key === "a" || e.key === "b")) setSide(e.key)
      if (comparing && e.key === "Tab") {
        e.preventDefault()
        setSide((s) => (s === "a" ? "b" : "a"))
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [toggle, comparing])

  const label = (i: ListenItem) => `v${versionNumber(i, byId)}`
  const shown = comparing && side === "a" ? prev : item

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Stage className="overflow-y-auto">
        <PinLayer cover t={time} className="w-full max-w-[1100px] px-10">
          {comparing && (
            <div className="mb-8 flex items-center justify-center gap-3" data-testid="ab-switch">
              {/* Tab switches at the same moment: said in its tooltip, not a line beside it */}
              <div role="radiogroup" aria-label="Version heard" title="Tab switches at the same moment" className="flex rounded-lg border border-line-strong p-0.5">
                {(["a", "b"] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    role="radio"
                    aria-checked={side === s}
                    onClick={() => setSide(s)}
                    className={cn("tabular rounded-md px-4 py-1.5 font-mono text-xs text-ink-3 transition-colors duration-150", side === s && "bg-accent text-accent-ink")}
                  >
                    {/* the version alone: "A · v1" said which side twice */}
                    {label(s === "a" ? prev! : item)}
                  </button>
                ))}
              </div>
            </div>
          )}
          {/* (no "0:00 … 0:40" under it, 11-16: the timeline's ruler under the stage, or the time beside play, says it) */}
          <Wave url={mediaUrl(shown.media[0].path)} duration={item.duration} time={time} onSeek={seek} />
          <SoundMarks media={shown.media[0].path} item={item} onSeek={seek} />
          <Tracks
            media={shown.media[0].path}
            source={shown.source}
            duration={item.duration}
            time={time}
            onSeek={seek}
            folded={timelineOn()}
            onRender={
              item.source && !comparing
                ? async (e) => {
                    const next = await handEdit(item.id, e)
                    openRef.current(next.id)
                  }
                : undefined
            }
          />
        </PinLayer>
        {comparing && <audio ref={a} src={mediaUrl(prev.media[0].path)} preload="auto" />}
        <audio
          ref={b}
          src={mediaUrl(item.media[0].path)}
          preload="auto"
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        />
      </Stage>
      {/* (with tracks to show, the timeline is the transport too: one row, play first and the loudness last) */}
      {timelineOn() && <ListenTimeline item={shown} media={shown.media[0].path} duration={item.duration} time={time} onSeek={seek} playing={playing} onToggle={toggle} tail={<VolumeControl v={volume} />} onShown={setTimed} />}
      <Toolbar
        left={
          timed ? undefined : <>
            <IconButton label={playing ? "Pause" : "Play"} kbd="Space" onClick={toggle} data-testid="play-toggle">
              {playing ? <Pause /> : <Play />}
            </IconButton>
            <span className="tabular mx-2 font-mono text-xs text-ink-2">
              {timecode(time, true)} <span className="text-ink-4">/ {timecode(item.duration)}</span>
            </span>
            <VolumeControl v={volume} />
          </>
        }
        common={common}
        right={template === "compare" && !prev ? <span className="text-xs text-ink-3">First version: nothing to compare yet.</span> : undefined}
      />
    </div>
  )
}

/** The sound's spectrogram under its waveform (docs/fingerprint.feature FP11c): a drag draws a box around the part of
 *  the sound meant and opens a comment on it, which keeps the box's span and pitch band; a click seeks. Notes' boxes
 *  stay drawn on it in their author's hue. */
function SoundMarks({ media, item, onSeek }: { media: string; item: ListenItem; onSeek: (t: number) => void }) {
  const spectrum = useSpectrum(media)
  const { byId, addComment } = useStore()
  const notes = (byId.get(item.id) ?? item).comments ?? []
  const [writing, setWriting] = useState<Moment>()
  const box = useRef<HTMLDivElement>(null)
  const duration = item.duration
  if (spectrum === null) return null
  const boxes: ShownBox[] = notes.flatMap((n) => {
    const b = n.pin?.kind === "time" ? soundBoxIn(n.pin.marks, duration) : undefined
    return b ? [{ ...b, key: n.id, color: authorInfo(n.author).color }] : []
  })
  if (writing?.sound) boxes.push({ ...writing.sound, key: "writing" })
  const width = box.current?.getBoundingClientRect().width ?? 0
  return (
    <div ref={box} className="relative mt-6" data-testid="listen-spectrogram">
      {writing?.sound && (
        <MomentComposer
          key={writing.sound.band.join()}
          item={item}
          at={writing}
          left={width > CARD ? Math.min(width - CARD, Math.max(0, (writing.sound.from / duration) * width - CARD / 2)) : 0}
          onPost={(text, files, kind) => {
            const s = writing.sound!
            addComment(item.id, text, { kind: "time", t: s.from, to: s.to, marks: [soundMark(s, duration)] }, undefined, kind, files)
            setWriting(undefined)
          }}
          onClose={() => setWriting(undefined)}
        />
      )}
      <div className="h-32 overflow-hidden rounded-lg bg-raised/60 ring-1 ring-line">
        <Spectrogram
          spectrum={spectrum}
          duration={duration}
          boxes={boxes}
          drawing
          onBox={(b) => {
            if (typeof b === "number") return onSeek(b)
            onSeek(b.from)
            setWriting({ t: b.from, sound: b })
          }}
        />
      </div>
    </div>
  )
}
