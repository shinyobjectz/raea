// The project's files added over a film cut here (raea docs/timeline.feature TL3j): each footage or still clip on at
// the playhead is drawn over the player's picture, fitted as CapCut's canvas fits it and wearing its clip's look;
// footage plays in step with the playhead and is heard at its level, unless its sound was taken out. A composition
// draws its own in its draft, so this is for a film cut here.
import { type RefObject, useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { cn } from "@/lib/cn"
import { adjustStyle, cutoutStyle, cutoutWords, lookOf, styleOf, withSteady } from "./look"
import { fileUrl, soundAt } from "./sounds"
import { type Steady, steadyPath, steadyStyle, useSteadies } from "./steady"
import { matteFile, mattePath, useMattes, withMatte } from "./mattes"
import { inCopy, retouchedOf } from "./retouching"
import { type Clip, end, type Frames, propsAt, speedOf, type Timeline } from "./sdk"

/** The project's footage and stills on at `frame`, the lowest track's first (drawn first, so the top one is on top). */
export function filesAt(t: Timeline | undefined, frame: Frames): Clip[] {
  if (!t) return []
  return [...t.tracks]
    .reverse()
    .filter((k) => !k.hidden && k.kind !== "sound")
    .flatMap((k) => k.clips.filter((c) => typeof c.props?.path === "string" && (c.kind === "video" || c.kind === "image") && !c.off && c.start <= frame && frame < end(c)))
}

export function FilesOver({ video, t, frame, playing, project }: { video?: RefObject<HTMLVideoElement | null>; t: Timeline | undefined; frame: Frames; playing: boolean; project: string | undefined }) {
  const v = video?.current
  const on = filesAt(t, Math.round(frame))
  // the moves that hold footage steady (TL7k) and its mattes (TL7l), read once each
  const steadies = useSteadies(project, t)
  const mattes = useMattes(project, t)
  if (!v?.parentElement || !on.length || !project || !t) return null
  const size = { w: v.videoWidth || 1920, h: v.videoHeight || 1080 }
  const quiet = new Set(t.tracks.filter((k) => k.muted).flatMap((k) => k.clips.map((c) => c.id)))
  return createPortal(
    <div className="pointer-events-none absolute inset-0 overflow-hidden" data-testid="files-over">
      {on.map((c) => (
        <FileOver key={c.id} c={c} src={fileUrl(project, String(c.props!.path))} frame={frame} fps={t.fps} playing={playing} size={size} silent={quiet.has(c.id)} project={project} steady={steadies.get(steadyPath(c) ?? "")} matte={((m) => (m ? fileUrl(project, matteFile(c, Math.round(frame) - c.start, t.fps, m)) : undefined))(mattes.get(mattePath(c) ?? ""))} />
      ))}
    </div>,
    v.parentElement,
  )
}

function FileOver({ c, src: file, frame, fps, playing, size, silent, steady, matte, project }: { c: Clip; src: string; project: string; frame: Frames; fps: number; playing: boolean; size: { w: number; h: number }; silent: boolean; steady?: Steady; /** its matte here (TL7l) */ matte?: string }) {
  const ref = useRef<HTMLVideoElement>(null)
  // retouched (TL7n): its copy, which has the part's own sound, played instead while the playhead is in what it holds
  const copy = c.kind === "video" ? retouchedOf(c) : undefined
  const inIt = copy && ((s) => (s === null ? null : inCopy(copy, s, fps)))(soundAt(c, frame, fps))
  const src = copy && inIt !== null && inIt !== undefined ? fileUrl(project, copy.path) : file
  // its own picture's size, once known: its vignette darkens the picture, which is contained in the film's frame
  const [natural, setNatural] = useState<{ w: number; h: number }>()
  // its placement, over its move that holds it steady (TL7k)
  const look = withSteady(styleOf(lookOf(c, frame - c.start), size), steadyStyle(c, frame - c.start, fps, steady))
  // and its mask, blend and key (TL7f) and its Adjust (TL7g) as they stand at this frame (TL5a): a blend draws it
  // onto the picture under it
  const now = { ...c, props: propsAt(c, frame - c.start) }
  const shaped = withMatte(cutoutStyle(now, size), matte)
  const tuned = adjustStyle(now)
  const style = { transform: look.transform || undefined, opacity: look.opacity || undefined, clipPath: look.clipPath || undefined, ...shaped, filter: [shaped.filter, tuned.filter].filter(Boolean).join(" ") || undefined }
  const cut = cutoutWords(c).join("; ") || undefined
  // footage in step with the playhead: seeked to its frame while still, played at its pace while the film plays
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const heard = soundAt(c, frame, fps)
    const at = heard !== null && src !== file ? inIt ?? heard : heard
    try {
      el.volume = Math.min(1, Math.max(0, c.volume ?? 1))
      el.playbackRate = c.curve ? 1 : Math.min(4, Math.max(0.25, speedOf(c)))
      if (at === null) return void el.pause()
      if (!playing) {
        if (!el.paused) el.pause()
        if (Math.abs(el.currentTime - at) > 0.5 / fps) el.currentTime = at
        return
      }
      if (Math.abs(el.currentTime - at) > 0.25) el.currentTime = at
      if (el.paused) void el.play()?.catch(() => undefined)
    } catch {
      // a player that can't take these shows the footage still
    }
  })
  useEffect(() => () => ref.current?.pause(), [])
  const cls = "absolute inset-0 h-full w-full object-contain"
  // its vignette (TL7g): a layer over it in its place, the darkening over its picture inside the film's frame (a
  // share of the frame each way, by the two shapes), seen where the picture is (its mask, its fade), never blended
  const vignette = tuned.vignette && (
    <span
      className={cn(cls, "pointer-events-none")}
      style={{ ...style, filter: undefined, mixBlendMode: undefined, backgroundImage: tuned.vignette, backgroundSize: containedSize(natural, size), backgroundPosition: "center", backgroundRepeat: "no-repeat" }}
      data-vignette={tuned.vignette}
      data-testid={`file-vignette-${c.id}`}
    />
  )
  return (
    <>
      {c.kind === "image" ? (
        <img src={src} alt="" className={cls} style={style} onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} data-cutout={cut} data-testid={`file-over-${c.id}`} />
      ) : (
        <video ref={ref} src={src} data-copy={src !== file ? copy?.path : undefined} muted={silent || !!c.muted} playsInline preload="auto" className={cls} style={style} onLoadedMetadata={(e) => setNatural({ w: e.currentTarget.videoWidth, h: e.currentTarget.videoHeight })} data-cutout={cut} data-testid={`file-over-${c.id}`} />
      )}
      {vignette}
    </>
  )
}

/** A picture's size contained in the film's frame, as a share of the frame each way (CSS background-size); the whole
 *  frame while its size isn't known. */
export function containedSize(picture: { w: number; h: number } | undefined, frame: { w: number; h: number }): string {
  if (!picture?.w || !picture.h || !frame.w || !frame.h) return "100% 100%"
  const k = Math.min(frame.w / picture.w, frame.h / picture.h)
  const pct = (v: number) => `${Math.round(v * 10000) / 100}%`
  return `${pct((picture.w * k) / frame.w)} ${pct((picture.h * k) / frame.h)}`
}
