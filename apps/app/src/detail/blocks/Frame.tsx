import { useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import Box from "~icons/solar/box-linear"
import Code from "~icons/solar/code-square-linear"
import { cn } from "@/lib/cn"
import { world } from "@/model/data"
import { authorOf } from "@/model/rules"
import type { Comment, CommentKind, Part, Pin } from "@/model/types"
import { useStore } from "@/store"
import { authorInfo } from "@/ui/primitives"
import { byPartId, editedBox, gradeFilter, isEdited, lineage, NO_EDIT, partAt, toPx, type PartEdit, type Values } from "../adjust"
import { Marks } from "@/tools/Marks"
import { Detail, useDetail } from "../context"
import { useTime } from "../clock"
import { lineageOf, pickAt, placeOf, shapeOf, type LayerInfo, type LayersHeader, type Mask } from "../layers"
import { anchorOf } from "../marks"
import { InlineComposer, PinThread, pinShows, SendEdits } from "./Inline"
import { NoteMarks, useMarkColor, useMarking, withoutLast } from "./NoteMarks"
import { ComposerOr } from "@/detail/blocks/handoff"

/** The review stage: pure black, the work centred and fitted. Container units size the frame inside it. Its bottom
 *  centre is where the picture's toolbar floats (Toolbar.tsx puts it there), with room left for it under the work. */
export function Stage({ children, className }: { children: ReactNode; className?: string }) {
  const d = useContext(Detail)
  return (
    <div className={cn("relative grid min-h-0 flex-1 place-items-center overflow-hidden bg-stage p-6 [container-type:size]", d && "px-16", className)}>
      {children}
      {/* the tools stand on the stage's left edge, vertically centred (Shane 11-12), clear of the picture's foot. A box
          over the whole stage, not display: contents: raea's window measured everything inside a contents box in this
          grid as 0x0 at 0,0, so a tool's tooltip opened in the window's corner */}
      {d && <div ref={d.setDock} className="pointer-events-none absolute inset-0" data-dock="side" data-testid="dock-slot" />}
      {/* the edits waiting for the agent: the view's one keycap, bottom right */}
      {d && <SendEdits item={d.item} />}
    </div>
  )
}

type Drag = { mode: "move" | "scale"; id: string; x: number; y: number; start: PartEdit; moved: boolean; r: DOMRect }

/** A 16:9 frame fitted to the stage, with the grade preview, the pick layer and the note pins laid exactly over
 *  the picture. Picking shows nothing until you point: the part under the pointer gets a hairline and its name, the
 *  picked part a solid outline, handles, its path and its size. Outlines (O) draw every part faintly. Comments are
 *  written and answered here (docs/review.feature R1): a dropped pin opens its composer beside it, a pin shows at its
 *  own moment, hovering it reads its thread and clicking it opens the thread to reply or resolve. */
export function Frame({
  children,
  parts,
  frameT,
  pickable,
  still,
  className,
  overlay = true,
  aspect = 16 / 9,
  layers,
}: {
  children: ReactNode
  parts?: Part[]
  /** for multi-frame stills (a storyboard), which frame is shown; pins carry it as t */
  frameT?: number
  pickable: boolean
  /** the still's url, so a moved part previews its own pixels; video moves preview as outlines */
  still?: string
  className?: string
  /** the picture's width over its height (a 9:16 reel stands tall); 16:9 by default */
  aspect?: number
  overlay?: boolean
  /** a render's layers and the shown frame's mask (docs/review.feature R2d): picked by what's drawn at a pixel */
  layers?: { header: LayersHeader; mask?: Mask }
}) {
  const { item, tool, draft, setDraft, focus, setFocus, selected, setSelected, hovered, setHovered, outlines, edits, setEdit, values, pluginRun, chat } = useDetail()
  const time = useTime()
  // a plugin's stage tool is on: the pointer on the picture goes to it, with the part under it (src/tools/PluginTool.tsx)
  const pluginOn = !!tool?.startsWith("plugin:")
  const toolMoved = useRef(0)
  const { byId, addComment } = useStore()
  const drag = useRef<Drag | null>(null)
  const [dragging, setDragging] = useState(false)
  const live = byId.get(item.id) ?? item
  const notes = live.comments ?? []
  const agent = authorOf(live, world)
  // Edit or Note for the next comment written on the picture: what was chosen last, Edit first on an agent's work
  const [kind, setKind] = useState<CommentKind>(agent ? "edit" : "note")
  // the pin under the pointer: its thread shows, to read
  const [peek, setPeek] = useState<string | null>(null)
  // the render's layers: picking reads the mask under the pointer, outlines are each layer's own shape
  const lay = layers?.header
  const mask = layers?.mask
  const indexOf = useMemo(() => new Map((lay?.layers ?? []).map((l, i) => [l.key, i])), [lay])
  // text is preferred within a couple of mask pixels: its mask is glyph-exact, so the gaps between letters are behind it
  const layerAt = (x: number, y: number) => (mask && lay ? pickAt(mask, lay.layers, x, y) : undefined)
  // where a layer is in this frame, once per frame and layer (a pinned comment follows it)
  const places = useMemo(() => new Map<number, ReturnType<typeof placeOf>>(), [mask])
  const placeIn = (i: number) => {
    if (!mask) return null
    if (!places.has(i)) places.set(i, placeOf(mask, new Set([i + 1])))
    return places.get(i)!
  }
  /** a pin's place now: beside its layer's middle, as it was when pinned, while the layer is drawn */
  const follow = (pin: { x: number; y: number; layer?: { key: string; ox: number; oy: number } }) => {
    const i = pin.layer ? indexOf.get(pin.layer.key) : undefined
    const at = i === undefined ? null : placeIn(i)
    if (!at || !pin.layer) return { x: pin.x, y: pin.y }
    const clamp = (v: number) => Math.min(1, Math.max(0, v))
    return { x: clamp(at.cx + pin.layer.ox), y: clamp(at.cy + pin.layer.oy) }
  }
  const layerPicking = tool === "pick" && !!lay
  // where the pointer rests on the picture: the layer under it is picked again as the frame (and its mask) changes, so
  // a still pointer over a playing video follows what passes under it, and a mask that arrives late still answers
  const pointer = useRef<{ x: number; y: number } | null>(null)
  useEffect(() => {
    if (!layerPicking || !lay || !mask || !pointer.current) return
    const i = layerAt(pointer.current.x, pointer.current.y)
    setHovered(i === undefined ? null : lay.layers[i].key)
  }, [mask, layerPicking]) // eslint-disable-line react-hooks/exhaustive-deps
  const hovIndex = layerPicking && hovered ? indexOf.get(hovered) : undefined
  const selIndex = lay && selected ? indexOf.get(selected) : undefined
  const hovShape = useMemo(() => (mask && lay && hovIndex !== undefined && hovIndex !== selIndex ? shapeOf(mask, lay.layers, hovIndex) : undefined), [mask, lay, hovIndex, selIndex])
  const selShape = useMemo(() => (mask && lay && selIndex !== undefined ? shapeOf(mask, lay.layers, selIndex) : undefined), [mask, lay, selIndex])
  // every part's outline: kept on (O, the Layers tab), or while Select is on, when they show what there is to pick
  const outlined = outlines || tool === "pick"
  const allEdges = useMemo(() => (mask && lay && outlined ? edgesOf(mask) : undefined), [mask, lay, outlined])
  const list = pickable ? (parts ?? []) : []
  const by = byPartId(list)
  const picking = tool === "pick" && list.length > 0
  const commenting = tool === "comment"
  const sel = selected ? by.get(selected) : undefined
  const hov = hovered && hovered !== selected ? by.get(hovered) : undefined
  // the context for a hover or a pick is its parent, unless that's a root (World, Page), which is the whole frame
  const parentOf = (p?: Part) => {
    const up = p?.parent ? by.get(p.parent) : undefined
    return up?.parent ? up : undefined
  }

  const at = (e: { clientX: number; clientY: number }, r: DOMRect) => ({ x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height })
  /** what is drawn at a point, for a plugin's tool: the render's layer there, or the part */
  const partNear = (p: { x: number; y: number }) => {
    const i = lay ? layerAt(p.x, p.y) : undefined
    if (lay && i !== undefined) return { name: lay.layers[i].name, key: lay.layers[i].key }
    const part = partAt(list, p.x, p.y)
    return part ? { name: part.name, key: part.id } : undefined
  }
  const timed = item.type === "watch"
  const tOf = () => (frameT !== undefined ? frameT : timed ? Math.round(time * 10) / 10 : undefined)
  /** a note's pin at p: on a render with layers, it holds on to what's drawn under it, and follows it (R2d) */
  const pinAt = (p: { x: number; y: number }): Pin => {
    const i = lay ? layerAt(p.x, p.y) : undefined
    const there = i === undefined ? null : placeIn(i)
    return { kind: "place", x: p.x, y: p.y, t: tOf(), ...(i !== undefined && there ? { part: lay!.layers[i].name, layer: { key: lay!.layers[i].key, ox: p.x - there.cx, oy: p.y - there.cy } } : {}) }
  }
  // the picture toolbar's Pen, Arrow and Box (Shane 11-24, raea cloud's review): drawn first, the note's pin after
  const barKind = tool === "pen" || tool === "arrow" || tool === "box" ? tool : null
  const [color] = useMarkColor()
  // a dropped pin's marks (docs/fingerprint.feature FP11a), each with the render's layers under it
  const marking = useMarking(
    draft,
    setDraft,
    (x, y) => {
      const i = lay ? layerAt(x, y) : undefined
      return i === undefined ? undefined : lay!.layers[i].key
    },
    tOf(),
    {
      kind: barKind,
      color,
      start: (m) => {
        const [x, y] = anchorOf(m)
        return pinAt({ x, y })
      },
    },
  )
  // ⌘Z (Ctrl+Z) takes the note's last mark back while it's being written, unless the words are being typed
  useEffect(() => {
    if (!overlay) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "z" || e.shiftKey || !(e.metaKey || e.ctrlKey)) return
      if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return
      if (draft?.kind !== "place" || !draft.marks?.length) return
      e.preventDefault()
      setDraft(withoutLast(draft))
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [overlay, draft, setDraft])
  const inBox = (p: { x: number; y: number }, b: number[]) => p.x >= b[0] && p.x <= b[0] + b[2] && p.y >= b[1] && p.y <= b[1] + b[3]

  // arrow keys nudge the picked part a composition pixel, Shift for ten
  useEffect(() => {
    if (!picking || !sel) return
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement || (e.target as HTMLElement).getAttribute?.("role") === "slider") return
      const s = e.shiftKey ? 10 : 1
      const d = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] }[e.key]
      if (!d) return
      e.preventDefault()
      setEdit(sel.id, (x) => ({ ...x, dx: x.dx + d[0] / 1920, dy: x.dy + d[1] / 1080 }))
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [picking, sel, setEdit])

  // the person's adjustments, over a picture that already carries its version's own grade (Baked)
  const grade = gradeFilter(values)

  return (
    <div className={cn("relative", className)} style={{ width: `min(100cqw - 3rem, (100cqh - 3rem) * ${aspect})`, aspectRatio: String(aspect) }}>
      <div className="size-full" style={{ filter: grade }} data-testid="frame-picture">
        {children}
      </div>
      {/* the picture's edge, just outside it (Shane 11-11: a dark film playing on the black stage had none to see) */}
      <div aria-hidden className="pointer-events-none absolute -inset-px border border-line-strong" data-testid="frame-edge" />
      <Look values={values} />
      {overlay && (
        <div
          data-testid="frame-overlay"
          className={cn("absolute inset-0 touch-none", (picking || commenting || barKind) && "cursor-crosshair", dragging && "cursor-grabbing")}
          style={{ pointerEvents: picking || layerPicking || commenting || barKind ? "auto" : "none" }}
          onPointerMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            if (marking.stroking) return marking.move(at(e, r))
            if (lay) {
              pointer.current = at(e, r)
              if (layerPicking) {
                const i = layerAt(pointer.current.x, pointer.current.y)
                setHovered(i === undefined ? null : lay.layers[i].key)
              }
              return
            }
            const d = drag.current
            if (d && e.buttons & 1) {
              const dx = (e.clientX - d.x) / r.width
              const dy = (e.clientY - d.y) / r.height
              if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 3) return
              d.moved = true
              setDragging(true)
              const part = by.get(d.id)!
              if (d.mode === "move") setEdit(d.id, () => ({ ...d.start, dx: d.start.dx + dx, dy: d.start.dy + dy }))
              else {
                // corner handles scale about the centre, by how far the pointer is from it
                const [bx, by_, bw, bh] = editedBox(part, d.start)
                const cx = (bx + bw / 2) * r.width
                const cy = (by_ + bh / 2) * r.height
                const from = Math.hypot(d.x - r.left - cx, d.y - r.top - cy)
                const to = Math.hypot(e.clientX - r.left - cx, e.clientY - r.top - cy)
                setEdit(d.id, () => ({ ...d.start, scale: Math.min(4, Math.max(0.1, Math.round(d.start.scale * (to / from) * 100) / 100)) }))
              }
              return
            }
            if (!picking) return
            const p = at(e, r)
            setHovered(partAt(list, p.x, p.y)?.id ?? null)
          }}
          onPointerLeave={() => {
            pointer.current = null
            if (!drag.current) setHovered(null)
          }}
          onPointerDown={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            const p = at(e, r)
            if (barKind || (commenting && marking.drawing)) return marking.down(p, e)
            if (commenting) {
              setDraft(pinAt(p))
              return
            }
            if (lay) {
              if (layerPicking) {
                const i = layerAt(p.x, p.y)
                setSelected(i === undefined ? null : lay.layers[i].key)
              }
              return
            }
            if (!picking) return
            const handle = (e.target as HTMLElement).dataset.handle
            // inside the picked part's box drags it (even over a deeper part); elsewhere picks what's there
            const target = handle || (sel && inBox(p, editedBox(sel, edits[sel.id]))) ? sel! : partAt(list, p.x, p.y)
            setSelected(target?.id ?? null)
            if (!target) return
            e.currentTarget.setPointerCapture(e.pointerId)
            drag.current = { mode: handle ? "scale" : "move", id: target.id, x: e.clientX, y: e.clientY, start: edits[target.id] ?? NO_EDIT, moved: false, r }
          }}
          onPointerUp={() => {
            if (marking.stroking) marking.up()
            drag.current = null
            setDragging(false)
          }}
        >
          {list.map((p) => {
            const e = edits[p.id]
            if (!isEdited(e)) return null
            return <Moved key={p.id} part={p} edit={e} still={still} />
          })}
          {/* the wireframe is the leaves only: groups and the two roots would just box the frame again */}
          {outlined && list.filter((p) => p.kind !== "group").map((p) => <Outline key={p.id} part={p} edit={edits[p.id]} faint />)}
          {parentOf(hov ?? sel) && <Outline part={parentOf(hov ?? sel)!} edit={edits[parentOf(hov ?? sel)!.id]} parent />}
          {hov && <Outline part={hov} edit={edits[hov.id]} label />}
          {sel && <Selection part={sel} parts={list} edit={edits[sel.id]} active={picking} onPick={setSelected} />}
          {lay && mask && (allEdges || hovShape || selShape) && (
            <svg className="pointer-events-none absolute inset-0 size-full" viewBox={`0 0 ${mask.w} ${mask.h}`} preserveAspectRatio="none" data-testid="layer-outlines">
              {allEdges && <path d={allEdges} stroke="rgb(255 255 255 / 0.3)" strokeWidth={1} vectorEffect="non-scaling-stroke" fill="none" />}
              {hovShape && <path d={hovShape.d} stroke="var(--accent)" strokeWidth={1} vectorEffect="non-scaling-stroke" fill="none" data-testid="layer-hover" />}
              {selShape && <path d={selShape.d} stroke="var(--accent)" strokeWidth={2} vectorEffect="non-scaling-stroke" fill="none" data-testid="layer-selection" />}
            </svg>
          )}
          {lay && hovShape?.at && hovIndex !== undefined && <LayerTag layers={lay.layers} index={hovIndex} box={hovShape.at.box} />}
          {lay && selShape?.at && selIndex !== undefined && <LayerTag layers={lay.layers} index={selIndex} box={selShape.at.box} selected onPick={(i) => setSelected(lay.layers[i].key)} />}
          {notes.map((n) => {
            if (n.pin?.kind !== "place") return null
            const open = focus === n.id
            // a still's pins are its frame's; a video's show at their moment only, an open one too (Shane 11-09: a comment
            // isn't seen past its moment); opening one from the rail or a mark seeks there first
            const here = frameT !== undefined ? n.pin.t === frameT : !timed || pinShows(n.pin.t, time)
            const shows = here && (open || !n.resolved)
            if (!shows) return null
            const pos = follow(n.pin)
            return (
              // (a box over the frame, not display: contents, which raea's window measures as 0x0: the pin and its thread
              // take the pointer themselves, and entering either still says so here)
              <div key={n.id} className="pointer-events-none absolute inset-0" onPointerEnter={() => setPeek(n.id)} onPointerLeave={() => setPeek((p) => (p === n.id ? null : p))}>
                {(open || (peek === n.id && !draft)) && n.pin.marks && <NoteMarks marks={n.pin.marks} faint={!open} />}
                {/* (a chat's picture: what went to the agent reads on hover, with no thread to open: it was said in the chat) */}
                <PinButton c={n} at={pos} focused={open} onClick={() => !chat && setFocus(open ? null : n.id)} />
                {(open || (peek === n.id && !draft)) && <PinThread item={live} c={n} at={pos} open={open} onClose={() => setFocus(null)} />}
              </div>
            )
          })}
          {draft?.kind === "place" && (frameT === undefined || draft.t === frameT) && (
            <>
              <NoteMarks marks={marking.marks} />
              {marking.preview && <NoteMarks marks={[marking.preview]} testid="mark-preview" />}
              <PinDot x={draft.x} y={draft.y} color="var(--accent)" focused />
              <ComposerOr pin={draft} marks={marking.marks} done={() => setDraft(undefined)}>
                <InlineComposer
                  item={live}
                  pin={draft}
                  tools={marking.tools}
                  wait={!!barKind}
                  kind={kind}
                  onKind={setKind}
                  chatTo={chat ? (chat.to ?? "") : undefined}
                  onPost={(text, files) => {
                    if (chat) chat.send(text, draft)
                    else addComment(item.id, text, draft, undefined, agent ? kind : "note", files)
                    setDraft(undefined)
                  }}
                  onCancel={() => setDraft(undefined)}
                />
              </ComposerOr>
            </>
          )}
        </div>
      )}
      {overlay && pluginOn && pluginRun && (
        <div
          className="absolute inset-0 touch-none"
          style={{ cursor: pluginRun.cursor ?? "crosshair" }}
          data-testid="frame-tool"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId)
            const p = at(e, e.currentTarget.getBoundingClientRect())
            pluginRun.send({ kind: "down", x: p.x, y: p.y, ...(e.shiftKey && { shift: true }), ...(partNear(p) && { part: partNear(p) }) })
          }}
          onPointerMove={(e) => {
            const now = Date.now()
            if (now - toolMoved.current < 30) return
            toolMoved.current = now
            const p = at(e, e.currentTarget.getBoundingClientRect())
            pluginRun.send({ kind: "move", x: p.x, y: p.y, ...(e.shiftKey && { shift: true }) })
          }}
          onPointerUp={(e) => {
            const p = at(e, e.currentTarget.getBoundingClientRect())
            pluginRun.send({ kind: "up", x: p.x, y: p.y, ...(e.shiftKey && { shift: true }), ...(partNear(p) && { part: partNear(p) }) })
          }}
        >
          <Marks marks={pluginRun.marks} />
        </div>
      )}
    </div>
  )
}

