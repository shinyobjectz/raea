// The eval layer's money: its cap a month, the one place that number is kept, and what the layer has spent this month
// against it. The cap is money, so it counts what was paid: the evals' share of the subscription months their answers
// used (raea cloud's model cost: GET /v1/settings/models, month.evals.usd, from what each POST /v1/settings/models/ask
// answer spent) plus the hosted API spend the layer logs itself (antsy spend --for evals: score.ts's OpenRouter rows,
// an OpenRouter judge's). month.evals.api_usd, what those answers would have cost at API prices, is said beside it and
// never counted. judge.ts reads it before each batch and refuses to start one at or over the cap.
import { execFileSync } from "node:child_process";
import { say } from "../../zoo/prompts.ts";

/** the eval layer's cap, dollars a calendar month (raea cloud's month, UTC): no batch starts at or over it */
export const MONTH_CAP_USD = 120;
/** the antsy purpose the layer's hosted API spend is logged and read under */
const FOR = "evals";

/** Hosted API money the layer spent, logged to antsy under its purpose (`what` says which call and how many). */
export function logSpend(usd: number, what: string) {
  if (usd > 0) execFileSync("antsy", ["spend", usd.toFixed(4), what, "--for", FOR]);
}

/** antsy's spend under the layer's purpose in the last `days` days */
const antsySpent = (days: number): number => {
  const j = JSON.parse(execFileSync("antsy", ["account", "--days", String(days), "--by", "for", "--json"], { encoding: "utf8" })) as { rows: { for: string; usd: number }[] };
  return j.rows.filter((r) => r.for === FOR).reduce((t, r) => t + r.usd, 0);
};

export type Spent = { month: string; usd: number; cloud_usd: number; hosted_usd: number; api_usd: number | null; calls: number };
type Cloud = { api: string; workspace: string; key: string };

/** What the layer has spent this month: raea cloud's evals share of the workspace's sign-ins (read with `cloud.key`)
 *  and the hosted spend antsy holds since the month's start (`hosted`, a test's stand-in, else antsy's account). */
export async function spentThisMonth(cloud: Cloud, hosted = antsySpent, now = Date.now()): Promise<Spent> {
  if (!cloud.key) throw new Error(say("evals.needs_key"));
  const res = await fetch(`${cloud.api}/v1/settings/models`, { headers: { authorization: `Bearer ${cloud.key}`, "x-raea-workspace": cloud.workspace } });
  const j = (await res.json().catch(() => ({}))) as { month?: { month: string; starts: string; evals: { usd: number | null; api_usd: number | null; calls: number } }; error?: { message?: string } };
  if (!res.ok || !j.month?.evals) throw new Error(say("evals.month_unread", { workspace: cloud.workspace, status: String(res.status), why: j.error?.message ?? "no month.evals" }));
  const m = j.month, cloud_usd = m.evals.usd ?? 0, hosted_usd = hosted((now - Date.parse(m.starts)) / 864e5);
  return { month: m.month, usd: cloud_usd + hosted_usd, cloud_usd, hosted_usd, api_usd: m.evals.api_usd, calls: m.evals.calls };
}

const $ = (n: number | null) => (n === null ? "unpriced" : `$${n.toFixed(2)}`);
/** The month's spend in a line: what counts against the cap, then the API price beside it. */
export const spentText = (s: Spent) =>
  say("evals.month", { month: s.month, usd: $(s.usd), cap: String(MONTH_CAP_USD), cloud_usd: $(s.cloud_usd), calls: String(s.calls), hosted_usd: $(s.hosted_usd), api_usd: $(s.api_usd) });

/** Before a batch: the month's spend, or a refusal when it is at or over the cap. */
export async function underCap(cloud: Cloud, hosted = antsySpent, now = Date.now()): Promise<Spent> {
  const s = await spentThisMonth(cloud, hosted, now);
  if (s.usd >= MONTH_CAP_USD) throw new Error(say("evals.over_cap", { spent: spentText(s) }));
  return s;
}
