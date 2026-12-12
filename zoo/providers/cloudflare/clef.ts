// Cloudflare Workers AI from TypeScript: Clef's decision models (zoo.tsv's raea/clef), which answer typed questions
// about a state, and media when given, as probabilities. For the playtest bench (sdk/react/bench/playtest/judge.ts) and
// the story decision model's baseline (sdk/story/models/clef.ts). The account and token are CLOUDFLARE_ACCOUNT_ID and
// CLOUDFLARE_API_TOKEN (the environment, then ~/.raea/env).
//
//   import { clef } from "../../../zoo/providers/cloudflare/clef.ts";
//   const { answers, usage } = await clef(raea.clef.cloudflare_omni, { state, questions, images });
import { needSetting } from "../setting.ts";

const WHY = "Clef on Workers AI (dash.cloudflare.com: an API token with Workers AI read)";

/** One Clef call: the model (raea.clef's ids) and its body (state, questions, and images, videos or audio as data
 * URIs). Its `result`; a refusal throws with Cloudflare's errors. */
export async function clef(model: string, body: Record<string, unknown>, o: { timeoutMs?: number } = {}): Promise<any> {
  const acct = needSetting("CLOUDFLARE_ACCOUNT_ID", WHY), token = needSetting("CLOUDFLARE_API_TOKEN", WHY);
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${acct}/ai/run/@cf/cloudflare/${model}`, {
    method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(body),
    signal: AbortSignal.timeout(o.timeoutMs ?? 120_000),
  });
  const j: any = await res.json().catch(() => ({ success: false, errors: [`HTTP ${res.status}, not JSON`] }));
  if (!j.success) throw new Error(`clef ${model}: ${JSON.stringify(j.errors ?? res.status).slice(0, 300)}`);
  return j.result;
}

/** What a call's input cost: Clef's price is $0.15 per million input tokens. */
export const clefUsd = (result: any): number => (result?.usage?.input_tokens ?? 0) * 0.15e-6;
