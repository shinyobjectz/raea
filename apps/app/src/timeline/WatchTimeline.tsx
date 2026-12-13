// The timeline under a film in the feed (docs/timeline.feature TL14a), while it is being built: shown when
// localStorage raea.timeline-sdk is "1". A film with no composition behind it is its scenes on a main track and its
// sound under them. Send applies the sitting's edits (the cut written into the film's next version when it has a
// composition) and tells the item's agent they were made (TL9b).
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import type { Item, Note, WatchItem } from "@/model/types"
import { authorInfo } from "@/ui/primitives"
import { useStore } from "@/store"
import { useFilm } from "../detail/strip/film"
import { type Live, useLive, useTime } from "../detail/clock"
import { pluginKind } from "../detail/strip/LanePicker"
import { PluginLane } from "../detail/strip/PluginLane"
import { contributions, useInstalled } from "@/plugins/installed"
import { world } from "@/model/data"
import { tileFill } from "../detail/strip/geometry"
import { TimelineEditor } from "./Editor"
import { type Clip, clips, fromRender, segmentsOf, speedOf, type Timeline, type Track } from "./sdk"
import { posterFor, setPoster } from "@/lib/frames"
import { DraftsKept } from "./Drafts"
import { useClipLook } from "./look"
import { fileUrl, silentAt, useClipSounds } from "./sounds"
import { FilesOver } from "./Files"
import { MaskOver } from "./MaskOver"
import { BrushOver } from "./BrushOver"
import { RetouchOver } from "./RetouchOver"
import { PickOver } from "./PickOver"
import { WordsOver } from "./Words"
import { usePalette } from "./palette"
import { usePlayCut } from "./playcut"
import { editsPrompt, isCut } from "./send"
import type { Composition } from "./composition"
import { useTell } from "./useTell"
import { type Edited, keptTimeline } from "./state"
import { EnergySpan, SpectrumSpan, type TrackView, WaveSpan, WordsSpan } from "./Views"
import { fileSpan, useFilePeaks } from "./filePeaks"
import PictureIcon from "~icons/solar/video-frame-linear"
import MotionIcon from "~icons/solar/pulse-2-linear"
import SoundIcon from "~icons/solar/soundwave-linear"
import SpectrumIcon from "~icons/solar/soundwave-square-linear"
import WordsIcon from "~icons/solar/subtitles-linear"

/** The timeline SDK's editor is the timeline (0.1.5). localStorage raea.timeline-sdk = "0" brings the old strip back
 *  while anything still needs it. */
export const timelineOn = (): boolean => {
  try {
    return localStorage.getItem("raea.timeline-sdk") !== "0"
  } catch {
    return true
  }
}

