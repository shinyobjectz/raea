// The welcome's stage (Shane 11-14: "cooler generally its pretty underwhelming id love to see more animation and vibe
// here uniquely"): once the cat has landed in the lockup (Leap.tsx), eight of raea's 3D emoji (ui/Emoji3d.tsx; Shane
// 11-15: "this needs to now use the emojis", where raea's objects stood) come in one after another and go round the way
// in on a slow carousel, like the figures in a zoetrope: the ones in front larger and brighter, the ones behind small
// and dim, each turned toward the pointer. One the library hasn't got yet (offline, a first run) is one of the four the
// app bundles. Under them a faint grille, and a soft
// light that drifts toward the pointer. One frame loop moves both; with reduced motion the objects stand in their
// places and the light stays in the middle.
import { useEffect, useRef } from "react"
import { Emoji3d, useEmoji3dCode } from "@/ui/Emoji3d"

/** each emoji's size at the front of the carousel (it's drawn smaller going round the back) */
const SIZE = 52
/** one turn of the carousel, in seconds: slow enough to read as a stage, not a spinner */
const TURN_S = 56
/** the eight on the stage: what raea makes (film, games, pictures, sound) and its cat, neighbours never alike */
const CAST = ["🎬", "🎮", "🐱", "🎨", "🚀", "🎵", "📷", "✨"] as const
/** the four the app bundles (public/emoji3d), standing in for one the library hasn't sent yet */
const BUNDLED = ["1f680", "1f600", "2764", "1f44d"] as const

function Cast({ emoji, i }: { emoji: string; i: number }) {
  const code = useEmoji3dCode(emoji) ?? BUNDLED[i % BUNDLED.length]
  return <Emoji3d code={code} size={SIZE} />
}

export function Troupe() {
  const box = useRef<HTMLDivElement>(null)
  const light = useRef<HTMLDivElement>(null)
  const track = useRef<SVGEllipseElement>(null)
  const heads = useRef<(HTMLDivElement | null)[]>([])
  useEffect(() => {
    const still = !!globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    let w = 0
    let h = 0
    const radii = () => ({ rx: Math.min(w * 0.4, 400), ry: Math.min(h * 0.36, 270) })
    const measure = () => {
      w = box.current?.clientWidth ?? 0
      h = box.current?.clientHeight ?? 0
      // the track the objects go round on, a faint ring under them
      const t = track.current
      if (t && w && h) {
        const { rx, ry } = radii()
        for (const [k, v] of [["cx", w / 2], ["cy", h / 2], ["rx", rx], ["ry", ry]] as const) t.setAttribute(k, String(v))
      }
    }
    measure()
    // where the light is headed (the pointer, as a fraction of the stage) and where it is
    const to = { x: 0.5, y: 0.5 }
    const at = { x: 0.5, y: 0.5 }
    const move = (e: PointerEvent) => {
      if (!w || !h) return
      to.x = 0.5 + (e.clientX / w - 0.5) * 0.5
      to.y = 0.5 + (e.clientY / h - 0.5) * 0.5
    }
    window.addEventListener("resize", measure)
    if (!still) window.addEventListener("pointermove", move)
    const t0 = performance.now()
    let raf = 0
    const frame = (now: number) => {
      if (!w || !h) measure()
      const { rx, ry } = radii()
      const turn = still ? 0 : ((now - t0) / 1000 / TURN_S) * Math.PI * 2
      heads.current.forEach((d, i) => {
        if (!d) return
        // the first object starts at the front, the rest spaced round; -90° is the back (the top)
        const a = turn + Math.PI / 2 + (i / CAST.length) * Math.PI * 2
        const front = (Math.sin(a) + 1) / 2
        const s = 0.55 + 0.45 * front
        d.style.transform = `translate(${w / 2 + rx * Math.cos(a) - SIZE / 2}px, ${h / 2 + ry * Math.sin(a) - SIZE / 2}px) scale(${s.toFixed(3)})`
        d.style.opacity = (0.3 + 0.7 * front).toFixed(3)
        d.style.zIndex = String(Math.round(front * 10))
      })
      if (light.current) {
        at.x += (to.x - at.x) * 0.04
        at.y += (to.y - at.y) * 0.04
        light.current.style.transform = `translate(${((at.x - 0.5) * w).toFixed(1)}px, ${((at.y - 0.5) * h).toFixed(1)}px)`
      }
      if (!still) raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener("resize", measure)
      window.removeEventListener("pointermove", move)
    }
  }, [])
  return (
    <div ref={box} className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden data-testid="onb-troupe">
      <div className="onb-grille absolute inset-0" />
      <div className="onb-stage-light absolute inset-0">
        <div ref={light} className="onb-light absolute inset-0" />
      </div>
      <svg className="onb-stage-light absolute inset-0 size-full">
        <ellipse ref={track} fill="none" stroke="color-mix(in oklab, var(--ink) 7%, transparent)" strokeWidth={1} strokeDasharray="2 7" strokeLinecap="round" />
      </svg>
      {CAST.map((emoji, i) => (
        <div key={emoji} ref={(d) => void (heads.current[i] = d)} className="absolute top-0 left-0" style={{ width: SIZE, height: SIZE, opacity: 0 }} data-testid="onb-cast">
          <div className="onb-arrive" style={{ animationDelay: `${1100 + i * 120}ms` }}>
            <Cast emoji={emoji} i={i} />
          </div>
        </div>
      ))}
    </div>
  )
}
