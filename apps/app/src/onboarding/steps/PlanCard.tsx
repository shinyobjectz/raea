import { useEffect, useState, type ComponentType, type SVGProps } from "react"
import CloudIcon from "~icons/solar/cloud-linear"
import SendIcon from "~icons/solar/plain-linear"
import DevicesIcon from "~icons/solar/devices-linear"
import LaptopIcon from "~icons/solar/laptop-minimalistic-linear"
import AIIcon from "~icons/solar/magic-stick-3-linear"
import { cn } from "@/lib/cn"
import { openLink } from "@/lib/native"
import { Button } from "@/ui/primitives"
import { COPY } from "../copy"
import { BIG, Frame } from "../Frame"
import { host } from "../host"
import { upgraded } from "@/billing/ThankYou"
import { INCLUDED, reasons } from "../offer"
import type { Answers } from "../state"

// The plan, once, after Connect (raea docs/onboarding.feature OB5): Free and Pro side by side, "Start free" first,
// and only the reasons this person's answers make true. Upgrade opens Stripe Checkout as Settings -> Plan does
// (host/billing.ts), and this page asks again until the plan has changed. Signed out or billing not open: no card,
// the step passes by itself. Already paid: one line of what's included. Never a paywall: Start free always goes on.
// Each card carries its price, its storage drawn to scale against Pro's, what else it includes, and its own button;
// under both, the reasons this person's answers make true.

const c = COPY.plan
type Status = { state: "ok"; account: { plan: "free" | "pro" | "team" } } | { state: "signed-out" } | { state: "unavailable" }
/** the storage scale's squares: 5 GB each, so Pro's 250 GB fills them all */
const CELLS = 50
type Plan = { id: "free" | "pro"; name: string; price: string; per: string; note?: string; gb: number; lines: { icon: ComponentType<SVGProps<SVGSVGElement>>; text: string; off?: boolean }[] }
const status = () => host<Status>("/host/billing", { op: "status" }).catch((): Status => ({ state: "unavailable" }))

