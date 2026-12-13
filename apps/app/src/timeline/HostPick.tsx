// A menu in a clip's row whose pick the host works on before it is made (raea docs/timeline.feature: Stabilise TL7k,
// Cutout TL7l): while it works the row says so, and what goes wrong is said beside it, the clip as it was.
import { useState } from "react"
import { cn } from "@/lib/cn"

export function HostPick({ value, none, options, onPick, working, label, title, testid, after }: {
  /** the clip's pick now, "" for none */
  value: string
  /** what none is called */
  none: string
  options: readonly { kind: string; title: string; says: string }[]
  onPick: (kind: string) => Promise<void>
  /** said while the host works */
  working: string
  label: string
  title: string
  testid: string
  /** said after it, once picked (how much it zoomed) */
  after?: React.ReactNode
}) {
  const [busy, setBusy] = useState(false)
  const [wrong, setWrong] = useState<string>()
  // made again after each try: raea's window keeps a picked option shown when the clip's pick didn't change
  const [tries, setTries] = useState(0)
  const pick = async (next: string) => {
    setBusy(true)
    setWrong(undefined)
    try {
      await onPick(next)
    } catch (e) {
      setWrong((e as Error).message)
    } finally {
      setBusy(false)
      setTries((n) => n + 1)
    }
  }
  return (
    <span className="flex items-center gap-1" data-testid={testid} data-state={busy ? "working" : undefined}>
      <select
        key={tries}
        value={value}
        disabled={busy}
        onChange={(e) => void pick(e.target.value)}
        aria-label={label}
        title={title}
        className={cn("h-5 rounded-sm bg-raised px-1 text-2xs text-ink outline-none focus:ring-1 focus:ring-accent disabled:opacity-40", value && "ring-1 ring-accent/60", busy && "animate-pulse")}
        data-testid={`${testid}-pick`}
      >
        <option value="">{none}</option>
        {options.map((o) => (
          <option key={o.kind} value={o.kind} title={o.says}>
            {o.title}
          </option>
        ))}
      </select>
      {busy && <span className="text-2xs text-ink-4">{working}</span>}
      {!busy && value && after}
      {wrong && (
        <span className="text-2xs text-fail" data-testid={`${testid}-error`}>
          {wrong}
        </span>
      )}
    </span>
  )
}
