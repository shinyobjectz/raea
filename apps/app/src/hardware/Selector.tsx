// A segmented selector (docs/hardware.feature HW2a): a row of positions in a tray, the chosen one a key held down with
// its lamp lit. Pressing another catches it (the latch's sound); arrows move along the row. `marked` is the agent's
// pick, a dot in its corner (templates are helpers, not forced).
import type { ComponentType, ReactNode } from "react"
import { cn } from "@/lib/cn"
import { sound } from "./sound"

export type SelectorOption<T extends string> = {
  value: T
  label: string
  icon?: ComponentType<{ className?: string }>
  /** after the label: a count (a rail tab's notes, its changed controls) */
  badge?: ReactNode
}

/** (`icons`: each key its icon alone, the label its name for a pointer and a screen reader: a row of few words) */

export function Selector<T extends string>({
  value,
  options,
  onChange,
  marked,
  label,
  testid,
  icons,
  big,
  fold,
}: {
  value: T
  options: SelectorOption<T>[]
  onChange: (v: T) => void
  marked?: T
  label: string
  /** each option's data-testid is `${testid}-${value}` */
  testid?: string
  /** keys drawn as their icons alone, their labels as names (an item's Player and Compare, Source's Files:
   *  Shane 11-15, "remove ... excess buttons and headers and text labels") */
  icons?: boolean
  /** bigger keys, their icons beside their words: a panel's own tabs, to be pressed often (Shane 11-15: "they seem a
   *  little small or underwhelming") */
  big?: boolean
  /** in a narrow panel (an ancestor `@container/panel` under 400 px), the keys not chosen show their icon alone, their
   *  words in the tooltip, so the row never runs off its edge; wider, every key has its words (Shane 11-15: "these can
   *  show the words when not on a tab") */
  fold?: boolean
}) {
  const i = options.findIndex((o) => o.value === value)
  const pick = (j: number) => {
    const o = options[j]
    if (!o || o.value === value) return
    onChange(o.value)
    sound("latch")
  }
  return (
    <div
      role="radiogroup"
      aria-label={label}
      onKeyDown={(e) => {
        const d = ({ ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 } as Record<string, number>)[e.key]
        if (!d) return
        e.preventDefault()
        pick((i + d + options.length) % options.length)
      }}
      className={cn("kit-well flex items-center", big ? "gap-1 rounded-xl p-1" : "gap-[3px] rounded-lg p-[3px]")}
    >
      {options.map((o, j) => {
        const on = j === i
        // folded in a narrow panel: the word hidden on the keys not chosen (still the key's name)
        const folds = fold && !on && !!o.icon
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on || (i < 0 && j === 0) ? 0 : -1}
            onClick={() => pick(j)}
            data-kit="select"
            data-testid={testid && `${testid}-${o.value}`}
            aria-label={(icons || folds) && o.icon ? o.label : undefined}
            title={(icons || folds) && o.icon ? o.label : undefined}
            className={cn(
              "relative flex items-center whitespace-nowrap",
              big ? "h-8 gap-1.5 rounded-lg text-[13px] font-medium" : "h-6 gap-1.5 rounded-md text-xs",
              icons && o.icon ? (big ? "px-2" : "px-1.5") : big ? (folds ? "px-2 @[400px]/panel:px-2.5" : "px-2.5") : "px-2.5",
              on ? "kit-sunk" : "text-ink-3 transition-colors duration-150 hover:bg-hover/60 hover:text-ink-2",
            )}
          >
            {o.icon && <o.icon className={cn("shrink-0", big ? "size-4" : "size-3.5")} />}
            {!(icons && o.icon) && (folds ? <span className="hidden @[400px]/panel:inline">{o.label}</span> : o.label)}
            {o.badge}
            {marked === o.value && <span title="The agent's pick" className="absolute top-1 right-1 size-1 rounded-full bg-accent" />}
          </button>
        )
      })}
    </div>
  )
}
