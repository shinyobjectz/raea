// A composition's editor (docs/organize.md, 11-07): what opens from its row on the Compositions page. The picture on
// top, where a part is picked and moved; the timeline strip under it, always open (no "Edit by hand" to find); and a
// panel on the right with the composition's Layers (the render's parts, and the components it uses), the picked
// part's Properties, and its Versions. It edits a composition file and its newest render, posted to the feed or not:
// saving writes the next version's file (host/edit.ts), renders it, and posts it to the feed as a small update. A
// version with no render yet offers to render it (POST /host/make).
import { useContext, useEffect, useMemo, useRef, useState } from "react"
import Back from "~icons/solar/arrow-left-linear"
import Layers from "~icons/solar/layers-minimalistic-linear"
import Tuning from "~icons/solar/tuning-2-linear"
import History from "~icons/solar/history-linear"
import NotesIcon from "~icons/solar/chat-round-line-linear"
import Widget from "~icons/solar/widget-4-linear"
import Render from "~icons/solar/play-circle-linear"
import Alt from "~icons/solar/alt-arrow-right-linear"
import { cn } from "@/lib/cn"
import { mediaUrl, world } from "@/model/data"
import type { WatchItem } from "@/model/types"
import { useStore } from "@/store"
import { Button, HeaderTabs, IconButton, Tip } from "@/ui/primitives"
import { ResizeEdge, usePanelWidth } from "@/ui/resize"
import { Frame, Stage } from "@/detail/blocks/Frame"
import { asDock, useCommonTools } from "@/detail/blocks/Toolbar"
import { Dock } from "@/tools/Dock"
import { createPortal } from "react-dom"
import { Detail, useDetail } from "@/detail/context"
import { useClockTime, useTime } from "@/detail/clock"
import { usePlayer } from "@/detail/player"
import { useLayersHeader, useMask } from "@/detail/layers"
import { useLod } from "@/detail/lod"
import { Controls, Layers as LayersPanel } from "@/detail/Rail"
import { useDetailState } from "@/detail/state"
import { useEditor } from "@/detail/timeline/Editor"
import { useRender, type RenderData } from "@/detail/timeline/useRender"
import OpenIcon from "~icons/solar/arrow-right-up-linear"
import { workspaceNameOf } from "@/model/workspace"
import { PinButton } from "./pins"
import { engine, LiveStage, useLive } from "./live"
import { LivePick } from "@/preview/LivePick"
import { posterUrl, proxyUrl } from "@/preview/AssetPreview"
import { PreviewStage } from "@/preview/PreviewStage"
import { Selected } from "@/preview/Selected"
import { useFileNotes } from "@/preview/FileNotes"
import type { Picked } from "@/preview/stage"
import Bolt from "~icons/solar/bolt-linear"
import PauseIcon from "~icons/solar/pause-bold"
import PlayIcon from "~icons/solar/play-bold"
import { timecode } from "@/lib/format"
import { setEditorSelection, type EditorSelection } from "./selection"
import type { HandEdit } from "@/agent/edit"
import { ask as askComponent, PropControl, same, writeUse, type Literal, type Read as PropsRead } from "./ComponentEditor"
import { componentHash, editable, useCompositions, type Component, type Composition, type Version } from "./data"
import { dayDateTime } from "@/lib/dates"
import { osWords } from "@/lib/machine"

type PanelTab = "layers" | "properties" | "versions" | "notes"
const base = (p: string) => p.split("/").pop() ?? p
const when = (iso: string) => {
  const d = new Date(iso)
  return Number.isNaN(+d) ? "" : dayDateTime(d, Date.now(), { weekday: false })
}

/** Renders a version with the host (raea render), for one that has none yet. */
async function renderVersion(file: string) {
  const r = await fetch("/host/make", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "render", tsx: file }) })
  if (!r.ok) throw new Error((await r.text()) || `the host answered ${r.status}`)
}

/** `onBack`: where Back (and Escape) goes, for one opened over another page; `embedded`: in a place with a header of its
 *  own (the review's stage), so none here */
