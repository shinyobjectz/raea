import { useEffect, useState } from "react"
import Disk from "~icons/solar/ssd-round-linear"
import Devices from "~icons/solar/devices-linear"
import Close from "~icons/solar/close-circle-linear"
import { useStore } from "@/store"
import { Button } from "@/ui/primitives"
import { COPY } from "./copy"
import { host } from "./host"
import { moment, type Facts, type Moment, type Shown } from "./moments"

// Pro, where it's earned, after onboarding (raea docs/onboarding.feature OB8; the rules are moments.ts): one quiet card
// at the top right, never a modal and never during a render. The plan and this computer's free disk come from Settings ->
// Plan's own status (host/billing.ts), asked once a launch and then every 10 minutes. A second Mac refused on Free is the
// device-link screen's to record (raea-mac-refused); until it does, only the disk moment is earned.

const c = COPY.moments
const KEY = "raea-moments"
const EVERY = 10 * 60 * 1000

type Disk = { free: number; total: number }
type Status = { state: "ok"; account: { plan: Facts["plan"] }; disk?: Disk } | { state: string }

/** bytes as people read them: 7.4 GB, 995 GB */
export const gb = (n: number) => {
  const g = n / 1024 ** 3
  return `${g >= 100 ? Math.round(g) : g.toFixed(1)} GB`
}

function read(): Shown {
  try {
    return { seen: {}, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") }
  } catch {
    return { seen: {} }
  }
}
const refused = () => {
  try {
    return localStorage.getItem("raea-mac-refused") === "1"
  } catch {
    return false
  }
}

export function ProMoment() {
  const { items } = useStore()
  const [status, setStatus] = useState<Status>()
  const [shown, setShown] = useState(read)
  const [open, setOpen] = useState<Moment | null>(null)
  const [disk, setDisk] = useState<Disk>()
  const rendering = items.some((i) => i.status === "making")

  useEffect(() => {
    const ask = () => void host<Status>("/host/billing", { op: "status" }).then(setStatus, () => setStatus({ state: "unavailable" }))
    ask()
    const t = setInterval(ask, EVERY)
    return () => clearInterval(t)
  }, [])

  // decided when the status arrives or a render ends; a card already up stays until it's answered
  useEffect(() => {
    if (open || !status || status.state !== "ok" || !("account" in status)) return
    const d = "disk" in status ? status.disk : undefined
    const facts: Facts = { plan: status.account.plan, diskFree: d?.free, macRefused: refused(), rendering, onboarded: true }
    const now = Date.now()
    const m = moment(facts, shown, now)
    if (!m) return
    const next = { seen: { ...shown.seen, [m]: now } }
    try {
      localStorage.setItem(KEY, JSON.stringify(next))
    } catch {
      // storage blocked: the card can come back next launch, still at most once a launch
    }
    setShown(next)
    setDisk(d)
    setOpen(m)
  }, [status, rendering])

  if (!open) return null
  const say = c[open]
  const body = open === "disk" ? c.disk.body(disk ? gb(disk.free) : "Little space") : c["second-mac"].body
  const used = disk ? Math.min(1, Math.max(0, 1 - disk.free / (disk.total || 1))) : undefined
  const Icon = open === "disk" ? Disk : Devices
  return (
    <aside
      role="status"
      data-testid={`onb-moment-${open}`}
      data-text={`${say.title}. ${body}`}
      className="fixed right-4 top-4 z-40 w-[340px] overflow-hidden rounded-xl border border-line-strong bg-raised shadow-[var(--shadow-pop,0_24px_64px_-24px_rgb(0_0_0/0.8))]"
    >
      <div className="flex items-start gap-3 p-4">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-line bg-side text-ink-2">
          <Icon className="size-[18px]" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-ink">{say.title}</p>
          <p className="mt-1 text-xs leading-5 text-ink-3">{body}</p>
        </div>
        <button type="button" aria-label={c.later} onClick={() => setOpen(null)} className="-mr-1 -mt-1 grid size-6 shrink-0 place-items-center rounded-md text-ink-4 hover:bg-hover hover:text-ink">
          <Close className="size-3.5" />
        </button>
      </div>
      {open === "disk" && disk && used !== undefined && (
        <div className="px-4 pb-1" data-testid="onb-moment-meter">
          <div className="h-1.5 overflow-hidden rounded-full bg-line" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(used * 100)} aria-label={c.disk.meter(gb(disk.total - disk.free), gb(disk.total))}>
            <div className="h-full rounded-full bg-fail" style={{ width: `${used * 100}%` }} />
          </div>
          <p className="mt-1.5 text-2xs text-ink-4 tabular-nums">{c.disk.meter(gb(disk.total - disk.free), gb(disk.total))}</p>
        </div>
      )}
      <div className="flex justify-end gap-2 px-4 pb-4 pt-3">
        <Button data-testid="onb-moment-later" onClick={() => setOpen(null)}>{c.later}</Button>
        <Button variant="primary" data-testid="onb-moment-see" onClick={() => ((location.hash = "#/settings/plan"), setOpen(null))}>{c.see}</Button>
      </div>
    </aside>
  )
}
