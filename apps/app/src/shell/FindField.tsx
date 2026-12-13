// The search that leads the sidebar's Projects and Chats (find.ts does the finding): a quiet field that wakes on
// focus, the filters it understands as chips to tap while it is empty, and the found letters drawn stronger in a row.
import { useRef, useState } from "react"
import Glass from "~icons/solar/magnifer-linear"
import Clear from "~icons/solar/close-circle-linear"
import { cn } from "@/lib/cn"
import { Tip } from "@/ui/primitives"
import { pieces } from "./find"

export function FindField({
  id,
  value,
  onChange,
  placeholder,
  found,
  hints,
  onEnter,
}: {
  id: string
  value: string
  onChange: (v: string) => void
  placeholder: string
  /** how many were found, shown while there is something typed */
  found?: number
  /** filters offered while the field is focused and empty: what is typed, and what it means */
  hints?: { type: string; says: string }[]
  /** Enter opens the first one found */
  onEnter?: () => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [focused, setFocused] = useState(false)
  const typed = value.trim() !== ""
  return (
    <div className="mb-1 pb-1" data-testid={`find-${id}`}>
      <label
        className={cn(
          "flex h-7 items-center gap-1.5 rounded-md border px-2 transition-colors duration-150",
          focused ? "border-line-strong bg-ground" : typed ? "border-line bg-ground" : "border-transparent bg-hover/60 hover:bg-hover",
        )}
      >
        <Glass className={cn("size-3.5 shrink-0 transition-colors duration-150", focused || typed ? "text-ink-2" : "text-ink-4")} />
        <input
          ref={input}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              onChange("")
              input.current?.blur()
            }
            if (e.key === "Enter") onEnter?.()
          }}
          placeholder={placeholder}
          aria-label={placeholder}
          spellCheck={false}
          autoComplete="off"
          className="h-full min-w-0 flex-1 bg-transparent text-xs text-ink outline-none placeholder:text-ink-4"
          data-testid={`find-${id}-input`}
        />
        {typed && found !== undefined && (
          <span className="tabular shrink-0 font-mono text-2xs text-ink-4" data-testid={`find-${id}-count`}>
            {found}
          </span>
        )}
        {!typed && hints && hints.length > 0 && (
          // what the field understands, said in a tip: a row of chips under it moved the list as the field took and
          // lost focus, so a click meant for a row or a menu landed somewhere else
          <Tip label={hints.map((h) => `${h.type}  ${h.says}`).join("\n")}>
            <span className={cn("-mr-0.5 grid size-5 shrink-0 cursor-default place-items-center rounded-sm font-mono text-2xs text-ink-4 transition-opacity duration-150", focused ? "opacity-100" : "opacity-0")} data-testid={`find-${id}-hints`}>
              ?
            </span>
          </Tip>
        )}
        {typed && (
          <button type="button" aria-label="Clear the search" onClick={() => (onChange(""), input.current?.focus())} className="-mr-1 grid size-5 shrink-0 place-items-center rounded-sm text-ink-4 hover:text-ink" data-testid={`find-${id}-clear`}>
            <Clear className="size-3.5" />
          </button>
        )}
      </label>
    </div>
  )
}

/** A name with its found letters drawn in ink. */
export function Marked({ text, marks }: { text: string; marks: [number, number][] }) {
  if (!marks.length) return <>{text}</>
  return (
    <>
      {pieces(text, marks).map(([piece, hit], i) =>
        hit ? (
          <span key={i} className="font-medium text-ink">
            {piece}
          </span>
        ) : (
          <span key={i}>{piece}</span>
        ),
      )}
    </>
  )
}

/** Nothing found: said in the pane, with the way out. */
export function NoneFound({ what, onClear }: { what: string; onClear: () => void }) {
  return (
    <p className="px-2 pt-1 text-xs text-ink-4" data-testid="find-none">
      No {what} found.{" "}
      <button type="button" onClick={onClear} className="text-ink-3 underline decoration-line-strong underline-offset-2 hover:text-ink">
        Clear
      </button>
    </p>
  )
}
