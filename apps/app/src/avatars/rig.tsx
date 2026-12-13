// What every face shares (docs/avatars.md): the rig that moves it (head/motion.ts), a shadow under it, and what it's
// doing drawn beside it (thinking's dots, needing you's "!", done's spark). A type's Face calls useRig with its rig and
// its props, puts the returned ref on each part it has, and draws Shadow and Beside in its own <svg>.
import { useEffect, useRef } from "react"
import { animate, type Live, type Rig } from "./head/motion"
import type { FaceProps } from "./sdk"

export type { Rig }

/** The parts' ref: `ref={part("eyes")}`. The rig writes their transform, display and opacity every frame it's on screen. */
export function useRig(rig: Rig, p: FaceProps<unknown>) {
  const parts = useRef(new Map<string, Element>())
  const now = useRef<Live>({ state: p.state, follow: p.follow, listen: p.listen, still: p.still, live: p.live })
  now.current = { state: p.state, follow: p.follow, listen: p.listen, still: p.still, live: p.live }
  const box = useRef(p.box)
  box.current = p.box
  useEffect(() => animate(rig, () => box.current(), (k) => parts.current.get(k) ?? null, () => now.current, p.size, p.icon), [rig, p.size, p.icon])
  return (k: string) => (e: Element | null) => void (e ? parts.current.set(k, e) : parts.current.delete(k))
}

/** The ground's shadow under a face from 36 px. */
export function Shadow({ part, id, size }: { part: (k: string) => (e: Element | null) => void; id: string; size: number }) {
  if (size < 36) return null
  return (
    <>
      <defs>
        <radialGradient id={`${id}g`}>
          <stop offset="0" stopColor="#000" stopOpacity="0.55" />
          <stop offset="1" stopColor="#000" stopOpacity="0" />
        </radialGradient>
      </defs>
      <g ref={part("shadow")}>
        <ellipse cx={50} cy={95} rx={26} ry={4} fill={`url(#${id}g)`} />
      </g>
    </>
  )
}

/** What it's doing, beside its head from 28 px (smaller, its row's status dot says it): thinking's three dots, a "!"
 *  when it needs you, a spark when it's done. Inside the body, so it moves with it. */
export function Beside({ part, size, dots = "#fff" }: { part: (k: string) => (e: Element | null) => void; size: number; dots?: string }) {
  if (size < 28) return null
  return (
    <>
      <g ref={part("dots")} display="none" fill={dots}>
        <circle ref={part("dot0")} cx={80} cy={16} r={3} />
        <circle ref={part("dot1")} cx={88} cy={8} r={4} />
        <circle ref={part("dot2")} cx={97} cy={-1} r={5} />
      </g>
      <g ref={part("bang")} display="none">
        <circle cx={86} cy={16} r={12} fill="oklch(0.8 0.15 75)" />
        <rect x={84.3} y={8} width={3.4} height={10} rx={1.7} fill="oklch(0.2 0.02 75)" />
        <circle cx={86} cy={22} r={1.9} fill="oklch(0.2 0.02 75)" />
      </g>
      <g ref={part("spark")} display="none">
        <path d="M88 2 Q89.6 10.4 98 12 Q89.6 13.6 88 22 Q86.4 13.6 78 12 Q86.4 10.4 88 2 Z" fill="oklch(0.93 0.1 95)" />
      </g>
    </>
  )
}

/** A face's root <svg>: the 100 x 100 box at its size, drawing past its edges (the dots, a jump). */
export function FaceSvg({ size, state, children }: { size: number; state: string; children: React.ReactNode }) {
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} overflow="visible" style={{ display: "block", overflow: "visible", width: size, height: size }} data-state={state}>
      {children}
    </svg>
  )
}
