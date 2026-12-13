// An ask's content on a canvas (Shane 11-10: "if i'm looking at storyboard and images and stills and scripts a
// reactflow experience is probably better"): each question a row of cards (askLayout.ts), to pan, zoom and move about.
// Each card is its picture's own shape, never cropped (Shane 11-10: "not maintaining the aspect ratio ... it ends up
// being cropped out"). A click on a frame opens it, as does a card's Open button or a double-click on its bar ("in the
// canvas i should be able to click into an item right now i cant"): the card fills the canvas, ← and → step through
// the cards, Esc goes back. The radio in a card's bar picks its option; a video, a sound or a script plays or reads in
// its card. Each card takes comments (C) of its own, which name it. The answers stay in the column beside the canvas
// (Ask.tsx).
import { type Node, type NodeProps, ReactFlow, ReactFlowProvider, useNodesState, useReactFlow } from "@xyflow/react"
import "@xyflow/react/dist/base.css"
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react"
import Left from "~icons/solar/alt-arrow-left-linear"
import Right from "~icons/solar/alt-arrow-right-linear"
import Close from "~icons/solar/close-circle-linear"
import Open from "~icons/solar/full-screen-linear"
import Fit from "~icons/solar/maximize-square-minimalistic-linear"
import Minus from "~icons/solar/minus-circle-linear"
import Plus from "~icons/solar/add-circle-linear"
import { aspectOf, fit as fitBox, WIDE } from "@/lib/aspect"
import { cn } from "@/lib/cn"
import { copy } from "@/menus/ObjectMenu"
import { mediaUrl } from "@/model/data"
import { Button, IconButton } from "@/ui/primitives"
import { PinLayer } from "../blocks/PinLayer"
import { useDetail } from "../context"
import { SoundPreview, VideoPreview } from "./AskPreview"
import { canvasOf, openingView, type Piece, type Placed } from "./askLayout"
import { ProsePage, ScriptPage } from "./Script"

type Picks = {
  picked: (key: string) => string | undefined
  sent: boolean
  guessTag: string
  ideaOf: (o: string) => string | undefined
  onPick: (key: string, o: string) => void
}
const PicksCtx = createContext<Picks | null>(null)

/** The canvas's own: a card opens, and a picture says its shape. */
type Board = { open: (id: string) => void; aspect: (id: string, a: number) => void }
const BoardCtx = createContext<Board | null>(null)

type HeadNode = Node<{ placed: Extract<Placed, { type: "head" }> }, "head">
type PieceNode = Node<{ placed: Extract<Placed, { type: "piece" }> }, "piece">

/** A question's words, over its cards. */
function Head({ data }: NodeProps<HeadNode>) {
  const { q, n } = data.placed
  return (
    <div className="ask-card-head flex h-full cursor-grab items-start gap-2.5 pt-1" data-testid={`canvas-head-${q.key}`}>
      <span className="tabular pt-0.5 font-mono text-sm text-ink-4">{n + 1}</span>
      <p className="line-clamp-2 text-base leading-snug text-ink">{q.ask}</p>
    </div>
  )
}

/** What a card says it is: the option's name, or the question's preview's file. */
const nameOf = (p: Piece) => p.option ?? p.preview?.name ?? `Question ${p.n + 1}`

