// Comments on what isn't a fitted picture (raea docs/review.feature R1): a document or a screenplay, a web page, a
// board, a game, a test's report. Shane 11-10: "screenplays and everything should be allowed to have comments". With
// Comment (C) on, a click pins a note where it lands. On words, the note is on the line or paragraph clicked: it names
// its words (what the agent reads) and its pin keeps to that block as the page reflows. Elsewhere it is on the point,
// as on a picture.
import { type ReactNode, useEffect, useRef, useState } from "react"
import { cn } from "@/lib/cn"
import { copy, ObjectMenu, type Acts } from "@/menus/ObjectMenu"
import { world } from "@/model/data"
import { authorOf } from "@/model/rules"
import type { Comment, CommentKind, Pin } from "@/model/types"
import { useStore } from "@/store"
import { useDetail } from "../context"
import { PinButton, PinDot } from "./Frame"
import { InlineComposer, PinThread } from "./Inline"
import { ComposerOr } from "@/detail/blocks/handoff"

type Place = Extract<Pin, { kind: "place" }>

/** What a note on words is pinned to: a line of a screenplay, a paragraph, a list item, a table cell. */
const BLOCKS = "p, li, h1, h2, h3, h4, h5, h6, blockquote, pre, td, th, figure, [data-block]"
/** a text pin's block, by its place among the page's blocks */
const TEXT = "text:"
/** a pin on one card of a canvas (AskCanvas.tsx): its layer key starts `node:CARD` and it's drawn on that card */
const NODE = "node:"

/** Whether a pin's layer key belongs to the layer for card `scope` (or, with none, to a page that isn't a canvas). */
export const pinIsIn = (key: string | undefined, scope?: string) => (scope ? key === `${NODE}${scope}` || !!key?.startsWith(`${NODE}${scope}|`) : !key?.startsWith(NODE))

/** A pin dropped on canvas card `scope`, named `name`: it keeps to the card, and names it (with the words, on words). */
export function onCard(pin: Place, scope: string, name: string): Place {
  return { ...pin, part: pin.part ? `${name}: ${pin.part}` : name, layer: { key: `${NODE}${scope}${pin.layer ? `|${pin.layer.key}` : ""}`, ox: pin.layer?.ox ?? pin.x, oy: pin.layer?.oy ?? pin.y } }
}

/** A block's words as a note names them: one line, cut at 80 characters. A block can say them itself (data-words: a
 *  screenplay's line as the script writes it, "Scene 2: THE PROMPT"), else its text. */
export function wordsOf(text: string): string {
  const w = text.replace(/\s+/g, " ").trim()
  return w.length > 80 ? `${w.slice(0, 79)}…` : w
}

/** The pin for a click at (px, py) in a page `box` wide and tall: on block `i` (its box `b`, its words), or on the point. */
export function pinAt(px: number, py: number, box: { w: number; h: number }, block?: { i: number; b: { x: number; y: number; w: number; h: number }; words: string }): Place {
  const x = box.w ? px / box.w : 0.5
  const y = box.h ? py / box.h : 0.5
  if (!block) return { kind: "place", x, y }
  const { b } = block
  return { kind: "place", x, y, ...(block.words && { part: block.words }), layer: { key: `${TEXT}${block.i}`, ox: b.w ? (px - b.x) / b.w : 0, oy: b.h ? (py - b.y) / b.h : 0 } }
}

/** Where a pin is drawn now: on its block (found by its place, or by its words when the page changed), else where it
 *  was dropped. `blocks`: each block's box in the page and its words. */