export function CompositionEditor({ project, id, root, version, onBack, embedded }: { project: string; id: string; root?: string; version?: number; onBack?: () => void; embedded?: boolean }) {
  const { read, compositions, components, mine, reload, project: p } = useCompositions(project, root)
  const c = compositions.find((x) => x.id === id)
  const [picked, setPicked] = useState<string | null>(null)
  // the version asked for (the feed's Edit opens the one it shows), else the newest
  const v = c?.versions.find((x) => x.path === picked) ?? (version ? c?.versions.find((x) => x.version === version) : undefined) ?? c?.versions[0]
  // the editor stays on the version it opened: a sitting's working file (the next version) appears beside it without
  // taking the picture away; Done (onSaved) moves it to the newest
  useEffect(() => {
    if (!picked && v) setPicked(v.path)
  }, [picked, v])
  const item = c && v && read ? editable(c, v, read.dir, mine, project) : undefined
  const back = onBack ?? (() => void (location.hash = `#/compositions/${project}`))
  const header = embedded ? null : (
    <header data-drag-region className="flex h-12 shrink-0 items-center gap-2 border-b border-line pr-4 pl-2">
      <IconButton label={onBack ? "Back to the review" : "Back to Compositions"} kbd="Esc" onClick={back} data-testid="editor-back">
        <Back />
      </IconButton>
      <span className="truncate text-sm text-ink-3">{p?.name ?? project}</span>
      <span className="text-ink-4">/</span>
      <h1 className="truncate text-sm font-medium text-ink" data-testid="editor-title">
        {c?.name ?? id}
      </h1>
      {v && <span className="tabular rounded-sm bg-selected px-1.5 font-mono text-2xs leading-5 text-ink-2" data-testid="editor-version">v{v.version}</span>}
      {c?.size && (
        <span className="tabular ml-1 hidden font-mono text-2xs text-ink-4 md:inline">
          {c.size[0]}×{c.size[1]}
          {c.fps ? ` · ${c.fps}fps` : ""}
        </span>
      )}
      <span className="ml-auto">{c && <PinButton project={project} pin={`composition:${c.id}`} />}</span>
    </header>
  )
  useEffect(() => {
    if (embedded) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return
      if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return
      back()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  })
  if (!read) return <div className="flex h-full flex-col">{header}</div>
  if (!c || !v)
    return (
      <div className="flex h-full flex-col" data-testid="composition-editor">
        {header}
        <p className="m-auto text-sm text-ink-3" data-testid="editor-missing">
          {c ? osWords("This composition has no file in the project's folder on this Mac.") : "No composition by that name in this project's folder."}
        </p>
      </div>
    )
  const versions = (
    <Versions c={c} current={v} onPick={(x) => setPicked(x.path)} dir={read.dir} onRendered={reload} />
  )
  const used = (
    <UsedComponents
      c={c}
      v={v}
      project={project}
      components={components}
      compositions={compositions}
      onSaved={() => {
        setPicked(null)
        reload()
      }}
    />
  )
  return (
    <div className="flex h-full flex-col" data-testid="composition-editor">
      {header}
      {/* the versions either side of this one, fetched ahead at low priority: picking one plays without a wait */}
      {neighbours(c.versions, v).map((x) => (
        <link key={x} rel="prefetch" href={mediaUrl(x)} data-testid="prefetch" />
      ))}
      {item ? (
        <Workspace
          key={item.id}
          item={item}
          where={{ project, composition: c.name, file: v.path, version: v.version }}
          versions={versions}
          used={used}
          onSaved={() => {
            setPicked(null)
            reload()
          }}
        />
      ) : (
        <div className="flex min-h-0 flex-1">
          {engine() && read.dir ? (
            <Unrendered file={`${read.dir}/${v.path}`} c={c} v={v} project={project} versions={versions} onRendered={reload} onVersion={(f) => read.dir && setPicked(f.startsWith(`${read.dir}/`) ? f.slice(read.dir.length + 1) : null)} />
          ) : (
            <>
              <div className="grid min-w-0 flex-1 place-items-center bg-stage" data-testid="editor-no-render">
                <NoRender file={read.dir ? `${read.dir}/${v.path}` : undefined} version={v} onRendered={reload} />
              </div>
              <Panel tabs={["versions"]} versions={versions} />
            </>
          )}
        </div>
      )}
    </div>
  )
}