/** One piece: a frame to open, a video or a sound to play, a script to read; its option picked in its bar. */
function Card({ data }: NodeProps<PieceNode>) {
  const { piece } = data.placed
  const picks = useContext(PicksCtx)!
  const board = useContext(BoardCtx)!
  const { tool } = useDetail()
  const { q, option, preview, image } = piece
  const on = !!option && picks.picked(q.key) === option
  const commenting = tool === "comment"
  const idea = option && picks.ideaOf(option)
  const name = nameOf(piece)
  const open = () => board.open(piece.id)
  return (
    <div
      className={cn(
        "flex h-full flex-col overflow-hidden rounded-lg border bg-side shadow-sm transition-colors duration-150",
        on ? "border-accent ring-1 ring-accent" : "border-line",
        picks.sent && option && !on && "opacity-40",
      )}
      data-testid={`canvas-card-${piece.id}`}
      data-picked={on || undefined}
    >
      <div className="ask-card-head flex h-9 shrink-0 cursor-grab items-center gap-2 border-b border-line pr-1 pl-3 text-xs" onDoubleClick={open}>
        {option ? (
          <button
            type="button"
            role="radio"
            aria-checked={on}
            disabled={picks.sent}
            onClick={() => picks.onPick(q.key, option)}
            data-testid={`canvas-pick-${option}`}
            className="nodrag flex min-w-0 items-center gap-2 text-left"
          >
            <span className={cn("size-3 shrink-0 rounded-full border", on ? "border-accent bg-accent" : "border-line-strong")} aria-hidden />
            <span className="truncate font-medium text-ink">{option}</span>
          </button>
        ) : (
          <span className="truncate text-ink-3">
            <span className="tabular mr-1.5 font-mono text-ink-4">{piece.n + 1}</span>
            {name}
          </span>
        )}
        <span className="ml-auto flex shrink-0 items-center gap-1">
          {option === q.guess && <span className="text-2xs text-ink-4">{picks.guessTag}</span>}
          <IconButton label={`Open ${name}`} className="nodrag" data-testid={`canvas-open-${piece.id}`} onClick={open}>
            <Open />
          </IconButton>
        </span>
      </div>
      <PinLayer
        scope={piece.id}
        name={name}
        className="min-h-0 flex-1"
        testid={`canvas-pins-${piece.id}`}
        cover={piece.kind === "sound" || piece.kind === "video"}
        acts={{ pick: !!option && { run: () => picks.onPick(q.key, option), label: `Pick ${option}`, disabled: picks.sent ? "Already sent" : on ? "Picked" : undefined }, "copy-name": copy(name, "Copied the name") }}
      >
        {piece.kind === "still" && image ? (
          // a click opens the frame; with Comment on it pins a note here instead (PinLayer takes it). Never a disabled
          // button: that keeps the click from the card's comments
          <button type="button" onClick={() => !commenting && open()} className={cn("relative block size-full bg-raised", commenting ? "cursor-crosshair" : "cursor-zoom-in")} aria-label={`Open ${name}`} data-testid={`canvas-frame-${piece.id}`}>
            <img
              src={mediaUrl(image)}
              alt={`${name}: a frame rendered by raea`}
              draggable={false}
              onLoad={(e) => {
                const a = aspectOf(e.currentTarget)
                if (a) board.aspect(piece.id, a)
              }}
              className="size-full object-contain"
            />
            {idea && <span className="absolute inset-x-0 bottom-0 line-clamp-2 bg-black/65 px-3 py-2 text-left text-xs text-white/85">{idea}</span>}
          </button>
        ) : piece.kind === "video" && preview ? (
          <div className="nodrag size-full p-2">
            <VideoPreview preview={preview} label={name} fill onAspect={(a) => board.aspect(piece.id, a)} />
          </div>
        ) : piece.kind === "sound" && preview ? (
          <div className="nodrag flex h-full items-center px-3">
            <SoundPreview preview={preview} label={name} />
          </div>
        ) : preview ? (
          // a script reads in its card: the wheel scrolls it, a drag selects its words
          <div className="nodrag nowheel h-full overflow-y-auto bg-ground px-4 py-6" data-testid={`canvas-read-${piece.id}`}>
            {preview.script ? <ScriptPage script={preview.script} /> : <ProsePage text={preview.text ?? ""} />}
          </div>
        ) : null}
      </PinLayer>
    </div>
  )
}

/** A card opened over the canvas: the piece as large as the canvas holds it, at its own shape, with its comments,
 *  its pick, and ← → to the next card. */