export function WatchTimeline({ item, media, duration, onSeek, playing, onToggle, video, comp, notes = [], onOpen, fps = 30, tail, more }: { /** what the bar ends with: the loudness */ tail?: React.ReactNode; /** the film's own rows (its folder, CapCut), in the bar's one ⋯ */ more?: React.ReactNode; /** the film, or anything in the feed with a time (a scene's animation) */ item: Item; media: string | undefined; duration: number; onSeek: (seconds: number) => void; playing: boolean; onToggle: () => void; /** the player's element: its rate and what it has buffered */ video?: React.RefObject<HTMLVideoElement | null>; /** the film's composition, when it has one of sequences (composition.ts) */ comp?: Composition; /** the viewer's comments: markers here, never made here */ notes?: Note[]; onOpen?: (id: string) => void; fps?: number }) {
  // the clock is read here, in the strip, and not by the watch view around it: a playing film's ticks render the
  // timeline and the transport, never the stage, the toolbar or the slots (#13)
  const time = useTime()
  const comments = notes.flatMap((n) => (n.pin?.t === undefined ? [] : [{ id: n.id, at: Math.round(n.pin.t * fps), color: authorInfo(n.author).color, line: n.text.split("\n")[0] }]))
  const { film, making, failed, make } = useFilm(media)
  const { handEdit } = useStore()
  const tellAgent = useTell()
  const cuts = film.cuts
  const source = useMemo(() => fromRender({ frames: Math.max(1, Math.round(duration * fps)), fps, cuts: (cuts ?? []).map((c) => Math.round(c * fps)), captions: film.captions?.map((c) => ({ text: c.text, start: c.start * fps, end: c.end * fps })) }), [duration, fps, cuts, film.captions])
  const beats = useMemo(() => film.beats?.beats.map((b) => Math.round(b * fps)), [film.beats, fps])
  // a clip shows its own part of the film: its frames across it (each tile the frame at that place in the source),
  // or its loudness; so a clip moved, trimmed or split keeps its pictures
  const thumbs = film.thumbs ?? undefined, peaks = film.peaks
  const total = Math.max(1, Math.round(duration * fps))
  const words = film.words, spectrum = film.spectrum ?? undefined, motion = film.motion
  const heard = !!peaks?.some((v) => v > 0.01)
  // a film with a composition of sequences: its timeline is the composition's own, driven where the picture is
  const seq = comp?.seq
  // a film cut here keeps its sitting when it is left (Editor's keep): opened again, its edits are there, sent or not
  const keep = media && !seq ? `${item.id}\n${media}` : undefined
  // the film as it stands after the edits made here: the player follows it at once (playcut.ts)
  const [cur, setCur] = useState<Timeline | undefined>(() => keptTimeline(keep))
  // the project's files on it (TL3j): each clip of one draws its own stretch of the file's loudness
  const filePk = useFilePeaks(item.project, clips(seq?.real ?? cur ?? source).flatMap((c) => (typeof c.props?.path === "string" && c.kind !== "image" ? [c.props.path] : [])))
  // what is said in it, for Captions (TL7c): a film with sound, its words in frames once transcribed
  const said = useMemo(
    () =>
      heard && words
        ? { words: words.length ? words.map((w) => ({ text: w.text, start: Math.round(w.start * fps), end: Math.max(Math.round(w.start * fps) + 1, Math.round(w.end * fps)) })) : null, transcribing: making.includes("words"), failed: failed.words, transcribe: () => make("words") }
        : undefined,
    [heard, words, fps, making, failed.words, make],
  )
  // what a track's clips can show, on the switcher at its head (TL1c): only what this film has, and what it could
  // have once worked out (its words, transcribed on the host)
  const views = useCallback(
    (k: Track): TrackView[] | undefined => {
      const picture = k.kind === "main" || k.kind === "overlay"
      if (!picture && k.kind !== "sound") return undefined
      const out: TrackView[] = []
      if (picture) out.push({ id: "frames", label: "Frames", hint: "the film's frames across each clip, its loudness along the bottom", Icon: PictureIcon })
      if (picture && motion?.length) out.push({ id: "energy", label: "Energy", hint: "how much the picture moves, from still to its busiest", Icon: MotionIcon })
      out.push({ id: "wave", label: "Waveform", hint: "how loud it is", Icon: SoundIcon })
      if (spectrum && heard) out.push({ id: "spectrum", label: "Spectrogram", hint: "its pitches, low at the bottom, louder as brighter", Icon: SpectrumIcon })
      if (words?.length) out.push({ id: "words", label: "Words", hint: "what is said, each word where it is said", Icon: WordsIcon })
      else if (heard && words) out.push({ id: "words", label: "Words", hint: "what is said, each word where it is said", Icon: WordsIcon, make: { verb: "Transcribe", doing: "Transcribing…", running: making.includes("words"), failed: failed.words, run: () => make("words") } })
      return out
    },
    [motion, spectrum, words, heard, making, failed, make],
  )
  const content = useCallback(
    (c: Clip, k: Track, w: number, h: number, view?: string) => {
      // a file of the project's added here (TL3j) shows its own picture, a still across it, or its own loudness;
      // never the film's
      if (typeof c.props?.path === "string") {
        if (c.kind === "image") return item.project ? <span className="block h-full opacity-80" style={{ backgroundImage: `url("${fileUrl(item.project, c.props.path)}")`, backgroundSize: "auto 100%", backgroundRepeat: "repeat-x" }} aria-hidden data-testid={`still-${c.id}`} /> : null
        const p = filePk[c.props.path]
        if (!p?.length || c.muted) return null
        return c.kind === "audio" ? <WaveSpan peaks={p} span={fileSpan(c, fps, p)} w={w} h={h} id={c.id} /> : <WaveSpan peaks={p} span={fileSpan(c, fps, p)} w={w} h={Math.max(8, Math.round(h * 0.3))} id={c.id} className="absolute inset-x-0 bottom-0 bg-black/45" />
      }
      const from = (c.in ?? c.start) / total, span = (c.length * speedOf(c)) / total
      // the clip's own stretch of the film, in seconds
      const at = { from: from * duration, to: (from + span) * duration }
      if (view === "spectrum" && spectrum) return <SpectrumSpan spectrum={spectrum} span={at} w={w} h={h} id={c.id} />
      if (view === "words" && words) return <WordsSpan words={words} span={at} w={w} h={h} id={c.id} />
      if (view === "energy" && motion) return <EnergySpan motion={motion} span={{ from, to: from + span }} w={w} h={h} id={c.id} />
      const wave = (hh: number, cls: string) => (peaks?.length ? <WaveSpan peaks={peaks} span={{ from, to: from + span }} w={w} h={hh} id={c.id} className={cls} /> : null)
      if (k.kind === "sound" || view === "wave") return wave(h + 8, "")
      // a film's clip is its picture and its sound: the frames across it, its loudness along the bottom
      const tileW = thumbs?.count ? Math.max(16, ((h + 8) * thumbs.w) / thumbs.h) : 0
      const n = tileW ? Math.max(1, Math.ceil(w / tileW)) : 0
      return (
        <>
          {thumbs?.count ? (
            <span className="flex h-full opacity-80" aria-hidden data-testid={`frames-${c.id}`} data-tiles={n}>
              {Array.from({ length: n }, (_, i) => (
                <span key={i} className="h-full shrink-0" style={{ width: tileW, ...tileFill(thumbs, Math.min(thumbs.count - 1, Math.max(0, Math.floor((from + (span * (i + 0.5) * tileW) / w) * thumbs.count)))) }} />
              ))}
            </span>
          ) : null}
          {/* footage whose sound was taken out (TL4c) shows no loudness: its sound is on a sound track */}
          {!c.muted && wave(Math.max(8, Math.round((h + 8) * 0.3)), "absolute inset-x-0 bottom-0 bg-black/45")}
        </>
      )
    },
    [thumbs, peaks, total, duration, spectrum, words, motion, filePk, fps, item.project],
  )
  // a film with a composition of sequences: its timeline is the composition's own (a game's recorded play isn't cut)
  const film0 = item.type === "watch" ? (item as WatchItem) : undefined
  // the player's time at every frame while it plays: the playhead moves with the picture, and an edited film's clip
  // ends are found on the frame they come (the view's clock moves four times a second)
  const live = useLive(video, playing)
  const play = usePlayCut({ source, now: seq ? undefined : cur, time, onSeek, playing, onToggle, video, fps, live })
  // the preview axis: the picture goes to the frame under the pointer and comes back to the playhead after
  const held = useRef<number>(undefined)
  const [shown, setShown] = useState<number>()
  // the playhead's live place on the timeline, in frames (none while the preview axis holds the picture)
  const frameAt = play.frameAt
  const liveFrame = useMemo<Live>(
    () => ({
      get: () => {
        const s = shown === undefined ? live.get() : undefined
        return s === undefined ? undefined : frameAt(s)
      },
      subscribe: live.subscribe,
    }),
    [live, frameAt, shown],
  )
  // the Combos the preview draws, a plugin's among them (TL7e)
  const { combos } = usePalette()
  const preview = (f: number | undefined) => {
    if (f === undefined) {
      if (held.current !== undefined) play.go(held.current)
      held.current = undefined
      return setShown(undefined)
    }
    if (held.current === undefined) {
      if (playing) onToggle()
      held.current = play.frame
      setShown(play.frame)
    }
    play.go(f)
  }
  // a film's clip wears what was set on it here (scale, place, turn, opacity, mirror, crop) while it plays
  useClipLook(seq ? undefined : video, cur ?? source, shown ?? play.frame, combos, item.project)
  // a recording made here plays where it was placed (a composition's is in its draft)
  useClipSounds(seq ? undefined : (cur ?? source), shown ?? play.frame, playing, item.project, { media, video })
  // the film's poster on the main track's head: a click makes the frame at the playhead the poster (TL1d)
  const [poster, setPosterUrl] = useState<string | null>()
  useEffect(() => {
    let live = true
    if (media) void posterFor(media).then((u) => live && setPosterUrl(u))
    return () => void (live = false)
  }, [media])
  const cover = media && !seq ? { src: poster, set: () => void setPoster(media, (shown ?? play.frame) / fps).then((u) => u && setPosterUrl(u), () => undefined) } : undefined
  // each plugin's lane, drawn under the tracks across the film's length (plugins/manifest.ts, point "lane")
  const installed = useInstalled()
  const project = { id: item.project, name: world.projects.find((p) => p.id === item.project)?.name ?? item.project }
  const lanes = media
    ? contributions(installed.plugins, "lane").map((c) => ({
        id: pluginKind(c.plugin, c.id),
        title: `${c.title} · ${c.pluginTitle}`,
        height: 40,
        render: (width: number) => <PluginLane c={c} item={item} project={project} media={media} film={film} marks={[]} notes={notes} duration={duration} width={width} height={40} tall={false} time={time} playing={playing} />,
      }))
    : []
  const send = async (steps: Edited[], now: Timeline) => {
    // a composition's edits are in its working version already: Send finishes it (rendered, posted, the agent told)
    if (seq && comp) {
      if (!(await comp.sitting.done())) throw new Error(comp.sitting.error ?? "The version couldn't be finished")
      return
    }
    const segments = segmentsOf(now)
    // a film with a composition: the cut is written into its next version and rendered, then the agent is told it is
    // done; one without: the agent is given the cut to make
    if (film0?.source) {
      // (with no cut among them, there is no version to write: the open one takes the agent's edits)
      if (!steps.some((x) => x.ops.some(isCut))) return tellAgent(item, editsPrompt(item, steps, { applied: film0.source.split("/").pop() ?? item.title, fps }))
      const next = await handEdit(film0, { segments, fps })
      return tellAgent(item, editsPrompt(item, steps, { applied: `${next.title} (${next.source?.split("/").pop() ?? "its next version"})`, segments, fps }))
    }
    return tellAgent(item, editsPrompt(item, steps, { segments, fps }))
  }
  return (
    <div className="shrink-0 border-t border-line bg-side px-2 pt-1 pb-2" data-testid="watch-timeline" data-of={seq ? "composition" : "film"} data-saved={comp?.sitting.status} data-drafts={comp?.ranges ? "ranges" : comp?.draft ? "whole" : undefined} data-silent={(!seq && silentAt(cur ?? source, shown ?? play.frame)) || undefined}>
      {seq && <DraftsKept rev={`${comp?.sitting.status}:${comp?.ready?.length ?? 0}:${comp?.draft?.media ?? ""}`} />}
      {!seq && <WordsOver video={video} t={cur ?? source} frame={shown ?? play.frame} combos={combos} />}
      {!seq && <RetouchOver video={video} t={cur ?? source} frame={shown ?? play.frame} playing={playing} project={item.project} />}
      {!seq && <FilesOver video={video} t={cur ?? source} frame={shown ?? play.frame} playing={playing} project={item.project} />}
      <MaskOver video={video} />
      <BrushOver video={video} />
      <PickOver video={video} />
      <TimelineEditor key={item.id} panel="watch" keep={keep} item={{ id: item.id, title: item.title, project: item.project }} size={video?.current?.videoWidth ? { w: video.current.videoWidth, h: video.current.videoHeight } : undefined} source={seq?.real ?? source} controller={seq} onPreview={preview} time={shown ?? play.frame} live={liveFrame} onSeek={play.go} onEdit={(e) => setCur(e.after)} ready={seq ? comp?.ready : play.ready} playing={playing} onToggle={onToggle} transport={{ tail, more }} onSend={send} comments={comments} onComment={onOpen} project={item.project} files={seq ? "composition" : "film"} tsx={seq ? comp?.tsx : undefined} film={seq ? undefined : media} cover={cover} content={content} views={views} speech={said} lanes={lanes} beats={seq ? undefined : beats} />
    </div>
  )
}
