// scene: raea 3D looked at from inside (raea docs/scene-feed.feature). One entry opens straight into its inspector;
// several are a board first (a storyboard's shots, a grid of props or characters), each opening from its tile and
// Esc going back to the board. Under the picture is the feed's one timeline (the watch view's own strip and
// transport), there only when time is part of the scene; the tools stand in the feed's one toolbar.
import { DrawnFrames, DrawnSwitch, useDrawnPlay, useSceneFrames } from "@/timeline/sceneFrames"
import { SceneTimeline } from "@/timeline/SceneTimeline"
import { timelineOn } from "@/timeline/WatchTimeline"
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import BoardIcon from "~icons/solar/widget-linear"
import CheckIcon from "~icons/solar/shield-check-linear"
import DrawIcon from "~icons/solar/pen-new-square-linear"
import WireIcon from "~icons/solar/box-minimalistic-linear"
import MoveIcon from "~icons/solar/move-linear"
import PathIcon from "~icons/solar/routing-2-linear"
import TurnIcon from "~icons/solar/restart-linear"
import ScaleIcon from "~icons/solar/scaling-linear"
import QualityLow from "~icons/solar/speedometer-low-linear"
import QualityMid from "~icons/solar/speedometer-middle-linear"
import QualityMax from "~icons/solar/speedometer-max-linear"
import { cn } from "@/lib/cn"
import type { Pin, SceneItem } from "@/model/types"
import { Board } from "@/scene/Board"
import type { GizmoMode } from "@/scene/Gizmo"
import { SHAPES, type Shape } from "@/scene/host"
import { nameOf as sizeName, useQuality } from "@/scene/quality"
import { Inspector, type InspectorHandle, type Nav, type SceneClock } from "@/scene/Inspector"
import { NavBar } from "@/scene/NavBar"
import { scene as sceneHost } from "@/scene/host"
import { spaceComments } from "@/scene/Pins"
import { useStore } from "@/store"
import { Filmstrip } from "../blocks/Filmstrip"
import { Stage } from "../blocks/Frame"
import { Toolbar, useCommonTools, type Tool } from "../blocks/Toolbar"
import { useDetail } from "../context"
import { useTime } from "../clock"
import { osWords } from "@/lib/machine"

type Place = Extract<Pin, { kind: "place" }>

