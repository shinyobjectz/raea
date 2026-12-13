// Cloudflare Workers AI from TypeScript. Clef's decision models (zoo.tsv's raea/clef) answer typed questions about a
// state, and media when given, as probabilities: for the playtest bench (sdk/react/bench/playtest/judge.ts) and the
// story decision model's baseline (sdk/story/models/clef.ts). BGE small (raea/bge-small-en) gives sentence vectors: the
// dashboard's dev server (apps/dashboard/server.ts) ranks a workspace's projects with them, as the cloud's Worker does.
// The account and token are CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN (the environment, then ~/.raea/env), unless
// a caller passes its own (the dev server passes wrangler's).
//
//   import { clef, embed } from "../../../zoo/providers/cloudflare/workers-ai.ts";
//   const { answers, usage } = await clef(raea.clef.cloudflare_omni, { state, questions, images });
import { needSetting } from "../setting.ts";

const WHY = "Workers AI (dash.cloudflare.com: an API token with Workers AI read)";

/** a call Cloudflare refused for its sign-in (401, 403), so a caller can sign in again and retry */
export class Refused extends Error { constructor(readonly status: number) { super(`Workers AI: HTTP ${status}`) } }

/** One call to a model by its Workers AI path: its `result`; a refusal throws with Cloudflare's errors. */
async function run(model: string, body: unknown, o: { timeoutMs?: number; account?: string; token?: string } = {}): Promise<any> {
  const acct = o.account ?? needSetting("CLOUDFLARE_ACCOUNT_ID", WHY), token = o.token ?? needSetting("CLOUDFLARE_API_TOKEN", WHY);
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${acct}/ai/run/${model}`, {
    method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(body),
    signal: AbortSignal.timeout(o.timeoutMs ?? 120_000),
  });
  if (res.status === 401 || res.status === 403) throw new Refused(res.status);
  const j: any = await res.json().catch(() => ({ success: false, errors: [`HTTP ${res.status}, not JSON`] }));
  if (!j.success) throw new Error(`${model}: ${JSON.stringify(j.errors ?? res.status).slice(0, 300)}`);
  return j.result;
}

/** One Clef call: the model (raea.clef's ids) and its body (state, questions, and images, videos or audio as data URIs). */
export const clef = (model: string, body: Record<string, unknown>, o: { timeoutMs?: number } = {}): Promise<any> => run(`@cf/cloudflare/${model}`, body, o);

/** What a call's input cost: Clef's price is $0.15 per million input tokens. */
export const clefUsd = (result: any): number => (result?.usage?.input_tokens ?? 0) * 0.15e-6;

/** One BGE small vector per text, in order. */
export const embed = async (texts: string[], auth: { account?: string; token?: string } = {}): Promise<number[][]> =>
  (await run("@cf/baai/bge-small-en-v1.5", { text: texts }, auth)).data;
