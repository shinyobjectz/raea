// OpenRouter's chat completions from TypeScript, for the typed prompt functions (../fns.ts: raea/story's eval, the raea
// app's model calls). raea gen's own OpenRouter client is the Rust one beside this (mod.rs).
import { env } from "../../ids.ts";
import { needSetting } from "../setting.ts";

const URL = "https://openrouter.ai/api/v1/chat/completions";

/** One completion's JSON answer, on `o.key`, else the environment's (then ~/.raea/env). A 429, a 5xx or a network failure
 * is asked again (`tries` times, `backoffMs` more each time); any other refusal throws with what OpenRouter said. */
export async function chat(body: Record<string, unknown>, o: { title: string; key?: string; tries?: number; backoffMs?: number; fetch?: typeof fetch }): Promise<any> {
  const tries = o.tries ?? 4;
  for (let attempt = 0; attempt < tries; attempt++) {
    const res = await (o.fetch ?? fetch)(URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${o.key ?? needSetting(env.openrouter, "OpenRouter's key (openrouter.ai/keys)")}`, "Content-Type": "application/json", "X-Title": o.title },
      body: JSON.stringify(body),
    }).catch((e) => ({ status: 599, json: async () => ({ error: String(e) }), ok: false }) as unknown as Response);
    if (res.status === 429 || res.status >= 500) { await new Promise((r) => setTimeout(r, (o.backoffMs ?? 3000) * (attempt + 1))); continue; }
    const j = await res.json();
    if (!res.ok) throw new Error(`${body.model} ${res.status} ${JSON.stringify(j).slice(0, 300)}`);
    return j;
  }
  throw new Error(`${body.model} kept refusing`);
}
