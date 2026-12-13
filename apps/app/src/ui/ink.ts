// The theme's text colours as plain sRGB, for a brand's one-colour mark (X, TikTok, Threads, OpenRouter, Fish…).
// A mark coloured only through a class (text-ink, so `color: var(--ink)`) came out black on its dark tile in raea's
// window (Shane 11-14: "make sure all platform and plugin icons are the right color or light/dark"), while the marks
// whose colour is set inline, outright, drew right. So a one-colour mark sets its colour inline from these, by the theme
// it's drawn in (v3 has a light one: on it, the dark theme's ink was white on white, 11-24).
import { useSyncExternalStore } from "react"

export const inkOn = (dark: boolean) => (dark ? { ink: "#f3f3f3", ink2: "#b7b7b7" } : { ink: "#141416", ink2: "#44434a" })

const scheme = typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)") : undefined
const follow = (f: () => void) => {
  scheme?.addEventListener("change", f)
  return () => scheme?.removeEventListener("change", f)
}
/** whether the page is drawn dark now, redrawn when that changes */
export const useDark = () => useSyncExternalStore(follow, () => scheme?.matches ?? true, () => true)

/** The inline colour of a one-colour mark (its paths fill with currentColor): the ink, or the second ink. */
export function useInked(second = false): { color: string } {
  const { ink, ink2 } = inkOn(useDark())
  return { color: second ? ink2 : ink }
}
