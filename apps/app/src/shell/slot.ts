// A place in the sidebar, above its foot, for what lives outside the app's tree but belongs to the sidebar
// (onboarding's Getting started list): drawn in the sidebar's own flow, so the projects above it scroll clear of it
// instead of passing under a box laid over them.
import { useSyncExternalStore } from "react"

let slot: HTMLElement | null = null
const subs = new Set<() => void>()

/** The sidebar's ref for its slot: set when it mounts, cleared when it goes. */
export function setSidebarSlot(el: HTMLElement | null) {
  if (slot === el) return
  slot = el
  subs.forEach((f) => f())
}

/** The slot, or null while there's no sidebar (onboarding's own pages, the web). */
export function useSidebarSlot(): HTMLElement | null {
  return useSyncExternalStore(
    (f) => (subs.add(f), () => void subs.delete(f)),
    () => slot,
    () => null,
  )
}
