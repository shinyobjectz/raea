// What model use cost, as the project page and Settings say it (modelcost.js), from raea cloud's cost lines
// (harness/model-cost.ts): a subscription's share so far, an API key's dollars, an agent that reported nothing, and one
// subscription shared by several workspaces (harness/shared-subscription.ts).
// All names are made up.
import { expect, mock, test } from "bun:test"

mock.module("/base.js", () => ({ esc: (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!) }))
const { costFacts, monthRows, sharingWords, subscriptionWords } = await import("../modelcost.js")

const line = (o: Record<string, unknown> = {}) => ({
  sign_in: { id: "cl_1", label: "Studio Claude", provider: "claude", how: "subscription" },
  subscription: { id: "ultra", name: "Claude Ultra", usd_month: 200, assumed: true },
  month: "2026-12", final: false, runs: 2, tokens: { input: 1000, output: 2000, cache_read: 1_500_000, cache_write: 0 }, models: ["claude-sonnet-5-5"],
  unreported: 0, unpriced: [], backfilled: 0, api_usd: 3.5, share: 0.125, usd: 25, limits: [{ window: "plan/seven_day", label: "Weekly limit", used_pct: 1.5 }], ...o,
})

test("a subscription's line: its dollars so far, its share of the month's price, its API price, tokens and windows", () => {
  const h = costFacts({ object: "model_cost", lines: [line()], usd: 25, api_usd: 3.5 })
  expect(h).toContain("$25.00 so far: 13% of Claude Ultra's $200 in 2026-12 (assumed)")
  expect(h).toContain("$3.50 at API prices · 1.5M tokens, 1.5M of them cached reads · 1.5% of weekly limit")
  expect(costFacts({ lines: [line({ final: true, subscription: { ...line().subscription, assumed: false } })] })).toContain("$25.00: 13% of Claude Ultra's $200 in 2026-12<")
})

test("an agent that reported nothing says so; an API key says its dollars; nothing ran, nothing shown", () => {
  expect(costFacts({ lines: [line({ unreported: 2, api_usd: null, share: null, usd: null, tokens: { input: 0, output: 0, cache_read: 0, cache_write: 0 }, limits: [] })] })).toContain("Studio Claude: its agent reported no tokens")
  expect(costFacts({ lines: [line({ sign_in: { id: "cl_2", label: "Our key", provider: "claude", how: "api_key" }, subscription: null, share: null, usd: 4.2, api_usd: 4.2, limits: [] })] })).toContain("$4.20 on Our key's API key")
  expect(costFacts({ lines: [] })).toBe("")
  expect(costFacts(undefined)).toBe("")
})

test("Settings' month: a row per sign-in, and a sign-in's subscription in words", () => {
  const rows = monthRows({ month: "2026-12", final: false, data: [{ sign_in: { id: "cl_1", label: "Studio <Claude>", how: "subscription" }, subscription: line().subscription, runs: 4, unreported: 1, tokens: line().tokens, api_usd: 9, usd: 200, per_run_usd: 50 }] }, (r: { title: string; sub: string; v: string }) => `${r.title}|${r.sub}|${r.v}`)
  expect(rows).toEqual(["Studio &lt;Claude&gt;, 2026-12 so far|4 runs · 1.5M tokens, 1.5M of them cached reads · $9.00 at API prices · $50.00 a run so far · 1 reported no tokens|$200 a month"])
  expect(monthRows(null, () => "")).toEqual([])
  expect(subscriptionWords({ how: "subscription", subscription: { name: "ChatGPT Pro $200", usd_month: 200, assumed: false } })).toBe("ChatGPT Pro $200, $200 a month")
  expect(subscriptionWords({ how: "api_key", subscription: null })).toBe("API key: billed by the token")
})