export function placeOf(pin: Place, blocks: { b: { x: number; y: number; w: number; h: number }; words: string }[], box: { w: number; h: number }): { x: number; y: number } {
  const key = pin.layer?.key
  if (!key?.startsWith(TEXT) || !box.w || !box.h) return { x: pin.x, y: pin.y }
  const i = Number(key.slice(TEXT.length))
  const same = (k: number) => blocks[k] && (!pin.part || blocks[k].words === pin.part)
  const k = same(i) ? i : pin.part ? blocks.findIndex((x) => x.words === pin.part) : -1
  if (k < 0) return { x: pin.x, y: pin.y }
  const { b } = blocks[k]
  const clamp = (v: number) => Math.min(1, Math.max(0, v))
  return { x: clamp((b.x + pin.layer!.ox * b.w) / box.w), y: clamp((b.y + pin.layer!.oy * b.h) / box.h) }
}

export function PinLayer({ children, className, cover, t, testid, scope, name, acts }: { children: ReactNode; className?: string; /** the content takes the pointer itself (an iframe, a sound's waveform): while Comment is on, a sheet over it takes the click */ cover?: boolean; /** the moment a new pin is at (what's heard when it's dropped) */ t?: number; testid?: string; /** one card of a canvas: only its pins are drawn here, and a new one names it (`name`) */ scope?: string; name?: string; /** the right-click menu's rows of the caller's own (an ask's card: Pick, Copy name), beside Comment here */ acts?: Acts }) {
  const { item, tool, draft, setDraft, focus, setFocus } = useDetail()
  const { byId, addComment } = useStore()
  const live = byId.get(item.id) ?? item
  const notes = (live.comments ?? []).filter((c): c is Comment & { pin: Place } => c.pin?.kind === "place" && pinIsIn(c.pin.layer?.key, scope))
  const ownDraft = draft?.kind === "place" && pinIsIn(draft.layer?.key, scope) ? draft : undefined
  const agent = authorOf(live, world)
  const [kind, setKind] = useState<CommentKind>(agent ? "edit" : "note")
  const [peek, setPeek] = useState<string | null>(null)
  const commenting = tool === "comment"
  const box = useRef<HTMLDivElement>(null)
  // the page's blocks as last laid out: read after each layout and on resize, so pins follow reflowed words
  const [laid, setLaid] = useState<{ blocks: { b: { x: number; y: number; w: number; h: number }; words: string }[]; w: number; h: number }>({ blocks: [], w: 0, h: 0 })
  const measure = () => {
    const el = box.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const blocks = Array.from(el.querySelectorAll<HTMLElement>(BLOCKS))
      .filter((b) => !b.closest("[data-pin-ui]"))
      .map((b) => {
        const q = b.getBoundingClientRect()
        return { b: { x: q.left - r.left, y: q.top - r.top, w: q.width, h: q.height }, words: wordsOf(b.dataset.words ?? b.textContent ?? "") }
      })
    setLaid((was) => (was.w === r.width && was.h === r.height && was.blocks.length === blocks.length && was.blocks.every((x, i) => x.b.y === blocks[i].b.y && x.words === blocks[i].words) ? was : { blocks, w: r.width, h: r.height }))
  }
  const hasPins = notes.length > 0 || !!ownDraft
  useEffect(() => {
    if (!hasPins) return
    measure()
    const el = box.current
    if (!el || typeof ResizeObserver === "undefined") return
    const ro = new ResizeObserver(() => measure())
    ro.observe(el)
    return () => ro.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasPins, live])

  const drop = (e: { clientX: number; clientY: number; target: EventTarget | null }) => {
    const el = box.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const px = e.clientX - r.left
    const py = e.clientY - r.top
    const all = Array.from(el.querySelectorAll<HTMLElement>(BLOCKS)).filter((b) => !b.closest("[data-pin-ui]"))
    const hit = e.target instanceof Element ? (e.target.closest(BLOCKS) as HTMLElement | null) : null
    const i = hit && el.contains(hit) ? all.indexOf(hit) : -1
    const q = i >= 0 ? all[i].getBoundingClientRect() : null
    setFocus(null)
    const at = pinAt(px, py, { w: r.width, h: r.height }, q ? { i, b: { x: q.left - r.left, y: q.top - r.top, w: q.width, h: q.height }, words: wordsOf(all[i].dataset.words ?? all[i].textContent ?? "") } : undefined)
    const pin = scope ? onCard(at, scope, name ?? scope) : at
    setDraft(t === undefined ? pin : { ...pin, t: Math.round(t * 10) / 10 })
    measure()
  }
  const where = (p: Place) => placeOf(p, laid.blocks, laid)
  // a right-click: where it was, for Comment here (a pin dropped there, as a click with Comment on would), and the words
  // selected then, for Copy (menus/catalog.ts "place")
  const [menuAt, setMenuAt] = useState<{ clientX: number; clientY: number; target: EventTarget | null; words: string } | null>(null)
  const placeActs: Acts = {
    ...acts,
    comment: { run: () => menuAt && drop(menuAt) },
    "copy-words": !!menuAt?.words && copy(menuAt.words, "Copied the words"),
  }
  return (
    <ObjectMenu surface="place" acts={placeActs} asChild>
    <div
      ref={box}
      className={cn("relative", commenting && "cursor-crosshair", className)}
      data-testid={testid ?? "pin-layer"}
      data-commenting={commenting || undefined}
      onContextMenu={(e) => {
        if (e.target instanceof Element && e.target.closest("[data-pin-ui]")) return
        setMenuAt({ clientX: e.clientX, clientY: e.clientY, target: e.target, words: selectedWords() })
      }}
      // on words, the click itself says what was clicked (as it bubbles: the window's page doesn't dispatch the capture
      // phase); a link under it doesn't follow while commenting
      onClick={
        commenting && !cover
          ? (e) => {
              if (e.target instanceof Element && e.target.closest("[data-pin-ui]")) return
              e.preventDefault()
              // a card's layer inside a page's: the card takes it, the page doesn't pin it again
              e.stopPropagation()
              drop(e)
            }
          : undefined
      }
    >
      {children}
      {commenting && cover && <div className="absolute inset-0 z-[5] cursor-crosshair" data-testid="pin-cover" onPointerDown={(e) => (e.stopPropagation(), drop({ clientX: e.clientX, clientY: e.clientY, target: null }))} onClick={(e) => e.stopPropagation()} />}
      {notes.map((n) => {
        const open = focus === n.id
        if (n.resolved && !open) return null
        const at = where(n.pin)
        return (
          <div key={n.id} className="contents" data-pin-ui="" onPointerEnter={() => setPeek(n.id)} onPointerLeave={() => setPeek((p) => (p === n.id ? null : p))}>
            <span className="absolute z-[6]" style={{ left: 0, top: 0, width: "100%", height: "100%", pointerEvents: "none" }}>
              <PinButton c={n} at={at} focused={open} onClick={() => setFocus(open ? null : n.id)} />
              {(open || (peek === n.id && !draft)) && <PinThread item={live} c={n} at={at} open={open} onClose={() => setFocus(null)} />}
            </span>
          </div>
        )
      })}
      {ownDraft && (
        <span className="absolute inset-0 z-[7]" style={{ pointerEvents: "none" }} data-pin-ui="">
          <PinDot {...where(ownDraft)} color="var(--accent)" focused />
          <ComposerOr pin={{ ...ownDraft, ...where(ownDraft) }} done={() => setDraft(undefined)}>
            <InlineComposer
              item={live}
              pin={{ ...ownDraft, ...where(ownDraft) }}
              kind={kind}
              onKind={setKind}
              onPost={(text, files) => {
                addComment(item.id, text, ownDraft, undefined, agent ? kind : "note", files)
                setDraft(undefined)
              }}
              onCancel={() => setDraft(undefined)}
            />
          </ComposerOr>
        </span>
      )}
    </div>
    </ObjectMenu>
  )
}

/** The words selected on the page, one line; none (or a window without selections), "". */
function selectedWords(): string {
  try {
    return (window.getSelection?.()?.toString() ?? "").replace(/\s+/g, " ").trim()
  } catch {
    return ""
  }
}
