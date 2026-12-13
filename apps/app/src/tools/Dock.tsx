// The toolbar of every preview (model.ts): a bar floating at the bottom centre of the picture, its tools in groups
// (point, mark, view, then plugins'), each with its name, key and what it does in its tooltip, and why when it can't
// act. It answers the tools' keys while it is shown. A plugin's stage tool shows its own panel just over it. With no
// tools it isn't drawn at all (Shane 11-10: a bar holding only "Add a tool" looked broken; plugins are added on the
// Plugins page, not from here).
import { type ReactNode, useEffect, useRef } from "react"
import { cn } from "@/lib/cn"
import { Kbd, Tip } from "@/ui/primitives"
import { ToolIcon } from "./icons"
import { type Group, keyOf, type Offered, toolFor } from "./model"
import { osWords } from "@/lib/machine"

export interface DockTool extends Offered {
  on: boolean
  run: () => void
  /** an icon of the view's own, in place of the named one */
  glyph?: ReactNode
}

/** Typing, or a place with keys of its own (a whiteboard): the tools leave the key alone. */
export function typingIn(t: EventTarget | null): boolean {
  if (!(t instanceof Element)) return false
  if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) return true
  if ((t as HTMLElement).isContentEditable) return true
  return !!t.closest('[data-testid="whiteboard"], [data-keys-own]')
}

const Sep = ({ side }: { side?: boolean }) => <span className={cn("shrink-0 bg-line", side ? "my-1 h-px w-4" : "mx-1 h-4 w-px")} aria-hidden />

function Button({ t, small }: { t: DockTool; small?: boolean }) {
  const off = !!t.disabled
  return (
    <Tip
      label={
        <span className="flex max-w-64 flex-col gap-0.5">
          <span className="flex items-center gap-2">
            {t.title}
            {t.key && <Kbd>{t.key === "escape" ? "Esc" : osWords(t.key.replace("shift+", "⇧").toUpperCase())}</Kbd>}
          </span>
          <span className="text-ink-3">{t.hint}</span>
          {off && t.why && <span className="text-ink-4">{t.why}</span>}
          {t.plugin && <span className="text-ink-4">From {t.plugin.title}</span>}
        </span>
      }
    >
      <button
        type="button"
        aria-label={t.title}
        aria-pressed={t.kind === "action" ? undefined : t.on}
        aria-disabled={off || undefined}
        onClick={off ? undefined : t.run}
        className={cn(
          "grid shrink-0 place-items-center rounded-lg text-ink-3 transition-colors duration-150 hover:bg-hover hover:text-ink",
          small ? "size-7 rounded-md [&_svg]:size-4" : "size-8 [&_svg]:size-[18px]",
          t.on && "bg-accent-soft text-accent hover:bg-accent-soft hover:text-accent",
          off && "cursor-default opacity-40 hover:bg-transparent hover:text-ink-3",
        )}
        data-tool={t.id}
        data-testid={`tool-${t.id.replace(/[^a-z0-9-]+/gi, "-")}`}
      >
        {t.glyph ?? <ToolIcon name={t.icon} />}
      </button>
    </Tip>
  )
}

export function Dock({ tools, panel, keys = true, inline, side, className }: { tools: DockTool[]; /** a plugin stage tool's own panel, over the bar */ panel?: ReactNode; /** answer the tools' keys */ keys?: boolean; /** in a row of controls under the picture, not floating over it: smaller, and no taller than the row */ inline?: boolean; /** standing on the left edge of a stage, vertically centred, the tools in a column and the panel beside it */ side?: boolean; className?: string }) {
  const now = useRef(tools)
  now.current = tools
  useEffect(() => {
    if (!keys) return
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return
      const t = toolFor(now.current, keyOf(e, typingIn(e.target)))
      if (!t) return
      e.preventDefault()
      t.run()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [keys])
  if (!tools.length && !panel) return null
  const groups: Group[] = ["point", "mark", "view", "plugin"]
  const runs = groups.map((g) => tools.filter((t) => t.group === g)).filter((r) => r.length)
  return (
    <div
      className={cn(
        inline ? "relative flex min-w-0 flex-col items-center" : side ? "pointer-events-none absolute inset-y-0 left-3 z-20 flex flex-row items-center gap-2 py-3" : "pointer-events-none absolute inset-x-0 bottom-3 z-20 flex flex-col items-center gap-2 px-3",
        className,
      )}
      data-testid="tool-dock"
      data-side={side || undefined}
    >
      {!side && panel}
      {runs.length > 0 && (
        <div
          role="toolbar"
          aria-label="Tools"
          aria-orientation={side ? "vertical" : undefined}
          className={cn("pointer-events-auto flex max-w-full min-w-0 items-center gap-0.5", side ? "max-h-full flex-col overflow-y-auto" : "overflow-x-auto", inline ? "rounded-lg p-0.5" : "rounded-xl border border-line-strong bg-overlay p-1 shadow-[0_10px_30px_-12px_rgb(0_0_0/0.7)] backdrop-blur")}
        >
          {runs.map((r, i) => (
            <span key={r[0].group} className={cn("flex shrink-0 items-center gap-0.5", side && "flex-col")}>
              {i > 0 && <Sep side={side} />}
              {r.map((t) => (
                <Button key={t.id} t={t} small={inline} />
              ))}
            </span>
          ))}
        </div>
      )}
      {side && panel}
    </div>
  )
}
