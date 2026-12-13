// The one timeline under a render in the feed (Shane 11-10: "what happened to the timeline"; 11-12: "we technically
// have two timelines, we only need one ... change the type of timeline I'm looking at"). Two tracks in a fixed order,
// the picture on top and the sound under it (strip/lanes.ts), each tall or short and showing one kind of its own, the
// comments' pins between them, the playhead across all of it. The icon in each track's gutter swaps what it shows,
// or works out one this render is eligible for but hasn't got (its words, its beat, a critique). Pointing at the strip scrubs a preview frame and a time flag; a click or a drag
// seeks; the scene under the pointer lights and takes a comment on the whole clip; with the Comment tool on, a click
// pins a comment at that moment; the scrubber over the lanes only ever seeks, and is the whole timeline when the lanes
// are collapsed (its button, or the top edge's handle, which also resizes them). Every render has one, made or not by raea: the host makes the filmstrip, the
// loudness and the scene cuts once, beside the file (strip/film.ts). Editing by hand is the composition editor's (E).
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react"
import CommentIcon from "~icons/solar/chat-round-line-linear"
import Pause from "~icons/solar/pause-bold"
import Play from "~icons/solar/play-bold"
import Collapse from "~icons/solar/alt-arrow-down-linear"
import Expand from "~icons/solar/alt-arrow-up-linear"
import { canCritique, latestCritique } from "@/agent/critique"
import { Readout } from "@/hardware/Readout"
import { cn } from "@/lib/cn"
import { timecode } from "@/lib/format"
import { type Acts, copy, ObjectMenu } from "@/menus/ObjectMenu"
import type { Note } from "@/model/types"
import { useStore } from "@/store"
import { authorInfo, IconButton } from "@/ui/primitives"
import { type Volume, VolumeControl } from "@/ui/Volume"
import { useDetail } from "../context"
import { kindsOf, makeableOf, type Made, type Mark, useFilm } from "../strip/film"
import { sceneAt, tileFill } from "../strip/geometry"
import { Lane, PINS, TALL, THIN } from "../strip/Lane"
import { LanePicker, type Makeable, type PluginLaneInfo, pluginKind } from "../strip/LanePicker"
import { PluginLane } from "../strip/PluginLane"
import { contributions, useInstalled } from "@/plugins/installed"
import { world } from "@/model/data"
import { CARD, type Moment, MomentComposer } from "../strip/MomentComposer"
import { type SoundBox, soundBoxIn, soundMark } from "../marks"
import type { ShownBox } from "../strip/Spectrogram"
import { atSize, isPluginKind, type Kind, type LaneKind, type Lanes, loadLanes, resolve, saveLanes, sizeOf, type Track, trackOfKind } from "../strip/lanes"
import { Scrubber } from "../strip/Scrubber"

/** the preview frame's width over the strip */
const PREVIEW = 160
/** how far the top edge's handle is dragged for one size */
const STEP = 28

