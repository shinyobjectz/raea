import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { latestCritique } from "@/agent/critique"
import type { HandEdit, SeqOp } from "@/agent/edit"
import { cn } from "@/lib/cn"
import { timecode } from "@/lib/format"
import type { WatchItem } from "@/model/types"
import { useStore } from "@/store"
import { Button, Kbd, Tip } from "@/ui/primitives"
import { isEdited, type PartEdit } from "../adjust"
import { useDetail } from "../context"
import { useTime } from "../clock"
import { at, normalize, outLength, same, scenesOf, toOutput, toSource, whole, type Seg } from "./segments"
import { Strip, type Marker, type StripPart } from "./Strip"
import { useSitting, versionOf } from "./sitting"
import { splitKey, type RenderData } from "./useRender"
import { setEditorApply, setEditorClips, type EditorEdit } from "@/compositions/selection"
import { osWords } from "@/lib/machine"

/** Hand editing a watch item (docs/craft-system.md, L): the strip, captions moved on the picture itself (the frame's
 *  pick tool, over the render's text boxes), and one action that writes it all back to the composition as the next
 *  version. Returns the strip and the actions separately: the actions sit in the toolbar above the strip. The player
 *  plays the cut: at a segment's end it jumps to the next one's start. It opens scoped to the critique's first
 *  serious moment, when there is one. */