/** The picture, the strip and the panel, for a version with a render. */
function Workspace({ item, where, versions, used, onSaved }: { item: WatchItem; where: Omit<EditorSelection, "time" | "picked" | "unsaved">; versions: React.ReactNode; used: React.ReactNode; onSaved: () => void }) {
  const ctx = useDetailState(item, [item])
  const m = item.media[0]
  const data = useRender(m.path, item.duration, true)
  const now = useClockTime(ctx.clock)
  const frame = data ? Math.round(now * data.fps) : 0
  const parts = useMemo(() => data?.textAt(frame), [data, frame])
  // what an agent sees through editor_selection: kept current while this editor is open, cleared when it closes
  const part = (item.parts ?? parts)?.find((p) => p.id === ctx.selected)
  const edit = ctx.selected ? ctx.edits[ctx.selected] : undefined
  useEffect(() => {
    setEditorSelection({
      ...where,
      time: Math.round(now * 100) / 100,
      unsaved: Object.keys(ctx.edits).length,
      ...(parts?.length ? { parts: parts.map((p) => ({ id: p.id, name: p.name, box: p.box! })) } : {}),
      ...(part ? { picked: { id: part.id, name: part.name, box: part.box, ...(edit ? { edit: { ...edit } } : {}) } } : {}),
    })
  })
  useEffect(() => () => setEditorSelection(null), [])
  return (
    <Detail.Provider value={{ ...ctx, parts: item.parts ?? parts }}>
      <Stagework item={item} data={data} versions={versions} used={used} onSaved={onSaved} />
    </Detail.Provider>
  )
}

function Stagework({ item, data, versions, used, onSaved }: { item: WatchItem; data: RenderData | undefined; versions: React.ReactNode; used: React.ReactNode; onSaved: () => void }) {
  const { setTool, parts, selected, setSelected, setTime, dock, pluginTools } = useDetail()
  const time = useTime()
  const { handEdit } = useStore()
  const duration = item.duration || (data ? data.frames / data.fps : 0)
  const player = usePlayer(duration)
  // live (E4a): the engine draws the working version on the stage, opened again each time the sitting saves it
  const [shown, setShown] = useState<{ file?: string; saved: number }>({ saved: 0 })
  const live = useLive(shown.file ?? item.source, shown.saved, [data?.width ?? 1920, data?.height ?? 1080], data?.fps ?? 30, setTime)
  const common = useCommonTools({ pick: true })
  // the editor opens ready to pick: a part on the picture is what the Properties tab changes
  useEffect(() => setTool("pick"), [setTool])
  // Escape lets go of the picked part first; the page goes back to Compositions on the next one
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && selected) {
        e.preventDefault()
        setSelected(null)
      }
    }
    // in the capture phase: ahead of the page's own Escape, whatever order they were added in
    window.addEventListener("keydown", onKey, true)
    return () => window.removeEventListener("keydown", onKey, true)
  }, [selected, setSelected])
  const editor = useEditor({
    item: duration === item.duration ? item : { ...item, duration },
    data,
    video: player.video,
    playing: live.on ? live.playing : player.playing,
    seek: live.on ? live.seek : player.seek,
    onRender: async (e) => {
      await handEdit(item, e)
      onSaved()
    },
    lead: (
      <>
        {live.on ? (
          <>
            <IconButton label={live.playing ? "Pause" : "Play"} kbd="Space" onClick={() => live.play(!live.playing)} data-testid="live-play">
              {live.playing ? <PauseIcon /> : <PlayIcon />}
            </IconButton>
            <span className="tabular px-1 font-mono text-2xs text-ink-3">{timecode(time)}</span>
          </>
        ) : (
          player.transport()
        )}
        {live.can && (
          <IconButton label={live.on ? "Back to the render" : "Play live: the engine draws your changes as you make them"} active={live.on} onClick={live.toggle} data-testid="live-toggle">
            <Bolt />
          </IconButton>
        )}
      </>
    ),
  })
  const { status: sat, working } = editor.sitting
  useEffect(() => {
    if (sat === "saved" || sat === "clean") setShown((s) => ({ file: working ?? item.source, saved: s.saved + 1 }))
  }, [sat, working, item.source])
  const m = item.media[0]
  const fps = data?.fps ?? 30
  const draft = useDraft(item.source, live.on ? null : editor.pending, Math.round(time * fps), fps, data?.frames ?? Math.round(duration * fps))
  // the full render, never a light copy (lod.ts); a draft over it
  const lod = useLod(m.path)
  // the render's layers (raea docs/review.feature R2d, preview.feature PV4d): on the render, Select picks whatever is
  // drawn at a pixel, a 3D part as well as an element or a text, by the mask of the frame shown
  const header = useLayersHeader(m.kind === "video" ? m.path : undefined)
  const mask = useMask(m.path, header, time, !!header && !live.on)
  // a 3D piece opens Live in the raea app: its parts are pointed at on the stage itself, with their code
  const three = !!header?.layers.some((l) => l.kind === "mesh")
  const wentLive = useRef(false)
  useEffect(() => {
    if (!three || wentLive.current || !live.can) return
    wentLive.current = true
    if (!live.on) live.toggle()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [three, live.can])
  const src = draft?.media ? mediaUrl(draft.media) : lod.src
  return (
    <div className="flex min-h-0 flex-1">
      <div className="@container/watch flex min-w-0 flex-1 flex-col">
        <Stage>
          <Frame parts={parts} pickable aspect={player.aspect} layers={header && !live.on ? { header, mask } : undefined}>
            {live.on ? <LiveStage error={live.error} /> : player.element(src, m.poster && mediaUrl(m.poster))}
            {!live.on && draft?.window && !draft.media && <WindowDraft window={draft.window} fps={fps} playing={player.playing} />}
          </Frame>
          {live.on && !live.error && <LivePick size={[data?.width ?? 1920, data?.height ?? 1080]} />}
          {live.on ? (
            <span className="absolute top-3 left-3 rounded-md border border-line bg-overlay/90 px-2 py-0.5 text-2xs text-ink-2 backdrop-blur" data-testid="stage-note" data-state="live">
              Live · the engine draws {working ? `v${working.match(/-v(\d+)\.tsx$/)?.[1] ?? ""}` : "this version"}
            </span>
          ) : (
            <StageNote draft={draft} buffering={player.buffering} />
          )}
        </Stage>
        {editor.strip}
      </div>
      {/* the picture's tools float at the stage's bottom centre, as in every preview */}
      {dock && createPortal(<Dock tools={[...common.map(asDock), ...pluginTools]} />, dock)}
      <Panel tabs={["layers", "properties", "versions"]} versions={versions} used={used} />
    </div>
  )
}

