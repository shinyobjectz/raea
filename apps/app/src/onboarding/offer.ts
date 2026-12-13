import type { Answers } from "./state"

// What onboarding offers after the first project starts (raea docs/onboarding.feature OB4, OB5): places to connect,
// picked from the About you answers and shown only when the provider works for anyone (its review passed: raea-api's
// CONNECTIONS_LIVE), and the plan card's reasons, each true for this person or not shown.

export interface LiveProvider {
  id: string
  title: string
  live?: boolean
}

/** Which providers each answer suggests, best first (OB4). */
const BY_MAKES: Partial<Record<NonNullable<Answers["makes"]>[number], string[]>> = {
  ads: ["youtube", "instagram", "drive"],
  social: ["youtube", "instagram", "drive"],
  games: ["discord"],
}
const BY_FOR: Partial<Record<NonNullable<Answers["for"]>, string[]>> = { clients: ["slack", "drive"], company: ["slack", "drive"] }

/** Up to three providers to suggest, live ones only, in the order the answers name them. */
export function suggest(a: Answers, providers: LiveProvider[], max = 3): LiveProvider[] {
  const wanted = [...(a.makes ?? []).flatMap((m) => BY_MAKES[m] ?? []), ...(a.for ? (BY_FOR[a.for] ?? []) : [])]
  const live = new Map(providers.filter((p) => p.live).map((p) => [p.id, p]))
  return [...new Set(wanted)].flatMap((id) => live.get(id) ?? []).slice(0, max)
}

/** What each plan includes (raea-api billing/plans.ts, docs/pricing.md). */
export const INCLUDED = {
  free: { storage_gb: 0, devices: 1 }, // Free keeps work on the device only (Shane, 11-08)
  pro: { storage_gb: 250, devices: 2 }, // two computers in the account, and the phone app (Shane, 11-11)
}

export type Reason = "publish" | "footage" | "team"

/** The plan card's reasons for this person (OB5): only those their answers make true; none means only the table. */
export function reasons(a: Answers, o: { footage: boolean }): Reason[] {
  const r: Reason[] = []
  // posting to socials is Pro's (Shane, 11-08): the reason that matters most to someone who makes for them
  if (a.makes?.some((m) => m === "ads" || m === "social")) r.push("publish")
  if (o.footage || a.makes?.some((m) => m === "ads" || m === "social")) r.push("footage")
  if (a.team === "small" || a.team === "large") r.push("team")
  return r
}
