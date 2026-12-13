import { useEffect, useState } from "react"
import RaeaCat from "~icons/brand/raea-cat"
import RaeaWordmark from "~icons/brand/raea-wordmark"

// The welcome's lockup, landing (raea docs/onboarding.feature OB-E1). The installer's window (raea
// tools/release/dmg) shows raea's cat mid-leap from the app toward Applications; Finder can't animate it, so the leap
// finishes here, on the first thing raea.app shows: the cat comes in from the left on an arc, its last frames
// trailing as fading onion skins, lands in its place in the lockup with a small squash, and the wordmark settles in
// beside it. Once, about a second (index.css onb-leap). The cat's and the wordmark's own styles are where they rest,
// so a page with no CSS animation shows the lockup whole; the onion skins leave the page once the leap is done (11-14:
// raea's window still read them as drawn after their fade, under the cat), and with reduced motion they never come.

/** onion skins behind the cat, nearest first: how far behind (ms) and how strongly drawn */
const GHOSTS = [
  { lag: 60, alpha: 0.34 },
  { lag: 120, alpha: 0.2 },
  { lag: 180, alpha: 0.1 },
]
/** the leap and the last skin's fade, in ms (index.css: 820 ms, the last skin 180 ms behind) */
const LEAP_MS = 1100

export function Leap() {
  const [flying, setFlying] = useState(() => !globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches)
  useEffect(() => {
    if (!flying) return
    const t = setTimeout(() => setFlying(false), LEAP_MS)
    return () => clearTimeout(t)
  }, [flying])
  return (
    <div className="onb-leap relative h-7 w-[78px] text-ink" role="img" aria-label="raea" data-testid="onb-leap">
      {flying &&
        GHOSTS.map((g) => (
          <span key={g.lag} aria-hidden data-testid="onb-leap-ghost" className="onb-ghost absolute inset-0" style={{ animationDelay: `${g.lag}ms` }}>
            <span className="onb-leap-y absolute inset-0" style={{ animationDelay: `${g.lag}ms`, opacity: g.alpha }}>
              <RaeaCat className="size-full" />
            </span>
          </span>
        ))}
      <span aria-hidden data-testid="onb-leap-cat" className="onb-leap-x absolute inset-0">
        <span className="onb-leap-y absolute inset-0">
          <span className="onb-land absolute inset-0">
            <RaeaCat className="size-full" />
          </span>
        </span>
      </span>
      <RaeaWordmark aria-hidden data-testid="onb-leap-word" className="onb-word absolute inset-0 size-full" />
    </div>
  )
}
