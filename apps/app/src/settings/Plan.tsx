import { upgraded } from "@/billing/ThankYou"
import { useEffect, useState } from "react"
import CardIcon from "~icons/solar/card-linear"
import CloudIcon from "~icons/solar/cloud-linear"
import ChecksIcon from "~icons/solar/magic-stick-linear"
import LaptopIcon from "~icons/solar/laptop-minimalistic-linear"
import LimitIcon from "~icons/solar/wallet-linear"
import { Button } from "@/ui/primitives"
import { dollars, planName, useBilling, type Billing, type BillingAnswer } from "./billing"
import { CountOf, useComputers } from "./Computers"
import { size } from "./size"
import { Group, host, InlineEdit, Meter, Notice, NotOpened, PlanChip, plansUrl, Row, Skeleton, toneOf, useOpenPage } from "./ui"

// The plan (docs/pricing.md; docs/app.feature AP7). The first view has one row: the plan's chip and, in a line, what it
// includes, or what needs looking at in colour (storage nearly or quite full, a failed payment). Its page has the
// rest: billing on Stripe, this month's use (cloud storage, checks and lookups, computers), and the spending limit
// past what's included. raea sells no cloud compute (11-08). Upgrading and billing finish in the browser.

/** what the plan includes, in a line; or what needs looking at, in colour */
function standing(b: Billing): { hint: string; tone?: "warn" | "fail" } {
  if (/past_due|unpaid/.test(b.account.status)) return { hint: "Payment failed: update your card", tone: "fail" }
  if (b.included.storage_gb > 0 && b.bars.storage >= 1) return { hint: "Cloud storage full", tone: "fail" }
  if (b.included.storage_gb > 0 && b.bars.storage >= 0.8) return { hint: `Cloud storage ${Math.round(b.bars.storage * 100)}% full`, tone: "warn" }
  const parts = [b.included.storage_gb > 0 ? `${b.included.storage_gb >= 1024 ? `${b.included.storage_gb / 1024} TB` : `${b.included.storage_gb} GB`} cloud storage` : "Your own AI, on your computer", `${b.included.devices} computer${b.included.devices === 1 ? "" : "s"}`]
  return { hint: parts.join(" · ") }
}

/** Account and plan's Plan row: the chip of the plan you have, what it includes, and its page a press away */
export function PlanRow() {
  const { b } = useBilling()
  if (!b || b.state === "signed-out") return null
  if (b.state === "unavailable") return <Row icon={<CardIcon />} label="Plan" hint="Free while plans are set up" testid="settings-plan" text="unavailable" />
  const s = standing(b)
  const name = planName(b)
  return (
    <Row
      icon={<CardIcon />}
      label="Plan"
      hint={s.hint}
      tone={s.tone}
      value={<span className={b.account.plan === "free" && b.account.kind !== "org" ? "set-chip" : "set-chip have"}>{name}</span>}
      go="#/settings/plan"
      q="plan billing spending limit cloud storage checks lookups upgrade pro studio"
      testid="settings-plan"
      text={name}
    />
  )
}

