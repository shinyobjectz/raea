// The sidebar's pieces, shared by its sections (Sidebar.tsx, Channels.tsx, Workspace.tsx).
import Chevron from "~icons/solar/alt-arrow-right-linear"
import { useRef, useState, type KeyboardEvent } from "react"
import { cn } from "@/lib/cn"
import { useSettings } from "@/settings/store"

export function Row({
  active,
  onClick,
  children,
  className,
  testId,
  state,
}: {
  /** a session row's agent state, for tests and styling */
  state?: string
  active?: boolean
  onClick?: () => void
  children: React.ReactNode
  className?: string
  testId?: string
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      data-state={state}
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-sm text-ink-2 transition-colors duration-150 hover:bg-hover hover:text-ink [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-ink-3",
        active && "bg-selected text-ink hover:bg-selected",
        className,
      )}
    >
      {children}
    </button>
  )
}

export const menu = "z-50 min-w-48 rounded-lg border border-line-strong bg-overlay p-1 shadow-[0_12px_32px_-12px_rgb(0_0_0/0.7)]"
export const menuRow = "flex h-7 items-center gap-2 rounded-md px-2 text-xs text-ink-2 outline-none data-[highlighted]:bg-hover data-[highlighted]:text-ink [&>svg]:size-3.5 [&>svg]:text-ink-3"

export function Section({ children }: { children: React.ReactNode }) {
  return <div className="flex h-9 items-end px-2 pb-1 text-2xs font-medium text-ink-4">{children}</div>
}

/** A count of posted, not yet seen work beside a row. */
export function Unseen({ n }: { n: number }) {
  // a count badge: how many posted items here aren't seen yet (feed/seen.ts)
  return n > 0 ? (
    <span className="tabular inline-grid h-4 min-w-4 place-items-center rounded-full bg-[var(--unseen)] px-1 font-mono text-2xs leading-none font-medium text-white" data-unseen={n}>
      {n > 99 ? "99+" : n}
    </span>
  ) : null
}

/** One of the sidebar's panes, as an IDE's side bar has them: a header that folds it, its actions on the right, and a
 *  body that scrolls on its own. Open panes share the height (each its content's, growing into what's free); folded
 *  ones are just their header, so the ones below the open panes sit at the bottom of the sidebar. */
export function Pane({
  id,
  title,
  count,
  actions,
  children,
  grow = true,
  folded: foldedFirst = false,
  resizable = false,
}: {
  id: string
  title: string
  /** shown while folded, so a folded pane still says what's in it */
  count?: number
  actions?: React.ReactNode
  children: React.ReactNode
  /** whether, open, it takes a share of the free height (Starred stays its own size) */
  grow?: boolean
  /** folded until the person first opens it */
  folded?: boolean
  /** its top edge drags to set its height (Shane 11-12: "make sure archive and chat panel have a resize handle on the
   *  horizontal too"), kept like a panel's width; a double-click gives it back to the free height */
  resizable?: boolean
}) {
  const { settings, set } = useSettings()
  const folded = settings.collapsed[id] ?? foldedFirst
  const box = useRef<HTMLElement>(null)
  const key = `pane-height-${id}`
  const [dragging, setDragging] = useState<number | null>(null)
  const height = resizable && !folded ? (dragging ?? settings.widths[key]) : undefined
  // at least its header and a row or two; at most what leaves the panes above it their headers and a little
  const clamp = (h: number) => {
    const room = box.current?.parentElement?.clientHeight ?? 800
    return Math.round(Math.max(72, Math.min(room - 120, h)))
  }
  const save = (h: number | null) => {
    const next = { ...settings.widths }
    if (h === null) delete next[key]
    else next[key] = clamp(h)
    set("widths", next)
  }
  return (
    <section
      ref={box}
      aria-label={title}
      data-testid={`pane-${id}`}
      data-folded={folded || undefined}
      data-height={height}
      style={height !== undefined ? { height } : undefined}
      className={cn("relative flex min-h-0 flex-col border-t border-line first:border-t-0", folded || height !== undefined ? "shrink-0" : grow ? "flex-[1_1_auto]" : "shrink")}
    >
      {resizable && !folded && <PaneEdge label={`Resize ${title}`} height={() => box.current?.getBoundingClientRect().height ?? 0} clamp={clamp} onDrag={setDragging} onSave={save} />}
      <div className="group/pane flex h-8 shrink-0 items-center gap-1 pr-2 pl-1">
        <button
          type="button"
          aria-expanded={!folded}
          onClick={() => set("collapsed", { ...settings.collapsed, [id]: !folded })}
          className="flex h-6 min-w-0 flex-1 items-center gap-1 rounded-sm px-1 text-left text-2xs font-semibold tracking-wide text-ink-3 uppercase hover:text-ink"
          data-testid={`pane-toggle-${id}`}
        >
          <Chevron className={cn("size-3 shrink-0 text-ink-4 transition-transform duration-150", !folded && "rotate-90")} />
          <span className="truncate">{title}</span>
          {folded && count !== undefined && <span className="ml-1 tabular font-mono font-normal text-ink-4 normal-case">{count}</span>}
        </button>
        {actions && <span className="flex items-center gap-0.5 opacity-0 transition-opacity duration-150 group-hover/pane:opacity-100 focus-within:opacity-100">{actions}</span>}
      </div>
      {!folded && <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">{children}</div>}
    </section>
  )
}

/** A small icon button in a pane's header. */
export function PaneAction({ label, onClick, children, testId }: { label: string; onClick: () => void; children: React.ReactNode; testId?: string }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="grid size-6 place-items-center rounded-sm text-ink-4 hover:bg-hover hover:text-ink [&>svg]:size-3.5" data-testid={testId}>
      {children}
    </button>
  )
}

/** The drag handle on a pane's top edge: up makes the pane taller. Arrow keys when focused, double-click to reset. */
function PaneEdge({ label, height, clamp, onDrag, onSave }: { label: string; height: () => number; clamp: (h: number) => number; onDrag: (h: number | null) => void; onSave: (h: number | null) => void }) {
  const start = useRef<{ y: number; h: number } | null>(null)
  const step = (e: KeyboardEvent<HTMLDivElement>) => {
    const d = e.key === "ArrowUp" ? 16 : e.key === "ArrowDown" ? -16 : 0
    if (!d) return
    e.preventDefault()
    onSave(height() + d)
  }
  return (
    <div
      role="separator"
      aria-orientation="horizontal"
      aria-label={label}
      tabIndex={0}
      data-testid={`resize-${label.toLowerCase().replace(/\W+/g, "-")}`}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        start.current = { y: e.clientY, h: height() }
        onDrag(clamp(start.current.h))
      }}
      onPointerMove={(e) => {
        if (start.current) onDrag(clamp(start.current.h - (e.clientY - start.current.y)))
      }}
      onPointerUp={(e) => {
        if (!start.current) return
        onSave(start.current.h - (e.clientY - start.current.y))
        start.current = null
        onDrag(null)
      }}
      onDoubleClick={() => onSave(null)}
      onKeyDown={step}
      className="group/edge absolute inset-x-0 -top-1 z-20 h-2 cursor-row-resize touch-none outline-none select-none"
    >
      <div className="my-auto mt-1 h-px w-full bg-transparent transition-colors duration-150 group-hover/edge:bg-line-strong group-focus-visible/edge:bg-accent group-active/edge:bg-accent" />
    </div>
  )
}
