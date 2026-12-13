// "4m", "2h", "3d" kept current on its own (docs/shell.md FP3): one clock for every label on the page, and a label
// re-renders only when its words change. Before 0.1.8 a card's time moved only when the whole feed re-rendered; the
// feed's cards are memoized now, so the time keeps itself.
import { useSyncExternalStore } from "react"
import { ago } from "./format"

const subs = new Set<() => void>()
let timer: ReturnType<typeof setInterval> | undefined

function subscribe(f: () => void) {
  subs.add(f)
  timer ??= setInterval(() => subs.forEach((s) => s()), 30_000)
  return () => {
    subs.delete(f)
    if (!subs.size && timer) {
      clearInterval(timer)
      timer = undefined
    }
  }
}

/** How long ago `iso` was, as `ago` says it, re-rendered when that changes. */
export function useAgo(iso: string): string {
  return useSyncExternalStore(subscribe, () => ago(iso), () => ago(iso))
}

/** A `<time>` saying how long ago `iso` was. */
export function Ago({ iso, className }: { iso: string; className?: string }) {
  return <time className={className}>{useAgo(iso)}</time>
}
