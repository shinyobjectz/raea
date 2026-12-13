// How loud the app's players play (Shane 11-10: "a loudness lever, not just on and off, and sound on by default"):
// one level for every player (a render, an asset, a sound, an ask's preview), kept per viewer in settings, so a level
// set on one is the level on the next. Sound is on at full until the person turns it down or mutes it.
import { type PointerEvent, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import Mute from "~icons/solar/volume-cross-linear"
import Loud from "~icons/solar/volume-loud-linear"
import Small from "~icons/solar/volume-small-linear"
import { useSettings } from "@/settings/store"
import { IconButton } from "./primitives"
import { place } from "./tip"

export interface Volume {
  /** the slider's level, 0..1, kept while muted */
  volume: number
  muted: boolean
  setVolume: (v: number) => void
  setMuted: (m: boolean) => void
}

const clamp = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1)

/** The level a viewer last left: on at full when they never set one. */
export function useVolume(): Volume {
  const { settings, set } = useSettings()
  const volume = clamp(settings.volume ?? 1)
  const muted = settings.muted ?? false
  return {
    volume,
    muted,
    // moving the slider up from muted unmutes, as a hardware knob would
    setVolume: (v) => {
      set("volume", clamp(v))
      if (muted && v > 0) set("muted", false)
    },
    // unmuting a slider left at nothing brings it back to half, so Unmute is heard
    setMuted: (m) => {
      set("muted", m)
      if (!m && volume === 0) set("volume", 0.5)
    },
  }
}

/** A media element at the level: set on it now and whenever the level changes. `held` keeps one silent whatever the
 *  level (compare's earlier version, which plays only in step). */
/** Players kept silent by what plays over them (a film's footage whose sound was taken out onto a sound track,
 *  raea docs/timeline.feature TL4c): the level stays as the person set it, the sound off until let go. */
export const hushed = new WeakSet<HTMLMediaElement>()

export function setLevel(el: HTMLMediaElement | null | undefined, v: Pick<Volume, "volume" | "muted">, held = false) {
  if (!el) return
  el.volume = v.volume
  el.muted = held || v.muted || hushed.has(el)
}

export function useLevel(media: RefObject<HTMLMediaElement | null>[], v: Volume) {
  useEffect(() => {
    for (const m of media) setLevel(m.current, v)
  })
}

/** the slider's track is inset this far at each end, px, so the knob at 0% or 100% stays inside it */
const INSET = 6
/** how long the popover stays once the pointer has left the speaker and it, ms: long enough to cross the gap */
const LINGER = 150

/** The level at `y` px down a vertical track whose top is at `top` and which is `height` px tall: 1 at the top, 0 at
 *  the bottom, in twentieths. */
export function levelFromY(y: number, top: number, height: number): number {
  return clamp(Math.round((1 - (y - top) / Math.max(1, height)) * 20) / 20)
}

/** What a key does to the level on the slider, or undefined when the key isn't the slider's. */
export function levelKey(key: string, level: number): number | undefined {
  const step = { ArrowUp: 0.05, ArrowRight: 0.05, ArrowDown: -0.05, ArrowLeft: -0.05, PageUp: 0.1, PageDown: -0.1 }[key]
  if (step !== undefined) return clamp(Math.round((level + step) * 20) / 20)
  if (key === "Home") return 0
  if (key === "End") return 1
  return undefined
}

/** The speaker (mute and unmute) with its level in a popover above it (Shane 11-14: "make sure the thing i use to
 *  adjust volume is a portal or overlay going vertically not a horizontal one"). The slider used to slide out beside
 *  the speaker on hover, which moved the speaker, so a click meant for Mute landed on the slider, and moved the time
 *  next to it. Now the speaker is all there is in the row, and the slider stands over the stage, drawn into the page's
 *  body so no row clips it. It opens with the pointer over the speaker or the popover, or the keyboard's focus on
 *  them, and closes a moment after both are left; it stays while it is dragged. Esc closes it and gives the focus back
 *  to the speaker. The slider lets go of focus after a drag, so Space plays and pauses again. */