export function PlanCard(props: { answers: Answers; footage: boolean; next: () => void; back: () => void }) {
  const [s, setS] = useState<Status | null>(null)
  const [paying, setPaying] = useState(false)
  const [url, setUrl] = useState<string>()
  const [error, setError] = useState<string>()

  useEffect(() => void status().then(setS), [])
  // no card for someone signed out or before billing opens: straight on
  useEffect(() => void (s && s.state !== "ok" && props.next()), [s])
  // Checkout finishes in the browser: ask again until the plan changes
  useEffect(() => {
    if (!paying) return
    const t = setInterval(() => void status().then((v) => v.state === "ok" && v.account.plan !== "free" && (setS(v), setPaying(false), upgraded(v.account.plan))), 3000)
    return () => clearInterval(t)
  }, [paying])

  if (!s || s.state !== "ok") return <div className="h-dvh bg-ground" data-testid="onb-waiting" />

  if (s.account.plan !== "free")
    return <Frame step="plan" title={c.onPro} body={c.onProBody} back={props.back} action={{ label: c.next, run: props.next, testid: "onb-plan-next" }} />

  const upgrade = async () => {
    setError(undefined)
    try {
      const r = await host<{ url?: string }>("/host/billing", { op: "checkout", plan: "pro" })
      if (!r.url) throw new Error("Stripe didn't give a page to pay on. Try again, or upgrade later in Settings → Plan.")
      setPaying(true)
      setUrl(r.url)
      await openLink(r.url)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const why = reasons(props.answers, { footage: props.footage })
  const plans: Plan[] = [
    {
      id: "free",
      name: c.free,
      price: c.priceFree,
      per: c.forGood,
      gb: INCLUDED.free.storage_gb,
      lines: [
        { icon: LaptopIcon, text: c.thisComputer },
        { icon: AIIcon, text: c.own },
        { icon: SendIcon, text: c.noPublish, off: true },
      ],
    },
    {
      id: "pro",
      name: c.pro,
      price: c.pricePro,
      per: c.perMonth,
      note: c.renews,
      gb: INCLUDED.pro.storage_gb,
      lines: [
        { icon: CloudIcon, text: c.sync },
        { icon: SendIcon, text: c.publishLine },
        // Pro has two computers in the account (Shane, 11-11), but what it adds that people choose it for is storage,
        // publishing and the mobile app, so the card keeps to those
        { icon: DevicesIcon, text: c.mobile },
      ],
    },
  ]
  return (
    <Frame step="plan" title={c.title} body={c.body} back={props.back} wide>
      <div className="grid grid-cols-2 gap-3" data-testid="onb-plan-card">
        {plans.map((p) => {
          const pro = p.id === "pro"
          const text = [p.name, `${p.price} ${p.per}`, c.storage(String(p.gb)), ...p.lines.map((l) => l.text)].join(". ")
          return (
            <section
              key={p.id}
              className={cn(
                "relative flex flex-col overflow-hidden rounded-2xl border p-5",
                pro ? "border-line-strong bg-raised shadow-[inset_0_1px_0_var(--line-strong)]" : "border-line bg-ground",
              )}
              data-testid={`onb-plan-${p.id}`}
              data-text={text}
            >
              <h2 className="text-xs font-medium tracking-[0.08em] text-ink-3 uppercase">{p.name}</h2>
              <p className="mt-3 flex items-baseline gap-1.5">
                <span className="text-[44px] leading-none font-medium tracking-[-0.03em] text-ink tabular-nums">{p.price}</span>
                <span className="text-sm text-ink-3">{p.per}</span>
              </p>
              <p className="mt-1.5 h-4 text-xs text-ink-3">{p.note}</p>

              {/* the number that differs most, drawn to scale: a square for every 5 GB, none for Free, all fifty for Pro */}
              <div className="mt-5 flex flex-col gap-2.5">
                <div className="flex items-baseline justify-between">
                  <span className="text-[15px] font-medium text-ink tabular-nums">{p.gb ? `${p.gb} GB` : c.noStorage}</span>
                  <span className="text-xs text-ink-3">{c.storageLabel}</span>
                </div>
                <div className="grid grid-cols-25 gap-[3px]" aria-hidden data-testid={`onb-plan-${p.id}-scale`}>
                  {Array.from({ length: CELLS }, (_, k) => (
                    <span key={k} className={cn("aspect-square rounded-[1.5px]", k < (p.gb / INCLUDED.pro.storage_gb) * CELLS ? "bg-ink" : "bg-line")} />
                  ))}
                </div>
              </div>

              <ul className="mt-5 flex flex-col gap-2.5 border-t border-line pt-4">
                {p.lines.map((l) => (
                  <li key={l.text} className={cn("flex items-center gap-2.5 text-sm", l.off ? "text-ink-4" : "text-ink-2")}>
                    <l.icon className="size-4 shrink-0" aria-hidden />
                    {l.text}
                  </li>
                ))}
              </ul>

              <div className="mt-auto pt-6">
                {pro ? (
                  <Button className={cn(BIG, "w-full justify-center")} data-testid="onb-plan-upgrade" disabled={paying} onClick={() => void upgrade()}>{paying ? c.paying : c.upgrade}</Button>
                ) : (
                  <Button variant="primary" className={cn(BIG, "w-full justify-center")} data-testid="onb-plan-free-start" onClick={props.next}>{c.startFree}</Button>
                )}
              </div>
            </section>
          )
        })}
      </div>
      {why.length > 0 && (
        <div className="flex flex-col gap-2.5 rounded-2xl border border-line px-5 py-4" data-testid="onb-plan-reasons">
          <p className="text-xs font-medium tracking-[0.08em] text-ink-3 uppercase">{c.forYou}</p>
          <ul className="flex flex-col gap-2">
            {why.map((r) => (
              <li key={r} className="text-sm leading-relaxed text-pretty text-ink-2" data-testid={`onb-plan-why-${r}`} data-text={c[r]}>{c[r]}</li>
            ))}
          </ul>
        </div>
      )}
      {paying && (
        <p className="text-xs text-ink-3" data-testid="onb-plan-waiting">
          {c.waiting}{" "}
          {url && <button type="button" className="text-accent underline" data-testid="onb-plan-go" data-text={url} onClick={() => void openLink(url)}>{c.openAgain}</button>}
        </p>
      )}
      {error && <p className="text-sm text-fail" data-testid="onb-error" data-text={error}>{error}</p>}
    </Frame>
  )
}
