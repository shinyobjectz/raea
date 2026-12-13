import { useCallback, useEffect, useState } from "react"
import { host } from "./ui"

// The plan as raea-api says it (/host/billing status: host/billing.ts asks /v1/billing with this computer's token), for
// the rows that show it: Account and plan's Plan and Computers, and the Plan page. One reading per mount.

export type PlanId = "free" | "pro" | "team"
export interface Billing {
  state: "ok"
  account: { plan: PlanId; status: string; limit_cents: number; admin: boolean; kind: "user" | "org"; members: number }
  included: { storage_gb: number; devices: number; share?: boolean; collaborators?: boolean }
  usage: { storage_bytes: number; devices: number; spend_cents: number; billed_cents: number }
  pool?: { used_cents: number; included_cents: number }
  bars: { storage: number; devices: number; pool?: number; spend: number }
}
export type BillingAnswer = Billing | { state: "signed-out" } | { state: "unavailable" }

/** the plan's name as raea.io says it: Studio is "team" in the API, and an organisation's plan is Enterprise */
export const planName = (b: Billing) => (b.account.kind === "org" ? "Enterprise" : { free: "Free", pro: "Pro", team: "Studio" }[b.account.plan])

export const dollars = (c: number) => `$${(c / 100).toFixed(c % 100 ? 2 : 0)}`

export function useBilling() {
  const [b, setB] = useState<BillingAnswer | null>(null)
  const [error, setError] = useState<string>()
  const load = useCallback(
    () =>
      host<BillingAnswer>("/host/billing", { op: "status" }).then(
        (v) => (setB(v), setError(undefined), v),
        (e: Error) => void setError(e.message),
      ),
    [],
  )
  useEffect(() => void load(), [load])
  return { b, error, load, setB }
}