/** Every edge between two different layers on a mask: Outlines (O) on a render with layers. */
function edgesOf(m: Mask): string {
  const { w, h, px } = m
  const d: string[] = []
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const v = px[y * w + x]
      if (x + 1 < w && px[y * w + x + 1] !== v) d.push(`M${x + 1} ${y}V${y + 1}`)
      if (y + 1 < h && px[(y + 1) * w + x] !== v) d.push(`M${x} ${y + 1}H${x + 1}`)
    }
  return d.join("")
}

const KIND_LABEL: Record<string, string> = { mesh: "3D", element: "Page", text: "Text", image: "Image", video: "Video", group: "Group" }

/** A layer's name over its outline; picked, its path from the frame's root (each step picks that one) and where its
 *  JSX is written. */
function LayerTag({ layers, index, box, selected, onPick }: { layers: LayerInfo[]; index: number; box: [number, number, number, number]; selected?: boolean; onPick?: (i: number) => void }) {
  const l = layers[index]
  const path = selected ? lineageOf(layers, index) : [index]
  return (
    <div className="pointer-events-none absolute" style={pct(box)} data-testid={selected ? "layer-picked" : "layer-hovered"} data-key={l.key}>
      <span className={cn("absolute left-[-1px] flex h-5 items-center gap-1 rounded-sm bg-accent px-1.5 text-2xs whitespace-nowrap text-accent-ink", box[1] < 0.06 ? "top-1 left-1" : "-top-[22px]")}>
        <span className="rounded-[3px] bg-black/20 px-1 font-mono text-[9px] leading-[14px] uppercase">{KIND_LABEL[l.kind] ?? l.kind}</span>
        {path.map((i, k) => (
          <span key={i} className="flex items-center gap-1">
            {k > 0 && <span className="opacity-50">›</span>}
            {k < path.length - 1 && onPick ? (
              <button type="button" onPointerDown={(e) => e.stopPropagation()} onClick={() => onPick(i)} className="pointer-events-auto opacity-60 hover:opacity-100">
                {layers[i].name}
              </button>
            ) : (
              <span className="font-medium">{layers[i].name}</span>
            )}
          </span>
        ))}
        {selected && l.loc && <span className="ml-1 font-mono opacity-70" data-testid="layer-loc">{l.loc.replace(/^.*\//, "")}</span>}
      </span>
    </div>
  )
}

const pct = (b: number[]) => ({ left: `${b[0] * 100}%`, top: `${b[1] * 100}%`, width: `${b[2] * 100}%`, height: `${b[3] * 100}%` })
const SourceIcon = ({ part, className }: { part: Part; className?: string }) =>
  part.source === "blitz" ? <Code className={className} aria-label="Blitz page" /> : <Box className={className} aria-label="Bevy world" />

/** A part's box. Bevy's world draws solid, Blitz's page dashed, so the two trees read apart without more colour. */
function Outline({ part, edit, faint, parent, label }: { part: Part; edit?: PartEdit; faint?: boolean; parent?: boolean; label?: boolean }) {
  const b = editedBox(part, edit)
  return (
    <div
      data-testid={label ? "hover-box" : undefined}
      className={cn(
        "pointer-events-none absolute rounded-[2px] border",
        part.source === "blitz" && "border-dashed",
        faint && "border-white/20",
        parent && "border-white/35 border-dashed",
        label && "border-accent",
      )}
      style={pct(b)}
    >
      {label && <Tag part={part} top={b[1]} />}
    </div>
  )
}

function Tag({ part, top, children }: { part: Part; top: number; children?: ReactNode }) {
  return (
    <span
      className={cn(
        "absolute left-[-1px] flex h-5 items-center gap-1 rounded-sm bg-accent px-1.5 text-2xs whitespace-nowrap text-accent-ink",
        // labels sit outside the box, above it, unless that would leave the frame
        top < 0.06 ? "top-1 left-1" : "-top-[22px]",
      )}
    >
      <SourceIcon part={part} className="size-3 shrink-0" />
      {children ?? part.name}
    </span>
  )
}

/** The picked part: solid outline, corner handles that scale, its path (each step picks that parent), its size in
 *  composition pixels and, once moved, how far. */
function Selection({ part, parts, edit, active, onPick }: { part: Part; parts: Part[]; edit?: PartEdit; active: boolean; onPick: (id: string) => void }) {
  const b = editedBox(part, edit)
  const path = lineage(part, parts)
  const e = edit ?? NO_EDIT
  const moved = e.dx !== 0 || e.dy !== 0
  return (
    <div data-testid="selection" data-part={part.id} className="pointer-events-none absolute rounded-[2px] border-[1.5px] border-accent" style={pct(b)}>
      <Tag part={part} top={b[1]}>
        {path.map((p, i) => (
          <span key={p.id} className="flex items-center gap-1">
            {i > 0 && <span className="opacity-50">›</span>}
            {i < path.length - 1 ? (
              <button type="button" onPointerDown={(ev) => ev.stopPropagation()} onClick={() => onPick(p.id)} className="pointer-events-auto opacity-60 hover:opacity-100">
                {p.name}
              </button>
            ) : (
              <span className="font-medium">{p.name}</span>
            )}
          </span>
        ))}
        {moved && (
          <span className="tabular ml-1 font-mono opacity-70" data-testid="move-delta">
            Δ {toPx(e.dx, "x") > 0 ? "+" : ""}
            {toPx(e.dx, "x")} {toPx(e.dy, "y") > 0 ? "+" : ""}
            {toPx(e.dy, "y")}
          </span>
        )}
      </Tag>
      {active &&
        ["-top-[4px] -left-[4px] cursor-nwse-resize", "-top-[4px] -right-[4px] cursor-nesw-resize", "-bottom-[4px] -left-[4px] cursor-nesw-resize", "-right-[4px] -bottom-[4px] cursor-nwse-resize"].map((c) => (
          <span key={c} data-handle="scale" className={cn("pointer-events-auto absolute size-[7px] rounded-[1px] border border-accent bg-ground", c)} />
        ))}
      <span className="tabular absolute top-full right-[-1px] mt-1 rounded-sm bg-stage/80 px-1 font-mono text-2xs leading-4 whitespace-nowrap text-ink-2">
        {toPx(b[2], "x")} × {toPx(b[3], "y")}
        {e.scale !== 1 && <span className="text-ink-4"> · {Math.round(e.scale * 100)}%</span>}
      </span>
    </div>
  )
}

/** A moved part: a ghost where it was and, on stills, its own pixels where it's going. The agent re-renders it for
 *  real; this only shows the intent. */
function Moved({ part, edit, still }: { part: Part; edit: PartEdit; still?: string }) {
  const [x, y, w, h] = part.box
  const to = editedBox(part, edit)
  return (
    <>
      <div className="pointer-events-none absolute rounded-[2px] border border-dashed border-white/40 bg-[repeating-linear-gradient(135deg,rgb(0_0_0/0.45)_0_4px,transparent_4px_8px)]" style={pct(part.box)} />
      {still && (
        <div
          className="pointer-events-none absolute"
          style={{
            ...pct(to),
            opacity: edit.opacity,
            backgroundImage: `url(${still})`,
            backgroundSize: `${100 / w}% ${100 / h}%`,
            backgroundPosition: `${w < 1 ? (x / (1 - w)) * 100 : 0}% ${h < 1 ? (y / (1 - h)) * 100 : 0}%`,
          }}
        />
      )}
    </>
  )
}

/** A version's picture as its agent rendered it: its own control values baked in, filters and washes both. */
export function Baked({ values, children }: { values?: Values; children: ReactNode }) {
  if (!values || !Object.keys(values).length) return <>{children}</>
  return (
    <div className="relative size-full" data-testid="baked">
      <div className="size-full" style={{ filter: gradeFilter(values) }}>
        {children}
      </div>
      <Look values={{ ...values, "safe-areas": false }} />
    </div>
  )
}

/** The grade and view controls that aren't filters: warmth as a soft-light wash, vignette, safe-area guides. */
function Look({ values }: { values: Values }) {
  const warmth = typeof values.warmth === "number" ? values.warmth : 0
  const vignette = typeof values.vignette === "number" ? values.vignette : 0
  return (
    <>
      {warmth !== 0 && (
        <div className="pointer-events-none absolute inset-0 mix-blend-soft-light" style={{ background: warmth > 0 ? "#ff8a2a" : "#2a7dff", opacity: Math.abs(warmth) / 60 }} />
      )}
      {vignette > 0 && <div className="pointer-events-none absolute inset-0" style={{ background: `radial-gradient(ellipse at center, transparent 45%, rgb(0 0 0 / ${vignette / 100}) 100%)` }} />}
      {values["safe-areas"] === true && (
        <div className="pointer-events-none absolute inset-0" data-testid="safe-areas">
          <div className="absolute inset-[5%_3.5%] border border-white/30" />
          <div className="absolute inset-[10%_10%] border border-dashed border-white/25" />
          <div className="absolute top-1/2 left-1/2 h-4 w-px -translate-1/2 bg-white/40" />
          <div className="absolute top-1/2 left-1/2 h-px w-4 -translate-1/2 bg-white/40" />
        </div>
      )}
    </>
  )
}

/** A comment's pin: hovered, its thread shows; clicked, it opens. Its press doesn't reach the frame's tools. */
export function PinButton({ c, at: pin, focused, onClick }: { c: Comment; at: { x: number; y: number }; focused: boolean; onClick: () => void }) {
  const { name, color } = authorInfo(c.author)
  return (
    <button
      type="button"
      data-testid={`pin-${c.id}`}
      aria-label={`Comment: ${c.text.split("\n")[0]}`}
      aria-expanded={focused}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={onClick}
      className="pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 cursor-pointer"
      style={{ left: `${pin.x * 100}%`, top: `${pin.y * 100}%` }}
    >
      {/* the author's initial in their colour, ringed white and shadowed, so it reads on dark and bright footage */}
      <span
        className={cn(
          "grid size-5 place-items-center rounded-full text-[10px] leading-none font-semibold shadow-[0_2px_8px_rgb(0_0_0/0.55)] ring-2 transition-transform duration-150 hover:scale-110",
          focused ? "scale-110 ring-accent" : "ring-white",
        )}
        style={{ background: color, color: c.author.kind === "person" ? "var(--ground)" : "#fff" }}
      >
        {name[0]}
      </span>
    </button>
  )
}

export function PinDot({ x, y, color, focused }: { x: number; y: number; color: string; focused?: boolean }) {
  return (
    <span
      className={cn("pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-stage transition-[width,height] duration-150", focused ? "size-4" : "size-3")}
      style={{ left: `${x * 100}%`, top: `${y * 100}%`, background: color, boxShadow: focused ? "0 0 0 2px var(--ink)" : undefined }}
    />
  )
}
