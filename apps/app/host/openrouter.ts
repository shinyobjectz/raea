// OpenRouter in Your AI (raea docs/onboarding.feature OB2): one sign-in in the browser hands this device an OpenRouter
// key by OpenRouter's PKCE flow (openrouter.ai/docs, OAuth PKCE): its auth page with a localhost callback, the code that
// comes back swapped with the verifier at /api/v1/auth/keys. The key goes to the Keychain (keys.ts) as
// OPENROUTER_API_KEY, which OpenCode reads (onboard-ai.ts PRESETS). Nothing to paste.

import { loopbackSignIn } from "./desktop-signin.ts"

const AUTH = () => process.env.OPENROUTER_AUTH ?? "https://openrouter.ai"

export function openRouterSignIn(o: { fetch?: typeof fetch; ttlMs?: number } = {}) {
  const go = o.fetch ?? fetch
  return loopbackSignIn<string>({
    host: "localhost",
    ttlMs: o.ttlMs,
    done: { title: "OpenRouter is connected", line: "You can close this tab and go back to raea." },
    url: ({ redirect, challenge, state }) =>
      `${AUTH()}/auth?${new URLSearchParams({ callback_url: redirect, code_challenge: challenge, code_challenge_method: "S256", state, key_label: "raea" })}`,
    async exchange(code, verifier) {
      const r = await go(`${AUTH()}/api/v1/auth/keys`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: "S256" }),
        signal: AbortSignal.timeout(15_000),
      })
      const j = (await r.json().catch(() => ({}))) as { key?: string; error?: { message?: string } | string }
      if (!r.ok || !j.key) throw new Error(typeof j.error === "string" ? j.error : (j.error?.message ?? `OpenRouter answered ${r.status}`))
      return j.key
    },
  })
}
