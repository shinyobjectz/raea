// The pieces the sources editor is made of (Sources.tsx): a chip with its remove, a popover, and a searchable list that
// picks one or several, with the keyboard: type to narrow, arrows to move, Enter
// to pick, Escape to close.
import { Popover } from "radix-ui"
import { type ReactNode, useMemo, useState } from "react"
import Check from "~icons/solar/check-read-linear"
import Close from "~icons/solar/close-circle-linear"
import Search from "~icons/solar/magnifer-linear"
import { cn } from "@/lib/cn"

/** The options that hold every word of the query, any case. */
function matching(options: string[], q: string): string[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  return words.length ? options.filter((o) => words.every((w) => o.toLowerCase().includes(w))) : options
}

export const quiet = "flex h-6 items-center gap-1 rounded-md px-1.5 text-xs text-ink-4 outline-none hover:bg-hover hover:text-ink-2 disabled:pointer-events-none disabled:opacity-40"
const panel = "z-50 rounded-lg border border-line-strong bg-overlay p-1 shadow-[0_12px_32px_-12px_rgb(0_0_0/0.7)]"

export function Remove({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={`Remove ${label}`} onClick={onClick} className="text-ink-4 hover:text-ink">
      <Close className="size-3" />
    </button>
  )
}

/** A popover from a trigger, wide enough for its list. */
export function Pop({ trigger, children, open, onOpenChange, width = 280, align = "start" }: { trigger: ReactNode; children: ReactNode; open?: boolean; onOpenChange?: (o: boolean) => void; width?: number; align?: "start" | "end" }) {
  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Popover.Trigger asChild>{trigger}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align={align} sideOffset={4} className={panel} style={{ width }} onOpenAutoFocus={(e) => e.preventDefault()}>
          {children}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

export interface Option {
  id: string
  /** the words it's searched by */
  label: string
  /** how its row reads (a mark and a name); the label when unset */
  render?: ReactNode
  /** a second line under it */
  hint?: string
}

/** A list to search and pick from. `picked`: the ids on, each row a checkbox (several); without it each row picks one
 *  and `current` is marked. */
export function SearchList({
  options,
  onPick,
  picked,
  current,
  placeholder = "Search",
  empty = "Nothing matches",
  footer,
  testId,
}: {
  options: Option[]
  onPick: (id: string) => void
  picked?: string[]
  current?: string
  placeholder?: string
  empty?: string
  footer?: ReactNode
  testId: string
}) {
  const [q, setQ] = useState("")
  const [at, setAt] = useState(0)
  const shown = useMemo(() => {
    const keep = new Set(matching(options.map((o) => `${o.label}\u0000${o.id}`), q).map((k) => k.split("\u0000")[1]))
    return options.filter((o) => keep.has(o.id))
  }, [options, q])
  const i = Math.min(at, Math.max(0, shown.length - 1))
  const multi = !!picked
  return (
    <div data-testid={testId}>
      {options.length > 6 && (
        <label className="mb-1 flex h-8 items-center gap-2 border-b border-line px-2">
          <Search className="size-3.5 shrink-0 text-ink-4" />
          <input
            autoFocus
            value={q}
            onChange={(e) => (setQ(e.target.value), setAt(0))}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") (e.preventDefault(), setAt(Math.min(shown.length - 1, i + 1)))
              if (e.key === "ArrowUp") (e.preventDefault(), setAt(Math.max(0, i - 1)))
              if (e.key === "Enter" && shown[i]) (e.preventDefault(), onPick(shown[i].id))
            }}
            placeholder={placeholder}
            aria-label={placeholder}
            className="h-7 min-w-0 flex-1 bg-transparent text-xs text-ink outline-none placeholder:text-ink-4"
            data-testid={`${testId}-search`}
          />
        </label>
      )}
      <div role="listbox" aria-multiselectable={multi || undefined} className="max-h-72 overflow-y-auto">
        {shown.map((o, n) => {
          const on = multi ? picked.includes(o.id) : current === o.id
          return (
            <button
              key={o.id}
              type="button"
              role="option"
              aria-selected={on}
              onClick={() => onPick(o.id)}
              onMouseEnter={() => setAt(n)}
              className={cn("flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-ink-2 outline-none", n === i && "bg-hover text-ink")}
              data-testid={`${testId}-${o.id}`}
            >
              {multi ? (
                <span className={cn("grid size-3.5 shrink-0 place-items-center rounded-sm border", on ? "border-accent bg-accent text-white" : "border-line-strong")} aria-hidden>
                  {on && <Check className="size-3" />}
                </span>
              ) : (
                <span className={cn("size-1.5 shrink-0 rounded-full", on ? "bg-accent" : "bg-transparent")} aria-hidden />
              )}
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 truncate">{o.render ?? o.label}</span>
                {o.hint && <span className="block truncate text-2xs text-ink-4">{o.hint}</span>}
              </span>
            </button>
          )
        })}
        {!shown.length && <p className="px-2 py-3 text-center text-xs text-ink-4">{empty}</p>}
      </div>
      {footer && <div className="mt-1 border-t border-line pt-1">{footer}</div>}
    </div>
  )
}