export function useEditor({
  item,
  data,
  video,
  playing,
  seek,
  onRender,
  lead,
}: {
  item: WatchItem
  data: RenderData | undefined
  video: React.RefObject<HTMLVideoElement | null>
  playing: boolean
  /** seeks the player, in seconds of the render */
  seek: (t: number) => void
  /** posts the finished version: the edit, with the version file the sitting wrote (`into`) */
  onRender: (e: HandEdit) => Promise<unknown>
  /** the bar's start: the transport and the picture's tools */
  lead?: React.ReactNode
}) {
  const { edits, setEdit, setEdits, selected, resetAdjust } = useDetail()
  const time = useTime()
  const { items } = useStore()
  const fps = data?.fps ?? 30
  const frames = data?.frames ?? Math.round(item.duration * fps)
  const width = data?.width ?? 1920
  const height = data?.height ?? 1080

  // every change in one history for undo and redo: the cut, the parts' moves, what's placed on the picture, a retune
  // the cut starts with one clip a scene; a move is a part's new span, in frames of the render as it stands
  const cuts = data?.cuts
  const start = useMemo(() => scenesOf(frames, cuts ?? []), [frames, cuts])
  type Moves = Record<number, [number, number]>
  // ops: a composition's <Sequence>s edited on the strip, in order (host/sequences.ts, docs/editing.feature E3)
  type State = { segs: Seg[]; moves: Moves; ops: SeqOp[]; edits: Record<string, PartEdit>; tune: Record<string, number> }
  const fresh = useMemo<State>(() => ({ segs: start, moves: {}, ops: [], edits: {}, tune: {} }), [start])
  const [hist, setHist] = useState<{ past: State[]; now: State; future: State[] }>(() => ({ past: [], now: fresh, future: [] }))
  useEffect(() => setHist({ past: [], now: fresh, future: [] }), [item.id, fresh])
  const segs = hist.now.segs
  const moves = hist.now.moves
  // a change on the strip carries what's on the picture now, so a picture edit not yet in the history isn't lost
  const live = useRef<{ edits: Record<string, PartEdit>; tune: Record<string, number> }>({ edits: {}, tune: {} })
  const setSegs = useCallback((s: Seg[]) => setHist((h) => (same(s, h.now.segs) ? h : { past: [...h.past, h.now], now: { ...h.now, ...live.current, segs: s }, future: [] })), [])
  const ops = hist.now.ops
  const pushOp = useCallback((o: SeqOp) => setHist((h) => ({ past: [...h.past, h.now], now: { ...h.now, ...live.current, ops: [...h.now.ops, o] }, future: [] })), [])
  const sequenced = useRef(false)
  const movePart = useCallback(
    (i: number, from: number, to: number) =>
      sequenced.current
        ? pushOp({ op: "move", i, from, to })
        : setHist((h) => ({ past: [...h.past, h.now], now: { ...h.now, ...live.current, moves: { ...h.now.moves, [i]: [from, to] } }, future: [] })),
    [pushOp],
  )
  const history = {
    undo: () => setHist((h) => (h.past.length ? { past: h.past.slice(0, -1), now: h.past[h.past.length - 1], future: [h.now, ...h.future] } : h)),
    redo: () => setHist((h) => (h.future.length ? { past: [...h.past, h.now], now: h.future[0], future: h.future.slice(1) } : h)),
    canUndo: hist.past.length > 0,
    canRedo: hist.future.length > 0,
  }
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  // the composition's parts as the host lays them out, with the moves made so far: a move the layout refuses (a card
  // on the beats under 1.5 s) comes back as an error and the parts as they were
  type Laid = { parts: StripPart[]; snaps: number[]; ends: number[]; floor: number; error?: string; mode?: "parts" | "sequences"; lanes?: number }
  const [laid, setLaid] = useState<Laid>()
  const moveList = useMemo(() => Object.entries(moves).map(([i, [from, to]]) => ({ i: Number(i), from, to })), [moves])
  useEffect(() => {
    if (!data || !item.source || item.input) return
    let live = true
    fetch("/host/parts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tsx: item.source, moves: moveList, ops }) })
      .then((r) => (r.ok ? (r.json() as Promise<Laid>) : undefined))
      .then((l) => live && l && setLaid(l))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [data, item.source, item.input, moveList, ops])
  sequenced.current = laid?.mode === "sequences"

  // a game's play: its markers are the game's own events (the moments its words change: a point, game over), and
  // its numbers can be retuned from the paused frame
  const isGame = !!item.input
  const markers: Marker[] = useMemo(() => {
    if (isGame) return (data?.captions ?? []).slice(1).map((c) => ({ at: c.start, label: c.text }))
    const c = latestCritique(item, items)
    if (!c || c.of !== item.id) return []
    return c.checks.filter((k) => !k.pass && typeof k.at === "number").map((k) => ({ at: k.at!, rank: k.rank, label: k.name }))
  }, [item, items, isGame, data?.captions])
  const [tunables, setTunables] = useState<{ name: string; value: number }[]>([])
  const [tune, setTune] = useState<Record<string, number>>({})
  const [tuning, setTuning] = useState(false)
  useEffect(() => {
    if (!isGame || !data || !item.source) return
    let live = true
    fetch("/host/play", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "tunables", tsx: item.source }) })
      .then((r) => (r.ok ? (r.json() as Promise<{ name: string; value: number }[]>) : []))
      .then((t) => live && setTunables(t))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [isGame, data, item.source])
  useEffect(() => setTune({}), [item.id])

  live.current = { edits, tune }
  // what's placed on the picture and a retune join the history a beat after they settle, so a drag is one step;
  // undo and redo put them back
  const same2 = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b)
  useEffect(() => {
    if (same2(edits, hist.now.edits) && same2(tune, hist.now.tune)) return
    const t = setTimeout(() => setHist((h) => (same2(edits, h.now.edits) && same2(tune, h.now.tune) ? h : { past: [...h.past, h.now], now: { ...h.now, edits, tune }, future: [] })), 250)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edits, tune])
  useEffect(() => {
    if (!same2(hist.now.edits, edits)) setEdits(hist.now.edits)
    if (!same2(hist.now.tune, tune)) setTune(hist.now.tune)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hist.now])
  const [scope, setScope] = useState<{ at: number } | undefined>()
  const scoped = useRef<string | null>(null)
  useEffect(() => {
    if (scoped.current === item.id || isGame) return
    const serious = markers.find((m) => m.rank === "P0" || m.rank === "P1") ?? markers[0]
    if (serious) {
      scoped.current = item.id
      setScope({ at: serious.at })
    }
  }, [item.id, markers, isGame])

  // the player plays the cut: past a segment's end (or outside every segment) it jumps to the next segment's start
  const cur = useRef(0)
  useEffect(() => {
    if (!playing || !data) return
    let raf = 0
    const tick = () => {
      const v = video.current
      if (v) {
        const f = Math.round(v.currentTime * fps)
        const s = segs[cur.current]
        if (!s || f < s[0] - 1 || f >= s[1]) {
          const inside = segs.findIndex(([a, b]) => f >= a && f < b)
          const next = s && f >= s[1] ? cur.current + 1 : inside >= 0 ? inside : 0
          cur.current = next >= segs.length ? 0 : next
          if (inside !== cur.current) v.currentTime = segs[cur.current][0] / fps
        }
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing, segs, fps, video, data])

  const out = toOutput(segs, Math.round(time * fps)) ?? 0
  const onSeek = (t: number) => {
    const o = Math.round(t * fps)
    cur.current = at(segs, o)?.i ?? 0
    seek(toSource(segs, o) / fps)
  }

  const moved = Object.entries(edits).filter(([id, e]) => id.startsWith("text:") && isEdited(e))
  const cut = !same(normalize(segs), whole(frames))
  const retuned = Object.entries(tune).filter(([k, v]) => tunables.some((t) => t.name === k && t.value !== v))
  const partsMoved = moveList.length
  const changed = cut || moved.length > 0 || retuned.length > 0 || partsMoved > 0 || ops.length > 0
  // a retune takes effect from the paused frame: the play is the same up to it
  const from = Math.round(time * fps)
  const sel = selected?.startsWith("text:") ? selected : undefined
  const selEdit = sel ? edits[sel] : undefined

  // what saving would write: also what the composition editor prerenders as a draft while the edit is unsaved
  const pending: HandEdit | null = changed
    ? {
        fps,
        height,
        ...(cut ? { segments: normalize(segs) } : {}),
        ...(partsMoved ? { parts: moveList } : {}),
        ...(ops.length ? { sequences: ops } : {}),
        ...(retuned.length ? { tune: Object.fromEntries(retuned), from } : {}),
        ...(moved.length
          ? {
              nudges: moved.map(([id, e]) => ({
                ...splitKey(id.slice(5)),
                x: Math.round(e.dx * width),
                y: Math.round(e.dy * height),
                ...(e.scale !== 1 ? { scale: e.scale } : {}),
                ...(e.opacity !== 1 ? { opacity: e.opacity } : {}),
                at: data?.boxOf(id.slice(5)),
              })),
            }
          : {}),
      }
    : null

  // every change is saved as it's made (sitting.ts): Done renders the version and posts it, Discard takes it back
  const sitting = useSitting(item.source, pending, onRender)

  // an agent's change (editor_edit, docs/editing.feature E5) lands as the person's own: a part's edit or a timeline
  // operation, in the same history, so the sitting saves it and undo takes it back
  const agentRef = useRef({ laid, fps, width, height, edits })
  agentRef.current = { laid, fps, width, height, edits }
  useEffect(() => {
    setEditorApply((e: EditorEdit) => {
      const { laid, fps, width, height, edits } = agentRef.current
      if (e.part !== undefined) {
        if (!edits || !(e.dx || e.dy || e.scale || e.opacity)) throw new Error("say how it changes: dx, dy, scale or opacity")
        const name = splitKey(e.part.replace(/^text:/, "")).text
        setEdit(e.part.startsWith("text:") ? e.part : `text:${e.part}`, (was) => ({
          dx: was.dx + (e.dx ?? 0) / width,
          dy: was.dy + (e.dy ?? 0) / height,
          scale: was.scale * (e.scale ?? 1),
          opacity: Math.min(1, was.opacity * (e.opacity ?? 1)),
        }))
        return `“${name}” changed in the working version`
      }
      if (e.clip !== undefined) {
        if (laid?.mode !== "sequences") throw new Error("this composition's timeline has no <Sequence> clips to edit")
        const c = laid.parts.find((p) => p.i === e.clip)
        if (!c) throw new Error(`no clip ${e.clip}: editor_selection lists them`)
        const f = (t: number) => Math.round(t * fps)
        if (e.delete) pushOp({ op: "delete", i: c.i })
        else if (e.split !== undefined) pushOp({ op: "split", i: c.i, at: f(e.split) })
        else if (e.from !== undefined || e.to !== undefined) pushOp({ op: "move", i: c.i, from: e.from !== undefined ? f(e.from) : c.from, to: e.to !== undefined ? f(e.to) : c.to })
        else throw new Error("say what happens to the clip: from/to, split or delete")
        return `clip ${c.i} (${c.label}) changed in the working version`
      }
      throw new Error("name a part or a clip")
    })
    return () => setEditorApply(null)
  }, [setEdit, pushOp])
  useEffect(() => {
    setEditorClips(laid?.mode === "sequences" ? laid.parts.map((p) => ({ i: p.i, label: p.label, from: Math.round((p.from / fps) * 100) / 100, to: Math.round((p.to / fps) * 100) / 100 })) : undefined)
    return () => setEditorClips(undefined)
  }, [laid, fps])
  const clear = () => {
    setTune({})
    setTuning(false)
    setHist({ past: [], now: fresh, future: [] })
    resetAdjust()
  }
  const [confirming, setConfirming] = useState(false)
  useEffect(() => setConfirming(false), [sitting.working])
  const done = async () => {
    setBusy(true)
    setError(undefined)
    try {
      if (await sitting.done()) clear()
    } finally {
      setBusy(false)
    }
  }
  const discard = async () => {
    setConfirming(false)
    await sitting.discard()
    clear()
  }
  // Cmd/Ctrl+Enter is Done
  const doneRef = useRef(done)
  doneRef.current = done
  const ready = !!sitting.working && !busy
  useEffect(() => {
    if (!ready) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        void doneRef.current()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [ready])

  const values =
    sel && selEdit && isEdited(selEdit) ? (
      <span className="flex items-center gap-2 rounded-md border border-line bg-overlay px-2 py-0.5 text-xs" data-testid="move-values">
        <span className="hidden max-w-40 truncate text-ink-2 @3xl/watch:inline">“{splitKey(sel.slice(5)).text}”</span>
        {(["dx", "dy"] as const).map((k) => (
          <label key={k} className="flex items-center gap-1 text-ink-3">
            {k === "dx" ? "x" : "y"}
            <input
              type="number"
              className="tabular w-14 rounded border border-line bg-ground px-1 py-0.5 font-mono text-ink"
              value={Math.round(selEdit[k] * (k === "dx" ? width : height))}
              onChange={(e) => setEdit(sel, (x) => ({ ...x, [k]: Number(e.target.value) / (k === "dx" ? width : height) }))}
            />
          </label>
        ))}
        <span className="hidden text-ink-4 @2xl/watch:inline">px</span>
      </span>
    ) : null

  const removed = frames - outLength(segs)
  const summary = [
    cut && (removed > 0 ? `${(removed / fps).toFixed(1)} s cut` : "re-ordered"),
    moved.length > 0 && `${moved.length} placed`,
    partsMoved > 0 && `${partsMoved} part${partsMoved === 1 ? "" : "s"} retimed`,
    ops.length > 0 && `${ops.length} timeline edit${ops.length === 1 ? "" : "s"}`,
    retuned.length > 0 && `${retuned.length} retuned from ${timecode(from / fps, true)}`,
  ]
    .filter(Boolean)
    .join(" · ")
  const v = versionOf(sitting.working)
  const fault = sitting.error ?? error ?? laid?.error
  // the document's state, in words: what the person's changes are, right now
  const state = !item.source
    ? { text: "Can't save edits: no composition behind this render", tone: "quiet" as const }
    : sitting.status === "error"
      ? { text: "Couldn't save", tone: "fail" as const }
      : sitting.status === "finishing"
        ? { text: `Rendering v${v}…`, tone: "busy" as const }
        : sitting.status === "saving"
          ? { text: v ? `Saving v${v}…` : "Saving…", tone: "busy" as const }
          : sitting.working
            ? { text: `Saved to v${v}`, tone: "ok" as const }
            : // nothing changed: the dot alone, its words in the tip (the bar keeps its room for the edits)
              { text: "", tone: "quiet" as const }

  const trail = (
    <span className="flex shrink-0 items-center gap-1.5 text-xs">
      {isGame && tunables.length > 0 && (
        <span className="relative">
          <button
            type="button"
            data-testid="tune"
            aria-pressed={tuning}
            onClick={() => setTuning((t) => !t)}
            className={cn("rounded-md border px-2.5 py-1 whitespace-nowrap", tuning ? "border-accent text-ink" : "border-line-strong text-ink-2 hover:text-ink")}
          >
            Tune from {timecode(from / fps, true)}
          </button>
          {tuning && (
            <div className="absolute right-0 bottom-full z-20 mb-2 w-64 rounded-lg border border-line bg-overlay p-2 shadow-[0_8px_24px_rgb(0_0_0/0.5)]" data-testid="tune-values">
              <p className="mb-1.5 px-1 text-2xs text-ink-4">The play stays the same up to {timecode(from / fps, true)}; from there it runs with these.</p>
              <div className="max-h-64 space-y-0.5 overflow-y-auto">
                {tunables.map((t) => {
                  const val = tune[t.name] ?? t.value
                  return (
                    <label key={t.name} className="flex items-center gap-2 rounded px-1 py-0.5 hover:bg-hover">
                      <span className={cn("flex-1 truncate font-mono text-2xs", val !== t.value ? "text-ink" : "text-ink-3")}>{t.name}</span>
                      {val !== t.value && <span className="tabular font-mono text-2xs text-ink-4 line-through">{t.value}</span>}
                      <input
                        type="number"
                        data-testid={`tune-${t.name}`}
                        className="tabular w-16 rounded border border-line bg-ground px-1 py-0.5 text-right font-mono text-xs text-ink"
                        value={val}
                        onChange={(e) => setTune((x) => ({ ...x, [t.name]: Number(e.target.value) }))}
                      />
                    </label>
                  )
                })}
              </div>
            </div>
          )}
        </span>
      )}
      <Tip label={fault ?? (summary ? `${summary}. Every change is saved as you make it; Done renders and posts it.` : `No changes yet: each one is saved as you make it.${data?.hasManifest === false ? " This render has no manifest, so its captions can't be moved." : ""}`)}>
        <span
          className={cn(
            "flex max-w-56 items-center gap-1.5 truncate whitespace-nowrap",
            state.tone === "fail" ? "text-fail" : state.tone === "ok" ? "text-ink-2" : state.tone === "busy" ? "text-ink-2" : "text-ink-4",
          )}
          data-testid="edit-state"
          data-state={sitting.status}
        >
          <span
            aria-hidden
            className={cn(
              "size-1.5 shrink-0 rounded-full",
              state.tone === "fail" ? "bg-fail" : state.tone === "busy" ? "animate-pulse bg-accent" : state.tone === "ok" ? "bg-pass" : "bg-line-strong",
            )}
          />
          {state.text && <span className="truncate">{state.text}</span>}
          {summary && <span className="hidden truncate text-ink-4 @3xl/watch:inline" data-testid="edit-summary">· {summary}</span>}
        </span>
      </Tip>
      {sitting.working &&
        (confirming ? (
          <span className="flex items-center gap-1" data-testid="discard-confirm">
            <Button onClick={discard} className="text-fail" data-testid="discard-edit">
              Discard v{v}
            </Button>
            <Button onClick={() => setConfirming(false)}>Keep</Button>
          </span>
        ) : (
          <Tip label={`Take back v${v}: the file goes, v${(v ?? 2) - 1} stays as it was`}>
            <Button onClick={() => setConfirming(true)} disabled={busy} data-testid="discard-start">
              Discard
            </Button>
          </Tip>
        ))}
      <Tip
        label={
          <span className="flex items-center gap-2">
            {sitting.working ? `Render v${v} and post it to the feed` : "Nothing to finish yet"}
            {sitting.working && <Kbd>{osWords("⌘↵")}</Kbd>}
          </span>
        }
      >
        <span>
          <Button variant="primary" onClick={done} disabled={!sitting.working || busy || sitting.status === "saving"} data-testid="render-edit">
            {busy ? "Rendering…" : "Done"}
          </Button>
        </span>
      </Tip>
    </span>
  )

  const strip = data ? (
    <Strip
      fps={fps}
      frames={frames}
      segs={segs}
      onSegs={setSegs}
      words={data.words}
      captions={data.captions}
      markers={markers}
      peaks={data.peaks}
      thumbs={data.thumbs}
      cuts={data.cuts}
      time={out / fps}
      onSeek={onSeek}
      scope={scope}
      history={history}
      center={values}
      lead={lead}
      trail={trail}
      parts={laid?.parts}
      snaps={laid?.snaps}
      ends={laid?.ends}
      floor={laid?.floor}
      onPart={movePart}
      partLanes={laid?.lanes}
      partsLabel={laid?.mode === "sequences" ? "Sequences" : undefined}
      onPartSplit={laid?.mode === "sequences" ? (i, at) => pushOp({ op: "split", i, at }) : undefined}
      onPartDelete={laid?.mode === "sequences" ? (i) => pushOp({ op: "delete", i }) : undefined}
    />
  ) : (
    // the bar stands while the render's frames are read, so the transport and tools don't jump in later
    <div className="shrink-0 border-t border-line bg-stage">
      <div role="toolbar" aria-label="Editor" className="flex h-11 items-center gap-0.5 border-b border-line px-2" data-testid="editor-bar">
        {lead}
        <span className="flex-1" />
        {trail}
      </div>
      <div className="flex h-29 items-center justify-center text-xs text-ink-4" data-testid="strip-loading">
        <span className="animate-pulse">Reading the render's frames…</span>
      </div>
    </div>
  )

  return { strip, pending, busy, sitting, fault }
}
