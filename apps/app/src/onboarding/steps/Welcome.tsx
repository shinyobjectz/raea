import { useEffect, type ReactNode } from "react"
import RaeaLockup from "~icons/brand/raea-lockup"
import { cn } from "@/lib/cn"
import { COPY } from "../copy"
import { Leap } from "../Leap"
import { Troupe } from "../Troupe"

// The way in on the desktop (raea docs/onboarding.feature OB-E1): one stack centred in the window, on a stage
// (Troupe.tsx: raea's animals come round it on a carousel once the cat lands, under a light that follows the
// pointer). What raea is (its lockup lands: the cat finishes the leap the installer's window shows, Leap.tsx), its
// words rising in after, then one way in:
// Continue on raea.io (Shane, 11-08: onboarding always happens on the website, so there's one way and no device-code
// confusion). It opens raea.io/link with this computer's code; the person signs in and finishes onboarding there, and this
// computer is linked at the end. raea.app is used signed in, so there's no way past this without an account. Return
// continues.

export type Provider = "apple" | "google" | "github"

/** `notNow`: back to the app, where signing in is optional and the person asked for this from Settings */
export function Welcome({ fromWeb, notNow }: { signIn?: (p: Provider) => void; fromWeb: () => void; notNow?: () => void }) {
  const c = COPY.welcome
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Enter" && (e.target as HTMLElement | null)?.localName !== "button") (e.preventDefault(), fromWeb())
    }
    window.addEventListener("keydown", key)
    return () => window.removeEventListener("keydown", key)
  }, [fromWeb])
  const words = c.title.split(" ")
  return (
    <div className="relative flex h-dvh flex-col bg-ground text-ink" data-testid="onb-welcome">
      <Troupe />
      <header data-drag-region data-testid="onb-header" className="relative h-13 shrink-0" />
      {/* centred in the window, not hung from the top (Shane 11-14: "centered vertically"); the header's height is
          taken off the bottom too, so the stack sits in the window's middle, where the carousel goes round */}
      <main data-testid="onb-body" className="relative flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-6 pb-13">
        <div className="my-auto flex w-full max-w-[400px] flex-col items-center py-8 text-center">
          <Leap />
          <h1 className="mt-10 text-[34px] leading-[1.12] font-medium tracking-[-0.025em] text-balance text-ink" data-testid="onb-title" data-text={c.title}>
            {words.map((w, i) => (
              <span key={i}>
                <span className="onb-rise inline-block" style={{ animationDelay: `${880 + i * 70}ms` }}>
                  {w}
                </span>
                {i < words.length - 1 && " "}
              </span>
            ))}
          </h1>
          <p className="onb-rise mt-3.5 text-[15px] leading-relaxed text-pretty text-ink-2" style={{ animationDelay: "1300ms" }} data-testid="onb-text" data-text={c.body}>
            {c.body}
          </p>
          <div className="onb-rise mt-10 flex w-full flex-col gap-2.5" style={{ animationDelay: "1500ms" }}>
            <div className="onb-call">
              <Way testid="onb-continue-web" onClick={fromWeb} icon={<RaeaLockup className="h-3.5 w-10" />} label={c.continueWeb} tone="apple" />
            </div>
            {notNow && (
              <button type="button" onClick={notNow} className="mx-auto mt-1 rounded-md px-3 py-1.5 text-xs text-ink-3 hover:text-ink" data-testid="onb-not-now">
                Not now
              </button>
            )}
          </div>
        </div>
      </main>
    </div>
  )
}

/** One way to sign in: a full-width button with the provider's mark. */
function Way({ testid, onClick, icon, label, tone }: { testid: string; onClick: () => void; icon: ReactNode; label: string; tone?: "apple" }) {
  return (
    <button
      type="button"
      data-testid={testid}
      onClick={onClick}
      className={cn(
        "relative inline-flex h-11 w-full items-center justify-center gap-2.5 rounded-lg text-[15px] font-medium transition-[background-color,border-color,filter] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
        tone === "apple" ? "keycap" : "border border-line-strong bg-raised text-ink hover:border-ink-4 hover:bg-overlay",
      )}
    >
      {icon}
      {label}
    </button>
  )
}
