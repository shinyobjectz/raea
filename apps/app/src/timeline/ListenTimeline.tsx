// The timeline under a sound in the feed (raea docs/timeline.feature TL14b), behind the same switch as a film's:
// its tracks as the host lists them (/host/sounds), a file clip moved, trimmed and turned up or down. Send writes the
// clips that changed into the sound's next version (the hand edit's clips) and tells its agent they were made.
import { useCallback, useEffect, useMemo, useState } from "react"
import SoundIcon from "~icons/solar/soundwave-linear"
import SpectrumIcon from "~icons/solar/soundwave-square-linear"
import WordsIcon from "~icons/solar/subtitles-linear"
import type { ListenItem } from "@/model/types"
import { useStore } from "@/store"
import { useFilm } from "../detail/strip/film"
import { TimelineEditor } from "./Editor"
import { fileSpan, PEAKS_PER_SECOND, useFilePeaks } from "./filePeaks"
import { type Clip, clipEdits, clips, fromTracks, type SoundTrack, type Timeline, type Track } from "./sdk"
import { SpectrumSpan, type TrackView, WaveSpan, WordsSpan } from "./Views"
import { editsPrompt } from "./send"
import type { Edited } from "./state"
import { useTell } from "./useTell"

export function ListenTimeline({ item, media, duration, time, onSeek, playing, onToggle, fps = 30, tail, onShown }: { /** what the bar ends with: the loudness */ tail?: React.ReactNode; /** whether it is drawn (a sound with tracks to show): it is the transport then, and the view draws none */ onShown?: (shown: boolean) => void; item: ListenItem; media: string; duration: number; time: number; onSeek: (seconds: number) => void; playing: boolean; onToggle: () => void; fps?: number }) {
  const { handEdit } = useStore()
  const tellAgent = useTell()
  const [tracks, setTracks] = useState<SoundTrack[]>()
  useEffect(() => {
    let live = true
    fetch("/host/sounds", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ media, source: item.source }) })
      .then((r) => (r.ok ? (r.json() as Promise<{ tracks: SoundTrack[] }>) : { tracks: [] }))
      .then((got) => live && setTracks(got.tracks))
      .catch(() => live && setTracks([]))
    return () => {
      live = false
    }
  }, [media, item.source])
  // a sound with no tracks of its own (a file, not a composition) is one clip, its whole length
  const read = useMemo(
    () => (tracks?.length ? fromTracks(tracks, fps) : fromTracks([{ id: "sound", name: "Sound", kind: "clips", bus: "music", clips: [{ id: "sound", from: 0, to: duration, label: item.title, src: media }] }], fps)),
    [tracks, fps, duration, item.title, media],
  )
  // what each clip shows (TL1c): its own stretch of its own file. A sound that is one file is the render itself, with
  // its spectrogram and its words on the switcher too; a track's file is read for its loudness on the host
  const { film, making, failed, make } = useFilm(media, { sound: true })
  const one = !tracks?.length
  const filePk = useFilePeaks(item.project, one ? [] : clips(read).flatMap((c) => (c.at ? [c.at] : [])))
  const heard = !!film.peaks?.some((v) => v > 0.01)
  const views = useCallback(
    (k: Track): TrackView[] | undefined => {
      if (!one || k.kind !== "sound") return undefined
      const out: TrackView[] = [{ id: "wave", label: "Waveform", hint: "how loud it is", Icon: SoundIcon }]
      if (film.spectrum && heard) out.push({ id: "spectrum", label: "Spectrogram", hint: "its pitches, low at the bottom, louder as brighter", Icon: SpectrumIcon })
      if (film.words?.length) out.push({ id: "words", label: "Words", hint: "what is said, each word where it is said", Icon: WordsIcon })
      else if (heard && film.words) out.push({ id: "words", label: "Words", hint: "what is sung or said, each word where it is", Icon: WordsIcon, make: { verb: "Transcribe", doing: "Transcribing…", running: making.includes("words"), failed: failed.words, run: () => make("words") } })
      return out.length > 1 ? out : undefined
    },
    [one, film.spectrum, film.words, heard, making, failed, make],
  )
  const content = useCallback(
    (c: Clip, _k: Track, w: number, h: number, view?: string) => {
      const p = c.at === media || one ? film.peaks : c.at ? filePk[c.at] : undefined
      if (!p?.length) return null
      const span = fileSpan(c, fps, p)
      const secs = p.length / PEAKS_PER_SECOND
      const at = { from: span.from * secs, to: span.to * secs }
      if (one && view === "spectrum" && film.spectrum) return <SpectrumSpan spectrum={film.spectrum} span={at} w={w} h={h} id={c.id} />
      if (one && view === "words" && film.words) return <WordsSpan words={film.words} span={at} w={w} h={h} id={c.id} />
      return <WaveSpan peaks={p} span={span} w={w} h={h} id={c.id} />
    },
    [media, one, film.peaks, film.spectrum, film.words, filePk, fps],
  )
  const send = async (steps: Edited[], now: Timeline) => {
    const clips = clipEdits(read, now).map(({ src, from, to }) => ({ src, from, to }))
    // the clips' spans and levels are code edits; whatever else was done (a split, a delete, a key) is told as a
    // decision for the agent to make
    const carried = (x: Edited) => x.ops.every((o) => o.op === "move" || o.op === "trim" || (o.op === "set" && Object.keys(o.set).every((k) => k === "volume")))
    if (item.source && clips.length) {
      const next = await handEdit(item.id, { clips, fps })
      return tellAgent(item, editsPrompt(item, steps, { applied: `${next.title} (${next.source?.split("/").pop() ?? "its next version"})`, fps, all: steps.every(carried) }))
    }
    return tellAgent(item, editsPrompt(item, steps, { fps }))
  }
  const shown = !!tracks
  // eslint-disable-next-line react-hooks/rules-of-hooks -- (every path above runs the same hooks)
  useEffect(() => onShown?.(shown), [shown, onShown])
  if (!tracks) return null
  return (
    <div className="shrink-0 border-t border-line bg-side px-2 pt-1 pb-2" data-testid="listen-timeline" data-tracks={read.tracks.length}>
      <TimelineEditor key={item.id} panel="listen" keep={`${item.id}\n${media}`} item={{ id: item.id, title: item.title, project: item.project }} source={read} time={Math.round(time * fps)} onSeek={(f) => onSeek(f / fps)} playing={playing} onToggle={onToggle} transport={{ tail }} onSend={send} content={content} views={views} />
    </div>
  )
}
