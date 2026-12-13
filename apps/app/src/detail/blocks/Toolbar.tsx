import { useContext, type ReactNode } from "react"
import { createPortal } from "react-dom"
import Arrow from "~icons/solar/arrow-right-up-linear"
import Comment from "~icons/solar/chat-round-line-linear"
import Box from "~icons/solar/crop-minimalistic-linear"
import Pen from "~icons/solar/pen-2-linear"
import Undo from "~icons/solar/undo-left-linear"
import Cursor from "~icons/solar/cursor-linear"
import Select from "~icons/solar/cursor-square-linear"
import { Dock, type DockTool } from "@/tools/Dock"
import type { Group } from "@/tools/model"
import { Detail, useDetail, type ToolId } from "../context"
import { osWords } from "@/lib/machine"
import { MARK_COLORS, useMarkColor, withoutLast } from "./NoteMarks"

/** The tools that act on the picture's own frame (Frame.tsx's overlay): a view whose work isn't one leaves them out */
export const ON_PICTURE = new Set(["comment", "pen", "arrow", "box", "undo", ...MARK_COLORS.map((_, i) => `color-${i}`)])


/** A view's tool, as the views write them: its button's words ("Name: what it does"), icon, key and state. */
export interface Tool {
  id: string
  label: string
  icon: ReactNode
  /** one letter, or "Esc" */
  kbd?: string
  active?: boolean
  disabled?: boolean
  /** said in the tooltip while it's disabled */
  why?: string
  onClick: () => void
}

/** The common tools every feed item gets. Pointer comes first and is on whenever no other tool is (Shane 11-10: "a
 *  default cursor item in the toolbar"): the work reads, scrolls and clicks as itself, and Esc comes back to it. Then
 *  Comment, and Select where the frame is raea's (its parts' outlines show while it's on, and the Layers tab keeps them
 *  on: an Outlines button here only said that again, 11-16; its O is the timeline's mark Out). `pickWhy`: Select is shown but can't act, and says why
 *  (a raea render exported without its layers: docs/review.feature R2f). */
export function useCommonTools({
  pick,
  pickWhy,
  draw,
}: {
  pick: boolean
  pickWhy?: string
  /** the work is a picture to draw on (a video, a still): Pen, Arrow and Box come after Comment */
  draw?: boolean
}): Tool[] {
  const { tool, setTool, draft, setDraft } = useDetail()
  const [color, setColor] = useMarkColor()
  const toggle = (t: ToolId) => () => setTool(tool === t ? null : t)
  const tools: Tool[] = [
    { id: "pointer", label: "Pointer: read, scroll and click the work as it is", icon: <Cursor />, kbd: "Esc", active: tool === null, onClick: () => setTool(null) },
    { id: "comment", label: "Comment: click a place to pin a note there", icon: <Comment />, kbd: "C", active: tool === "comment", onClick: toggle("comment") },
  ]
  // markup as raea cloud's review has it (Shane 11-24): draw on the frame first, and the note's pin and words follow
  if (draw) {
    tools.push(
      { id: "pen", label: "Pen: draw on the frame", icon: <Pen />, kbd: "P", active: tool === "pen", onClick: toggle("pen") },
      { id: "arrow", label: "Arrow: point at something", icon: <Arrow />, kbd: "A", active: tool === "arrow", onClick: toggle("arrow") },
      { id: "box", label: "Box: frame an area", icon: <Box />, kbd: "B", active: tool === "box", onClick: toggle("box") },
    )
    // the colour and Undo while drawing, or while a note's marks are being written
    const marks = draft?.kind === "place" ? (draft.marks?.length ?? 0) : 0
    if (tool === "pen" || tool === "arrow" || tool === "box" || marks) {
      MARK_COLORS.forEach(({ c, name }, i) => tools.push({ id: `color-${i}`, label: `${name}: the marks you draw next`, icon: <Swatch c={c} />, active: color === c, onClick: () => setColor(c) }))
      tools.push({ id: "undo", label: osWords("Undo: take the last mark back (⌘Z)"), icon: <Undo />, disabled: !marks, why: "Nothing drawn yet", onClick: () => setDraft(withoutLast(draft)) })
    }
  }
  if (pickWhy) tools.push({ id: "pick", label: "Select: point at a part to see it, click to pick it", icon: <Select />, kbd: "V", disabled: true, why: pickWhy, onClick: () => {} })
  else if (pick) {
    tools.push({ id: "pick", label: "Select: point at a part to see it, click to pick it", icon: <Select />, kbd: "V", active: tool === "pick", onClick: toggle("pick") })
  }
  return tools
}

/** A colour to draw in, as its button shows it */
const Swatch = ({ c }: { c: string }) => <span className="block size-3.5 rounded-full ring-1 ring-line-strong" style={{ background: c }} aria-hidden />

