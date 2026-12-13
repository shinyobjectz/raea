import { expect, test } from "vitest"
import { keys } from "./keys.ts"
import { yourAI } from "./onboard-ai.ts"
import { openRouterSignIn } from "./openrouter.ts"

// OpenRouter in Your AI (raea docs/onboarding.feature OB2): its PKCE sign-in in the browser ends at this device's
// localhost listener, the code is swapped with the verifier for a key, and the key is kept before OpenCode starts.

const exchange = (seen: Record<string, unknown>[]) =>
  (async (url: string, init?: RequestInit) => {
    expect(url).toBe("https://openrouter.ai/api/v1/auth/keys")
    seen.push(JSON.parse(String(init?.body)))
    return Response.json({ key: "sk-or-v1-00000000000000000000000000000000" })
  }) as typeof fetch

test("the sign-in page carries a localhost callback, an S256 challenge and a state; the code comes back as a key", async () => {
  const seen: Record<string, unknown>[] = []
  const s = await openRouterSignIn({ fetch: exchange(seen) })
  const u = new URL(s.url)
  expect(u.origin + u.pathname).toBe("https://openrouter.ai/auth")
  expect(u.searchParams.get("code_challenge_method")).toBe("S256")
  const back = new URL(u.searchParams.get("callback_url")!)
  expect(back.hostname).toBe("localhost")
  // someone else's answer on the port is turned away and the sign-in keeps waiting
  expect((await fetch(`http://127.0.0.1:${back.port}${back.pathname}?code=X&state=wrong`)).status).toBe(404)
  const r = await fetch(`http://127.0.0.1:${back.port}${back.pathname}?code=C1&state=${u.searchParams.get("state")}`)
  expect(r.status).toBe(200)
  expect(await s.done).toBe("sk-or-v1-00000000000000000000000000000000")
  expect(seen[0]).toMatchObject({ code: "C1", code_challenge_method: "S256" })
  expect(String(seen[0].code_verifier).length).toBeGreaterThan(40)
})

test("connecting OpenRouter with no key signs in first, then keeps the key for OpenCode", async () => {
  const store = new Map<string, string>()
  // every AI stood in (none of this computer's own is looked for, fetched or started: find() probes each one found)
  const ids = ["OPENCODE", "CLAUDE_ACP", "CODEX_ACP", "KIMI", "GEMINI"]
  for (const id of ids) process.env[`RAEA_AGENT_CMD_${id}`] = JSON.stringify([`/nonexistent/${id.toLowerCase()}`])
  try {
    const ai = yourAI({ keys: keys(store), fetch: exchange([]), timeout: 2_000 })
    const c = ai.connect("opencode")
    for (let i = 0; i < 100 && !c.login?.url; i++) await new Promise((ok) => setTimeout(ok, 20))
    expect(c).toMatchObject({ phase: "login", browser: true })
    const u = new URL(c.login!.url!)
    const back = new URL(u.searchParams.get("callback_url")!)
    await fetch(`http://127.0.0.1:${back.port}${back.pathname}?code=C2&state=${u.searchParams.get("state")}`)
    for (let i = 0; i < 100 && c.phase === "login"; i++) await new Promise((ok) => setTimeout(ok, 20))
    expect(store.get("openrouter")).toBe("sk-or-v1-00000000000000000000000000000000")
    // found from now on because its key is here, not because OpenCode is installed
    expect((await ai.find()).agents.find((a) => a.id === "opencode")).toMatchObject({ label: "OpenRouter", found: true })
  } finally {
    for (const id of ids) delete process.env[`RAEA_AGENT_CMD_${id}`]
  }
})

test("an OpenRouter key starts OpenCode on an OpenRouter model, not OpenCode's own", async () => {
  const { keyEnv, OPENROUTER_MODEL } = await import("./keys.ts")
  const env = await keyEnv(keys(new Map([["openrouter", "sk-or-v1-00000000000000000000000000000000"]])))
  expect(env.OPENROUTER_API_KEY).toBe("sk-or-v1-00000000000000000000000000000000")
  expect(JSON.parse(env.OPENCODE_CONFIG_CONTENT)).toEqual({ model: OPENROUTER_MODEL })
  expect(await keyEnv(keys(new Map()))).toEqual({})
})