export function Scene({ item }: { item: SceneItem }) {
  const { tool, setTool, setTime, seekRef, focus, setFocus, draft } = useDetail()
  const time = useTime()
  const { byId } = useStore()
  const now = (byId.get(item.id) ?? item) as SceneItem
  const many = item.entries.length > 1
  const [open, setOpen] = useState<string | null>(many ? null : (item.entries[0]?.id ?? null))
  const entry = item.entries.find((e) => e.id === open) ?? null
  const [clock, setClock] = useState<SceneClock | null>(null)
  const clockNow = useRef<SceneClock | null>(null)
  clockNow.current = clock
  const handle = useRef<InspectorHandle | null>(null)
  const [status, setStatus] = useState<ReactNode | null>(null)
  // a line said over the toolbar goes by itself after a few seconds; a tool's own hint stays while the tool is on
  useEffect(() => {
    if (!status || tool === "draw" || tool === "path") return
    const t = setTimeout(() => setStatus(null), 5000)
    return () => clearTimeout(t)
  }, [status, tool])
  const [shape, setShape] = useState<Shape>("box")
  const [mode, setMode] = useState<GizmoMode>("move")
  // how big the stage draws it: Auto steps down by itself when this computer is short of memory or the scene falls behind
  const quality = useQuality(clock ? { live: clock.live, playing: clock.playing, frame: clock.frame, fps: clock.fps, rev: clock.rev } : null)
  const said = useRef(1)
  useEffect(() => {
    if (quality.choice === "auto" && quality.scale < said.current && quality.why) setStatus(`Drawing at ${sizeName(quality.scale)}: ${quality.why}`)
    said.current = quality.scale
  }, [quality.scale, quality.choice, quality.why])
  const [nav, setNav] = useState<Nav>("orbit")
  const [wire, setWire] = useState(false)
  const common = useCommonTools({ pick: false })

  // a timed scene's film (a render of it as it is now) gives the timeline its frames, cuts and sound, as a render's
  // does; asked for a moment after the scene is live and after each change to its code, and kept until the next is in
  const [film, setFilm] = useState<{ of: string; media: string } | null>(null)
  const file = entry?.file
  // not while this computer is short of memory: a film is a whole render
  const filmable = !!clock?.timed && !!clock.live && quality.pressure === "ok"
  const rev = clock?.rev ?? 0
  useEffect(() => {
    if (!file || !filmable) return
    let up = true
    const t = setTimeout(() => void sceneHost.film(file).then((f) => up && f && setFilm({ of: file, media: f.media }), () => {}), rev ? 3500 : 1200)
    return () => {
      up = false
      clearTimeout(t)
    }
  }, [file, filmable, rev])

  // its frames drawn ahead and kept by range (raea docs/timeline.feature TL10f), for a scene the stage can't play
  // at its own rate: not while this computer is short of memory, and only with the new timeline under it
  const drawable = filmable && timelineOn()
  const frames = useSceneFrames(drawable ? file : undefined, { frames: clock?.frames ?? 0, fps: clock?.fps ?? 30, frame: clock?.frame ?? 0, rev, can: drawable })
  // still being drawn: play holds on a frame not kept yet instead of handing back to the stage (TL10d)
  const drawn = useDrawnPlay(clock, frames.drawn, frames.on, frames.on && drawable && !frames.error && frames.have < (clock?.frames ?? 0))
  const drawnNow = useRef(drawn)
  drawnNow.current = drawn

  // the feed's clock follows the stage's (the drawn frames' while they play); a time note or the strip seeks it
  const seconds = clock ? drawn.frame / clock.fps : 0
  useEffect(() => setTime(seconds), [seconds, setTime])
  const seek = useCallback((t: number) => {
    const c = clockNow.current
    if (!c) return
    c.play(false)
    drawnNow.current.seek(Math.round(t * c.fps))
  }, [])
  useEffect(() => {
    seekRef.current = seek
    return () => void (seekRef.current = null)
  }, [seek, seekRef])
  // a comment being written holds the scene on its frame
  useEffect(() => {
    if (draft) clockNow.current?.play(false)
  }, [draft])

  // a comment opened (from the rail, the strip or its pin): its entry, its moment, the view it was written from
  const comments = useMemo(() => (entry ? spaceComments(now, entry.id) : []), [now, entry])
  const went = useRef<string | null>(null)
  useEffect(() => {
    if (!focus) return void (went.current = null)
    const c = (now.comments ?? []).find((x) => x.id === focus)
    const pin = c?.pin?.kind === "place" ? (c.pin as Place) : undefined
    if (!pin?.space) return
    const at = pin.space.entry ?? item.entries[0]?.id
    if (at && at !== open) return setOpen(at)
    if (went.current === focus || !clock?.live) return
    went.current = focus
    if (pin.t !== undefined && clock.timed) seek(pin.t)
    handle.current?.lookAt(pin.space.view)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, open, clock?.live])

  // Esc on an open entry of a board, with nothing else to let go of: back to the board (before the page's own Esc
  // leaves the item); Space plays a scene that has time
  const esc = useRef({ many, open, tool, draft, focus })
  esc.current = { many, open, tool, draft, focus }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return
      const s = esc.current
      if (e.key === "Escape" && s.many && s.open && !s.tool && !s.draft && !document.querySelector('[data-testid="scene-details"]')) {
        e.preventDefault()
        e.stopImmediatePropagation()
        // one thing at a time: an open comment closes first, then the entry
        if (s.focus) return setFocus(null)
        setOpen(null)
      }
      const c = clockNow.current
      if (e.key === " " && c?.timed && c.live) {
        e.preventDefault()
        drawnNow.current.toggle()
      }
    }
    window.addEventListener("keydown", onKey, true)
    return () => window.removeEventListener("keydown", onKey, true)
  }, [setFocus])
  useEffect(() => {
    setClock(null)
    setStatus(null)
  }, [open])

  if (!entry)
    return (
      <div className="flex min-h-0 flex-1 flex-col bg-stage" data-testid="scene-view" data-open="">
        <Board item={now} onOpen={(id) => (setTool(null), setOpen(id))} />
      </div>
    )

  const live = !!clock?.live
  const why = live ? undefined : "Works once the scene is live in the raea app"
  // the handles' modes are tools, there only while a part a hand can change is picked
  const hands = clock?.handles
  const hand = (id: GizmoMode, label: string, icon: ReactNode, kbd: string, ok: boolean): Tool => ({ id, label, icon, kbd, active: mode === id && ok, disabled: !ok, why: "The scene's code works this out for this part: change it through its props", onClick: () => setMode(id) })
  const QualityIcon = quality.scale >= 1 ? QualityMax : quality.scale >= 0.5 ? QualityMid : QualityLow
  const qualityNow = quality.choice === "auto" ? `Auto, ${sizeName(quality.scale)} now${quality.why ? ` (${quality.why})` : ""}` : `held at ${sizeName(quality.scale)}`
  const tools: Tool[] = [
    ...(hands
      ? [
          hand("move", "Move: drag a handle to move the picked part along an axis, the middle to slide it over the ground (Shift snaps to 10 cm)", <MoveIcon />, "G", hands.move),
          hand("turn", "Rotate: drag a ring's handle to rotate the picked part about that axis (Shift snaps to 15°)", <TurnIcon />, "R", hands.turn),
          hand("scale", "Scale: drag a handle to size the picked part along an axis, the middle for all three (Shift snaps to tenths)", <ScaleIcon />, "S", hands.scale),
        ]
      : []),
    { id: "draw", label: "Draw: drag on a surface to lay a part out there, written into the scene", icon: <DrawIcon />, kbd: "D", active: tool === "draw", disabled: !live, why, onClick: () => setTool(tool === "draw" ? null : "draw") },
    { id: "path", label: "Path: click points through the scene to draw where something should go, as a note", icon: <PathIcon />, kbd: "L", active: tool === "path", disabled: !live, why, onClick: () => setTool(tool === "path" ? null : "path") },
    { id: "check", label: "Check: what floats, sinks or clips on this frame, as raea measures it", icon: <CheckIcon />, kbd: "K", disabled: !live, why, onClick: () => handle.current?.check() },
    { id: "wire", label: "Wireframe: every mesh drawn as its edges over its shading, to see what a mesh is made of", icon: <WireIcon />, kbd: "W", active: wire, disabled: !live, why, onClick: () => setWire(!wire) },
    { id: "quality", label: osWords(`Quality: ${qualityNow}. Click for Auto, full, half or a quarter: a smaller picture is lighter on this Mac`), icon: <QualityIcon />, kbd: "Q", onClick: quality.cycle },
    ...(many ? [{ id: "board", label: "Board: back to every scene of this item", icon: <BoardIcon />, kbd: "B", onClick: () => setOpen(null) } satisfies Tool] : []),
  ]
  // the pointer's own words here: it looks around and picks
  const pointer = common.map((t) => (t.id === "pointer" ? { ...t, label: "Look: click a part to pick it; a drag moves the view, as the toolbar on the right has it" } : t.id === "comment" ? { ...t, label: "Comment: click a surface to pin a note to that point; drag to mark a region" } : t))
  const over =
    tool === "draw" ? (
      <span className="flex items-center gap-1" role="group" aria-label="What to draw" data-testid="draw-shapes">
        {SHAPES.map((s) => (
          <button key={s.id} type="button" aria-pressed={shape === s.id} onClick={() => setShape(s.id)} className={cn("h-5 rounded-sm px-1.5 text-2xs", shape === s.id ? "bg-selected text-ink" : "text-ink-3 hover:text-ink")} data-testid={`draw-shape-${s.id}`}>
            {s.label}
          </button>
        ))}
        {status && <span className="ml-2 border-l border-line pl-2 text-ink-3">{status}</span>}
      </span>
    ) : (
      status
    )

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="scene-view" data-open={entry.id}>
      <Stage>
        {/* the view's own toolbar, across from the tools */}
        <NavBar nav={nav} onNav={setNav} live={live} moved={!!clock?.moved} onFrame={() => handle.current?.frame()} onHome={() => handle.current?.home()} />
        <Inspector key={entry.id} item={now} entry={entry} shape={shape} mode={mode} scale={quality.scale} nav={nav} wire={wire} onClock={setClock} handle={handle} status={setStatus} over={<DrawnFrames play={drawn} />} />
      </Stage>
      {/* the one timeline, the watch view's own, only when time is part of the scene */}
      {/* (with the timeline SDK's editor on, the timeline is the transport too: one row, play first in its bar) */}
      {clock?.timed && !timelineOn() && (
        <Filmstrip
          media={film?.of === entry.file ? film.media : undefined}
          duration={clock.frames / clock.fps}
          time={time}
          onSeek={seek}
          notes={comments}
          onOpen={(id) => setFocus(id)}
          transport={{ playing: drawn.playing, toggle: drawn.toggle }}
        />
      )}
      {clock?.timed && timelineOn() && (
        <SceneTimeline item={item} file={entry.file} rev={clock.rev} frames={clock.frames} fps={clock.fps} frame={drawn.frame} onSeek={drawn.seek} playing={drawn.playing} onToggle={drawn.toggle} onWrote={() => handle.current?.wrote()} onRetime={(by) => handle.current?.retime(by)} notes={comments} onOpen={(id) => setFocus(id)} ready={frames.on || frames.have ? frames.ready : undefined} above={<DrawnSwitch frames={frames} total={clock.frames} fps={clock.fps} can={drawable} />} />
      )}
      <Toolbar common={pointer} tools={tools} status={over ?? undefined} />
    </div>
  )
}