/** Settings › Plan */
export function PlanDetail() {
  const { b: s, error, load, setB } = useBilling()
  const [go, setGo] = useState<{ url: string; what: string }>()
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<string>()
  const page = useOpenPage()
  // the same count as Computers' own page: every computer signed in, one per machine (Computers.tsx)
  const { c: computers } = useComputers()
  // Checkout and the portal finish in the browser: while a link to them is out, ask again until the plan changes
  useEffect(() => {
    if (!go || s?.state !== "ok") return
    const was = s.account.plan
    const t = setInterval(
      () =>
        void host<BillingAnswer>("/host/billing", { op: "status" }).then((v) => {
          setB(v)
          if (v.state === "ok" && v.account.plan !== was) (setGo(undefined), was === "free" && upgraded(v.account.plan))
        }, () => undefined),
      3000,
    )
    return () => clearInterval(t)
  }, [go])
  const run = (b: Record<string, unknown>, what: string) => {
    setBusy(true)
    return host<{ url?: string }>("/host/billing", b)
      .then(async (r) => {
        setSaid(undefined)
        if (!r.url) return void (await load())
        setGo({ url: r.url, what })
        await page.open(r.url)
      }, (e: Error) => setSaid(e.message))
      .finally(() => setBusy(false))
  }

  if (!s && !error) return <Skeleton rows={3} testid="plan-loading" />
  if (!s) return <Notice tone="fail" title="Couldn't load your plan" action={<Button onClick={() => void load()}>Try again</Button>} testid="plan-error">{error}</Notice>
  if (s.state === "signed-out")
    return (
      <Group>
        <Row label="Not signed in" hint="Your plan belongs to your raea account" testid="plan-signed-out">
          <Button variant="primary" onClick={() => window.dispatchEvent(new Event("raea:sign-in"))}>Sign in</Button>
        </Row>
      </Group>
    )
  if (s.state === "unavailable")
    return (
      <Group testid="plan-unavailable">
        <Row icon={<CardIcon />} label="Free while plans are set up" hint="Nothing is metered or billed until they are" text="unavailable" />
      </Group>
    )

  const paid = s.account.plan !== "free" || s.account.kind === "org"
  const name = planName(s)
  const org = s.account.kind === "org"
  const pool = s.pool && s.pool.included_cents > 0 ? s.pool.used_cents / s.pool.included_cents : null
  return (
    <div data-testid="plan" data-text={`${name} ${dollars(s.usage.spend_cents)} of ${dollars(s.account.limit_cents)}`}>
      <Group>
        <Row
          icon={<CardIcon />}
          label={
            <>
              Plan <span className={paid ? "set-chip have" : "set-chip"} data-testid="plan-name" data-text={name}>{name}</span>
            </>
          }
          hint={org ? `${s.account.members} member${s.account.members === 1 ? "" : "s"}, no price per member` : paid ? "Billed monthly on Stripe" : "Your own AI, and your work on your computer"}
          q="billing stripe"
        >
          {paid
            ? s.account.admin &&
              !org && (
                <Button onClick={() => void run({ op: "portal" }, "Manage billing on Stripe")} disabled={busy} data-testid="plan-portal">
                  Manage billing
                </Button>
              )
            : (
                <Button variant="primary" onClick={() => void page.open(plansUrl())} data-testid="plan-upgrade">
                  See plans
                </Button>
              )}
        </Row>
        {go && (
          <Row label={go.what} hint="Finish in your browser; this page follows when Stripe's done" testid="plan-go" text={go.url}>
            <Button onClick={() => void page.open(go.url)}>Open again</Button>
          </Row>
        )}
      </Group>
      <NotOpened unopened={page.unopened} testid="plan-unopened" className="px-1 pt-2" />

      <Group label="Used this month">
        {s.included.storage_gb > 0 ? (
          <Row icon={<CloudIcon />} label="Cloud storage" hint={<Meter value={s.bars.storage} label="Cloud storage" />} tone={toneOf(s.bars.storage)} value={`${size(s.usage.storage_bytes)} of ${s.included.storage_gb >= 1024 ? `${s.included.storage_gb / 1024} TB` : `${s.included.storage_gb} GB`}`} testid="plan-bar-storage" q="storage" />
        ) : (
          <Row icon={<CloudIcon />} label="Cloud storage" hint="Pro adds 250 GB of cloud storage, review links and publishing" testid="plan-bar-storage" q="storage">
            <PlanChip plan="Pro" kind="storage" />
          </Row>
        )}
        {pool !== null && <Row icon={<ChecksIcon />} label="Checks and lookups" hint={<Meter value={pool} label="Checks and lookups" />} value={`${Math.round(pool * 100)}% of this month's`} testid="plan-bar-pool" />}
        <Row
          icon={<LaptopIcon />}
          label="Computers"
          value={<CountOf {...(computers?.state === "ok" ? computers : { count: s.usage.devices, cap: s.included.devices })} />}
          go="#/settings/computers"
          testid="plan-bar-devices"
        />
      </Group>

      {paid && !org && (
        <Group>
          <Row
            icon={<LimitIcon />}
            label="Spending limit"
            hint="The most raea bills past your plan in a month"
            value={editing ? undefined : dollars(s.account.limit_cents)}
            testid="plan-spend"
            text={`${dollars(s.usage.spend_cents)} of ${dollars(s.account.limit_cents)}`}
            q="spend budget cap"
          >
            {s.account.admin &&
              (editing ? (
                <InlineEdit
                  value={(s.account.limit_cents / 100).toFixed(0)}
                  prefix="$"
                  inputMode="numeric"
                  label="Spending limit in dollars"
                  onSave={(v) => {
                    const n = Number(v.replace(/[^\d.]/g, "") || 0)
                    return run({ op: "limit", cents: Math.round(n * 100) }, "").then(() => setEditing(false))
                  }}
                  onCancel={() => setEditing(false)}
                  testid="plan-limit"
                />
              ) : (
                <Button onClick={() => setEditing(true)} data-testid="plan-limit-change">
                  Change
                </Button>
              ))}
          </Row>
        </Group>
      )}
      {said && <p className="set-note tone-fail" role="alert" data-testid="plan-error">{said}</p>}
    </div>
  )
}

/** the v2 page's Plan section */
export const Plan = (_: { toAccount?: () => void }) => <PlanDetail />