/** The renders of the versions just newer and older than this one. */
export function neighbours(versions: Version[], v: Version): string[] {
  const i = versions.findIndex((x) => x.path === v.path)
  return [versions[i - 1], versions[i + 1]].flatMap((x) => (x?.render ? [x.render.media] : []))
}

export type Draft = {
  media?: string
  busy: boolean
  error?: string
  /** the seconds around the playhead, drafted first for a long piece: frames [a, b) of the render (E4b) */
  window?: { media: string; a: number; b: number }
}

/** A long piece's change lands where the person is first: the draft of a few seconds around the playhead plays over the
 *  picture while those seconds play, until the whole draft is ready (docs/editing.feature E4b). */
export function WindowDraft({ window: w, fps, playing }: { window: NonNullable<Draft["window"]>; fps: number; playing: boolean }) {
  const time = useTime()
  const v = useRef<HTMLVideoElement>(null)
  const inside = time >= w.a / fps && time < w.b / fps
  useEffect(() => {
    const el = v.current
    if (!el || !inside) return
    const t = time - w.a / fps
    if (Math.abs(el.currentTime - t) > 0.15) el.currentTime = t
    if (playing && el.paused) void el.play().catch(() => undefined)
    if (!playing && !el.paused) el.pause()
  })
  return (
    <video
      ref={v}
      src={mediaUrl(w.media)}
      muted
      playsInline
      preload="auto"
      aria-hidden
      data-testid="window-draft"
      data-from={w.a}
      data-to={w.b}
      className={cn("pointer-events-none absolute inset-0 size-full object-contain", !inside && "invisible")}
    />
  )
}

/** A piece longer than this drafts the seconds around the playhead first */
const LONG = 20

/** The unsaved edit, rendered by the host as a draft (host/draft.ts) a beat after the last change, so the picture
 *  plays the change itself. Only edits that keep the render's timing: moves and retunes. A cut or a moved part
 *  changes where each moment is, and the strip already previews those over the render as it stands. The last draft
 *  keeps showing while the next renders. */