function Opened({ piece, at, of, aspect, onStep, onClose }: { piece: Piece; at: number; of: number; aspect?: number; onStep: (d: number) => void; onClose: () => void }) {
  const picks = useContext(PicksCtx)!
  const { q, option, preview, image } = piece
  const name = nameOf(piece)
  const on = !!option && picks.picked(q.key) === option
  const idea = option && picks.ideaOf(option)
  // the room the picture has, so its frame (and the pins in it) is exactly the picture
  const room = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  useEffect(() => {
    const el = room.current
    if (!el) return
    const read = () => setSize({ w: el.clientWidth, h: el.clientHeight })
    read()
    // a window without ResizeObserver reads the room again when the window changes size
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", read)
      return () => window.removeEventListener("resize", read)
    }
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  // the room less its padding (p-6)
  const box = fitBox(aspect ?? WIDE, Math.max(0, size.w - 48), Math.max(0, size.h - 48))
  const pinned = (child: React.ReactNode) => (
    <PinLayer scope={piece.id} name={name} cover={piece.kind === "sound" || piece.kind === "video"} testid={`opened-pins-${piece.id}`} className="size-full">
      {child}
    </PinLayer>
  )
  return (
    <div className="absolute inset-0 z-30 flex flex-col bg-ground" data-testid="canvas-opened" data-piece={piece.id}>
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-line px-3">
        <IconButton label="Back to the canvas" kbd="Esc" onClick={onClose} data-testid="canvas-close">
          <Close />
        </IconButton>
        <span className="min-w-0 truncate text-sm text-ink">
          <span className="tabular mr-2 font-mono text-xs text-ink-4">{piece.n + 1}</span>
          {option ? <span className="font-medium">{option}</span> : name}
          <span className="ml-2 text-ink-3">{q.ask}</span>
        </span>
        <span className="ml-auto flex shrink-0 items-center gap-1">
          {option && (
            <Button variant={on ? undefined : "primary"} disabled={picks.sent || on} onClick={() => picks.onPick(q.key, option)} data-testid="opened-pick">
              {on ? "Picked" : `Pick ${option}`}
            </Button>
          )}
          <span className="tabular mx-1 font-mono text-xs text-ink-4">
            {at + 1} / {of}
          </span>
          <IconButton label="Previous card" kbd="←" onClick={() => onStep(-1)} disabled={at === 0} data-testid="opened-prev">
            <Left />
          </IconButton>
          <IconButton label="Next card" kbd="→" onClick={() => onStep(1)} disabled={at === of - 1} data-testid="opened-next">
            <Right />
          </IconButton>
        </span>
      </div>
      {piece.kind === "read" && preview ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          {pinned(<article className="mx-auto max-w-[760px] px-8 pt-10 pb-24">{preview.script ? <ScriptPage script={preview.script} /> : <ProsePage text={preview.text ?? ""} />}</article>)}
        </div>
      ) : piece.kind === "sound" && preview ? (
        <div className="flex min-h-0 flex-1 items-center justify-center px-10">{pinned(<SoundPreview preview={preview} label={name} />)}</div>
      ) : (
        <div ref={room} className="relative grid min-h-0 flex-1 place-items-center p-6">
          {/* until the room has been measured, the whole room (the picture drawn whole in it) */}
          <div style={box.w > 0 && box.h > 0 ? { width: box.w, height: box.h } : { width: "100%", height: "100%" }} className="relative" data-testid="opened-frame">
            {pinned(
              piece.kind === "video" && preview ? (
                <VideoPreview preview={preview} label={name} fill />
              ) : image ? (
                <img src={mediaUrl(image)} alt={`${name}: a frame rendered by raea`} draggable={false} className="size-full object-contain select-none" data-testid="opened-image" />
              ) : null,
            )}
          </div>
          {idea && <p className="absolute inset-x-0 bottom-3 mx-auto w-fit max-w-[70ch] rounded-md bg-overlay px-3 py-1.5 text-center text-xs text-ink-2">{idea}</p>}
        </div>
      )}
    </div>
  )
}

const nodeTypes = { head: Head, piece: Card }

/** Opens with the board's widest row across the canvas (askLayout.ts openingView): React Flow's own fitView waits on
 *  measuring every card, which raea's window doesn't finish, and fitting everything at once shrinks a long board to
 *  thumbnails. Fit puts it back. The cards grow to their pictures' shapes as they load, so the view fits again each
 *  time until the person pans or zooms. */
function useOpening(box: React.RefObject<HTMLDivElement | null>, placed: Placed[], moved: React.RefObject<boolean>) {
  const { setViewport } = useReactFlow()
  const fit = () => {
    const w = box.current?.getBoundingClientRect().width ?? 0
    if (w < 10) return false
    void setViewport(openingView(placed, w))
    return true
  }
  useEffect(() => {
    if (moved.current) return
    // the canvas's width once it's laid out
    let tries = 0
    let t: ReturnType<typeof setTimeout> | undefined
    const go = () => {
      if (!fit() && tries++ < 40) t = setTimeout(go, 50)
    }
    go()
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placed])
  return fit
}

function Zoom({ fit }: { fit: () => boolean }) {
  const { zoomIn, zoomOut } = useReactFlow()
  return (
    <div className="absolute right-3 bottom-3 z-10 flex items-center gap-0.5 rounded-lg border border-line bg-side p-0.5 shadow-sm" data-testid="canvas-zoom">
      {/* at once: the window runs React Flow's eased moves at its own frame pace, slowly */}
      <IconButton label="Zoom out" data-testid="canvas-zoom-out" onClick={() => void zoomOut()}>
        <Minus />
      </IconButton>
      <IconButton label="Zoom in" data-testid="canvas-zoom-in" onClick={() => void zoomIn()}>
        <Plus />
      </IconButton>
      <IconButton label="Fit the board's width" data-testid="canvas-fit" onClick={() => fit()}>
        <Fit />
      </IconButton>
    </div>
  )
}

