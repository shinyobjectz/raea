// A component's page (docs/organize.md, 11-07), opened from its row on the Compositions page: the component alone in
// the middle, a still rendered by the host (host/props.ts: a throwaway one-frame composition around it), its props on
// the right as controls read from its TypeScript (number → slider, boolean → switch, a set of strings → a choice, a
// colour → a swatch, a string → a field), and on the left the compositions that use it. Two ways to save: a new
// default, written into the component (every composition that leaves the prop out changes, and the page says how
// many), or one use's values, written into that composition's next version, rendered, and posted to the feed as a
// small update. A prop with no default previews with the value its first use passes.
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import Back from "~icons/solar/arrow-left-linear"
import Widget from "~icons/solar/widget-4-linear"
import Layers from "~icons/solar/layers-minimalistic-linear"
import Open from "~icons/solar/arrow-right-up-linear"
import { Fader } from "@/hardware/Fader"
import { cn } from "@/lib/cn"
import { ResizeEdge, usePanelWidth } from "@/ui/resize"
import { mediaUrl } from "@/model/data"
import type { WatchItem } from "@/model/types"
import { workspaceNameOf } from "@/model/workspace"
import { useStore } from "@/store"
import { Slider, Toggle } from "@/ui/controls"
import { Button, IconButton, Segmented } from "@/ui/primitives"
import { compositionHash, useCompositions, type Composition } from "./data"
import { PinButton } from "./pins"
import { engine } from "./live"
import { posterUrl } from "@/preview/AssetPreview"
import { PreviewStage, type Shown } from "@/preview/PreviewStage"
import { Selected } from "@/preview/Selected"
import { useFileNotes } from "@/preview/FileNotes"
import { mark, startMarks } from "@/preview/marks"
import type { Picked } from "@/preview/stage"

export type Literal = string | number | boolean | Fields
/** An object prop's value, field by field (host/props.ts) */
export type Fields = { [field: string]: string | number | boolean }
export interface PropDef {
  name: string
  kind: "number" | "boolean" | "choice" | "color" | "string" | "fields" | "other"
  optional: boolean
  default?: Literal
  options?: string[]
  type: string
  /** an object's fields, each with the value it has when the object gives none */
  fields?: PropDef[]
  doc?: string
}
/** Two values the same: an object's by its fields. */
export const same = (a: Literal | undefined, b: Literal | undefined) => (typeof a === "object" || typeof b === "object" ? JSON.stringify(a) === JSON.stringify(b) : a === b)
export interface Use {
  file: string
  line: number
  props: Record<string, Literal>
  computed: string[]
}
export interface Read {
  export: string
  props: PropDef[]
  uses: Use[]
  destructured: boolean
}
type Mode = { kind: "defaults" } | { kind: "use"; use: Use }
const ASPECTS = { "16:9": [1920, 1080], "9:16": [1080, 1920], "1:1": [1080, 1080] } as const
type Aspect = keyof typeof ASPECTS
const base = (p: string) => p.split("/").pop() ?? p
/** why a component is shown where it's used when it drew without failing: nothing on its stage answered a pick */
const BLANK = "nothing on the stage to point at"

export function ask<T>(body: Record<string, unknown>): Promise<T> {
  return fetch("/host/component", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) =>
    r.ok ? (r.json() as Promise<T>) : r.text().then((t) => Promise.reject(new Error(t || `the host answered ${r.status}`))),
  )
}

/** Writes one use's new values into its composition's next version, rendered, and the feed item that says so. */
export async function writeUse(a: { project: string; component: string; exp: string; use: Pick<Use, "file" | "line">; set: Record<string, Literal | null>; compositions: Composition[] }) {
  const { project, component, exp, use, set, compositions } = a
  const out = await ask<{ file: string; tsx: string; media: string; duration: number }>({ op: "use", workspace: workspaceNameOf(project), project, file: component, export: exp, use: { file: use.file, line: use.line }, set })
  const c = compositions.find((x) => x.versions.some((v) => v.path === use.file))
  const name = c?.name ?? base(use.file).replace(/(-v\d+)?\.tsx$/, "")
  const said = `${base(component).replace(/\.tsx$/, "")}: ${Object.entries(set)
    .map(([k, v]) => (v === null ? `${k} removed` : `${k} → ${String(v)}`))
    .join(", ")}`
  const item: WatchItem = {
    id: `${project}-${base(out.file).replace(/\.tsx$/, "")}`,
    type: "watch",
    title: name,
    project,
    status: "posted",
    about: [{ composition: name, sequence: base(out.file) }],
    when: new Date().toISOString(),
    notes: [],
    comments: [],
    media: [{ kind: "video", path: out.media, library: "renders", storage: "local", raeaMade: true }],
    component: { template: "review" },
    connection: "",
    duration: out.duration,
    source: out.tsx,
    edited: { by: "person", said },
  }
  return { out, item }
}