export function VolumeControl({ v, testid = "volume" }: { v: Volume; testid?: string }) {
  const level = v.muted ? 0 : v.volume
  const Icon = level === 0 ? Mute : level < 0.5 ? Small : Loud
  const [hover, setHover] = useState(false)
  const [focus, setFocus] = useState(false)
  const [dragging, setDragging] = useState(false)
  const open = hover || focus || dragging
  const holder = useRef<HTMLSpanElement>(null)
  const pop = useRef<HTMLDivElement>(null)
  const slider = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number }>()
  // the slider pressed: where, and whether it has been dragged since
  const pressed = useRef<{ y: number; moved: boolean }>(undefined)
  const leaving = useRef<ReturnType<typeof setTimeout>>(undefined)
  // closed by Esc with the focus put back on the speaker: that focus doesn't open it again until the focus leaves
  const quiet = useRef(false)
  const speaker = () => holder.current?.querySelector<HTMLButtonElement>("button")
  const inside = (n: Node | null) => !!n && (!!holder.current?.contains(n) || !!pop.current?.contains(n))
  // (in Chrome a portal's events reach the speaker's holder through React's tree, so its handlers cover the popover
  // too; raea's window, where the app runs, leaves the holder as the pointer crosses into the popover and never enters
  // it again, so the popover shut under the pointer. While it's open, where the pointer is decides: over the speaker
  // or the popover it stays, anywhere else it closes a moment later)
  const enter = () => {
    clearTimeout(leaving.current)
    leaving.current = undefined
    setHover(true)
  }
  const leave = () => {
    if (leaving.current !== undefined) return
    leaving.current = setTimeout(() => {
      leaving.current = undefined
      setHover(false)
    }, LINGER)
  }
  useEffect(() => () => clearTimeout(leaving.current), [])
  useEffect(() => {
    if (!open) return
    const over = (el: Element | null, x: number, y: number) => {
      const r = el?.getBoundingClientRect()
      return !!r && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom
    }
    const move = (e: globalThis.PointerEvent) => (over(holder.current, e.clientX, e.clientY) || over(pop.current, e.clientX, e.clientY) ? enter() : leave())
    document.addEventListener("pointermove", move, true)
    return () => document.removeEventListener("pointermove", move, true)
    // (enter and leave touch only refs and state setters)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])
  // placed above the speaker, kept inside the window, as the app's tooltips are
  useLayoutEffect(() => {
    if (!open) return setPos(undefined)
    const at = () => {
      const s = holder.current?.getBoundingClientRect(), p = pop.current?.getBoundingClientRect()
      if (s && p) setPos(place({ kind: "focus", rect: s }, p.width, p.height, "top", window.innerWidth, window.innerHeight))
    }
    at()
    window.addEventListener("resize", at)
    window.addEventListener("scroll", at, true)
    return () => {
      window.removeEventListener("resize", at)
      window.removeEventListener("scroll", at, true)
    }
  }, [open])
  // the wheel over the slider steps it: a listener of the page's own, since React's is passive and can't stop the page
  // scrolling under it
  const wheeled = useRef<(e: WheelEvent) => void>(undefined)
  wheeled.current = (e) => {
    const d = e.deltaY || e.deltaX
    if (!d) return
    e.preventDefault()
    v.setVolume(clamp(Math.round((level + (d < 0 ? 0.05 : -0.05)) * 20) / 20))
  }
  useEffect(() => {
    const el = slider.current
    if (!open || !el) return
    const on = (e: WheelEvent) => wheeled.current?.(e)
    el.addEventListener("wheel", on, { passive: false })
    return () => el.removeEventListener("wheel", on)
  }, [open])
  const close = () => {
    clearTimeout(leaving.current)
    leaving.current = undefined
    setHover(false)
    setFocus(false)
    setDragging(false)
  }
  const at = (e: { clientY: number; currentTarget: Element }) => {
    const r = e.currentTarget.getBoundingClientRect()
    return levelFromY(e.clientY, r.top + INSET, r.height - 2 * INSET)
  }
  return (
    <span
      ref={holder}
      className="flex shrink-0 items-center"
      data-testid={testid}
      // (the keys the speaker takes for itself while it has the focus, which a page's own shortcuts leave to it: the
      // timeline's ↑ and ↓ go to a cut and its Esc picks nothing, and they won over these with the pointer on it)
      data-own-keys={open ? "ArrowUp ArrowDown Escape" : "ArrowUp ArrowDown"}
      data-open={open || undefined}
      data-dragging={dragging || undefined}
      onPointerEnter={enter}
      onPointerLeave={leave}
      onFocus={(e) => {
        // a keyboard's focus opens it; a click's focus doesn't, so a click on Mute doesn't leave it standing open
        if (quiet.current) return
        try {
          if (e.target.matches(":focus-visible")) setFocus(true)
        } catch {
          // (no :focus-visible: the pointer opens it)
        }
      }}
      onBlur={(e) => {
        if (inside(e.relatedTarget as Node | null)) return
        quiet.current = false
        setFocus(false)
      }}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return
        // closed, and nothing else: the item stays open (its own Escape reads defaultPrevented)
        e.preventDefault()
        e.stopPropagation()
        quiet.current = true
        close()
        speaker()?.focus()
      }}
    >
      <IconButton
        label={v.muted ? "Unmute" : "Mute"}
        onClick={() => v.setMuted(!v.muted)}
        onKeyDown={(e) => {
          // ↑ or ↓ on the speaker opens it and goes to the slider, which is drawn apart from it in the page
          if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return
          e.preventDefault()
          e.stopPropagation()
          quiet.current = false
          setFocus(true)
          requestAnimationFrame(() => slider.current?.focus())
        }}
        aria-haspopup="true"
        aria-expanded={open}
        data-testid={`${testid}-mute`}
      >
        <Icon />
      </IconButton>
      {open &&
        createPortal(
          <div
            ref={pop}
            className="fixed z-50 flex flex-col items-center gap-1.5 rounded-lg border border-line-strong bg-overlay px-1.5 pt-1.5 pb-2 shadow-[0_8px_24px_-8px_rgb(0_0_0/0.6)]"
            style={pos ?? { left: 0, top: 0, visibility: "hidden" }}
            // (all of it is the volume's: the pointer resting on it, over a sound's timeline, isn't on the timeline)
            data-keys="own"
            data-testid={`${testid}-slider`}
          >
            <span className="tabular w-8 text-center font-mono text-2xs text-ink-2" data-testid={`${testid}-readout`}>
              {Math.round(level * 100)}%
            </span>
            {/* a track of its own, not <input type="range">: raea's window doesn't move a range input's thumb on a press.
                Its keys are its own (data-keys=own): over the timeline, its arrows aren't the playhead's */}
            <div
              ref={slider}
              role="slider"
              tabIndex={0}
              aria-label="Volume"
              aria-orientation="vertical"
              aria-valuemin={0}
              aria-valuemax={1}
              aria-valuenow={level}
              aria-valuetext={`${Math.round(level * 100)}%`}
              title={`Volume ${Math.round(level * 100)}%`}
              data-keys="own"
              onPointerDown={(e: PointerEvent<HTMLDivElement>) => {
                if (e.button !== 0) return
                e.currentTarget.setPointerCapture(e.pointerId)
                pressed.current = { y: e.clientY, moved: false }
                setDragging(true)
                v.setVolume(at(e))
              }}
              onPointerMove={(e) => {
                const p = pressed.current
                if (!p || !(e.buttons & 1)) return
                if (Math.abs(e.clientY - p.y) > 2) p.moved = true
                v.setVolume(at(e))
              }}
              onPointerUp={(e) => {
                const p = pressed.current
                pressed.current = undefined
                if (!p) return
                setDragging(false)
                // (a press keeps the focus, so the arrows go on from there; a drag lets it go)
                if (p.moved) e.currentTarget.blur()
                // let go outside the speaker and the popover: it closes as if the pointer had just left
                const over = document.elementFromPoint(e.clientX, e.clientY)
                if (!inside(over)) leave()
              }}
              onPointerCancel={() => ((pressed.current = undefined), setDragging(false))}
              onKeyDown={(e) => {
                if (e.key === "Tab") {
                  // (the popover is at the end of the page: Tab goes on from the speaker, where it stands)
                  close()
                  speaker()?.focus()
                  return
                }
                const to = levelKey(e.key, level)
                if (to === undefined) return
                e.preventDefault()
                e.stopPropagation()
                v.setVolume(to)
              }}
              className="relative flex h-24 w-6 cursor-ns-resize touch-none justify-center rounded-sm outline-none focus-visible:ring-1 focus-visible:ring-accent"
              data-testid={`${testid}-level`}
              data-level={Math.round(level * 100)}
            >
              <span className="absolute w-1 rounded-full bg-line-strong" style={{ top: INSET, bottom: INSET }} />
              <span className="absolute w-1 rounded-full bg-accent" style={{ bottom: INSET, height: `calc((100% - ${2 * INSET}px) * ${level})` }} />
              <span className="absolute size-3 rounded-full border-2 border-ground bg-ink shadow-[0_0_0_1px_var(--line-strong)]" style={{ bottom: `calc((100% - ${2 * INSET}px) * ${level})` }} />
            </div>
          </div>,
          document.body,
        )}
    </span>
  )
}