// where each of the views' tools sits in the bar: pointing, marking, then how the picture is seen
const GROUP: Record<string, Group> = {
  ...Object.fromEntries(["undo", ...MARK_COLORS.map((_, i) => `color-${i}`)].map((id) => [id, "mark" as Group])),
  pen: "mark",
  arrow: "mark",
  box: "mark",
  pointer: "point", pick: "point", hand: "point", comment: "mark", edit: "mark", draw: "mark", path: "mark", move: "point", turn: "point", scale: "point" }

/** A view's tool as the bar's (src/tools/Dock.tsx): its words split into a name and what it does. */
export function asDock(t: Tool): DockTool {
  const [title, ...rest] = t.label.split(": ")
  const hint = rest.join(": ")
  return {
    id: t.id,
    title,
    hint: hint ? hint[0].toUpperCase() + hint.slice(1) : "",
    kind: t.active === undefined ? "action" : "toggle",
    group: GROUP[t.id] ?? "view",
    // Esc is the page's own key (DetailView: it lets go of a tool, then goes back); the bar only names it
    ...(t.kbd === "Esc" ? { key: "escape" } : t.kbd && t.kbd.length === 1 && { key: t.kbd.toLowerCase() }),
    icon: "",
    glyph: t.icon,
    on: !!t.active,
    run: t.onClick,
    ...(t.disabled && { disabled: true, why: t.why }),
  }
}

/** A hairline between groups of tools. */
export const ToolSep = () => <span className="mx-1.5 h-4 w-px shrink-0 bg-line" aria-hidden />

/** Where the item's toolbar floats: the bottom centre of the positioned box it is put in. The review stage has one
 *  (Frame.tsx Stage); a view whose work sits beside something else (a question's answers, a composer) puts one in the
 *  work's own box, so the bar centres under the work and never covers the rest. */
export function DockSlot() {
  const d = useContext(Detail)
  // (a box over the positioned box it is in, not display: contents: raea's window measured what is inside a contents box
  // as 0x0 at 0,0, so the bar's tooltips opened in the window's corner. The bar's place is the same either way)
  return d ? <div ref={d.setDock} className="pointer-events-none absolute inset-0" data-testid="dock-slot" /> : null
}

/** A line over the bar: what the tool that's on is doing (editing, saved, an error). */
function Status({ children }: { children: ReactNode }) {
  return (
    <div className="pointer-events-auto flex max-w-full items-center gap-2 truncate rounded-lg border border-line-strong bg-overlay px-3 py-1.5 text-2xs text-ink-3 shadow-[var(--shadow-pop,0_10px_30px_-12px_rgb(0_0_0/0.7))] backdrop-blur" data-testid="tool-status">
      {children}
    </div>
  )
}

/** Every feed item's tools in one bar floating at the bottom centre of its work (Shane 11-10: the same on every item,
 *  never a strip under a page holding one Comment button): Pointer, the common tools, the view's own and the plugins'.
 *  `status` shows over the bar. A row under the work holds what isn't a tool (transport or context on the left, the
 *  view's controls on the right), and is drawn only when there is some. */
export function Toolbar({ left, tools, common, right, status, keys = true }: { left?: ReactNode; tools?: Tool[]; common: Tool[]; right?: ReactNode; status?: ReactNode; /** false where letters are the work's own (a game being played) */ keys?: boolean }) {
  const { dock, pluginTools, pluginRun } = useDetail()
  // (the Pointer stays beside a lone Comment: Shane 11-10, "a lone Comment at the bottom read oddly"; smoke holds it)
  const all = [...common, ...(tools ?? [])].map(asDock)
  const over = pluginRun?.panel ?? (status ? <Status>{status}</Status> : undefined)
  // (floating over the bottom of the work, it stands a little higher than on a stage: under it there may be a timeline,
  // whose top edge has a grip at its centre that read as the bar's own handle 12 px under it)
  const bar = <Dock tools={[...all, ...pluginTools]} panel={over} keys={keys} side={dock?.dataset.dock === "side"} className={dock ? undefined : "bottom-6"} />
  return (
    <>
      {/* no slot: the bar floats over the bottom of the work above it */}
      {dock ? createPortal(bar, dock) : <div className="relative z-20 h-0 shrink-0">{bar}</div>}
      {(left || right) && (
        // hidden while both sides draw nothing (a Send edits with no edits yet); where :has isn't known it shows, empty
        <div role="group" aria-label="Transport" className="flex h-11 shrink-0 items-center gap-2 border-t border-line px-3 [&:not(:has([data-side]:not(:empty)))]:hidden">
          <span data-side="" className="flex min-w-0 flex-1 items-center gap-1">{left}</span>
          <span data-side="" className="flex min-w-0 items-center justify-end gap-2 truncate">{right}</span>
        </div>
      )}
    </>
  )
}
