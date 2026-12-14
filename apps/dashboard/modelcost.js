// What model use cost, said one way wherever it shows (raea cloud's harness/model-cost.ts computes it; this only says
// it): a project's runs on the project page (GET /v1/projects/:id model_cost: a line per sign-in and month), and a
// workspace's month by sign-in in Settings › Models (GET /v1/settings/models month; modelsignin.js sets a sign-in's
// subscription). A subscription's share is its runs' price at API rates over the month's on that subscription, of the
// subscription's price: "so far" until the month ends. One subscription connected in several workspaces is one price
// (harness/shared-subscription.ts): its month is every workspace's runs, and a sign-in says whom it's shared with.
// An agent that reported no tokens is said to have.
//   costFacts(block)          the project page's fact rows (review.js about), "" for none
//   monthRows(month, row)     Settings' rows for the month, each made by the page's row()
//   subscriptionWords(m)      a sign-in's subscription, where it comes from (set, detected from the sign-in, or
//                             assumed and why) and whom it's shared with, for its row in Settings
import { esc } from "/base.js"

export const usd = (n) => (n == null ? "" : n > 0 && n < 0.01 ? "under $0.01" : n < 100 ? `$${n.toFixed(2)}` : `$${Math.round(n)}`)
const count = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : `${n}`)
const pct = (f) => (f >= 0.1 ? `${Math.round(f * 100)}%` : f >= 0.001 ? `${(f * 100).toFixed(1)}%` : "under 0.1%")
const tokens = (t) => {
  const all = t.input + t.output + t.cache_read + t.cache_write
  return all ? `${count(all)} tokens${t.cache_read ? `, ${count(t.cache_read)} of them cached reads` : ""}` : ""
}

/** whom a sign-in's subscription is shared with: "one price with Studio B and 1 other workspace" (a workspace is named
 *  only to someone who connected it there too), or why it's counted on its own; "" when it's connected only here */
export function sharingWords(m) {
  const sh = m?.sharing
  if (!sh) return ""
  if (!sh.known) return `counted on its own: ${sh.why}`
  if (!sh.workspaces?.length) return ""
  const here = sh.workspaces.filter((w) => w.here).length
  const names = sh.workspaces.filter((w) => !w.here && w.name).map((w) => w.name)
  const rest = sh.workspaces.filter((w) => !w.here && !w.name).length
  const parts = [...names, rest ? `${rest} ${names.length ? "other " : ""}workspace${rest === 1 ? "" : "s"}` : "", here ? `${here} more sign-in${here === 1 ? "" : "s"} here` : ""].filter(Boolean)
  return `one price with ${parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0]}`
}

/** where a sign-in's subscription comes from (harness/subscription-tier.ts reads it from the sign-in): " (detected from
 *  its ChatGPT sign-in's id_token (plan "plus"))"; set here, with what its sign-in says when that's another; or assumed,
 *  and why nothing could be read */
export function sourceWords(s) {
  const d = s?.detected
  if (s?.source === "detected") return ` (detected from ${d.by})`
  if (s?.source === "set") return d?.id && d.id !== s.id ? ` (set here; its sign-in says ${d.name}, from ${d.by})` : ""
  if (s?.assumed) return d?.by ? ` (assumed: ${d.by}; set it)` : " (assumed: set it)"
  return ""
}
/** a sign-in's subscription: "Claude Ultra, $200 a month (assumed: …; set it)" and whom it's shared with, or an API
 *  key's "API key: billed by the token" */
export function subscriptionWords(m) {
  const s = m?.subscription
  if (m?.how === "api_key") return "API key: billed by the token"
  return [s ? `${s.name}, ${usd(s.usd_month)} a month${sourceWords(s)}` : "", sharingWords(m)].filter(Boolean).join(" · ")
}
/** where a subscription's month is shared: " across 2 workspaces" */
const across = (p) => (!p ? "" : p.workspaces > 1 ? ` across ${p.workspaces} workspaces` : " across its sign-ins here")

/** a share counted with runs that reported no price, each at the mean of the month's priced runs: "estimated: 295
 *  runs with no price counted at $2.16 each, the mean of the priced ones" */
const estimatedWords = (e) => (!e ? "" : `estimated: ${e.runs} run${e.runs === 1 ? "" : "s"} with no price counted at ${usd(e.each_usd)} each, the mean of the priced ones`)

/** one sign-in's part of some runs, in words */
function lineWords(l) {
  const so = l.final ? "" : " so far"
  const head = l.sign_in.how === "api_key"
    ? (l.api_usd != null ? `${usd(l.api_usd)} on ${l.sign_in.label}'s API key` : `${l.sign_in.label}'s API key`)
    : l.usd != null ? `${usd(l.usd)}${so}: ${pct(l.share)} of ${l.subscription ? `${l.subscription.name}'s ${usd(l.subscription.usd_month)}` : "the subscription"} in ${l.month}${across(l.pool)}${l.subscription?.assumed ? " (assumed)" : ""}`
    : `${l.sign_in.label}: ${l.unreported ? "its agent reported no tokens" : "no share yet"}`
  const more = [
    l.sign_in.how !== "api_key" && l.api_usd != null ? `${usd(l.api_usd)} at API prices` : "",
    tokens(l.tokens),
    ...l.limits.map((w) => `${w.used_pct}% of ${w.label.toLowerCase()}`),
    l.unreported && l.unreported < l.runs ? `${l.unreported} of ${l.runs} runs reported no tokens` : "",
    estimatedWords(l.estimated),
    l.unpriced.length ? `no API price for ${l.unpriced.join(", ")}` : "",
    l.backfilled ? "read back from the run's record" : "",
  ].filter(Boolean)
  return { head, more: more.join(" · ") }
}

/** the project page's rows: a "Model use" fact per sign-in and month its runs ran on */
export function costFacts(c) {
  if (!c?.lines?.length) return ""
  return c.lines.map((l) => {
    const w = lineWords(l)
    return `<div><b>Model use</b><span title="${esc(l.sign_in.label)}">${esc(w.head)}${w.more ? `<br><small>${esc(w.more)}</small>` : ""}</span></div>`
  }).join("")
}

/** Settings' month: a row per sign-in that ran something, made by the page's row({ ic, title, sub, v, q }) */
export function monthRows(month, row, ic = "") {
  if (!month?.data?.length) return []
  return month.data.map((l) => row({
    ic,
    title: esc(`${l.sign_in.label}, ${month.month}${month.final ? "" : " so far"}`),
    sub: esc([`${l.runs} run${l.runs === 1 ? "" : "s"}`, tokens(l.tokens), l.api_usd != null ? `${usd(l.api_usd)} at API prices` : "", l.pool ? `${l.share != null ? `${pct(l.share)} of` : "part of"} the subscription's month${across(l.pool)} (${usd(l.pool.api_usd)} at API prices in all)` : "", l.per_run_usd != null ? `${usd(l.per_run_usd)} a run${month.final ? "" : " so far"}` : "", l.unreported ? `${l.unreported} reported no tokens` : "", estimatedWords(l.estimated)].filter(Boolean).join(" · ")),
    // shared: its part of the one price; else the whole price (or an API key's dollars)
    v: l.usd == null ? "" : l.sign_in.how === "api_key" ? usd(l.usd) : l.pool && l.subscription ? `${usd(l.usd)} of ${usd(l.subscription.usd_month)} a month` : `${usd(l.usd)} a month`,
    q: "usage cost tokens subscription month model",
  }))
}