export function Filmstrip({
  media,
  duration,
  time,
  onSeek,
  notes = [],
  onOpen,
  transport,
  lanes: withLanes = true,
}: {
  /** false: the transport's row alone (the timeline SDK's editor is the timeline: docs/timeline.feature TL12, TL14) */
  lanes?: boolean
  media: string | undefined
  duration: number
  time: number
  onSeek: (t: number) => void
  /** the comments pinned to a moment: pins between the lanes in their author's hue */
  notes?: (Note & { resolved?: boolean })[]
  /** a pin clicked: the comment opened at its moment */
  onOpen?: (id: string) => void
  /** the player's play and pause, its loudness, and the file's ⋯: drawn on the strip's own row (Shane 11-12: no row under
   *  the picture, play where the timeline is, no 5-second jumps) */
  transport?: { playing: boolean; toggle: () => void; /** the player's loudness; none where the page doesn't set it (a scene on the stage) */ volume?: Volume; more?: ReactNode }
}) {
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const { film, making, failed, make } = useFilm(media)
  const { item, tool } = useDetail()
  const { items, addComment, critique: critiqueIt } = useStore()
  // the newest critique of this very version: its findings at a moment are the checks lane
  const critique = useMemo(() => {
    const c = latestCritique(item, items)
    return c?.of === item.id ? c : undefined
  }, [item, items])
  const marks: Mark[] = useMemo(() => (critique?.checks ?? []).filter((k) => !k.pass && typeof k.at === "number").map((k) => ({ at: k.at!, rank: k.rank, label: k.name })), [critique])
  // the plugins' lanes (plugins/manifest.ts, point "lane"), offered beside raea's own on every render, each in its track
  const installed = useInstalled()
  const laneOf = useMemo(() => new Map(contributions(installed.plugins, "lane").map((c) => [pluginKind(c.plugin, c.id), c])), [installed.plugins])
  const pluginLanes: PluginLaneInfo[] = [...laneOf].map(([kind, c]) => ({ kind, title: c.title, hint: c.hint, icon: c.icon, track: c.track ?? "picture", by: c.pluginTitle }))
  const trackOf = (k: LaneKind): Track => (isPluginKind(k) ? (laneOf.get(k)?.track ?? "picture") : trackOfKind(k))
  const have: LaneKind[] = [...kindsOf(film, marks), ...laneOf.keys()]
  const [want, setWant] = useState<Lanes>(loadLanes)
  const lanes = resolve(want, have, trackOf)
  // with no file to read a sound from (a scene before its film is in), there is no sound lane: an empty one stood
  // there until the film came and then went, and the picture above it jumped
  const soundLane = media ? lanes.sound : undefined
  const set = (next: Lanes) => {
    setWant(next)
    saveLanes(next)
  }
  // the spectrogram opens tall: a box is drawn on it (FP11c)
  const choose = (track: Track) => (k: LaneKind) => set({ ...want, [track]: k, ...(k === "spectrum" && { tall: { ...want.tall, [track]: true } }) })
  const sized = (track: Track) => (tall: boolean) => set({ ...want, tall: { ...want.tall, [track]: tall } })
  // the lanes put away: the scrubber is the whole timeline (Shane 11-13). The top edge's handle steps through the
  // sizes as it is dragged (STEP px a size, up for more), and a double-click puts the lanes away or brings them back
  const collapsed = !!want.collapsed
  const resizing = useRef<{ y: number; size: number }>(undefined)
  // what this render is eligible for but hasn't got: asked for, it's worked out and lands in its track when it's done.
  // A critique is the store's (agent/critique.ts); it's being made from the moment it's asked until one of this
  // version is in
  const [critiquing, setCritiquing] = useState(false)
  useEffect(() => setCritiquing(false), [item.id, critique])
  const waiting = useRef<Kind>(undefined)
  const makeable: Makeable[] = makeableOf(film, { critique: !critique && canCritique(item) }).map((k) => ({
    kind: k,
    running: k === "checks" ? critiquing : making.includes(k as Made),
    failed: k === "checks" ? undefined : failed[k as Made],
  }))
  const onMake = (k: Kind) => {
    waiting.current = k
    if (k === "checks") {
      setCritiquing(true)
      critiqueIt(item.id)
    } else make(k as Made)
  }
  // the kind asked for is in: its track shows it
  const ready = waiting.current && have.includes(waiting.current) ? waiting.current : undefined
  useEffect(() => {
    if (!ready) return
    waiting.current = undefined
    setWant((w) => {
      const next = { ...w, [trackOfKind(ready)]: ready }
      saveLanes(next)
      return next
    })
  }, [ready])
  // the strip's width, for how many frames fit across it and which words merge: it changes with the rail, not only
  // the window
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const read = () => setWidth(el.getBoundingClientRect().width)
    read()
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", read)
      return () => window.removeEventListener("resize", read)
    }
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
    // (the lanes' box is there only while they are open)
  }, [collapsed])
  const timeAt = (clientX: number) => {
    const r = box.current?.getBoundingClientRect()
    if (!r || !duration) return undefined
    return Math.min(duration, Math.max(0, ((clientX - r.left) / r.width) * duration))
  }
  const seekAt = (clientX: number) => {
    const at = timeAt(clientX)
    if (at !== undefined) onSeek(at)
  }
  // a comment written at a moment, a scene or some words: the picture holds there and a card opens over the strip
  // at that moment (strip/MomentComposer.tsx), not only the notes rail's composer
  const [writing, setWriting] = useState<Moment>()
  const commentAt = (m: Moment) => {
    onSeek(m.t)
    if (transport?.playing) transport.toggle()
    setWriting(m)
  }
  const post = (text: string, files: Parameters<typeof addComment>[5], kind: Parameters<typeof addComment>[4]) => {
    if (!writing) return
    // a box on the sound keeps its span as the pin's and its band as the note's mark (FP11c)
    const s = writing.sound
    const pin = s && duration ? { kind: "time" as const, t: s.from, to: s.to, marks: [soundMark(s, duration)] } : { kind: "time" as const, t: writing.t, ...(writing.scene && { to: writing.scene.to }) }
    addComment(item.id, text, pin, undefined, kind, files)
    setWriting(undefined)
  }
  // where the pointer is over the strip (seconds), while it's there; and whether it's dragging the playhead
  const [hover, setHover] = useState<number>()
  const [dragging, setDragging] = useState(false)
  // a right-click's moment and what was under it (a caption's or the transcript's words): the menu names them and
  // acts on them; a click already seeks, so the menu doesn't offer to
  const [moment, setMoment] = useState(0)
  const [under, setUnder] = useState<string>()
  const cutsNow = film.cuts ?? []
  const sceneNow = cutsNow.length ? sceneAt(cutsNow, moment, duration) : undefined
  const short = (s: string) => (s.length > 28 ? `${s.slice(0, 28)}…` : s)
  const acts: Acts = duration
    ? {
        moment: {
          row: (
            <span className="tabular font-mono text-ink-2">
              {timecode(moment, true)}
              {sceneNow && <span className="font-sans text-ink-4"> · Scene {sceneNow.n}</span>}
            </span>
          ),
        },
        comment: { run: () => commentAt({ t: moment }), label: `Comment at ${timecode(moment, true)}` },
        "comment-scene": sceneNow && { run: () => commentAt({ t: sceneNow.from, scene: sceneNow }), label: `Comment on scene ${sceneNow.n}` },
        // the words quoted into the card's box, the caret after them
        "comment-words": under ? { label: `Comment on “${short(under)}”`, run: () => commentAt({ t: moment, quote: under }) } : undefined,
        "copy-time": copy(timecode(moment, true), "Copied the timecode"),
      }
    : {}

  const t = film.thumbs ?? undefined
  const cuts = film.cuts ?? []
  const pct = (s: number) => (duration ? Math.min(1, Math.max(0, s / duration)) * 100 : 0)
  const at = pct(time)
  // the scene lit: the one a card is open on, else the one under the pointer
  const scene = writing?.scene ?? (hover !== undefined && cuts.length ? sceneAt(cuts, hover, duration) : undefined)
  // the preview frame: the sheet's tile nearest the pointer's moment, kept inside the strip
  const previewN = t && hover !== undefined && !writing ? Math.min(t.count - 1, Math.max(0, Math.floor((hover / duration) * t.count))) : undefined
  const previewW = t ? PREVIEW : 0
  const previewLeft = hover !== undefined && width ? Math.min(width - previewW, Math.max(0, (hover / duration) * width - previewW / 2)) : 0
  const commenting = tool === "comment"
  // the boxes on the sound: each note's in its author's hue, and the one a card is open on (FP11c)
  const boxes: ShownBox[] = notes.flatMap((n) => {
    const b = n.pin?.kind === "time" ? soundBoxIn(n.pin.marks, duration) : undefined
    return b ? [{ ...b, key: n.id, color: authorInfo(n.author).color }] : []
  })
  if (writing?.sound) boxes.push({ ...writing.sound, key: "writing" })
  const onBox = (b: SoundBox | number) => (typeof b === "number" ? commentAt({ t: b }) : commentAt({ t: b.from, sound: b }))
  const lane = { film, marks, duration, width, at, scene, pct, onSeek, boxes, drawBox: commenting, onBox }
  const project = { id: item.project, name: world.projects.find((p) => p.id === item.project)?.name ?? item.project }
  // a plugin's lane in its track, when one is picked there
  const hOf = (track: Track) => (want.tall[track] ? TALL : THIN)
  const pluginIn = (kind: LaneKind | undefined, tall: boolean) => {
    const c = kind && laneOf.get(kind as `plugin:${string}`)
    if (!c || !media) return undefined
    return <PluginLane key={kind} c={c} item={item} project={project} media={media} film={film} marks={marks} notes={notes} duration={duration} width={width} height={tall ? TALL : THIN} tall={tall} time={time} playing={!!transport?.playing} />
  }

  return (
    <div className="relative shrink-0 border-t border-line bg-side px-3 pt-1.5 pb-2.5" data-testid="filmstrip" data-collapsed={collapsed || undefined} data-size={sizeOf(want)} data-frames={t?.count ?? 0} data-peaks={film.peaks?.length ?? 0} data-picture={lanes.picture} data-sound={soundLane ?? ""}>
      {withLanes && <div
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize the timeline"
        title="Drag to resize the timeline. Double-click to collapse it or bring it back."
        data-testid="strip-resize"
        className="group/resize absolute inset-x-0 -top-1 z-30 flex h-2 cursor-ns-resize touch-none items-center justify-center"
        onPointerDown={(e) => {
          if (e.button !== 0) return
          e.preventDefault()
          e.currentTarget.setPointerCapture(e.pointerId)
          resizing.current = { y: e.clientY, size: sizeOf(want) }
        }}
        onPointerMove={(e) => {
          const from = resizing.current
          if (!from) return
          const next = atSize(want, from.size + (from.y - e.clientY) / STEP)
          if (sizeOf(next) !== sizeOf(want)) set(next)
        }}
        onPointerUp={() => (resizing.current = undefined)}
        onPointerCancel={() => (resizing.current = undefined)}
        onDoubleClick={() => set({ ...want, collapsed: !collapsed })}
      >
        <span className="h-0.5 w-10 rounded-full bg-line-strong opacity-0 transition-opacity duration-150 group-hover/resize:opacity-100" />
      </div>}
      {transport && (
        <div role="group" aria-label="Transport" className="mb-1.5 flex h-7 items-center gap-1" data-testid="transport">
          <IconButton kit label={transport.playing ? "Pause" : "Play"} kbd="Space" onClick={transport.toggle} data-testid="play-toggle">
            {transport.playing ? <Pause /> : <Play />}
          </IconButton>
          {/* the time on the transport's screen (src/hardware) */}
          <Readout className="ml-1 h-6 whitespace-nowrap">
            {timecode(time, true)} <span className="text-ink-4">/ {timecode(duration)}</span>
          </Readout>
          <span className="flex-1" />
          {transport.volume && <VolumeControl v={transport.volume} />}
          {withLanes && (
            <IconButton label={collapsed ? "Show the timeline's lanes" : "Collapse the timeline to its scrubber"} onClick={() => set({ ...want, collapsed: !collapsed })} data-testid="strip-collapse" aria-expanded={!collapsed}>
              {collapsed ? <Expand /> : <Collapse />}
            </IconButton>
          )}
          {transport.more}
        </div>
      )}
      {/* the scrubber: it only seeks, whatever tool is on; collapsed, it is the timeline and carries the pins. With the
          timeline SDK's editor on, the editor is the timeline and the strip is its transport alone */}
      {withLanes && (
        <div className={cn("flex items-center gap-2", !collapsed && "mb-1")}>
          {!collapsed && <span className="w-7 shrink-0" aria-hidden />}
          <div className="min-w-0 flex-1">
            <Scrubber duration={duration} time={time} onSeek={onSeek} pins={collapsed ? notes : undefined} onOpen={onOpen} />
          </div>
        </div>
      )}
      {withLanes && !collapsed && (
      <div className="flex items-stretch gap-2">
        {/* what each track shows: its icon opens the kinds this render has and those it can work out; each sits level
            with its lane, the pins' row between them */}
        <div className="flex shrink-0 flex-col" data-testid="lane-pickers">
          <div className="grid place-items-center transition-[height] duration-200 ease-out" style={{ height: hOf("picture") }}>
            <LanePicker track="picture" kind={lanes.picture} have={have} makeable={makeable.filter((m) => trackOfKind(m.kind) === "picture")} plugins={pluginLanes} tall={want.tall.picture} onPick={choose("picture")} onMake={onMake} onTall={sized("picture")} />
          </div>
          {soundLane && (
            <div className="grid place-items-center transition-[height] duration-200 ease-out" style={{ height: hOf("sound"), marginTop: PINS }}>
              <LanePicker track="sound" kind={soundLane} have={have} makeable={makeable.filter((m) => trackOfKind(m.kind) === "sound")} plugins={pluginLanes} tall={want.tall.sound} onPick={choose("sound")} onMake={onMake} onTall={sized("sound")} />
            </div>
          )}
        </div>
        <div className="relative min-w-0 flex-1">
        {writing && <MomentComposer key={`${writing.t}:${writing.scene?.n ?? ""}:${writing.quote ?? ""}:${writing.sound?.band.join() ?? ""}`} item={item} at={writing} left={width > CARD ? Math.min(width - CARD, Math.max(0, (pct(writing.t) / 100) * width - CARD / 2)) : 0} onPost={post} onClose={() => setWriting(undefined)} />}
        <ObjectMenu surface="timeline" acts={acts} asChild>
          <div
            ref={box}
            role="slider"
            aria-label="Timeline"
            aria-valuemin={0}
            aria-valuemax={duration}
            aria-valuenow={Math.round(time * 10) / 10}
            aria-valuetext={timecode(time, true)}
            tabIndex={0}
            onContextMenu={(e) => {
              setMoment(timeAt(e.clientX) ?? time)
              setUnder((e.target as Element).closest?.("[data-run]")?.getAttribute("data-run") ?? undefined)
            }}
            // with the Comment tool on, a press opens the card and leaves the caret in it, not on the strip
            onMouseDown={(e) => commenting && e.button === 0 && e.preventDefault()}
            onPointerDown={(e) => {
              // a right press opens the menu at its moment, without seeking
              if (e.button !== 0) return
              const at = timeAt(e.clientX)
              if (at === undefined) return
              // the Comment tool pins a comment where it's pressed, as it does on the picture
              if (commenting) return commentAt({ t: at })
              e.currentTarget.setPointerCapture(e.pointerId)
              setDragging(true)
              onSeek(at)
            }}
            onPointerMove={(e) => {
              setHover(timeAt(e.clientX))
              if (e.buttons === 1 && dragging) seekAt(e.clientX)
            }}
            onPointerUp={() => setDragging(false)}
            onPointerCancel={() => setDragging(false)}
            onPointerLeave={() => setHover(undefined)}
            onKeyDown={(e) => {
              // a tenth of a second a press, a second with Shift: fine enough to land a note on a frame
              const step = e.shiftKey ? 1 : 0.1
              if (e.key === "ArrowRight") onSeek(Math.min(duration, time + step))
              if (e.key === "ArrowLeft") onSeek(Math.max(0, time - step))
            }}
            className={cn("group/strip relative w-full touch-none select-none rounded-md outline-none focus-visible:ring-1 focus-visible:ring-accent", commenting ? "cursor-copy" : "cursor-pointer")}
          >
            {/* where the pointer is: the time flag just over the strip, and the frame at that moment above it */}
            <div
              className={cn("pointer-events-none absolute bottom-full z-20 mb-2 flex flex-col items-center transition-opacity duration-150", hover === undefined || writing ? "opacity-0" : "opacity-100")}
              style={{ left: previewLeft, width: previewW || undefined }}
              aria-hidden
              data-testid="filmstrip-preview"
            >
              <span className="tabular rounded-sm bg-overlay px-1.5 py-0.5 font-mono text-2xs whitespace-nowrap text-ink shadow-md">
                {timecode(hover ?? 0, true)}
                {scene && <span className="font-sans text-ink-3"> · Scene {scene.n}</span>}
              </span>
            </div>
            {t && previewN !== undefined && (
              <div
                className={cn("pointer-events-none absolute z-20 overflow-hidden rounded-md shadow-[0_8px_24px_-8px_rgb(0_0_0/0.8)] ring-1 ring-line-strong transition-opacity duration-150", hover === undefined ? "opacity-0" : "opacity-100")}
                style={{ left: previewLeft, bottom: "calc(100% + 2.25rem)", width: PREVIEW, height: Math.round(PREVIEW / (t.w / t.h)), ...tileFill(t, previewN) }}
                aria-hidden
                data-testid="filmstrip-preview-frame"
              />
            )}

            <Lane kind={lanes.picture} tall={want.tall.picture} {...lane} plugin={pluginIn(lanes.picture, want.tall.picture)} />

            {/* comments: a pin at each one's moment, in its author's hue; hover reads its first line, click opens it */}
            <div className="relative" style={{ height: PINS }} data-testid="filmstrip-pins">
              {writing && <span className="pointer-events-none absolute top-1/2 z-10 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent ring-2 ring-side" style={{ left: `${pct(writing.t)}%` }} data-testid="moment-pin" />}
              {notes.map((n) => {
                const pt = n.pin?.t
                if (pt === undefined) return null
                const line = n.text.split("\n")[0]
                return (
                  <button
                    key={n.id}
                    type="button"
                    data-testid={`mark-${n.id}`}
                    aria-label={`Open the comment at ${pt.toFixed(1)} s: ${line}`}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation()
                      onOpen?.(n.id)
                    }}
                    className={cn("group/mark absolute inset-y-0 z-10 flex w-3 -translate-x-1/2 items-center justify-center", n.resolved && "opacity-40")}
                    style={{ left: `${pct(pt)}%` }}
                  >
                    <span className="size-1.5 rounded-full ring-2 ring-side transition-transform duration-150 group-hover/mark:scale-150" style={{ background: authorInfo(n.author).color }} />
                    <span className="pointer-events-none absolute bottom-full left-1/2 z-30 mb-1 hidden max-w-[240px] -translate-x-1/2 truncate rounded-md bg-overlay px-2 py-1 text-2xs whitespace-nowrap text-ink shadow-lg group-hover/mark:block">{line}</span>
                  </button>
                )
              })}
            </div>

            {soundLane && <Lane kind={soundLane} tall={want.tall.sound} {...lane} plugin={pluginIn(soundLane, want.tall.sound)} />}

            {/* comment on the clip under the pointer: a small button at the scene's end, from the pin row */}
            {scene && onOpen && (
              <button
                type="button"
                aria-label={`Comment on scene ${scene.n}`}
                title={`Comment on scene ${scene.n} (${timecode(scene.from)} to ${timecode(scene.to)})`}
                data-testid="filmstrip-comment-scene"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation()
                  commentAt({ t: scene.from, scene })
                }}
                className="absolute top-1 z-20 flex size-6 -translate-x-full items-center justify-center rounded-md bg-overlay/90 text-ink-2 shadow-md ring-1 ring-line-strong transition-colors hover:bg-selected hover:text-ink [&_svg]:size-3.5"
                style={{ left: `calc(${pct(scene.to)}% - 4px)` }}
              >
                <CommentIcon />
              </button>
            )}

            {/* the pointer's line, and the playhead: its line crosses every lane, a flag on top */}
            {hover !== undefined && !dragging && <span className="pointer-events-none absolute inset-y-0 z-10 w-px -translate-x-1/2 bg-ink/50" style={{ left: `${pct(hover)}%` }} />}
            <span
              className={cn("pointer-events-none absolute -top-1 -bottom-1 z-10 w-0.5 -translate-x-1/2 rounded-full bg-accent shadow-[0_0_0_2px_var(--accent-soft)]", !dragging && "transition-[left] duration-100 ease-linear")}
              style={{ left: `${at}%` }}
              data-testid="filmstrip-playhead"
            >
              <span className="absolute -top-0.5 left-1/2 size-2 -translate-x-1/2 rounded-full bg-accent" />
            </span>
          </div>
        </ObjectMenu>
        </div>
      </div>
      )}
    </div>
  )
}
