// The project's media at the timeline (raea docs/timeline.feature TL3j), as CapCut's media panel: its footage, stills
// and sounds (the files its Source page's Assets tab lists, host/assets.ts), newest first, each added at the playhead
// by its +. What adding one does is the timeline's (Editor.tsx): a clip on the main track or over the picture, or on
// a sound track. It opens upward over the picture: the timeline sits at the foot of the page, often only a few
// tracks tall.
import { useEffect, useState } from "react"
import FilmIcon from "~icons/solar/videocamera-record-linear"
import NoteIcon from "~icons/solar/music-note-linear"
import Plus from "~icons/solar/add-circle-linear"
import Close from "~icons/solar/close-circle-linear"
import { hostUrl } from "@/host"
import { cn } from "@/lib/cn"
import { workspaceNameOf } from "@/model/workspace"

export type MediaKind = "video" | "image" | "audio"
/** A file of the project's, as the host lists it. */
export interface MediaFile {
  /** relative to the project's folder */
  path: string
  name: string
  folder: string
  kind: MediaKind
  size: number
}
/** A file picked to add: where it is on this computer and how long it runs (a still: 0, its length is the timeline's). */
export interface Picked {
  kind: MediaKind
  name: string
  path: string
  file: string
  seconds: number
}

const FILTERS: ["all" | MediaKind, string][] = [
  ["all", "All"],
  ["video", "Footage"],
  ["image", "Stills"],
  ["audio", "Sound"],
]
const isMedia = (k: string): k is MediaKind => k === "video" || k === "image" || k === "audio"
const sizeOf = (n: number) => (n >= 1 << 30 ? `${(n / (1 << 30)).toFixed(1)} GB` : n >= 1 << 20 ? `${(n / (1 << 20)).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)

export function MediaPanel({ project, onAdd, onClose }: { project: string; onAdd: (m: Picked) => void; onClose: () => void }) {
  const workspace = workspaceNameOf(project)
  const [files, setFiles] = useState<MediaFile[]>()
  const [filter, setFilter] = useState<"all" | MediaKind>("all")
  const [find, setFind] = useState("")
  const [busy, setBusy] = useState<string>()
  const [error, setError] = useState<string>()
  useEffect(() => {
    let live = true
    fetch("/host/assets", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ workspace, project }) })
      .then((r) => (r.ok ? (r.json() as Promise<{ assets?: MediaFile[] }>) : { assets: [] }))
      .then((r) => live && setFiles((r.assets ?? []).filter((a) => isMedia(a.kind))))
      .catch(() => live && setFiles([]))
    return () => void (live = false)
  }, [workspace, project])
  const add = async (f: MediaFile) => {
    setBusy(f.path)
    setError(undefined)
    try {
      const r = await fetch("/host/asset-length", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ workspace, project, path: f.path }) })
      if (!r.ok) throw new Error((await r.text()) || `${f.name} couldn't be read`)
      const got = (await r.json()) as { file: string; seconds: number }
      if (f.kind !== "image" && !(got.seconds > 0)) throw new Error(`${f.name} has no length to play`)
      onAdd({ kind: f.kind, name: f.name, path: f.path, file: got.file, seconds: got.seconds })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(undefined)
    }
  }
  const words = find.trim().toLowerCase()
  const shown = (files ?? []).filter((f) => (filter === "all" || f.kind === filter) && (!words || f.path.toLowerCase().includes(words)))
  const src = (f: MediaFile) => hostUrl(`/host/asset?${new URLSearchParams({ workspace, project, path: f.path })}`)
  return (
    <div
      role="dialog"
      aria-label="The project's media"
      className="absolute bottom-full left-1 z-40 mb-1 flex max-h-80 w-[22rem] flex-col rounded-md border border-line bg-side shadow-lg"
      onKeyDown={(e) => {
        if (e.key === "Escape") (e.stopPropagation(), onClose())
        else e.stopPropagation()
      }}
      data-testid="media-panel"
      data-files={files?.length ?? ""}
    >
      <div className="flex shrink-0 items-center gap-1 border-b border-line px-2 py-1">
        <span className="text-2xs font-medium text-ink-2">Media</span>
        <span className="flex-1" />
        {FILTERS.map(([k, label]) => (
          <button key={k} type="button" onClick={() => setFilter(k)} className={cn("rounded-sm px-1.5 py-0.5 text-2xs", filter === k ? "bg-hover text-ink" : "text-ink-3 hover:text-ink")} aria-pressed={filter === k} data-testid={`media-filter-${k}`}>
            {label}
          </button>
        ))}
        <button type="button" onClick={onClose} aria-label="Close the media" className="ml-1 text-ink-3 hover:text-ink" data-testid="media-close">
          <Close className="size-3.5" />
        </button>
      </div>
      <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a file" aria-label="Find a file" className="mx-2 mt-1.5 h-6 shrink-0 rounded-sm bg-hover/60 px-2 text-2xs text-ink outline-none placeholder:text-ink-4" data-testid="media-find" />
      {error && (
        <p className="mx-2 mt-1 text-2xs text-warn" role="status" data-testid="media-error">
          {error}
        </p>
      )}
      <ul className="mt-1 min-h-0 flex-1 overflow-y-auto px-1 pb-1">
        {files === undefined ? (
          <li className="px-2 py-3 text-2xs text-ink-3">Reading the project's files…</li>
        ) : !shown.length ? (
          <li className="px-2 py-3 text-2xs text-ink-3" data-testid="media-none">
            {files.length ? "No file here matches." : "The project has no footage, stills or sounds yet. Files attached in chat or put in its media folder show here."}
          </li>
        ) : (
          shown.map((f) => (
            <li key={f.path} className="group flex items-center gap-2 rounded-sm px-1 py-1 hover:bg-hover" data-testid={`media-file-${f.path}`} data-kind={f.kind}>
              <span className="flex h-7 w-11 shrink-0 items-center justify-center overflow-hidden rounded-sm bg-black/40 text-ink-3">
                {f.kind === "image" ? <img src={src(f)} alt="" loading="lazy" className="h-full w-full object-cover" /> : f.kind === "video" ? <FilmIcon className="size-3.5" /> : <NoteIcon className="size-3.5" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-2xs text-ink" title={f.path}>
                  {f.name}
                </span>
                <span className="block truncate text-[10px] text-ink-4">
                  {f.folder} · {sizeOf(f.size)}
                </span>
              </span>
              <button type="button" onClick={() => void add(f)} disabled={busy !== undefined} aria-label={`Add ${f.name} at the playhead`} title="Add it at the playhead" className="shrink-0 rounded-sm p-0.5 text-ink-3 hover:bg-hover hover:text-accent disabled:opacity-40" data-testid={`media-add-${f.path}`}>
                <Plus className={cn("size-4", busy === f.path && "animate-pulse")} />
              </button>
            </li>
          ))
        )}
      </ul>
    </div>
  )
}
