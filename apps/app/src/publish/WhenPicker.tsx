import { useEffect } from "react"
import { motion } from "motion/react"
import Minus from "~icons/solar/minus-circle-linear"
import Plus from "~icons/solar/add-circle-linear"
import { cn } from "@/lib/cn"
import { DAY, startOfDay, ymd } from "./time"
import { clock as clockOf, weekdayShort } from "@/lib/dates"

// When a post goes out, picked without the browser's date-time field (raea's window doesn't draw one): the next
// fortnight as day chips, then the time, a few common times as chips and a quarter hour either way. The value is the
// same "YYYY-MM-DDTHH:mm" in local time that a datetime-local field gives, so callers read it with Date.parse.

const QUICK = [9 * 60, 12 * 60, 17 * 60, 20 * 60]
const pad = (n: number) => String(n).padStart(2, "0")
const clock = (min: number) => clockOf(new Date(2000, 0, 1, Math.floor(min / 60), min % 60))

/** the next quarter hour at least 15 minutes from now, as "YYYY-MM-DDTHH:mm" */
export function soon(now = Date.now()) {
  const d = new Date(Math.ceil((now + 15 * 60_000) / (15 * 60_000)) * 15 * 60_000)
  return `${ymd(d.getTime())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function WhenPicker({ value, onChange, testid }: { value: string; onChange: (v: string) => void; testid: string }) {
  const v = value || soon()
  // an empty value is filled with the shown default, so what's on screen is what's sent
  useEffect(() => void (!value && onChange(v)), [value, v, onChange])
  const [day, time] = v.split("T")
  const [h, m] = time.split(":").map(Number)
  const minutes = h * 60 + m
  const set = (d: string, min: number) => onChange(`${d}T${pad(Math.floor(min / 60))}:${pad(min % 60)}`)
  const today = startOfDay(Date.now())
  const days = Array.from({ length: 14 }, (_, i) => today + i * DAY + DAY / 2)
  const past = Date.parse(v) <= Date.now()
  return (
    <div className="space-y-3" data-testid={testid} data-value={v}>
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {days.map((ms, i) => {
          const d = ymd(ms)
          const on = d === day
          const date = new Date(ms)
          return (
            <button
              key={d}
              type="button"
              onClick={() => set(d, minutes)}
              aria-pressed={on}
              data-testid={`${testid}-day-${d}`}
              className={cn(
                "relative flex w-12 shrink-0 flex-col items-center rounded-lg border py-1.5 transition-colors duration-150 outline-none focus-visible:ring-1 focus-visible:ring-accent",
                on ? "border-accent text-ink" : "border-line bg-ground text-ink-3 hover:border-line-strong hover:text-ink",
              )}
            >
              {on && <motion.span layoutId={`${testid}-day`} className="absolute inset-0 rounded-[7px] bg-accent-soft" transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }} />}
              <span className="relative text-2xs">{i === 0 ? "Today" : weekdayShort(date)}</span>
              <span className="relative font-mono text-sm leading-5 tabular">{date.getDate()}</span>
            </button>
          )
        })}
      </div>
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => set(day, (minutes + 1440 - 15) % 1440)} className="text-ink-3 hover:text-ink" aria-label="15 minutes earlier" data-testid={`${testid}-earlier`}>
          <Minus className="size-5" />
        </button>
        <motion.span key={time} initial={{ opacity: 0.4, y: -3 }} animate={{ opacity: 1, y: 0 }} className={cn("w-[88px] text-center font-mono text-base tabular", past ? "text-fail" : "text-ink")} data-testid={`${testid}-time`}>
          {clock(minutes)}
        </motion.span>
        <button type="button" onClick={() => set(day, (minutes + 15) % 1440)} className="text-ink-3 hover:text-ink" aria-label="15 minutes later" data-testid={`${testid}-later`}>
          <Plus className="size-5" />
        </button>
        <span className="flex-1" />
        {QUICK.map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => set(day, q)}
            aria-pressed={q === minutes}
            data-testid={`${testid}-at-${pad(Math.floor(q / 60))}${pad(q % 60)}`}
            className={cn("shrink-0 rounded-full px-2 py-0.5 text-2xs whitespace-nowrap transition-colors duration-150", q === minutes ? "bg-accent text-accent-ink" : "bg-hover text-ink-3 hover:text-ink")}
          >
            {clock(q).replace(":00", "")}
          </button>
        ))}
      </div>
    </div>
  )
}