/** A number's slider range, guessed from its value: whole numbers for whole values, room either side. */
function rangeOf(v: number) {
  const whole = Number.isInteger(v)
  const span = Math.max(whole ? 10 : 1, Math.abs(v) * 3)
  return { min: v < 0 ? -span : 0, max: span, step: whole ? 1 : 0.01, default: v }
}

export function ComponentEditor({ project, id }: { project: string; id: string }) {
  const { read: folder, compositions, components, project: p } = useCompositions(project)
  const { addItem } = useStore()
  const props = usePanelWidth("component-properties", 300, 240, 560)
  const comp = components.find((c) => c.id === id)
  const [read, setRead] = useState<Read | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [mode, setMode] = useState<Mode>({ kind: "defaults" })
  const [draft, setDraft] = useState<Record<string, Literal>>({})
  const [aspect, setAspect] = useState<Aspect>("16:9")
  const [frame, setFrame] = useState(30)
  const [shot, setShot] = useState<{ media?: string; busy: boolean; error?: string }>({ busy: false })
  const [saving, setSaving] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const where = { workspace: workspaceNameOf(project), project }
  // how long each step of opening took, sent with the stage's open time (preview/marks.ts)
  useState(startMarks)
  if (folder) mark("folder")
  if (read) mark("props")

  const load = useCallback(() => {
    if (!comp) return
    ask<Read>({ op: "read", ...where, file: comp.path })
      .then((r) => (setRead(r), setError(null)))
      .catch((e: Error) => setError(e.message))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comp?.path, project])
  useEffect(load, [load])

  // what the props are before this page's changes: the defaults, or the picked use's values over them; a prop with
  // no default borrows its first use's value, so the preview has something to draw
  const first = read?.uses[0]
  const baseValues = useMemo(() => {
    const out: Record<string, Literal> = {}
    for (const d of read?.props ?? []) {
      if (d.default !== undefined) out[d.name] = d.default
      else if (first && first.props[d.name] !== undefined) out[d.name] = first.props[d.name]
    }
    return mode.kind === "use" ? { ...out, ...mode.use.props } : out
  }, [read, first, mode])
  const values = { ...baseValues, ...draft }
  const changed = Object.keys(draft).filter((k) => !same(draft[k], baseValues[k]))

  // the preview, a beat after the last change
  // with the engine's stage (the raea app) the still is only the poster, made once for the values the page opens on;
  // the stage shows each change as it's made (raea docs/preview.feature PV4)
  const live = !!engine()
  // a component that can't draw alone: the wrapper the stage failed on and why (the page shows it where it's used)
  const [alone, setAlone] = useState<{ file: string; why: string } | null>(null)
  const key = JSON.stringify([live ? baseValues : values, live ? 0 : frame, aspect, read?.export])
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => {
    // with the stage, the still is only wanted when the stage can't draw it: rendered beside the stage's opening it
    // took the GPU the stage was opening on
    if (!comp || !read || (live && !alone)) return
    clearTimeout(timer.current)
    setShot((s) => ({ ...s, busy: true, error: undefined }))
    let up = true
    timer.current = setTimeout(() => {
      const [width, height] = ASPECTS[aspect]
      ask<{ media: string }>({ op: "preview", ...where, file: comp.path, export: read.export, props: live ? baseValues : values, frame: live ? 0 : frame, width, height })
        .then((r) => up && setShot({ media: r.media, busy: false }))
        .catch((e: Error) => up && setShot((s) => ({ ...s, busy: false, error: e.message })))
    }, live ? 0 : 450)
    return () => {
      up = false
      clearTimeout(timer.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, comp?.path, !!alone])

  // what the stage plays: a wrapper around the component (host/preview/views.ts), written for the values the page
  // opens on and the frame's size; the values as they change go to it as props
  const [view, setView] = useState<{ file: string; frames: number; timed: boolean; three: boolean; rev: string } | null>(null)
  // counts the changes written into the code from the selection's card: each opens the piece again
  const [wrote, setWrote] = useState(0)
  const viewKey = JSON.stringify([baseValues, aspect, read?.export, comp?.path, wrote])
  useEffect(() => {
    if (!live || !comp || !read) return
    let up = true
    const [width, height] = ASPECTS[aspect]
    fetch("/host/view", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...where, path: comp.path, export: read.export, props: baseValues, width, height }) })
      .then((r) => (r.ok ? (r.json() as Promise<{ description: { timed: boolean; space: string }; view: { file: string; frames: number } }>) : r.text().then((t) => Promise.reject(new Error(t)))))
      .then((v) => up && (mark("view"), setView({ file: v.view.file, frames: v.view.frames, timed: v.description.timed, three: v.description.space !== "2d", rev: viewKey })))
      .catch((e: Error) => up && setError(e.message))
    return () => void (up = false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewKey, live])
  const [picked, setPicked] = useState<Picked | null>(null)
  // notes kept with the component's file: Comment (C) on the stage pins one to the point clicked on a part
  const notes = useFileNotes({ project, rel: comp?.path ?? "", picked, hint: "Write a note (C pins it on the picture)", onError: setError })

  // only each composition's newest version counts: older versions are history, and a save writes past the newest anyway
  const current = useMemo(() => {
    const newest = new Set(compositions.flatMap((c) => (c.versions[0] ? [c.versions[0].path] : [])))
    return (read?.uses ?? []).filter((u) => newest.has(u.file) || !compositions.some((c) => c.versions.some((v) => v.path === u.file)))
  }, [read, compositions])
  const users = useMemo(() => {
    const byFile = new Map<string, Use[]>()
    for (const u of current) byFile.set(u.file, [...(byFile.get(u.file) ?? []), u])
    return byFile
  }, [current])
  // a component that can't draw alone (a look that wraps a shot's 3D and needs its camera rig, a wipe between two
  // pictures it is given): the stage shows it where it's used instead, the first composition that uses it, so the
  // page always shows something. `alone`: the wrapper the stage failed on and why.
  const inComposition = (uses: Use[]) => {
    for (const u of uses) {
      const c = compositions.find((x) => x.versions[0]?.path === u.file)
      if (c) return { use: u, c }
    }
    return null
  }
  // used by no composition, only inside other components (a kit's glow inside its line): the nearest of those a
  // composition uses, through their imports, and its uses there
  const via = useMemo(() => {
    if (!comp || inComposition(current)) return null
    const seen = new Set([comp.id])
    let ring = comp.within ?? []
    while (ring.length) {
      const near = ring.map((id) => components.find((x) => x.id === id)).filter((x) => !!x)
      const hit = near.find((x) => x.usedBy.length)
      if (hit) return hit
      for (const x of near) seen.add(x.id)
      ring = [...new Set(near.flatMap((x) => x.within ?? []))].filter((id) => !seen.has(id))
    }
    return null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comp, current, compositions, components])
  const [viaUses, setViaUses] = useState<Use[]>([])
  useEffect(() => {
    if (!via) return setViaUses([])
    let up = true
    ask<Read>({ op: "read", ...where, file: via.path })
      .then((r) => up && setViaUses(r.uses))
      .catch(() => {})
    return () => void (up = false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [via?.path, project])
  const home = useMemo(() => {
    const direct = inComposition(current)
    if (direct) return direct
    const inside = via && inComposition(viaUses)
    return inside ? { ...inside, via } : null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, compositions, via, viaUses])
  const inHome = !!(alone && view && alone.file === view.file && home && folder?.dir)
  // a default reaches every use that leaves the prop out
  const reach = (prop: string) => new Set(current.filter((u) => !(prop in u.props)).map((u) => u.file)).size
  const reached = new Set(changed.flatMap((k) => current.filter((u) => !(k in u.props)).map((u) => u.file))).size

  const saveDefaults = async () => {
    if (!comp || !read) return
    setSaving("defaults")
    setError(null)
    try {
      for (const k of changed) await ask({ op: "default", ...where, file: comp.path, export: read.export, prop: k, value: draft[k] })
      setDraft({})
      setSaved(`New default${changed.length === 1 ? "" : "s"} saved in ${base(comp.path)}${reached ? `: ${reached} composition${reached === 1 ? "" : "s"} change` : ""}.`)
      load()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSaving(null)
    }
  }
  const saveUse = async (use: Use) => {
    if (!comp || !read) return
    setSaving("use")
    setError(null)
    try {
      const set = Object.fromEntries(changed.map((k) => [k, draft[k]]))
      const { out, item } = await writeUse({ project, component: comp.path, exp: read.export, use, set, compositions })
      addItem(item)
      setDraft({})
      setMode({ kind: "defaults" })
      setSaved(`Saved as ${base(out.file)}, rendered, and posted to the feed.`)
      load()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSaving(null)
    }
  }

  const header = (
    <header data-drag-region className="flex h-12 shrink-0 items-center gap-2 border-b border-line pr-4 pl-2">
      <IconButton label="Back to Components" kbd="Esc" onClick={() => (location.hash = `#/compositions/${project}/components`)} data-testid="editor-back">
        <Back />
      </IconButton>
      <span className="truncate text-sm text-ink-3">{p?.name ?? project}</span>
      <span className="text-ink-4">/</span>
      <Widget className="size-3.5 shrink-0 text-ink-3" />
      <h1 className="truncate text-sm font-medium text-ink" data-testid="editor-title">
        {comp?.name ?? base(id)}
      </h1>
      {read && read.export !== "default" && <span className="font-mono text-2xs text-ink-4">{read.export}</span>}
      <span className="ml-auto flex items-center gap-2">
        {comp && <PinButton project={project} pin={`component:${comp.id}`} />}
      </span>
    </header>
  )
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      location.hash = `#/compositions/${project}/components`
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [project])

  if (!folder) return <div className="flex h-full flex-col">{header}</div>
  if (!comp)
    return (
      <div className="flex h-full flex-col" data-testid="component-editor">
        {header}
        <p className="m-auto text-sm text-ink-3" data-testid="editor-missing">
          No component by that name in this project's folder.
        </p>
      </div>
    )

  const [w, h] = ASPECTS[aspect]
  const homeFps = home?.c.fps ?? 30
  const homeFrames = Math.max(1, Math.round((home?.c.seconds ?? 0) * homeFps))
  const shown: Shown =
    inHome && home && folder?.dir
      ? { file: `${folder.dir}/${home.use.file}`, size: home.c.size ?? [1920, 1080], fps: homeFps, frames: homeFrames, timed: homeFrames > 1, three: view?.three ?? false, rev: `home:${home.use.file}:${wrote}` }
      : { file: view?.file, size: [w, h], fps: 30, frames: view?.frames ?? 150, timed: view?.timed ?? false, three: view?.three ?? false, rev: view?.rev, props: values, wrapper: where }
  return (
    <div className="flex h-full flex-col" data-testid="component-editor">
      {header}
      <div className="flex min-h-0 flex-1">
        <UsedBy compositions={compositions} users={users} mode={mode} project={project} onMode={(m) => (setMode(m), setDraft({}))} />
        {live && error && !read ? (
          // nothing to put on the stage until its props are read: why, in its place (it said "Opening" for good)
          <div className="grid min-w-0 flex-1 place-items-center bg-stage p-8" data-testid="preview-error">
            <p className="max-w-md text-center text-xs leading-5 text-ink-3">{error}</p>
          </div>
        ) : live ? (
          <div className="flex min-w-0 flex-1 flex-col">
            {inHome && home && alone && (
              <p className="flex h-8 shrink-0 items-center gap-1.5 border-b border-line px-4 text-2xs text-ink-3" data-testid="component-in-use">
                <span className="truncate" title={alone.why}>
                  {alone.why === BLANK ? "Alone it draws nothing to point at" : `Alone it can't draw${/shows nothing/.test(alone.why) ? "" : ` (${alone.why.split("\n")[0]})`}`}. Shown in {home.c.name}, line {home.use.line}, {"via" in home && home.via ? `inside ${home.via.name}, which uses it` : "where it's used"}.
                </span>
                <button type="button" className="ml-auto shrink-0 hover:text-ink" onClick={() => (location.hash = compositionHash(project, home.c.id))}>
                  Open {home.c.name}
                </button>
              </p>
            )}
            <PreviewStage
              shown={shown}
              poster={inHome && home ? posterUrl(project, home.use.file) : shot.media ? mediaUrl(shot.media) : undefined}
              selected={picked}
              onSelect={setPicked}
              bar={inHome ? undefined : <Segmented label="Frame size" value={aspect} onChange={setAspect} options={(Object.keys(ASPECTS) as Aspect[]).map((a) => ({ value: a, label: a }))} testid="preview-aspect" />}
              shows={inHome ? "composition" : "component"}
              fit={inHome ? undefined : "aim"}
              project={{ id: project, name: p?.name ?? project }}
              pins={notes.pins}
              onPin={notes.setOn}
              onNote={(pk) => {
                setPicked(pk)
                notes.focus()
              }}
              compose={notes.append}
              onFailed={(why) => view?.file && shown.file === view.file && setAlone({ file: view.file, why })}
              // alone it draws nothing to point at: shown where it's used, when something uses it
              onBlank={home && !inHome ? () => view?.file && shown.file === view.file && setAlone({ file: view.file, why: BLANK }) : undefined}
            />
          </div>
        ) : (
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="relative grid min-h-0 flex-1 place-items-center overflow-hidden bg-stage p-8 [container-type:size]" data-testid="component-preview">
            <div
              className="relative max-h-full max-w-full overflow-hidden rounded-md bg-[repeating-conic-gradient(var(--color-hover)_0_25%,transparent_0_50%)] bg-[length:24px_24px] ring-1 ring-line"
              style={{ aspectRatio: `${w} / ${h}`, width: `min(100cqw, 100cqh * ${w / h})` }}
            >
              {shot.media && <img src={mediaUrl(shot.media)} alt={`${comp.name} preview`} className={cn("size-full object-contain transition-opacity duration-200", shot.busy && "opacity-60")} />}
              {shot.busy && <span className="absolute top-2 right-2 size-2 animate-pulse rounded-full bg-accent" aria-label="Rendering" data-testid="preview-busy" />}
              {!shot.media && !shot.busy && !shot.error && <span className="absolute inset-0 grid place-items-center text-xs text-ink-4">The preview renders here.</span>}
            </div>
            {shot.error && (
              <p className="absolute right-6 bottom-4 left-6 rounded-md border border-fail/40 bg-overlay px-3 py-2 text-xs text-fail" data-testid="preview-error">
                {shot.error}
              </p>
            )}
          </div>
          <div className="flex h-11 shrink-0 items-center gap-3 border-t border-line px-3">
            <Segmented label="Frame size" value={aspect} onChange={setAspect} options={(Object.keys(ASPECTS) as Aspect[]).map((a) => ({ value: a, label: a }))} testid="preview-aspect" />
            <span className="flex flex-1 items-center gap-2 text-2xs text-ink-4">
              Frame
              <Fader label="Frame" value={frame} range={{ min: 0, max: 150, step: 1, default: 0 }} onChange={setFrame} className="flex-1" testid="preview-frame" />
              <span className="tabular w-8 font-mono text-ink-3">{frame}</span>
            </span>
          </div>
        </div>
        )}
        <aside aria-label="Properties" style={{ width: props.width }} className="relative flex shrink-0 flex-col border-l border-line bg-ground" data-testid="component-properties">
          <ResizeEdge panel={props} side="left" label="Resize properties" />
          <div className="flex h-11 shrink-0 items-center gap-2 border-b border-line px-4 text-xs text-ink">
            {mode.kind === "defaults" ? "Defaults" : `${base(mode.use.file)}, line ${mode.use.line}`}
            {mode.kind === "use" && (
              <button type="button" onClick={() => (setMode({ kind: "defaults" }), setDraft({}))} className="ml-auto text-2xs text-ink-4 hover:text-ink">
                Back to defaults
              </button>
            )}
          </div>
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
            {!read && !error && <p className="text-xs text-ink-4">Reading its props…</p>}
            {read && !read.props.length && <p className="text-xs text-ink-4">This component takes no props.</p>}
            {read?.props.map((d) => (
              <PropControl key={d.name} def={d} value={values[d.name]} changed={changed.includes(d.name)} reach={mode.kind === "defaults" ? reach(d.name) : undefined} computed={mode.kind === "use" && mode.use.computed.includes(d.name)} onChange={(v) => setDraft((x) => ({ ...x, [d.name]: v }))} />
            ))}
            {comp && <div className="-mx-4 -mb-4">{notes.list}</div>}
          </div>
          {picked && <Selected picked={picked} onClose={() => setPicked(null)} edit={view && shown.file ? { shown: shown.file, fork: inHome, onWrote: () => (setWrote((n) => n + 1), load()) } : undefined} />}
          {comp && notes.composer}
          <div className="space-y-2 border-t border-line p-3">
            {error && <p className="text-2xs text-fail" data-testid="component-error">{error}</p>}
            {saved && !changed.length && <p className="text-2xs text-ink-3" data-testid="component-saved">{saved}</p>}
            {mode.kind === "defaults" ? (
              <>
                {changed.length > 0 && <p className="text-2xs text-ink-3" data-testid="component-reach">{reached ? `Affects ${reached} composition${reached === 1 ? "" : "s"} that leave${reached === 1 ? "s" : ""} ${changed.length === 1 ? "it" : "these"} out.` : "No composition picks this up: every use sets it."}</p>}
                {read && !read.destructured && <p className="text-2xs text-ink-4">This component doesn't destructure its props, so it has no defaults to change here.</p>}
                <div className="flex items-center gap-2">
                  <Button onClick={() => setDraft({})} disabled={!changed.length || !!saving}>Reset</Button>
                  <Button variant="primary" className="ml-auto" onClick={saveDefaults} disabled={!changed.length || !!saving || !read?.destructured} data-testid="save-default">
                    {saving === "defaults" ? "Saving…" : "Save as default"}
                  </Button>
                </div>
              </>
            ) : (
              <div className="flex items-center gap-2">
                <Button onClick={() => setDraft({})} disabled={!changed.length || !!saving}>Reset</Button>
                <Button variant="primary" className="ml-auto" onClick={() => saveUse(mode.use)} disabled={!changed.length || !!saving} data-testid="save-use">
                  {saving === "use" ? "Rendering…" : "Save as next version"}
                </Button>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  )
}

/** The compositions that use the component, each use a row: pick one to change only it. "Defaults" changes them all. */
function UsedBy({ compositions, users, mode, project, onMode }: { compositions: Composition[]; users: Map<string, Use[]>; mode: Mode; project: string; onMode: (m: Mode) => void }) {
  const nameOf = (file: string) => compositions.find((c) => c.versions.some((v) => v.path === file))
  const panel = usePanelWidth("component-used-by", 224, 180, 420)
  return (
    <aside aria-label="Used by" style={{ width: panel.width }} className="relative flex shrink-0 flex-col border-r border-line bg-side" data-testid="component-used-by">
      <ResizeEdge panel={panel} side="right" label="Resize used by" />
      <div className="p-1.5">
        <button
          type="button"
          onClick={() => onMode({ kind: "defaults" })}
          aria-current={mode.kind === "defaults"}
          className={cn("flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-xs text-ink-2 hover:bg-hover", mode.kind === "defaults" && "bg-selected text-ink")}
          data-testid="mode-defaults"
        >
          <Widget className="size-3.5 text-ink-3" /> Defaults
        </button>
      </div>
      <h3 className="px-3.5 pt-2 pb-1 text-2xs font-medium text-ink-4">Used by</h3>
      <ul className="min-h-0 flex-1 space-y-px overflow-y-auto px-1.5 pb-2">
        {users.size === 0 && <li className="px-2 py-1 text-2xs text-ink-4">No composition uses it yet.</li>}
        {[...users].map(([file, uses]) => {
          const c = nameOf(file)
          return uses.map((u) => {
            const on = mode.kind === "use" && mode.use.file === u.file && mode.use.line === u.line
            return (
              <li key={`${file}:${u.line}`} className="group relative">
                <button
                  type="button"
                  onClick={() => onMode({ kind: "use", use: u })}
                  aria-current={on}
                  className={cn("flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-hover", on ? "bg-selected text-ink" : "text-ink-2")}
                  data-testid={`use-${file}:${u.line}`}
                >
                  <Layers className="size-3.5 shrink-0 text-ink-4" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{c?.name ?? base(file)}</span>
                    <span className="block truncate font-mono text-2xs text-ink-4">
                      {base(file)}:{u.line}
                    </span>
                  </span>
                </button>
                {c && (
                  <button
                    type="button"
                    aria-label={`Open ${c.name}`}
                    onClick={() => (location.hash = compositionHash(project, c.id))}
                    className="absolute top-1/2 right-1 grid size-6 -translate-y-1/2 place-items-center rounded-md text-ink-4 opacity-0 group-hover:opacity-100 hover:bg-hover hover:text-ink"
                  >
                    <Open className="size-3.5" />
                  </button>
                )}
              </li>
            )
          })
        })}
      </ul>
    </aside>
  )
}

/** One prop's control, by its type. */
export function PropControl({ def, value, changed, reach, computed, onChange }: { def: PropDef; value: Literal | undefined; changed: boolean; reach?: number; computed?: boolean; onChange: (v: Literal) => void }) {
  const label = (
    <span className="flex items-center gap-1.5">
      <span className={cn("font-mono text-2xs", changed ? "text-accent" : "text-ink-2")}>{def.name}</span>
      {!def.optional && def.default === undefined && <span className="text-2xs text-ink-4">required</span>}
      {reach !== undefined && changed && <span className="tabular ml-auto text-2xs text-ink-4">{reach} use{reach === 1 ? "" : "s"}</span>}
    </span>
  )
  const body = (() => {
    if (computed) return <p className="text-2xs text-ink-4">This use passes it as an expression; change it in the file.</p>
    switch (def.kind) {
      case "number": {
        const v = typeof value === "number" ? value : 0
        return <Slider label={def.name} value={v} range={rangeOf(typeof def.default === "number" ? def.default : v)} onChange={onChange} />
      }
      case "boolean":
        return <Toggle label={def.name} checked={value === true} onChange={onChange} />
      case "choice":
        return def.options!.length <= 4 ? (
          <Segmented label={def.name} value={String(value ?? def.options![0])} onChange={(v) => onChange(v)} options={def.options!.map((o) => ({ value: o, label: o }))} />
        ) : (
          <select value={String(value ?? "")} onChange={(e) => onChange(e.target.value)} className="h-7 w-full rounded-md border border-line bg-raised px-2 text-xs text-ink">
            {def.options!.map((o) => (
              <option key={o}>{o}</option>
            ))}
          </select>
        )
      case "color": {
        const v = typeof value === "string" ? value : ""
        return (
          <span className="flex items-center gap-2">
            <label className="relative size-7 shrink-0 overflow-hidden rounded-md ring-1 ring-line-strong" style={{ background: v || "transparent" }}>
              <input type="color" value={/^#[0-9a-f]{6}$/i.test(v) ? v : "#000000"} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 cursor-pointer opacity-0" aria-label={`${def.name} colour`} />
            </label>
            <input value={v} onChange={(e) => onChange(e.target.value)} className="h-7 min-w-0 flex-1 rounded-md border border-line bg-raised px-2 font-mono text-2xs text-ink" />
          </span>
        )
      }
      case "string":
        return <input value={typeof value === "string" ? value : ""} onChange={(e) => onChange(e.target.value)} placeholder={def.optional ? "unset" : ""} className="h-7 w-full rounded-md border border-line bg-raised px-2 text-xs text-ink" />
      case "fields": {
        // the object written whole each time: its values over the default's over a stand-in's for each required field;
        // an optional field the object leaves out shows its stand-in but isn't written until it's changed
        const seeds = (all: boolean) => Object.fromEntries(def.fields!.filter((f) => all || !f.optional).map((f) => [f.name, f.default as string | number | boolean]))
        const cur: Fields = { ...seeds(false), ...(typeof def.default === "object" ? def.default : {}), ...(typeof value === "object" ? value : {}) }
        const shown: Fields = { ...seeds(true), ...cur }
        return (
          <div className="space-y-3 rounded-md border border-line px-3 py-2.5" data-testid={`prop-fields-${def.name}`}>
            {def.fields!.map((f) => (
              <PropControl key={f.name} def={{ ...f, optional: true, default: shown[f.name] }} value={shown[f.name]} changed={false} onChange={(v) => onChange({ ...cur, [f.name]: v as string | number | boolean })} />
            ))}
          </div>
        )
      }
      default:
        return <p className="truncate font-mono text-2xs text-ink-4" title={def.type}>{def.type}</p>
    }
  })()
  return (
    <div className="space-y-1.5" data-testid={`prop-${def.name}`}>
      {def.kind !== "number" && def.kind !== "boolean" && label}
      {(def.kind === "number" || def.kind === "boolean") && reach !== undefined && changed && label}
      {body}
      {def.doc && <p className="text-2xs leading-4 text-ink-4">{def.doc}</p>}
    </div>
  )
}
