// The dashboard's own AI kit (src/kit): what its chat, homepage and stage are drawn with, written here on shadcn/ui's
// primitives (components/ui), Base UI and lucide's icons. This file is what the rest of the kit shares: the card every
// piece sits on, its head, the small buttons, and how times and counts are said.
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react"
import { Check, Copy, LoaderCircle } from "lucide-react"
import { cn } from "@/lib/utils"

/** the surface a result or a notice sits on: the dashboard's card colour, a hairline and a breath of shadow */
export function Surface({ className, ...p }: ComponentProps<"div">) {
  return <div className={cn("rounded-2xl bg-card p-3 text-[13.5px] text-foreground shadow-[0_0_0_1px_rgba(0,0,0,0.06),0_1px_2px_-1px_rgba(0,0,0,0.06)]", className)} {...p} />
}

export type Tone = "plain" | "blue" | "green" | "red" | "amber" | "violet" | "teal"
const TILE: Record<Tone, string> = {
  plain: "bg-muted text-muted-foreground",
  blue: "bg-blue-500/12 text-blue-600",
  green: "bg-emerald-500/12 text-emerald-600",
  red: "bg-red-500/12 text-red-600",
  amber: "bg-amber-500/14 text-amber-600",
  violet: "bg-violet-500/12 text-violet-600",
  teal: "bg-teal-500/12 text-teal-600",
}
/** the small square an icon sits in at the start of a card's head */
export function Tile({ tone = "plain", className, children }: { tone?: Tone; className?: string; children: ReactNode }) {
  return <span aria-hidden="true" className={cn("inline-flex size-6 flex-none items-center justify-center rounded-md [&>svg]:size-3.5", TILE[tone], className)}>{children}</span>
}

/** a card's first row: its icon, its name, and what sits at the far end */
export function Head({ icon, tone, title, aside, className }: { icon?: ReactNode; tone?: Tone; title: ReactNode; aside?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex min-w-0 items-center gap-2", className)}>
      {icon ? <Tile tone={tone}>{icon}</Tile> : null}
      <span className="min-w-0 flex-1 truncate font-medium">{title}</span>
      {aside ? <span className="flex flex-none items-center gap-1.5 text-[12.5px] text-muted-foreground">{aside}</span> : null}
    </div>
  )
}

/** the part of a card set back from it: a list, a figure, an error */
export function Inset({ className, ...p }: ComponentProps<"div">) {
  return <div className={cn("rounded-xl bg-muted px-3 py-2.5", className)} {...p} />
}

const PILL = "inline-flex h-7 cursor-pointer items-center justify-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-default disabled:opacity-50 [&>svg]:size-3.5"
/** a card's own button: `solid` for the one that moves things on, `soft` for the rest, `ghost` for an icon */
export function Pill({ kind = "soft", className, type = "button", ...p }: ComponentProps<"button"> & { kind?: "solid" | "soft" | "ghost" }) {
  return <button type={type} className={cn(PILL, kind === "solid" ? "bg-primary text-primary-foreground hover:opacity-90" : kind === "soft" ? "bg-muted text-foreground hover:bg-[color-mix(in_srgb,var(--ink)_10%,transparent)]" : "px-1.5 text-muted-foreground hover:bg-accent hover:text-foreground", className)} {...p} />
}

export function Spin({ className }: { className?: string }) {
  return <LoaderCircle aria-hidden="true" className={cn("size-3.5 animate-spin motion-reduce:animate-none", className)} />
}

/** copies text, and says it did for a moment */
export function useCopied(ms = 1400): [boolean, (text: string) => void] {
  const [done, setDone] = useState(false)
  const t = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(t.current), [])
  return [done, (text) => { void navigator.clipboard?.writeText(text); setDone(true); clearTimeout(t.current); t.current = setTimeout(() => setDone(false), ms) }]
}
export function CopyButton({ text, label = "Copy", icon = false, className }: { text: string | (() => string); label?: string; icon?: boolean; className?: string }) {
  const [done, copy] = useCopied()
  return (
    <Pill kind={icon ? "ghost" : "soft"} className={className} aria-label={icon ? label : undefined} title={icon ? label : undefined} onClick={() => copy(typeof text === "function" ? text() : text)}>
      {done ? <Check /> : <Copy />}{icon ? null : done ? "Copied" : label}
    </Pill>
  )
}

/** 912000 -> "912K", 1048576 -> "1M" */
export function short(n: number): string {
  const a = Math.abs(n)
  const f = (v: number, s: string) => `${v >= 100 || Number.isInteger(+v.toFixed(1)) ? Math.round(v) : v.toFixed(1)}${s}`
  return a >= 1e9 ? f(n / 1e9, "B") : a >= 1e6 ? f(n / 1e6, "M") : a >= 1e3 ? f(n / 1e3, "K") : String(Math.round(n))
}

/** how long ago, in a few letters: "now", "4m", "3h", "2d" */
export function ago(at: number, now = Date.now()): string {
  const s = Math.max(0, (now - at) / 1000)
  return s < 45 ? "now" : s < 3600 ? `${Math.round(s / 60)}m` : s < 86400 ? `${Math.round(s / 3600)}h` : `${Math.round(s / 86400)}d`
}
/** a span of time as it is read: "8s", "2m 05s", "1h 12m" */
export function span(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s` : `${Math.floor(s / 3600)}h ${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}m`
}
/** when something is due, as a person would say it: "Today at 8:00 AM", "Fri at 9:30 AM", "Dec 3 at 8:00 AM" */
export function whenAt(iso: string | number, now = Date.now()): string {
  const d = new Date(iso)
  if (Number.isNaN(+d)) return ""
  const day = (x: Date) => Math.floor((+x - x.getTimezoneOffset() * 60000) / 86400000)
  const off = day(d) - day(new Date(now))
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
  const on = off === 0 ? "Today" : off === 1 ? "Tomorrow" : off === -1 ? "Yesterday" : off > 1 && off < 7 ? d.toLocaleDateString([], { weekday: "short" }) : d.toLocaleDateString([], { month: "short", day: "numeric" })
  return `${on} at ${time}`
}

/** the first letters of a name, for a face with no picture */
export const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("") || "?"

/** draws again every `ms` while `on`, for a clock that is read from the time it started */
export function useTick(on: boolean, ms = 1000) {
  const [, set] = useState(0)
  useEffect(() => { if (!on) return; const t = setInterval(() => set((n) => n + 1), ms); return () => clearInterval(t) }, [on, ms])
}
