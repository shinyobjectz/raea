import { type ImgHTMLAttributes, useCallback, useEffect, useRef, useState } from "react"
import Hand from "~icons/solar/move-linear"
import Fit from "~icons/solar/maximize-square-minimalistic-linear"
import Split from "~icons/solar/square-transfer-horizontal-linear"
import Prev from "~icons/solar/alt-arrow-left-linear"
import Next from "~icons/solar/alt-arrow-right-linear"
import Grid from "~icons/solar/widget-4-linear"
import { useAspect } from "@/lib/aspect"
import { HostImg } from "@/preview/HostImg"
import { cn } from "@/lib/cn"
import { mediaUrl, pageUrl } from "@/model/data"
import { canPick, versionNumber } from "@/model/rules"
import type { LookItem } from "@/model/types"
import { useStore } from "@/store"
import { authorInfo, IconButton } from "@/ui/primitives"
import { Wipe } from "../blocks/Compare"
import { GUTTER, LabelLayer } from "../blocks/Callouts"
import { Baked, Frame, Stage } from "../blocks/Frame"
import { ON_PICTURE, Toolbar, useCommonTools, type Tool } from "../blocks/Toolbar"
import { useDetail } from "../context"

/** Zoom and pan for stills: wheel zooms around the pointer, the hand tool (or holding Space) drags. */
function useCanvas() {
  const [view, setView] = useState({ k: 1, x: 0, y: 0 })
  const [space, setSpace] = useState(false)
  useEffect(() => {
    const down = (e: KeyboardEvent) => e.key === " " && !(e.target instanceof HTMLTextAreaElement) && (e.preventDefault(), setSpace(true))
    const up = (e: KeyboardEvent) => e.key === " " && setSpace(false)
    window.addEventListener("keydown", down)
    window.addEventListener("keyup", up)
    return () => {
      window.removeEventListener("keydown", down)
      window.removeEventListener("keyup", up)
    }
  }, [])
  const zoom = useCallback((f: number) => setView((v) => ({ ...v, k: Math.min(8, Math.max(0.25, v.k * f)) })), [])
  return { view, setView, space, zoom, fit: () => setView({ k: 1, x: 0, y: 0 }) }
}

