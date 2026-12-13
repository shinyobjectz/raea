// The one empty state: what a page shows before it has anything, so a person meets each place by learning what it's
// for. A small animated picture of what will be here (three tiles, fanned and drifting), a title, one line, the action
// that fills it, and a few starts as cards. Every page's empty state is this, told in its own words; Settings' smaller
// lists use EmptyNote, the same idea in one line. Motion is decoration only: with reduced motion it all sits still.
import { motion, useReducedMotion } from "motion/react"
import type { ComponentType, ReactNode } from "react"
import Arrow from "~icons/solar/alt-arrow-right-linear"
import Bulb from "~icons/solar/lightbulb-minimalistic-linear"
import { cn } from "@/lib/cn"

export interface Start {
  icon: ComponentType<{ className?: string }>
  title: string
  line: string
  onClick: () => void
  testid?: string
}

const ease = [0.22, 1, 0.36, 1] as const

/** Three tiles, fanned like cards in a hand, drifting a little each on its own beat. */
function Art({ tiles }: { tiles: [ReactNode, ReactNode, ReactNode] }) {
  const still = useReducedMotion()
  const fan = [
    { x: -84, r: -8, y: 10, z: 0 },
    { x: 0, r: 0, y: 0, z: 2 },
    { x: 84, r: 8, y: 10, z: 1 },
  ]
  return (
    <div className="relative mx-auto h-[132px] w-[300px]" aria-hidden data-empty-art>
      <div className="absolute inset-x-10 top-6 bottom-0 rounded-full bg-accent/15 blur-3xl" />
      {tiles.map((t, i) => (
        <motion.div
          key={i}
          className="absolute top-3 left-1/2 -ml-[60px] h-[96px] w-[120px]"
          style={{ zIndex: fan[i].z }}
          initial={still ? false : { opacity: 0, y: 28, x: 0, rotate: 0 }}
          animate={{ opacity: 1, y: fan[i].y, x: fan[i].x, rotate: fan[i].r }}
          transition={{ duration: 0.7, delay: 0.05 + i * 0.08, ease }}
        >
          <motion.div
            className="flex size-full flex-col gap-2 rounded-xl border border-line-strong bg-raised p-3 shadow-[0_18px_40px_-18px_rgb(0_0_0/0.8)]"
            animate={still ? undefined : { y: [0, -5, 0] }}
            transition={still ? undefined : { duration: 4.5 + i * 0.7, delay: 0.8 + i * 0.4, repeat: Infinity, ease: "easeInOut" }}
          >
            {t}
          </motion.div>
        </motion.div>
      ))}
    </div>
  )
}

export function EmptyState({
  tiles,
  title,
  line,
  action,
  starts,
  startsTitle,
  children,
  tip,
  testid,
  className,
}: {
  /** the picture: three small tiles of what will be here (Tile pieces below) */
  tiles: [ReactNode, ReactNode, ReactNode]
  title: ReactNode
  line: ReactNode
  /** the button that fills the page */
  action?: ReactNode
  /** one-click starts, as cards */
  starts?: Start[]
  startsTitle?: string
  /** anything more the page needs to teach, under the starts */
  children?: ReactNode
  /** one line on something the person might not expect */
  tip?: ReactNode
  testid?: string
  className?: string
}) {
  const still = useReducedMotion()
  const rise = (i: number) => (still ? {} : { initial: { opacity: 0, y: 10 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.5, delay: 0.25 + i * 0.06, ease } })
  return (
    <div className={cn("mx-auto flex w-full max-w-[600px] flex-col items-center px-2 py-14 text-center", className)} data-testid={testid}>
      <Art tiles={tiles} />
      <motion.h2 {...rise(0)} className="mt-8 text-lg font-medium text-balance text-ink">
        {title}
      </motion.h2>
      <motion.p {...rise(1)} className="mt-2 max-w-[48ch] text-sm leading-6 text-pretty text-ink-3">
        {line}
      </motion.p>
      {action && (
        <motion.div {...rise(2)} className="mt-5 flex items-center gap-2">
          {action}
        </motion.div>
      )}
      {starts && starts.length > 0 && (
        <div className="mt-10 w-full text-left">
          {startsTitle && (
            <motion.p {...rise(3)} className="mb-2.5 px-1 text-2xs font-medium tracking-wide text-ink-4 uppercase">
              {startsTitle}
            </motion.p>
          )}
          <div className="grid gap-2 sm:grid-cols-2">
            {starts.map((s, i) => (
              <motion.button
                key={s.title}
                type="button"
                {...rise(4 + i)}
                onClick={s.onClick}
                className="group flex items-start gap-3 rounded-xl border border-line bg-raised/60 p-3.5 text-left transition-[border-color,background-color,translate] duration-200 outline-none hover:-translate-y-0.5 hover:border-line-strong hover:bg-raised focus-visible:border-line-strong"
                data-testid={s.testid}
              >
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-hover text-ink-2 transition-colors duration-200 group-hover:bg-accent/15 group-hover:text-accent">
                  <s.icon className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1 text-sm text-ink">
                    {s.title}
                    <Arrow className="size-3.5 -translate-x-1 text-ink-4 opacity-0 transition duration-200 group-hover:translate-x-0 group-hover:opacity-100" />
                  </span>
                  <span className="mt-0.5 block text-xs leading-5 text-ink-3">{s.line}</span>
                </span>
              </motion.button>
            ))}
          </div>
        </div>
      )}
      {children && (
        <motion.div {...rise(5 + (starts?.length ?? 0))} className="mt-8 w-full text-left">
          {children}
        </motion.div>
      )}
      {tip && (
        <motion.p {...rise(6 + (starts?.length ?? 0))} className="mt-8 flex max-w-[52ch] items-start gap-2 text-left text-xs leading-5 text-ink-4">
          <Bulb className="mt-0.5 size-3.5 shrink-0 text-ink-3" />
          <span>{tip}</span>
        </motion.p>
      )}
    </div>
  )
}

