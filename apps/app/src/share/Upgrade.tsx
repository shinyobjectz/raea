import { useEffect, useState, type ReactNode } from "react"
import { upgraded } from "@/billing/ThankYou"
import { openLink } from "@/lib/native"
import { host } from "@/onboarding/host"
import { Button } from "@/ui/primitives"

// A plan's limit, met where the person met it: what the plan adds and one button to pay for it (Stripe in the browser),
// then this asks the account again until the plan includes the feature, the same way publish/ProGate.tsx does.
// Review links are Pro's and Team's; inviting collaborators is Team's (raea-api billing/plans.ts share, collaborators).

type Feature = "share" | "collaborators"
type Status = { state: "ok"; account: { plan: string }; included: Partial<Record<Feature, boolean>> } | { state: string }

const status = () => host<Status>("/host/billing", { op: "status" }).catch((): Status => ({ state: "unavailable" }))

export function Upgrade({ plan, feature, title, children, onUpgraded, testid }: { plan: "pro" | "team"; feature: Feature; title: string; children: ReactNode; onUpgraded: () => void; testid?: string }) {
  const [paying, setPaying] = useState(false)
  const [error, setError] = useState<string>()
  useEffect(() => {
    if (!paying) return
    const t = setInterval(
      () =>
        void status().then((s) => {
          if (s.state !== "ok" || !("included" in s) || !s.included[feature]) return
          upgraded(s.account.plan)
          onUpgraded()
        }),
      3000,
    )
    return () => clearInterval(t)
  }, [paying, feature, onUpgraded])

  const go = async () => {
    setError(undefined)
    try {
      const r = await host<{ url?: string }>("/host/billing", { op: "checkout", plan })
      if (!r.url) throw new Error("Stripe didn't give a page to pay on. Try again, or upgrade in Settings → Plan.")
      setPaying(true)
      await openLink(r.url)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <div className="flex flex-col gap-3" data-testid={testid}>
      <div>
        <h3 className="text-xs font-medium text-ink">{title}</h3>
        <p className="mt-1 text-2xs leading-4 text-ink-3">{children}</p>
      </div>
      {error && (
        <p className="text-2xs leading-4 text-fail" role="alert">
          {error}
        </p>
      )}
      {paying ? (
        <p className="text-2xs leading-4 text-ink-3" data-testid={testid && `${testid}-paying`}>
          Finish paying in your browser. This opens by itself when it's done.
        </p>
      ) : (
        <Button variant="primary" className="justify-center self-start" onClick={() => void go()} data-testid={testid && `${testid}-go`}>
          Upgrade to {plan === "pro" ? "Pro" : "Team"}
        </Button>
      )}
    </div>
  )
}