export function useDraft(source: string | undefined, pending: HandEdit | null, /** the playhead, or how to read it when the change is */ frame: number | (() => number), fps: number, frames: number): Draft | null {
  const body = source && pending && !pending.segments && !pending.parts ? JSON.stringify({ op: "draft", tsx: source, ...pending }) : null
  const [draft, setDraft] = useState<Draft | null>(null)
  // where the person was when they made the change: read when the change is, not as the playhead moves after
  const at = useRef({ frame, fps, frames })
  at.current = { frame, fps, frames }
  useEffect(() => {
    if (!body) {
      setDraft(null)
      return
    }
    let live = true
    setDraft((d) => ({ media: d?.media, busy: true }))
    const ask = async (window?: [number, number]) => {
      const r = await fetch("/host/make", { method: "POST", headers: { "content-type": "application/json" }, body: window ? JSON.stringify({ ...JSON.parse(body), window }) : body })
      if (!r.ok) throw new Error((await r.text()) || `the host answered ${r.status}`)
      return (await r.json()) as { media: string }
    }
    const t = setTimeout(async () => {
      try {
        const { fps, frames } = at.current
        if (frames / fps > LONG) {
          const f = at.current.frame
          const frame = typeof f === "function" ? f() : f
          const a = Math.max(0, frame - fps)
          const b = Math.min(frames, frame + 4 * fps)
          const w = await ask([a, b])
          // the old draft goes: it isn't the change; the window plays over the render as it stands
          if (live) setDraft({ busy: true, window: { media: w.media, a, b } })
        }
        const { media } = await ask()
        if (live) setDraft({ media, busy: false })
      } catch (e) {
        if (live) setDraft((d) => ({ media: d?.media, busy: false, error: (e as Error).message }))
      }
    }, 500)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [body])
  return draft
}

/** A small note over the picture: the draft rendering or playing, or the video waiting on data. */
export function StageNote({ draft, buffering }: { draft: Draft | null; buffering: boolean }) {
  const text = draft?.error ? "Draft failed" : draft?.busy && draft.window ? "Draft here · the rest rendering" : draft?.busy ? "Rendering draft…" : draft?.media ? "Draft" : buffering ? "Buffering…" : null
  if (!text) return null
  return (
    <Tip label={draft?.error ?? (draft ? "Your change, rendered as a quick draft. Done renders it at full quality." : "Loading the render")}>
      <span
        className={cn(
          "absolute top-3 left-3 flex items-center gap-1.5 rounded-md border border-line bg-overlay/90 px-2 py-0.5 text-2xs text-ink-2 backdrop-blur",
          draft?.error && "text-fail",
        )}
        data-testid="stage-note"
        data-state={draft?.error ? "error" : draft?.busy && draft.window ? "window" : draft?.busy ? "rendering" : draft?.media ? "draft" : "buffering"}
      >
        {(draft?.busy || (!draft && buffering)) && <span className="size-1.5 animate-pulse rounded-full bg-accent" aria-hidden />}
        {text}
      </span>
    </Tip>
  )
}

const TAB: Record<PanelTab, { label: string; icon: React.ComponentType<{ className?: string }> }> = {
  layers: { label: "Layers", icon: Layers },
  properties: { label: "Properties", icon: Tuning },
  versions: { label: "Versions", icon: History },
  notes: { label: "Notes", icon: NotesIcon },
}

/** The right panel: Layers, Properties and Versions, resizable like the feed's rail. */
function Panel({ tabs, versions, used, notes, show }: { tabs: PanelTab[]; versions: React.ReactNode; used?: React.ReactNode; notes?: { list: React.ReactNode; composer: React.ReactNode; count: number }; /** a tab asked for (Comment on the picture asks for Notes) */ show?: { tab: PanelTab; n: number } }) {
  const [tab, setTab] = useState<PanelTab>(tabs[0])
  useEffect(() => {
    if (show && tabs.includes(show.tab)) setTab(show.tab)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show?.n])
  const panel = usePanelWidth("composition-panel", 300, 240, 560)
  const detail = useContext(Detail)
  // picking a part shows its properties
  const hasProperties = tabs.includes("properties")
  useEffect(() => {
    if (detail?.selected && hasProperties) setTab("properties")
  }, [detail?.selected, hasProperties])
  return (
    <aside aria-label="Composition panel" style={{ width: panel.width }} className="relative flex shrink-0 flex-col border-l border-line bg-ground" data-testid="editor-panel">
      <ResizeEdge panel={panel} side="left" label="Resize panel" />
      <div className="flex h-11 shrink-0 items-center gap-1 border-b border-line px-2">
        <HeaderTabs<PanelTab>
          align="start"
          label="Panel"
          value={tab}
          onChange={setTab}
          testid="editor-tab"
          options={tabs.map((t) => ({
            value: t,
            label: TAB[t].label,
            icon: TAB[t].icon,
            badge: t === "notes" && !!notes?.count && <span className="tabular text-2xs text-ink-4">{notes.count}</span>,
          }))}
        />
      </div>
      {tab === "layers" && <LayersPanel>{used}</LayersPanel>}
      {tab === "properties" && <Properties />}
      {tab === "versions" && versions}
      {tab === "notes" && notes && (
        <div className="flex min-h-0 flex-1 flex-col" data-testid="editor-notes">
          <div className="min-h-0 flex-1 overflow-y-auto">{notes.list}</div>
          {notes.composer}
        </div>
      )}
    </aside>
  )
}

/** The picked part's values (Controls without its "send to the agent": here a change is saved as a version). */
function Properties() {
  const { selected, parts } = useDetail()
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="editor-properties">
      <Controls footer={false} />
      {!selected && !!parts?.length && <p className="px-4 pb-4 text-2xs text-ink-4">Changes here join the strip's: save them together from the strip's menu ({osWords("⌘↵).")}</p>}
    </div>
  )
}

/** The components a composition imports, under its Layers: each opens its own page. */
function UsedComponents({ c, v, project, components, compositions, onSaved }: { c: Composition; v: Version; project: string; components: Component[]; compositions: Composition[]; onSaved: () => void }) {
  const [open, setOpen] = useState<string | null>(null)
  if (!c.components.length) return null
  return (
    <section className="mb-3" data-testid="editor-components">
      <h3 className="flex h-7 items-center gap-1.5 px-2 text-2xs text-ink-4">
        <Widget className="size-3" /> Components
      </h3>
      <ul>
        {c.components.map((id) => {
          const comp = components.find((x) => x.id === id)
          const isOpen = open === id && !!comp
          return (
            <li key={id}>
              <div className="group flex h-7 items-center rounded-md transition-colors duration-150 hover:bg-hover">
                <button
                  type="button"
                  disabled={!comp}
                  aria-expanded={isOpen}
                  onClick={() => setOpen(isOpen ? null : id)}
                  className="flex h-full min-w-0 flex-1 items-center gap-2 px-2 text-left text-xs text-ink-2 hover:text-ink disabled:opacity-50"
                  data-testid={`editor-component-${id}`}
                >
                  <Alt className={cn("size-3 shrink-0 text-ink-4 transition-transform duration-150", isOpen && "rotate-90")} />
                  <Widget className="size-3.5 shrink-0 text-ink-4" />
                  <span className="min-w-0 flex-1 truncate">{base(id)}</span>
                </button>
                {comp && (
                  <Tip label="Open the component">
                    <button
                      type="button"
                      aria-label={`Open ${base(id)}`}
                      onClick={() => (location.hash = componentHash(project, id))}
                      className="grid size-7 shrink-0 place-items-center text-ink-4 opacity-0 transition-opacity group-hover:opacity-100 hover:text-ink focus-visible:opacity-100"
                      data-testid={`editor-component-open-${id}`}
                    >
                      <OpenIcon className="size-3.5" />
                    </button>
                  </Tip>
                )}
              </div>
              {isOpen && comp && <InlineProps comp={comp} file={v.path} project={project} compositions={compositions} onSaved={onSaved} />}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** A component's uses in this version, each with its props as controls: saving one writes the next version. */
function InlineProps({ comp, file, project, compositions, onSaved }: { comp: Component; file: string; project: string; compositions: Composition[]; onSaved: () => void }) {
  const { addItem } = useStore()
  const [read, setRead] = useState<PropsRead | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [line, setLine] = useState<number | null>(null)
  const [draft, setDraft] = useState<Record<string, Literal>>({})
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    let live = true
    askComponent<PropsRead>({ op: "read", workspace: workspaceNameOf(project), project, file: comp.path })
      .then((r) => live && setRead(r))
      .catch((e: Error) => live && setError(e.message))
    return () => {
      live = false
    }
  }, [comp.path, project, file])
  if (error) return <p className="px-7 py-1 text-2xs text-fail">{error}</p>
  if (!read) return <p className="px-7 py-1 text-2xs text-ink-4">Reading its props…</p>
  const uses = read.uses.filter((u) => u.file === file)
  if (!uses.length) return <p className="px-7 py-1 text-2xs text-ink-4">Not used in this version.</p>
  const use = uses.find((u) => u.line === line) ?? uses[0]
  const defaults = Object.fromEntries(read.props.flatMap((d) => (d.default !== undefined ? [[d.name, d.default] as const] : [])))
  const values: Record<string, Literal> = { ...defaults, ...use.props, ...draft }
  const changed = Object.keys(draft).filter((k) => !same(draft[k], ({ ...defaults, ...use.props } as Record<string, Literal>)[k]))
  const save = async () => {
    setSaving(true)
    setError(null)
    try {
      const { item } = await writeUse({ project, component: comp.path, exp: read.export, use, set: Object.fromEntries(changed.map((k) => [k, draft[k]])), compositions })
      addItem(item)
      setDraft({})
      onSaved()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }
  return (
    <div className="mb-2 ml-4 space-y-3 border-l border-line py-1 pr-1 pl-3" data-testid={`inline-props-${comp.id}`}>
      {uses.length > 1 && (
        <div className="flex flex-wrap gap-1">
          {uses.map((u, i) => (
            <button
              key={u.line}
              type="button"
              aria-pressed={u.line === use.line}
              onClick={() => {
                setLine(u.line)
                setDraft({})
              }}
              className="tabular rounded-sm px-1.5 font-mono text-2xs leading-5 text-ink-3 transition-colors hover:text-ink aria-pressed:bg-selected aria-pressed:text-ink"
              data-testid={`inline-use-${u.line}`}
            >
              #{i + 1} · line {u.line}
            </button>
          ))}
        </div>
      )}
      {read.props
        .filter((d) => d.kind !== "other")
        .map((d) => (
          <PropControl key={d.name} def={d} value={values[d.name]} changed={changed.includes(d.name)} computed={use.computed.includes(d.name)} onChange={(x) => setDraft((o) => ({ ...o, [d.name]: x }))} />
        ))}
      {changed.length > 0 && (
        <div className="flex items-center justify-end gap-1.5">
          <Button onClick={() => setDraft({})} disabled={saving}>
            Reset
          </Button>
          <Button variant="primary" onClick={save} disabled={saving} data-testid="inline-save">
            {saving ? "Rendering…" : "Save as next version"}
          </Button>
        </div>
      )}
    </div>
  )
}

/** Every version of the composition, newest first: pick one to edit, render one that has no render yet. */
function Versions({ c, current, onPick, dir, onRendered }: { c: Composition; current: Version; onPick: (v: Version) => void; dir: string | null; onRendered: () => void }) {
  return (
    <ul className="min-h-0 flex-1 space-y-px overflow-y-auto p-1.5" data-testid="editor-versions">
      {c.versions.map((v) => (
        <li key={v.path}>
          <button
            type="button"
            onClick={() => onPick(v)}
            aria-current={v.path === current.path}
            className={cn("flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-xs transition-colors duration-150 hover:bg-hover", v.path === current.path && "bg-selected")}
            data-testid={`editor-version-${v.version}`}
          >
            <span className={cn("tabular w-7 font-mono text-2xs", v.path === current.path ? "text-ink" : "text-ink-3")}>v{v.version}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-mono text-2xs text-ink-2">{base(v.path)}</span>
              <span className="block text-2xs text-ink-4">{when(v.modified)}</span>
            </span>
            {v.render ? (
              <Tip label={`Rendered ${when(v.render.at)}`}>
                <span className="size-1.5 rounded-full bg-accent" aria-label="rendered" />
              </Tip>
            ) : (
              dir && <RenderButton file={`${dir}/${v.path}`} onRendered={onRendered} small />
            )}
          </button>
        </li>
      ))}
    </ul>
  )
}

function RenderButton({ file, onRendered, small }: { file: string; onRendered: () => void; small?: boolean }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const go = (e: React.MouseEvent) => {
    e.stopPropagation()
    setBusy(true)
    setError(undefined)
    renderVersion(file).then(onRendered, (x: Error) => setError(x.message)).finally(() => setBusy(false))
  }
  if (small)
    return (
      <span role="button" tabIndex={0} onClick={go} title={error ?? "Render this version"} className={cn("rounded-sm px-1.5 text-2xs leading-5", error ? "text-fail" : "text-ink-3 hover:bg-hover hover:text-ink")} data-testid="editor-render-small">
        {busy ? "Rendering…" : error ? "Failed" : "Render"}
      </span>
    )
  return (
    <span className="flex flex-col items-center gap-2">
      <Button variant="primary" onClick={go} disabled={busy} data-testid="editor-render">
        <Render /> {busy ? "Rendering…" : "Render"}
      </Button>
      {error && <span className="max-w-96 text-center text-2xs text-fail">{error}</span>}
    </span>
  )
}

/** A version with no render yet, in the raea app: it plays live on the engine's stage at once (raea
 *  docs/preview.feature PV4a), its parts pointable and its 3D turned with Orbit; Render makes the video the timeline
 *  edits. */
function Unrendered({ file, c, v, project, versions, onRendered, onVersion }: { file: string; c: Composition; v: Version; project: string; versions: React.ReactNode; onRendered: () => void; /** a change started the next version: its file */ onVersion: (file: string) => void }) {
  const [three, setThree] = useState(false)
  const [wrote, setWrote] = useState(0)
  const [picked, setPicked] = useState<Picked | null>(null)
  // the notes kept with this version's file: Comment on the picture pins the next one to the part clicked and opens
  // them in the panel; a plugin's stage tool writes into the note being written
  const notes = useFileNotes({ project, rel: v.path, picked, hint: "Write a note (C pins it on the picture)" })
  const [show, setShow] = useState<{ tab: PanelTab; n: number }>()
  const toNotes = () => setShow({ tab: "notes", n: Date.now() })
  useEffect(() => {
    let up = true
    fetch("/host/describe", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ workspace: workspaceNameOf(project), project, path: v.path }) })
      .then((r) => (r.ok ? (r.json() as Promise<{ space: string }>) : null))
      .then((d) => up && d && setThree(d.space !== "2d"))
      .catch(() => {})
    return () => void (up = false)
  }, [project, v.path])
  const fps = c.fps ?? 30
  const frames = Math.max(1, Math.round((c.seconds ?? 0) * fps))
  return (
    <>
      <div className="relative flex min-w-0 flex-1" data-testid="editor-live-unrendered">
      <PreviewStage
        poster={posterUrl(project, v.path)}
        make={proxyUrl(project, v.path, "thumb")}
        shown={{ file, size: c.size ?? [1920, 1080], fps, frames, timed: frames > 1, three, rev: `${v.modified}:${wrote}` }}
        selected={picked}
        onSelect={setPicked}
        bar={<RenderButton file={file} onRendered={onRendered} />}
        shows="composition"
        project={{ id: project, name: world.projects.find((x) => x.id === project)?.name ?? project }}
        pins={notes.pins}
        onPin={notes.setOn}
        onNote={(pk) => {
          setPicked(pk)
          toNotes()
          notes.focus()
        }}
        compose={(t) => {
          toNotes()
          notes.append(t)
          notes.focus()
        }}
      />
      {picked && (
        <div className="absolute top-3 right-3 w-72 overflow-hidden rounded-lg border border-line bg-overlay shadow-[var(--shadow-pop,0_10px_15px_-3px_rgb(0_0_0/0.1),0_4px_6px_-4px_rgb(0_0_0/0.1))]">
          <Selected picked={picked} onClose={() => setPicked(null)} float edit={{ shown: file, fork: true, onWrote: (r) => (setWrote((n) => n + 1), onRendered(), r.forked && onVersion(r.forked)) }} />
        </div>
      )}
      </div>
      <Panel tabs={["versions", "notes"]} versions={versions} notes={{ list: notes.list, composer: notes.composer, count: notes.notes.filter((n) => !n.done).length }} show={show} />
    </>
  )
}

function NoRender({ file, version, onRendered }: { file?: string; version: Version; onRendered: () => void }) {
  return (
    <div className="flex max-w-sm flex-col items-center gap-3 text-center">
      <p className="text-sm text-ink-2">v{version.version} hasn't been rendered on {osWords("this Mac")}.</p>
      <p className="text-xs leading-5 text-ink-4">The editor works on a render: the picture to pick parts in and the frames under the strip. Rendering takes as long as raea needs for the piece.</p>
      {file ? <RenderButton file={file} onRendered={onRendered} /> : <p className="text-2xs text-ink-4">This project has no folder on {osWords("this Mac")}.</p>}
    </div>
  )
}