type CardNode = HeadNode | PieceNode
const toNodes = (placed: Placed[]): CardNode[] =>
  placed.map((p) =>
    p.type === "head"
      ? { id: p.id, type: "head", position: { x: p.x, y: p.y }, width: p.w, height: p.h, data: { placed: p }, dragHandle: ".ask-card-head", selectable: false }
      : { id: p.id, type: "piece", position: { x: p.x, y: p.y }, width: p.w, height: p.h, data: { placed: p }, dragHandle: ".ask-card-head", selectable: false },
  )

export function AskCanvas({ questions, ...picks }: { questions: Parameters<typeof canvasOf>[0] } & Picks) {
  // each picture's shape, by piece id, as its file says it (16:9 until then)
  const [aspects, setAspects] = useState<Record<string, number>>({})
  const placed = useMemo(() => canvasOf(questions, aspects), [questions, aspects])
  const [open, setOpen] = useState<string | null>(null)
  const aspect = useCallback((id: string, a: number) => setAspects((was) => (Math.abs((was[id] ?? 0) - a) < 0.005 ? was : { ...was, [id]: a })), [])
  const board = useMemo<Board>(() => ({ open: setOpen, aspect }), [aspect])
  return (
    <PicksCtx.Provider value={picks}>
      <BoardCtx.Provider value={board}>
        <ReactFlowProvider>
          <Canvas placed={placed} aspects={aspects} open={open} setOpen={setOpen} />
        </ReactFlowProvider>
      </BoardCtx.Provider>
    </PicksCtx.Provider>
  )
}

function Canvas({ placed, aspects, open, setOpen }: { placed: Placed[]; aspects: Record<string, number>; open: string | null; setOpen: (id: string | null) => void }) {
  const box = useRef<HTMLDivElement>(null)
  // the person has panned or zoomed: the view stays where they put it
  const moved = useRef(false)
  const fit = useOpening(box, placed, moved)
  const [nodes, setNodes, onNodesChange] = useNodesState<CardNode>(toNodes(placed))
  // cards dragged by the person keep their place when the layout changes (a picture's shape arriving)
  const dragged = useRef(new Set<string>())
  useEffect(() => {
    setNodes((was) => {
      const at = new Map(was.map((n) => [n.id, n.position]))
      return toNodes(placed).map((n) => (dragged.current.has(n.id) && at.has(n.id) ? { ...n, position: at.get(n.id)! } : n))
    })
  }, [placed, setNodes])

  const pieces = useMemo(() => placed.flatMap((p) => (p.type === "piece" ? [p.piece] : [])), [placed])
  const at = open ? pieces.findIndex((p) => p.id === open) : -1
  const step = useCallback((d: number) => at >= 0 && setOpen(pieces[Math.min(pieces.length - 1, Math.max(0, at + d))].id), [at, pieces, setOpen])
  useEffect(() => {
    if (at < 0) return
    // before the detail view's own keys: Esc goes back to the canvas, not out of the item
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return
      if (e.key === "Escape") setOpen(null)
      else if (e.key === "ArrowRight") step(1)
      else if (e.key === "ArrowLeft") step(-1)
      else return
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener("keydown", onKey, true)
    return () => window.removeEventListener("keydown", onKey, true)
  }, [at, step, setOpen])

  return (
    // the wheel's press pans: never the browser's own autoscroll, nor a middle-click on a card's button
    // clipped at its own box: a card zoomed past the canvas's edge is never drawn or pressed over the app around it
    <div ref={box} className="absolute inset-0 overflow-hidden bg-ground" data-testid="ask-canvas" onMouseDown={(e) => e.button === 1 && e.preventDefault()} onAuxClick={(e) => e.button === 1 && e.preventDefault()}>
      <ReactFlow
        nodes={nodes}
        onNodesChange={onNodesChange}
        onNodeDragStop={(_, n) => dragged.current.add(n.id)}
        // a person's pan or zoom (an event); the opening view's own moves have none
        onMoveStart={(e) => {
          if (e) moved.current = true
        }}
        nodeTypes={nodeTypes}
        minZoom={0.1}
        maxZoom={2}
        nodesConnectable={false}
        elementsSelectable={false}
        zoomOnDoubleClick={false}
        // a drag on the board pans it, with the left button or the wheel held down (Shane 11-10: "allows for
        // mousewheel to pan when i click down"); the right button keeps its menu
        panOnDrag={[0, 1]}
        panOnScroll
        proOptions={{ hideAttribution: false }}
        attributionPosition="bottom-left"
      />
      <Zoom fit={() => ((moved.current = false), fit())} />
      {at >= 0 && <Opened piece={pieces[at]} at={at} of={pieces.length} aspect={aspects[pieces[at].id]} onStep={step} onClose={() => setOpen(null)} />}
    </div>
  )
}
