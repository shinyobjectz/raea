// The one video player the detail views share: the feed's Watch view and the composition editor. It owns the <video>,
// play and pause (Space), seeking (which the clock and a time note use), its loudness (ui/Volume.tsx: on by default, a
// slider and mute, the same level in every player), and the picture's own aspect; the view
// around it decides what sits under it (the feed's strip, which draws play and the time on its own row, or the editing strip).
import { useCallback, useEffect, useRef, useState } from "react"
import Pause from "~icons/solar/pause-bold"
import Play from "~icons/solar/play-bold"
import { timecode } from "@/lib/format"
import { IconButton } from "@/ui/primitives"
import { setLevel, useVolume, VolumeControl } from "@/ui/Volume"
import { useDetail } from "./context"
import { useTime } from "./clock"

/** `loop`: the film starts again at its end (the composition editor's); off, it stops on its last frame, as an editor's
 *  timeline does, and play there starts it from the beginning (the feed's film, 11-16: played to its end, it went round
 *  again under the timeline, which read as the film repeating itself). */
export function usePlayer(duration: number, known?: number, { loop = true }: { loop?: boolean } = {}) {
  const { setTime, seekRef, draft } = useDetail()
  const video = useRef<HTMLVideoElement>(null)
  /** a second player kept in step (compare's earlier version) */
  const other = useRef<HTMLVideoElement>(null)
  const [playing, setPlaying] = useState(false)
  // the picture as the render is: a 9:16 reel stands tall instead of being cropped to the 16:9 stage. It starts from the
  // aspect the media records, so the frame doesn't open at 16:9 and jump once the file's own size loads
  const [aspect, setAspect] = useState(known || 16 / 9)
  const volume = useVolume()
  // the level on the picture's sound whenever it changes; compare's earlier version stays silent, in step only
  useEffect(() => {
    setLevel(video.current, volume)
    setLevel(other.current, volume, true)
  })
  // waiting on data: shown over the picture, so a stall reads as loading, not as a frozen render
  const [buffering, setBuffering] = useState(false)
  // where the picture was, so a new source (the editor's draft, or back from it) picks up at the same moment
  const at = useRef({ t: 0, playing: false, src: "" })

  const seek = useCallback(
    (t: number) => {
      if (video.current) video.current.currentTime = t
      if (other.current) other.current.currentTime = t
      at.current.t = t
      setTime(t)
    },
    [setTime],
  )
  useEffect(() => {
    seekRef.current = seek
    return () => {
      seekRef.current = null
    }
  }, [seek, seekRef])
  const toggle = useCallback(() => {
    const v = video.current
    if (!v) return
    if (v.paused) {
      void v.play()
      void other.current?.play()
    } else {
      v.pause()
      other.current?.pause()
    }
  }, [])
  // a pin dropped on the picture holds it there: the note is about that frame, so the film waits while it's written
  useEffect(() => {
    if (!draft) return
    video.current?.pause()
    other.current?.pause()
  }, [draft])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return
      if (e.key === " ") {
        e.preventDefault()
        toggle()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [toggle])

  const pause = useCallback(() => {
    video.current?.pause()
    other.current?.pause()
  }, [])
  /** The clock at the picture's own time once it has stopped (paused, played to its end). */
  const stopped = (v: HTMLVideoElement) => {
    if (v.readyState < 1) return
    at.current.t = v.currentTime
    setTime(v.currentTime)
  }

  /** The <video> itself, wired to the clock. */
  const element = (src: string, poster?: string) => (
    <video
      ref={video}
      data-testid="player"
      src={src}
      poster={poster}
      muted={volume.muted}
      playsInline
      loop={loop}
      preload="auto"
      onLoadedMetadata={(e) => {
        const v = e.currentTarget
        setLevel(v, volume)
        if (v.videoWidth) setAspect(v.videoWidth / v.videoHeight)
        // a swapped source: back to the moment the last one was at, playing if it was
        if (at.current.src && at.current.src !== src) {
          v.currentTime = Math.min(at.current.t, v.duration || at.current.t)
          if (at.current.playing) void v.play().catch(() => undefined)
        }
        at.current.src = src
      }}
      onPlay={() => setPlaying(true)}
      onPause={(e) => {
        // a source swap pauses on the way: that isn't the person pausing
        if (e.currentTarget.readyState >= 1) {
          at.current.playing = false
          // the clock where the picture stopped: it moves four times a second, so it was up to a quarter second
          // behind the frame showing, and a step, a split or a play from the playhead went from there (11-16)
          stopped(e.currentTarget)
        }
        setPlaying(false)
      }}
      onEnded={(e) => stopped(e.currentTarget)}
      onPlaying={() => {
        at.current.playing = true
        setBuffering(false)
      }}
      onWaiting={() => setBuffering(true)}
      onCanPlay={() => setBuffering(false)}
      onTimeUpdate={(e) => {
        // the old source's last moment stands until the new one has loaded
        if (e.currentTarget.readyState < 1) return
        at.current.t = e.currentTarget.currentTime
        setTime(e.currentTarget.currentTime)
        if (other.current && Math.abs(other.current.currentTime - e.currentTarget.currentTime) > 0.15) other.current.currentTime = e.currentTarget.currentTime
      }}
      className="size-full object-contain"
    />
  )

  /** Play, ±5 s, the volume and the time, as one group: the editor's bar puts its tools after it. */
  const transport = () => <Transport playing={playing} toggle={toggle} seek={seek} duration={duration} volume={volume} />

  return { video, other, playing, buffering, aspect, seek, toggle, pause, element, transport, volume }
}

/** The transport's row. It reads the clock itself, so a tick renders this row and not the player's holder. */
function Transport({ playing, toggle, seek, duration, volume }: { playing: boolean; toggle: () => void; seek: (t: number) => void; duration: number; volume: Parameters<typeof VolumeControl>[0]["v"] }) {
  const time = useTime()
  // ← and → jump five seconds (11-16: in place of two buttons for it; Option/Alt+← and Option/Alt+→ still step a frame on the strip)
  const at = useRef(time)
  at.current = time
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return
      if ((e.key !== "ArrowLeft" && e.key !== "ArrowRight") || e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return
      e.preventDefault()
      seek(Math.max(0, Math.min(duration, at.current + (e.key === "ArrowLeft" ? -5 : 5))))
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [seek, duration])
  return (
    <span className="flex shrink-0 items-center gap-0.5" data-testid="transport">
      <IconButton label={playing ? "Pause" : "Play"} kbd="Space" active={playing} onClick={toggle} data-testid="play-toggle">
        {playing ? <Pause /> : <Play />}
      </IconButton>
      <VolumeControl v={volume} />
      {/* the time alone, as on the feed's timeline: the ruler ends at the length, and this says it on hover */}
      <span className="tabular ml-1.5 font-mono text-xs whitespace-nowrap text-ink-2" title={`of ${timecode(duration)}`}>
        {timecode(time, true)}
      </span>
    </span>
  )
}