function Canvas({ children, panning, canvas, overlay, gutter }: { children: React.ReactNode; panning: boolean; canvas: ReturnType<typeof useCanvas>; overlay?: React.ReactNode; /** keep room beside the still for its labels' tags (raea docs/callouts.feature CO3a) */ gutter?: boolean }) {
  const last = useRef<{ x: number; y: number } | null>(null)
  const { view, setView } = canvas
  const pan = panning || canvas.space
  return (
    <Stage className={cn("dot-grid", pan && "cursor-grab active:cursor-grabbing")}>
      <div
        className="absolute inset-0 z-10"
        style={{ pointerEvents: pan ? "auto" : "none" }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          last.current = { x: e.clientX, y: e.clientY }
        }}
        onPointerMove={(e) => {
          if (!last.current) return
          const dx = e.clientX - last.current.x
          const dy = e.clientY - last.current.y
          last.current = { x: e.clientX, y: e.clientY }
          setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }))
        }}
        onPointerUp={() => (last.current = null)}
      />
      <div
        className="grid size-full place-items-center [container-type:size]"
        // the wheel held down pans, whatever the tool (Shane 11-10: "mousewheel to pan when i click down")
        onPointerDownCapture={(e) => {
          if (e.button !== 1) return
          e.preventDefault()
          e.stopPropagation()
          e.currentTarget.setPointerCapture(e.pointerId)
          last.current = { x: e.clientX, y: e.clientY }
        }}
        onPointerMove={(e) => {
          if (!last.current || !(e.buttons & 4)) return
          const dx = e.clientX - last.current.x
          const dy = e.clientY - last.current.y
          last.current = { x: e.clientX, y: e.clientY }
          setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }))
        }}
        onPointerUp={(e) => e.button === 1 && (last.current = null)}
        onAuxClick={(e) => e.button === 1 && e.preventDefault()}
        onWheel={(e) => {
          const f = Math.exp(-e.deltaY * 0.0015)
          setView((v) => ({ ...v, k: Math.min(8, Math.max(0.25, v.k * f)) }))
        }}
        style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})`, transformOrigin: "center", ...(gutter ? { paddingLeft: GUTTER, paddingRight: GUTTER } : {}) }}
      >
        {children}
      </div>
      {overlay}
      {/* the zoom, while it's zoomed (11-16: a standing "100%" said nothing) */}
      <span
        className={cn(
          "tabular pointer-events-none absolute right-3 bottom-3 z-20 rounded-sm bg-stage/75 px-1.5 font-mono text-2xs leading-5 text-ink-3 transition-opacity duration-150",
          view.k === 1 && "opacity-0",
        )}
        data-testid="look-zoom"
      >
        {Math.round(view.k * 100)}%
      </span>
    </Stage>
  )
}

/** A still's address: a library file through the host's /media, or, already a page address (a chat's preview copy from
 *  /host/look, agent/ChatStills.tsx), as it is. */
const stillUrl = (path: string) => (path.startsWith("/host/") || /^[a-z]+:/i.test(path) ? pageUrl(path) : mediaUrl(path))
/** A still as an <img>; one from /host/ through HostImg, since raea's window reads an <img>'s /host/ address as a file */
function Pic({ path, ...rest }: Omit<ImgHTMLAttributes<HTMLImageElement>, "src" | "onError"> & { path: string }) {
  return path.startsWith("/host/") ? <HostImg src={pageUrl(path)} {...rest} /> : <img src={stillUrl(path)} {...rest} />
}

/** The storyboard's columns by its shots (written out, so Tailwind sees each class). */
const COLUMNS: Record<number, string> = { 2: "grid-cols-2", 3: "grid-cols-2 @3xl/watch:grid-cols-3 lg:grid-cols-3", 4: "grid-cols-2 @3xl/watch:grid-cols-4 lg:grid-cols-4" }

/** look: a canvas for stills. Templates: canvas, storyboard (step through shots), compare (a wipe against the
 *  previous version). Parts can be picked only on stills raea rendered. `at` opens a storyboard on that shot instead
 *  of the board (a chat's picture, opened from its thumbnail). */
export function Look({ item, template, at }: { item: LookItem; template: string; at?: number }) {
  const { versions, tool, setTool, draft, setDraft } = useDetail()
  const { byId } = useStore()
  const canvas = useCanvas()
  const [shot, setShot] = useState(at ?? 0)
  // a storyboard opens as the board, every shot at once; picking one dives into it, and the grid button comes back
  const [board, setBoard] = useState(at === undefined)
  const [side, setSide] = useState(false)
  const pickable = canPick(item)
  const common = useCommonTools({ pick: pickable, draw: true })
  const prev = versions.length > 1 ? (versions[versions.length - 2] as LookItem) : undefined
  const live = byId.get(item.id) ?? item
  const storyboard = template === "storyboard" && item.media.length > 1
  const comparing = template === "compare" && prev
  // what is pinned to each shot: the open comments and what went to the agent, so a new pin shows on the board at once
  const marks = (i: number) => [...(live.comments ?? []).filter((c) => !c.resolved), ...live.notes].filter((n) => n.pin?.t === i)
  const commenting = tool === "comment"

  useEffect(() => {
    if (!storyboard) return
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLTextAreaElement) return
      if (e.key === "Escape") setBoard(true)
      if (e.key === "ArrowRight") setShot((s) => Math.min(item.media.length - 1, s + 1))
      if (e.key === "ArrowLeft") setShot((s) => Math.max(0, s - 1))
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [storyboard, item.media.length])
  // a pin belongs to its shot: moving to another drops it, but a pin dropped on the board for the shot it opens stays
  useEffect(() => {
    if (draft?.t !== undefined && draft.t !== shot) setDraft(undefined)
  }, [shot]) // only when the shot changes

  const tools: Tool[] = [
    { id: "hand", label: "Pan", icon: <Hand />, kbd: "H", active: tool === "hand", onClick: () => setTool(tool === "hand" ? null : "hand") },
    // (zooming is the wheel's, around the pointer, and + and − from the keys: no buttons for it. Fit puts it back)
    { id: "fit", label: "Fit to stage", icon: <Fit />, kbd: "0", onClick: canvas.fit },
  ]
  const zoomBy = canvas.zoom
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t instanceof HTMLTextAreaElement || t instanceof HTMLInputElement || t?.isContentEditable || e.metaKey || e.ctrlKey) return
      if (e.key === "+" || e.key === "=") zoomBy(1.25)
      if (e.key === "-" || e.key === "−") zoomBy(0.8)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [zoomBy])
  if (comparing) tools.push({ id: "side", label: side ? "Wipe" : "Side by side", icon: <Split />, active: side, onClick: () => setSide(!side) })

  // each still framed at its own shape, never cropped to 16:9 (Shane 11-10): the shown one's, and the board's (its first
  // shot's) for the storyboard's grid and filmstrip
  const shown = item.media[storyboard ? shot : 0]
  const shape = useAspect(shown?.aspect)
  const boardShape = useAspect(item.media[0]?.aspect)

  if (!item.media.length)
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <Stage className="dot-grid">
          <div className="max-w-sm text-center text-sm text-ink-3">Planned: nothing made yet. Notes left here go to the agent before it starts.</div>
        </Stage>
        <Toolbar common={common.filter((t) => !ON_PICTURE.has(t.id))} />
      </div>
    )

  const still = (path: string, of: LookItem = item, onLoad?: typeof shape.onLoad) => (
    <Baked values={of.component.values}>
      <Pic path={path} alt="" draggable={false} onLoad={onLoad} className="size-full object-contain select-none" data-still="" />
    </Baked>
  )
  // the shown still's labels (raea docs/callouts.feature CO1b: a storyboard's by their frame), not while comparing
  const labels = comparing ? [] : (item.labels ?? []).filter((l) => (l.frame ?? 0) === (storyboard ? shot : 0) && !l.part && !l.space)
  const v = (i: LookItem) => `v${versionNumber(i, byId)}`

  if (storyboard && board)
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto bg-stage p-6 pb-20" data-testid="storyboard">
          {/* as many columns as there are shots, up to four (11-16, two real stills: half the board's grid sat empty
              and the pair hung top left) */}
          <ol className={cn("mx-auto grid max-w-5xl gap-x-4 gap-y-5", COLUMNS[Math.min(item.media.length, 4)])}>
            {item.media.map((f, i) => {
              const notes = marks(i)
              return (
                <li key={f.path}>
                  <button
                    type="button"
                    onClick={(e) => {
                      // with Comment on, a click on a shot pins a note to that place on it and opens the shot with the pin
                      const img = e.currentTarget.querySelector("img")?.getBoundingClientRect()
                      if (commenting && img && e.clientX >= img.left && e.clientX <= img.right && e.clientY >= img.top && e.clientY <= img.bottom)
                        setDraft({ kind: "place", x: (e.clientX - img.left) / img.width, y: (e.clientY - img.top) / img.height, t: i })
                      else if (commenting) setDraft({ kind: "place", x: 0.5, y: 0.5, t: i })
                      setShot(i)
                      setBoard(false)
                    }}
                    aria-label={commenting ? `Pin a note to shot ${i + 1}` : `Open shot ${i + 1}`}
                    className={cn("group block w-full text-left outline-none", commenting && "cursor-crosshair")}
                    data-testid={`shot-${i}`}
                  >
                    <span className="relative block overflow-hidden rounded-md bg-ground ring-1 ring-line transition-shadow group-hover:ring-2 group-hover:ring-accent group-focus-visible:ring-2 group-focus-visible:ring-accent" style={{ aspectRatio: String(boardShape.aspect) }}>
                      <Pic path={f.path} alt="" draggable={false} onLoad={i === 0 ? boardShape.onLoad : undefined} className="size-full object-contain select-none" />
                      {notes.length > 0 && <span className="absolute top-1.5 right-1.5 size-2 rounded-full ring-2 ring-stage" style={{ background: authorInfo(notes[0].author).color }} />}
                    </span>
                    <span className="tabular mt-1.5 flex items-baseline gap-2 font-mono text-2xs text-ink-3">
                      <span className="text-ink-2">{String(i + 1).padStart(2, "0")}</span>
                      {notes.length > 0 && <span className="truncate font-sans text-ink-4">{notes[0].text}</span>}
                    </span>
                  </button>
                </li>
              )
            })}
          </ol>
        </div>
        <Toolbar common={common.filter((t) => t.id === "comment" || !ON_PICTURE.has(t.id))} />
      </div>
    )

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Canvas
        canvas={canvas}
        panning={tool === "hand"}
        gutter={labels.length > 0}
        overlay={labels.length > 0 ? <LabelLayer key={storyboard ? shot : 0} labels={labels} aspect={shape.aspect} find="img[data-still]" deps={[canvas.view.k, canvas.view.x, canvas.view.y]} /> : undefined}
      >
        {comparing && side ? (
          <div className="flex w-full items-center justify-center gap-4 [container-type:size]" style={{ height: "100%" }}>
            {[prev, item].map((x) => (
              <div key={x.id} className="relative w-1/2" style={{ aspectRatio: String(shape.aspect) }}>
                {still(x.media[0].path, x)}
                <span className="absolute top-2 left-2 rounded-sm bg-stage/75 px-1.5 font-mono text-2xs leading-5 text-ink-2">{v(x)}</span>
              </div>
            ))}
          </div>
        ) : (
          <Frame parts={item.parts} pickable={pickable && !comparing} frameT={storyboard ? shot : undefined} aspect={shape.aspect} still={comparing ? undefined : stillUrl(item.media[storyboard ? shot : 0].path)}>
            {comparing ? <Wipe beforeLabel={v(prev)} afterLabel={v(item)} before={still(prev.media[0].path, prev)} after={still(item.media[0].path, item, shape.onLoad)} /> : still(item.media[storyboard ? shot : 0].path, item, shape.onLoad)}
          </Frame>
        )}
      </Canvas>
      {storyboard && (
        <div className="flex shrink-0 items-center gap-2 border-t border-line bg-ground px-3 py-2" data-testid="filmstrip">
          <IconButton label="All shots" kbd="Esc" onClick={() => setBoard(true)} data-testid="board-view">
            <Grid />
          </IconButton>
          <IconButton label="Previous shot" kbd="←" onClick={() => setShot(Math.max(0, shot - 1))} disabled={shot === 0}>
            <Prev />
          </IconButton>
          <div className="flex flex-1 gap-1.5 overflow-x-auto py-1">
            {item.media.map((f, i) => {
              const notes = marks(i)
              return (
                <button
                  key={f.path}
                  type="button"
                  onClick={() => setShot(i)}
                  aria-label={`Shot ${i + 1}`}
                  aria-current={i === shot}
                  className={cn("relative h-12 shrink-0 overflow-hidden rounded-md outline-offset-1", i === shot ? "outline-2 outline-accent" : "opacity-60 hover:opacity-100")}
                  style={{ aspectRatio: String(boardShape.aspect) }}
                >
                  <Pic path={f.path} alt="" onLoad={i === 0 ? boardShape.onLoad : undefined} className="size-full bg-ground object-contain" />
                  <span className="tabular absolute bottom-0.5 left-1 font-mono text-2xs text-ink drop-shadow">{i + 1}</span>
                  {notes.length > 0 && <span className="absolute top-1 right-1 size-1.5 rounded-full" style={{ background: authorInfo(notes[0].author).color }} />}
                </button>
              )
            })}
          </div>
          <IconButton label="Next shot" kbd="→" onClick={() => setShot(Math.min(item.media.length - 1, shot + 1))} disabled={shot === item.media.length - 1}>
            <Next />
          </IconButton>
        </div>
      )}
      <Toolbar
        left={storyboard ? <span className="tabular px-1 font-mono text-xs text-ink-2">Shot {shot + 1} <span className="text-ink-4">/ {item.media.length}</span></span> : undefined}
        tools={tools}
        common={common}
      />
    </div>
  )
}
