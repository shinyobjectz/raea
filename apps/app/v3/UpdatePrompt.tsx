import { useEffect, useState } from "react"
import { WEB } from "@/host"
import { openLink } from "@/lib/native"
import { host } from "@/settings/ui"
import CloseIcon from "~icons/solar/close-linear"
import { mediaUrl } from "@/model/data"
import { Button, IconButton } from "@/ui/primitives"
import type { UpdateStatus } from "../host/wire.ts"

// The update prompt (docs/app.feature AP6, AP6u): one card at the bottom right of the window once a newer raea is
// waiting, saying what to do in one step, over the release's silent feature loop when it has one (RL7). On the Mac the host has downloaded and checked it (host/update.ts), so
// it's "Restart now"; without that restart it swaps in at the next quit anyway. On Windows and Linux it's "Download":
// the browser fetches the new build, which installs over this one. Its close button ("Later") hides it for that version for a day. When the Mac couldn't swap the
// new version in (it ran from a read-only copy), it says so and offers the download.
// Settings -> General keeps the same state and buttons. v2's (shell/UpdatePrompt.tsx), over v3's dashboard. Not on the web: the host there is another machine's.

const POLL = 5 * 60_000
const LATER = "raea.update.later"
const DAY = 24 * 3600_000
export const WHATS_NEW = "https://raea.io/docs/whats-new/"

export function laterFor(version: string, now = Date.now()): boolean {
  try {
    const l = JSON.parse(localStorage.getItem(LATER) ?? "null") as { version?: string; until?: number } | null
    return l?.version === version && (l.until ?? 0) > now
  } catch {
    return false
  }
}

function later(version: string) {
  try {
    localStorage.setItem(LATER, JSON.stringify({ version, until: Date.now() + DAY }))
  } catch {}
}

export const PROMPT = {
  ready: (v: string) => ({ title: `raea ${v} is ready`, body: "Restart to switch to it. Anything running stops; otherwise it switches the next time you quit.", go: "Restart now" }),
  available: (v: string) => ({ title: `raea ${v} is out`, body: "Download it and install it over this one. Your projects and settings stay as they are.", go: "Download" }),
  // the swap after the window closed couldn't put it in (raea-after.sh's note, host/update.ts): by hand from raea.io
  failed: (v: string) => ({ title: `raea ${v} couldn't install itself`, body: "Download it, drag raea into Applications and open it from there. Your projects and settings stay as they are.", go: "Download" }),
}

/** the prompt's state, or null when there's nothing to offer: a failure shows only when it comes with a download */
export function promptFor(s: UpdateStatus | null): keyof typeof PROMPT | null {
  if (!s?.next) return null
  if (s.state === "ready" || s.state === "available") return s.state
  return s.state === "failed" && s.download ? "failed" : null
}

/** the host's update status, asked now and every five minutes (never on the web) */
function useUpdateStatus(): [UpdateStatus | null, (s: UpdateStatus) => void] {
  const [s, setS] = useState<UpdateStatus | null>(null)
  useEffect(() => {
    if (WEB) return
    const ask = () => void host<UpdateStatus>("/host/update", { op: "status" }).then(setS, () => {})
    ask()
    const t = setInterval(ask, POLL)
    return () => clearInterval(t)
  }, [])
  return [s, setS]
}

export function UpdatePrompt() {
  const [s, setS] = useUpdateStatus()
  const [hidden, setHidden] = useState<string | null>(null)
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  // a loop that won't play leaves the card as words alone
  const [broken, setBroken] = useState(false)

  const kind = promptFor(s)
  if (!s?.next || !kind) return null
  if (hidden === s.next || laterFor(s.next)) return null
  const copy = PROMPT[kind](s.next)
  const go = () => {
    setBusy(true)
    setError(undefined)
    void host<UpdateStatus>("/host/update", { op: kind === "ready" ? "restart" : "download" })
      .then((v) => (setS(v), kind !== "ready" && setHidden(s.next!)), (e: Error) => setError(e.message))
      .finally(() => setBusy(false))
  }
  return (
    <div
      role="status"
      aria-live="polite"
      className="update-card fixed right-4 bottom-4 z-[60] w-[340px] overflow-hidden rounded-xl border border-line-strong bg-overlay shadow-[var(--shadow-pop,0_12px_32px_-8px_rgb(0_0_0/0.5))]"
      data-testid="update-prompt"
      data-state={kind}
      data-next={s.next}
    >
      {/* the release's feature loop (docs/release.feature RL7): silent, looping, the card's first impression */}
      {s.video && !broken && (
        <video key={s.video} src={mediaUrl(s.video)} autoPlay muted loop playsInline aria-hidden onError={() => setBroken(true)} className="block aspect-video w-full bg-stage object-cover" data-testid="update-prompt-video" />
      )}
      <div className="relative p-3.5">
        <p className="pr-7 text-sm font-medium text-balance text-ink" data-testid="update-prompt-title" data-text={copy.title}>
          {copy.title}
        </p>
        <p className="mt-1 text-xs leading-relaxed text-ink-2" data-text={copy.body}>
          {copy.body}
        </p>
        {error && (
          <p className="mt-1.5 text-xs text-fail" data-testid="update-prompt-error" data-text={error}>
            {error}
          </p>
        )}
        <div className="absolute top-2.5 right-2.5">
          <IconButton label="Later" onClick={() => (later(s.next!), setHidden(s.next!))} data-testid="update-prompt-later">
            <CloseIcon />
          </IconButton>
        </div>
        <div className="mt-3.5 flex items-center gap-2">
          <button type="button" className="rounded-sm text-xs text-ink-3 underline-offset-4 outline-none hover:text-ink hover:underline focus-visible:ring-2 focus-visible:ring-accent" onClick={() => void openLink(WHATS_NEW)} data-testid="update-prompt-new">
            What's new
          </button>
          <Button variant="primary" className="ml-auto" disabled={busy} onClick={go} data-testid="update-prompt-go">
            {busy && kind === "ready" ? "Restarting…" : copy.go}
          </Button>
        </div>
      </div>
      <style>{`
        @keyframes update-card-in { from { opacity: .4; transform: translateY(10px) scale(.985) } to { opacity: 1; transform: none } }
        .update-card { animation: update-card-in .45s cubic-bezier(.16, 1, .3, 1) both }
        @media (prefers-reduced-motion: reduce) { .update-card { animation: none } }
      `}</style>
    </div>
  )
}