test("one subscription in several workspaces: its part of the one price, across how many, and whom it's shared with", () => {
  const pool = { workspaces: 2, runs: 6, api_usd: 28 }
  expect(costFacts({ lines: [line({ pool })] })).toContain("$25.00 so far: 13% of Claude Ultra's $200 in 2026-12 across 2 workspaces (assumed)")
  const rows = monthRows({ month: "2026-12", final: false, data: [{ sign_in: { id: "cl_1", label: "Studio Claude", how: "subscription" }, subscription: { ...line().subscription, assumed: false }, runs: 4, unreported: 0, tokens: line().tokens, api_usd: 7, share: 0.25, pool, usd: 50, per_run_usd: 12.5 }] }, (r: { sub: string; v: string }) => `${r.sub}|${r.v}`)
  expect(rows[0]).toContain("25% of the subscription's month across 2 workspaces ($28.00 at API prices in all)")
  expect(rows[0]).toEndWith("|$50.00 of $200 a month")
  // another workspace named only when the API named it; counted otherwise; another sign-in here said so
  expect(sharingWords({ sharing: { known: true, workspaces: [{ name: "Studio B", here: false }, { name: null, here: false }] } })).toBe("one price with Studio B and 1 other workspace")
  expect(sharingWords({ sharing: { known: true, workspaces: [{ name: null, here: false }, { name: null, here: false }, { name: "Here", here: true }] } })).toBe("one price with 2 workspaces and 1 more sign-in here")
  expect(sharingWords({ sharing: { known: true, workspaces: [] } })).toBe("")
  expect(subscriptionWords({ how: "subscription", subscription: { name: "Claude Pro", usd_month: 20, assumed: false }, sharing: { known: false, why: "Anthropic didn't say which account it is (it answered 403)" } })).toBe("Claude Pro, $20.00 a month · counted on its own: Anthropic didn't say which account it is (it answered 403)")
})

test("a share estimated from runs that reported no price: the line and Settings' month say over how many, and at what", () => {
  const estimated = { runs: 295, each_usd: 2.16 }
  const h = costFacts({ lines: [line({ estimated, unreported: 1, runs: 1, api_usd: null, share: 0.003367, usd: 0.34 })] })
  expect(h).toContain("$0.34 so far: 0.3% of Claude Ultra's $200 in 2026-12 (assumed)")
  expect(h).toContain("estimated: 295 runs with no price counted at $2.16 each, the mean of the priced ones")
  const pool = { workspaces: 3, runs: 296, unpriced: 295, api_usd: 2.16 }
  const rows = monthRows({ month: "2026-12", final: false, data: [{ sign_in: { id: "cl_1", label: "Studio Gemini", how: "subscription" }, subscription: { ...line().subscription, assumed: false }, runs: 20, unreported: 20, tokens: line().tokens, api_usd: null, share: 0.067568, estimated, pool, usd: 13.51, per_run_usd: 0.68 }] }, (r: { sub: string }) => r.sub)
  expect(rows[0]).toEndWith("20 reported no tokens · estimated: 295 runs with no price counted at $2.16 each, the mean of the priced ones")
  // nothing estimated, nothing said
  expect(costFacts({ lines: [line()] })).not.toContain("estimated")
})

test("where a subscription comes from: read from the sign-in, set here (and what the sign-in says when that's another), or assumed and why", () => {
  const at = 1_765_000_000_000
  const read = { id: "ai-ultra-5x", name: "Google AI Ultra 5x", by: "Google's answer for the account (g1-ultra-lite-tier: Google AI Ultra)", at }
  expect(subscriptionWords({ how: "subscription", subscription: { id: "ai-ultra-5x", name: "Google AI Ultra 5x", usd_month: 99.99, assumed: false, source: "detected", detected: read } })).toBe("Google AI Ultra 5x, $99.99 a month (detected from Google's answer for the account (g1-ultra-lite-tier: Google AI Ultra))")
  expect(subscriptionWords({ how: "subscription", subscription: { id: "ai-ultra-20x", name: "Google AI Ultra 20x", usd_month: 199.99, assumed: false, source: "set", detected: read } })).toBe("Google AI Ultra 20x, $200 a month (set here; its sign-in says Google AI Ultra 5x, from Google's answer for the account (g1-ultra-lite-tier: Google AI Ultra))")
  expect(subscriptionWords({ how: "subscription", subscription: { id: "ai-ultra-5x", name: "Google AI Ultra 5x", usd_month: 99.99, assumed: false, source: "set", detected: read } })).toBe("Google AI Ultra 5x, $99.99 a month")
  const why = "Anthropic won't show this token its plan (the profile answered 403: a setup-token can only run models)"
  expect(subscriptionWords({ how: "subscription", subscription: { id: "ultra", name: "Claude Ultra", usd_month: 200, assumed: true, source: "assumed", detected: { id: null, name: null, by: why, at } } })).toBe(`Claude Ultra, $200 a month (assumed: ${why}; set it)`)
  // an API from before detection: assumed, no why
  expect(subscriptionWords({ how: "subscription", subscription: { id: "ultra", name: "Claude Ultra", usd_month: 200, assumed: true } })).toBe("Claude Ultra, $200 a month (assumed: set it)")
})
