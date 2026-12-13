// An asset's page (raea docs/preview.feature PV4, PV5), opened from Source's Assets tab: the file recognised for
// what it is (host/preview/describe.ts) and shown the way that kind is seen. A model plays on the engine's stage under
// plain light, turned with Orbit, its nodes listed and its parts pointable; a video plays its light copy at once and
// the full file on request; an image shows; a sound draws its peaks and plays. On the right, what it is and the notes
// kept with it; a note written with a part of a model picked is pinned to that point on it.
import { type ReactNode, type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react"
import Back from "~icons/solar/arrow-left-linear"
import Pause from "~icons/solar/pause-bold"
import Play from "~icons/solar/play-bold"
import { timecode } from "@/lib/format"
import { engine } from "@/compositions/live"
import { hostSrc, hostUrl } from "@/host"
import { HostImg } from "./HostImg"
import { Fader } from "@/hardware/Fader"
import { cn } from "@/lib/cn"
import { SidePanel } from "@/ui/resize"
import { world } from "@/model/data"
import { workspaceNameOf } from "@/model/workspace"
import { Button, IconButton, Segmented } from "@/ui/primitives"
import { PreviewStage } from "./PreviewStage"
import { Selected } from "./Selected"
import { post, useFileNotes } from "./FileNotes"
import type { Picked } from "./stage"
import { useLevel, useVolume, VolumeControl } from "@/ui/Volume"

interface ModelNode {
  name: string
  triangles?: number
  children: ModelNode[]
}
export interface Description {
  path: string
  kind: "composition" | "component" | "image" | "video" | "sound" | "model" | "font" | "document" | "code" | "other"
  timed: boolean
  seconds?: number
  fps?: number
  space: "2d" | "3d" | "both" | "none"
  input: boolean
  size?: [number, number]
  includes: { media: string[]; components: string[]; models: string[]; nodes?: ModelNode[]; clips?: { name: string; seconds: number }[] }
  weight: { bytes: number; pixels?: number; triangles?: number }
  proxies: ("thumb" | "light" | "peaks" | "lod" | "still" | "glb")[]
  convert?: boolean
  splat?: boolean
  lines?: number
  /** only its first megabyte is shown */
  cut?: boolean
  /** the file on this computer, and its light copy's when one was asked for */
  file?: string
  copy?: string
}
interface Viewed {
  description: Description
  view: { file: string; size: [number, number]; fps: number; frames: number; light?: { level: number }; radius?: number; flip?: boolean }
}

const EXT = { thumb: "jpg", light: "mp4", peaks: "json", still: "jpg" } as const
const base = (rel: string) => encodeURIComponent(rel.split("/").pop() ?? "file")
// each URL ends in a file name with the right extension: raea's window reads a source's kind from it
export const proxyUrl = (project: string, rel: string, as: "thumb" | "light" | "peaks" | "still") => hostUrl(`/host/proxy/${base(rel).replace(/\.[^.]*$/, "")}.${EXT[as]}?${new URLSearchParams({ workspace: workspaceNameOf(project), project, path: rel, as })}`)
/** The file's small still only if the store already has it: what a stage shows while it opens (it starts no render) */
/** A preview's picture before it is live: the store's still of the file, as it is or (edited since) as it was; never
 *  one made for it (a render beside the stage that is opening). */
export const posterUrl = (project: string, rel: string) => `${proxyUrl(project, rel, "thumb")}&have=1&stale=1`
const fileUrl = (project: string, rel: string) => hostSrc(`/host/asset/${base(rel)}?${new URLSearchParams({ workspace: workspaceNameOf(project), project, path: rel })}`)
export { assetHash } from "./hash"

/** a long text's first megabyte, as the host's describe counts it */
const TEXT_HEAD = 1 << 20
/** what a text shows: its first 3,000 lines and 200,000 characters (a minified JSON is one line), saying when there's more */
const shownText = (t: string, cut: boolean) => {
  const lines = t.split("\n")
  const head = lines.slice(0, 3000).join("\n").slice(0, 200_000)
  return head.length < t.length || cut ? `${head}\n\n… (the rest is in the file: Open in its app)` : head
}

const sizeOf = (n: number) => (n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${(n / 1024).toFixed(0)} KB` : n < 1024 ** 3 ? `${(n / 1024 ** 2).toFixed(1)} MB` : `${(n / 1024 ** 3).toFixed(1)} GB`)

/** What the file is, in a few facts: not its kind (the view and its name say that), and not the light copies kept of
 *  it (a cache, Settings › Light copies). */
function facts(d: Description): [string, string][] {
  const out: [string, string][] = []
  if (d.size) out.push(["Size", `${d.size[0]} × ${d.size[1]}`])
  if (d.timed && d.seconds) out.push(["Length", `${d.seconds.toFixed(d.seconds < 10 ? 1 : 0)} s${d.fps ? ` at ${Math.round(d.fps * 100) / 100} fps` : ""}`])
  if (d.weight.triangles !== undefined) out.push(["Triangles", d.weight.triangles.toLocaleString()])
  if (d.includes.clips?.length) out.push(["Clips", d.includes.clips.map((c) => c.name).join(", ")])
  out.push(["On disk", sizeOf(d.weight.bytes)])
  if (d.lines !== undefined) out.push(["Lines", `${d.lines.toLocaleString()}${d.cut ? " in its first MB" : ""}`])
  if (d.convert) out.push(["Drawn from", "a .glb Blender makes of it"])
  if (d.splat) out.push(["Made of", "Gaussian splats"])
  return out
}

/** The parts a model draws: a node with triangles, or holding some below it. A skeleton's bones and empty groups
 *  fold away (nothing on screen is them, and a rigged body's sixty bones buried its one mesh). */
export function drawnParts(nodes: ModelNode[]): ModelNode[] {
  return nodes.flatMap((n) => {
    const children = drawnParts(n.children)
    return n.triangles || children.length ? [{ ...n, children }] : []
  })
}
const partCount = (nodes: ModelNode[]): number => nodes.reduce((a, n) => a + 1 + partCount(n.children), 0)

/** The parts as rows, the one picked on the model lit. */
function Nodes({ nodes, depth = 0, on }: { nodes: ModelNode[]; depth?: number; on?: string }) {
  return (
    <ul>
      {nodes.map((n, i) => (
        <li key={`${n.name}-${i}`}>
          <div className={cn("flex h-6 w-full items-center gap-2 rounded-md pr-2 text-xs", on === n.name ? "bg-selected text-ink" : "text-ink-2")} style={{ paddingLeft: 8 + depth * 12 }} data-testid={`node-${n.name}`}>
            <span className="min-w-0 flex-1 truncate">{n.name}</span>
            {n.triangles !== undefined && <span className="tabular shrink-0 font-mono text-2xs text-ink-4">{n.triangles.toLocaleString()}</span>}
          </div>
          {n.children.length > 0 && depth < 6 && <Nodes nodes={n.children} depth={depth + 1} on={on} />}
        </li>
      ))}
    </ul>
  )
}

/** A sound's peaks (the store's 1,000 steps) as bars, the part played filled. */
function Peaks({ url, played }: { url: string; played: number }) {
  const [peaks, setPeaks] = useState<number[] | null>(null)
  useEffect(() => {
    let up = true
    fetch(url)
      .then((r) => (r.ok ? (r.json() as Promise<{ peaks: number[] }>) : null))
      .then((j) => up && j && setPeaks(j.peaks))
      .catch(() => {})
    return () => void (up = false)
  }, [url])
  const bars = useMemo(() => {
    if (!peaks) return []
    const n = 200
    return Array.from({ length: n }, (_, i) => Math.max(...peaks.slice(Math.floor((i * peaks.length) / n), Math.max(Math.floor((i * peaks.length) / n) + 1, Math.floor(((i + 1) * peaks.length) / n)))))
  }, [peaks])
  return (
    <div className="flex h-32 w-full items-center gap-px" data-testid="asset-peaks" data-count={bars.length}>
      {bars.map((v, i) => (
        <span key={i} className={cn("min-w-0 flex-1 rounded-full", i / bars.length < played ? "bg-accent" : "bg-ink-4")} style={{ height: `${Math.max(2, v * 100)}%` }} />
      ))}
    </div>
  )
}

/** Play, the time bar and the time for a <video> or an <audio> (raea's window draws no controls of its own on
 *  them). `onPlayed`: how far through it is, 0..1. */
function Transport({ media, seconds, onPlayed, children }: { media: RefObject<HTMLMediaElement | null>; seconds: number; onPlayed?: (f: number) => void; children?: ReactNode }) {
  const [playing, setPlaying] = useState(false)
  // the app's one level (ui/Volume.tsx), on by default
  const volume = useVolume()
  useLevel([media], volume)
  const [t, setT] = useState(0)
  useEffect(() => {
    const m = media.current
    if (!m) return
    const play = () => setPlaying(true)
    const pause = () => setPlaying(false)
    const time = () => (setT(m.currentTime), onPlayed?.(m.duration ? m.currentTime / m.duration : 0))
    m.addEventListener("play", play)
    m.addEventListener("pause", pause)
    m.addEventListener("ended", pause)
    m.addEventListener("timeupdate", time)
    return () => (m.removeEventListener("play", play), m.removeEventListener("pause", pause), m.removeEventListener("ended", pause), m.removeEventListener("timeupdate", time))
  })
  const total = media.current?.duration || seconds
  return (
    <div className="flex h-11 shrink-0 items-center gap-2 border-t border-line px-3" data-testid="asset-transport" data-playing={playing}>
      <IconButton kit label={playing ? "Pause" : "Play"} kbd="Space" onClick={() => (media.current?.paused ? void media.current.play().catch(() => {}) : media.current?.pause())} data-testid="asset-play">
        {playing ? <Pause /> : <Play />}
      </IconButton>
      <span className="min-w-0 flex-1">
        <Fader label="Time" value={Math.min(t, total)} range={{ min: 0, max: Math.max(0.01, total), step: 0.01, default: 0 }} onChange={(v) => media.current && (media.current.currentTime = v)} testid="asset-time" valueText={timecode(t, true)} />
      </span>
      <span className="tabular shrink-0 text-right font-mono text-2xs whitespace-nowrap text-ink-3">
        {/* the time alone: the facts beside it give the length */}
        <span title={`of ${timecode(total, true)}`}>{timecode(t, true)}</span>
      </span>
      <VolumeControl v={volume} testid="asset-volume" />
      {children}
    </div>
  )
}

export function AssetPreview({ project, path: rel }: { project: string; path: string }) {
  const p = world.projects.find((x) => x.id === project)
  const where = useMemo(() => ({ workspace: workspaceNameOf(project), project, path: rel }), [project, rel])
  const [d, setD] = useState<Description | null>(null)
  const parts = useMemo(() => (d?.kind === "model" ? drawnParts(d.includes.nodes ?? []) : []), [d])
  const [view, setView] = useState<Viewed["view"] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [picked, setPicked] = useState<Picked | null>(null)
  const [quality, setQuality] = useState<"light" | "full">("light")
  const [played, setPlayed] = useState(0)
  const media = useRef<HTMLMediaElement | null>(null)
  // a document's or code's own text
  const [text, setText] = useState<string | null>(null)
  // a heavy model opens on its lower level of detail and goes to the full model once the view has stood a moment
  // a splat turned over or back (stage.props, as it plays)
  const [flip, setFlip] = useState<boolean | null>(null)
  const [detail, setDetail] = useState<"light" | "full">("light")
  const still = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(still.current), [])

  useEffect(() => {
    let up = true
    setD(null)
    setView(null)
    setError(null)
    setPicked(null)
    setText(null)
    setFlip(null)
    setDetail("light")
    post<Description>("/host/describe", { ...where, as: "light" })
      .then((desc) => {
        if (!up) return
        setD(desc)
        if (desc.lines !== undefined)
          // a long one, its first megabyte (the host serves byte ranges)
          void fetch(fileUrl(project, rel), desc.cut ? { headers: { range: `bytes=0-${TEXT_HEAD - 1}` } } : undefined)
            .then((r) => (r.ok ? r.text() : ""))
            .then((t) => up && setText(t))
            .catch(() => {})
        if (desc.kind === "model") return post<Viewed>("/host/view", { ...where, width: 1280, height: 720 }).then((v) => up && setView(v.view))
      })
      .catch((e: Error) => up && setError(e.message))
    return () => void (up = false)
  }, [where])

  const back = useCallback(() => (location.hash = `#/compositions/${project}/assets`), [project])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      back()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [back])

  const name = rel.split("/").pop() ?? rel
  const notes = useFileNotes({ project, rel, picked, hint: d?.kind === "model" ? "Write a note (click a part to pin it)" : "Write a note", onError: setError })

  const light = quality === "light" && !!d?.proxies.includes("light")
  // in the raea app a video or a sound plays from its file on this computer (the window reads files, and that's the
  // fastest way in); in a browser, from the host
  const local = !!engine()
  const mediaSrc = d ? (light ? (local && d.copy ? d.copy : proxyUrl(project, rel, "light")) : local && d.file ? d.file : fileUrl(project, rel)) : ""
  return (
    <div className="flex h-full flex-col" data-testid="asset-preview" data-kind={d?.kind ?? ""}>
      <header data-drag-region className="flex h-12 shrink-0 items-center gap-2 border-b border-line pr-4 pl-2">
        <IconButton label="Back to Assets" kbd="Esc" onClick={back} data-testid="asset-back">
          <Back />
        </IconButton>
        <h1 className="truncate text-sm font-medium text-ink" data-testid="asset-title" title={rel}>
          {name}
        </h1>
      </header>
      <div className="flex min-h-0 flex-1">
        {partCount(parts) > 1 && (
          <SidePanel id="asset-parts" width={224} min={180} max={480} edge="right" label="Resize parts" aria-label="Parts" className="flex shrink-0 flex-col border-r border-line bg-side" data-testid="asset-nodes">
            <div className="min-h-0 flex-1 overflow-y-auto px-1.5 py-2">
              <Nodes nodes={parts} on={picked?.name} />
            </div>
          </SidePanel>
        )}
        {d?.kind === "model" ? (
          <PreviewStage
            fit={!d.splat}
            shown={{ file: view?.file, size: view?.size ?? [1280, 720], fps: view?.fps ?? 30, frames: view?.frames ?? 1, timed: d.timed, three: true, rev: view?.file, wrapper: { workspace: where.workspace, project }, ...(view?.light ? { props: { detail } } : {}), ...(d.splat && flip !== null ? { props: { flip } } : {}) }}
            onLive={() => {
              if (!view?.light) return
              clearTimeout(still.current)
              still.current = setTimeout(() => setDetail("full"), 1200)
            }}
            onView={(o) => {
              // the level its size on screen calls for: the light one while it fills under a third of the frame's
              // height, the full one from just over (a gap between the two, so it doesn't flicker at the line)
              if (!view?.light || !view.radius) return
              clearTimeout(still.current)
              const share = o ? view.radius / (o.distance * Math.tan(0.3)) : 1
              if (share < 0.33) setDetail("light")
              else if (share > 0.4) still.current = setTimeout(() => setDetail("full"), 400)
            }}
            bar={d.splat && view ? <Button onClick={() => setFlip(!(flip ?? view.flip ?? false))} data-testid="asset-flip">Flip</Button> : d.convert && !view && !error ? <span className="mr-1 text-2xs text-ink-4" data-testid="asset-converting">Blender is making its .glb…</span> : view?.light ? <span className="mr-1 text-2xs text-ink-4" data-testid="asset-detail" data-detail={detail}>{detail === "light" ? `Level ${view.light.level} of detail` : "Full detail"}</span> : undefined}
            poster={d.convert && !view ? undefined : proxyUrl(project, rel, "thumb")}
            selected={picked}
            onSelect={setPicked}
            pins={notes.pins}
            onPin={notes.setOn}
            shows="model"
            project={p ? { id: project, name: p.name } : undefined}
            onNote={(pk) => {
              // Comment on the model: the point clicked is what the next note is pinned to; the note box takes the words
              setPicked(pk)
              notes.focus()
            }}
            compose={notes.append}
          />
        ) : (
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="relative grid min-h-0 flex-1 place-items-center overflow-hidden bg-stage p-6" data-testid="asset-stage">
              {!d && !error && <span className="text-xs text-ink-4">Reading it…</span>}
              {d?.kind === "image" && <img src={local && d.file ? d.file : fileUrl(project, rel)} alt={name} className="max-h-full max-w-full rounded-md object-contain ring-1 ring-line" data-testid="asset-image" />}
              {d?.kind === "video" && (
                <video
                  key={light ? "light" : "full"}
                  ref={media as RefObject<HTMLVideoElement | null>}
                  src={mediaSrc}
                  playsInline
                  preload="auto"
                  className="max-h-full max-w-full rounded-md bg-black ring-1 ring-line"
                  style={d.size ? { aspectRatio: `${d.size[0]} / ${d.size[1]}`, width: "100%" } : undefined}
                  data-testid="asset-video"
                  data-quality={light ? "light" : "full"}
                />
              )}
              {d?.kind === "sound" && (
                <div className="flex w-full max-w-[720px] flex-col gap-4">
                  <Peaks url={proxyUrl(project, rel, "peaks")} played={played} />
                  <audio ref={media as RefObject<HTMLAudioElement | null>} src={mediaSrc} preload="auto" data-testid="asset-audio" />
                </div>
              )}
              {d?.kind === "font" && <HostImg src={proxyUrl(project, rel, "still")} alt={`${name} specimen`} className="max-h-full max-w-full rounded-md object-contain ring-1 ring-line" data-testid="asset-font" />}
              {d && d.lines !== undefined && (
                <pre className="size-full overflow-auto rounded-md border border-line bg-ground p-4 font-mono text-xs leading-5 whitespace-pre-wrap text-ink-2" data-testid="asset-text">
                  {text === null ? "Reading it…" : shownText(text, !!d.cut)}
                </pre>
              )}
              {d && !["image", "video", "sound", "model", "font"].includes(d.kind) && d.lines === undefined && (
                <div className="flex flex-col items-center gap-3 text-center" data-testid="asset-other">
                  <p className="max-w-sm text-sm text-ink-3">raea doesn't draw this kind of file here.</p>
                  <span className="flex gap-2">
                    <Button variant="primary" onClick={() => void post("/host/open-file", { ...where, how: "open" }).catch((e: Error) => setError(e.message))} data-testid="asset-open">
                      Open in its app
                    </Button>
                    <Button onClick={() => void post("/host/open-file", { ...where, how: "reveal" }).catch((e: Error) => setError(e.message))}>Show in Finder</Button>
                  </span>
                </div>
              )}
            </div>
            {d && (d.kind === "video" || d.kind === "sound") && (
              <Transport media={media} seconds={d.seconds ?? 0} onPlayed={setPlayed}>
                {d.kind === "video" && d.proxies.includes("light") && <Segmented label="Quality" value={quality} onChange={setQuality} options={[{ value: "light" as const, label: "Light copy" }, { value: "full" as const, label: "Full" }]} testid="asset-quality" />}
              </Transport>
            )}
          </div>
        )}
        <SidePanel id="asset-about" width={300} min={240} max={600} edge="left" label="Resize about" aria-label="About" className="flex shrink-0 flex-col border-l border-line bg-ground" data-testid="asset-about">
          <div className="min-h-0 flex-1 overflow-y-auto">
            {error && <p className="p-4 text-xs text-fail" data-testid="asset-error">{error}</p>}
            {d && (
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 p-4" data-testid="asset-facts">
                {facts(d).map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt className="text-2xs text-ink-4">{k}</dt>
                    <dd className="text-2xs text-ink-2">{v}</dd>
                  </div>
                ))}
              </dl>
            )}
            {picked && <Selected picked={picked} onClose={() => setPicked(null)} />}
            {notes.list}
          </div>
          {notes.composer}
        </SidePanel>
      </div>
    </div>
  )
}
