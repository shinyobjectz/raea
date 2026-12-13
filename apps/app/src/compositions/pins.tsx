// Pinned compositions and components (settings.pins, per project): first in the Compositions table, and listed under
// the project's folder in the sidebar so one click opens its editor.
import Pin from "~icons/solar/pin-linear"
import Pinned from "~icons/solar/pin-bold"
import { cn } from "@/lib/cn"
import { useSettings } from "@/settings/store"
import { IconButton } from "@/ui/primitives"

/** "composition:<id>" or "component:<id>" */
export type PinId = `composition:${string}` | `component:${string}`

export function usePins(project: string) {
  const { settings, set } = useSettings()
  const list = (settings.pins?.[project] ?? []) as PinId[]
  const toggle = (pin: PinId) => {
    const next = list.includes(pin) ? list.filter((x) => x !== pin) : [...list, pin]
    set("pins", { ...settings.pins, [project]: next })
  }
  return { list, has: (pin: PinId) => list.includes(pin), toggle }
}

export function PinButton({ project, pin, className }: { project: string; pin: PinId; className?: string }) {
  const { has, toggle } = usePins(project)
  const on = has(pin)
  return (
    <IconButton
      label={on ? "Unpin" : "Pin to the sidebar"}
      active={on}
      onClick={(e) => (e.stopPropagation(), toggle(pin))}
      className={cn(on && "text-accent", className)}
      data-testid={`pin-${pin}`}
    >
      {on ? <Pinned /> : <Pin />}
    </IconButton>
  )
}