/** A short list's empty line (Settings, Publish): the same voice, small, with its icon. */
export function EmptyNote({ icon: Icon, children, testid }: { icon?: ComponentType<{ className?: string }>; children: ReactNode; testid?: string }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-line bg-raised/50 px-4 py-3.5 text-left text-xs leading-5 text-ink-3" data-testid={testid}>
      {Icon && (
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-hover text-ink-3">
          <Icon className="size-4" />
        </span>
      )}
      <span className="min-w-0 flex-1">{children}</span>
    </div>
  )
}

// Tile pieces: the small, abstract parts the pictures are drawn from.

/** Grey bars standing in for text. */
export function Lines({ n = 2, widths = ["80%", "55%", "65%"] }: { n?: number; widths?: string[] }) {
  return (
    <div className="flex flex-col gap-1.5">
      {Array.from({ length: n }, (_, i) => (
        <span key={i} className="h-1.5 rounded-full bg-line-strong" style={{ width: widths[i % widths.length] }} />
      ))}
    </div>
  )
}

/** A tile's heading: an icon in its colour and a bar. */
export function TileHead({ icon: Icon, tone = "text-accent" }: { icon: ComponentType<{ className?: string }>; tone?: string }) {
  return (
    <div className="flex items-center gap-1.5">
      <Icon className={cn("size-3.5 shrink-0", tone)} />
      <span className="h-1.5 w-12 rounded-full bg-line-strong" />
    </div>
  )
}

/** A slider, part way. */
export function MiniSlider({ at = 0.6 }: { at?: number }) {
  return (
    <div className="relative h-1 rounded-full bg-line-strong">
      <span className="absolute inset-y-0 left-0 rounded-full bg-accent" style={{ width: `${at * 100}%` }} />
      <span className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-ink" style={{ left: `${at * 100}%` }} />
    </div>
  )
}

/** A switch, on or off, with a bar for its label. */
export function MiniToggle({ on = true }: { on?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="h-1.5 w-10 rounded-full bg-line-strong" />
      <span className={cn("flex h-3 w-5 items-center rounded-full p-0.5", on ? "justify-end bg-accent" : "bg-line-strong")}>
        <span className="size-2 rounded-full bg-ink" />
      </span>
    </div>
  )
}

/** A row of chips, one picked. */
export function MiniChips({ n = 3, picked = 0 }: { n?: number; picked?: number }) {
  return (
    <div className="flex gap-1">
      {Array.from({ length: n }, (_, i) => (
        <span key={i} className={cn("h-3 flex-1 rounded-sm border", i === picked ? "border-accent/60 bg-accent/20" : "border-line-strong")} />
      ))}
    </div>
  )
}

/** A picture: a soft gradient frame, in a hue. */
export function MiniThumb({ hue = 260, className }: { hue?: number; className?: string }) {
  return <div className={cn("min-h-0 flex-1 rounded-md", className)} style={{ background: `linear-gradient(135deg, oklch(0.55 0.12 ${hue}), oklch(0.3 0.08 ${hue + 40}))` }} />
}

/** A waveform. */
export function MiniWave() {
  const h = [30, 60, 45, 80, 55, 90, 40, 70, 50, 85, 35, 65, 45, 75]
  return (
    <div className="flex min-h-0 flex-1 items-center gap-[3px]">
      {h.map((v, i) => (
        <span key={i} className="w-[3px] flex-1 rounded-full bg-accent/70" style={{ height: `${v}%` }} />
      ))}
    </div>
  )
}

/** Stacked bars on a timeline: a composition's layers. */
export function MiniTimeline() {
  const rows: [number, number, string][] = [
    [0, 70, "bg-accent/70"],
    [20, 60, "bg-line-strong"],
    [10, 45, "bg-ink-4/60"],
  ]
  return (
    <div className="flex flex-1 flex-col justify-center gap-1.5">
      {rows.map(([l, w, c], i) => (
        <span key={i} className={cn("h-2 rounded-sm", c)} style={{ marginLeft: `${l}%`, width: `${w}%` }} />
      ))}
    </div>
  )
}
