import os from "node:os"
import path from "node:path"
import { expect, test } from "vitest"
import { keyEnv, keys } from "./keys.ts"
import { yourAI } from "./onboard-ai.ts"
import { openRouterSignIn } from "./openrouter.ts"
import { forgetOpenCodeSignIn } from "./acp/opencode.ts"

// OpenRouter in Your AI: its PKCE sign-in in the browser ends at this device's localhost listener, the code is swapped
// with the verifier for a key, and the key is kept for OpenCode when it has no sign-in of its own.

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
  // OpenCode installed with no sign-in of its own: only its free models, so OpenRouter's sign-in is what it waits for
  const stand = [process.execPath, path.join(import.meta.dirname, "acp/fixtures/ai-agent.mjs"), path.join(os.tmpdir(), "raea-openrouter-standin"), "opencode"]
  process.env.RAEA_AGENT_CMD_OPENCODE = JSON.stringify(stand)
  try {
    forgetOpenCodeSignIn()
    const ai = yourAI({ keys: keys(store), fetch: exchange([]), timeout: 5_000 })
    const c = ai.connect("opencode")
    while (!c.login?.url) await new Promise((ok) => setTimeout(ok, 20))
    expect(c).toMatchObject({ phase: "login", browser: true })
    const u = new URL(c.login!.url!)
    const back = new URL(u.searchParams.get("callback_url")!)
    await fetch(`http://127.0.0.1:${back.port}${back.pathname}?code=C2&state=${u.searchParams.get("state")}`)
    while (c.phase !== "ready" && c.phase !== "failed") await new Promise((ok) => setTimeout(ok, 20))
    expect(store.get("openrouter")).toBe("sk-or-v1-00000000000000000000000000000000")
    expect((await ai.find()).agents.find((a) => a.id === "opencode")).toMatchObject({ label: "OpenCode", found: true, probe: { state: "ready" } })
  } finally {
    for (const id of ids) delete process.env[`RAEA_AGENT_CMD_${id}`]
  }
})

test("an OpenRouter key reaches agents as OPENROUTER_API_KEY, with no model forced on OpenCode", async () => {
  const OR = "sk-or-v1-" + "a".repeat(32)
  const env = await keyEnv(keys(new Map([["openrouter", OR]])))
  expect(env).toEqual({ OPENROUTER_API_KEY: OR })
  expect(env.OPENCODE_CONFIG_CONTENT).toBeUndefined()
  expect(await keyEnv(keys(new Map()))).toEqual({})
})
