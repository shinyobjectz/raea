import { store } from "./secret-store.ts"
import { raea } from "../../../zoo/ids.ts"

// AI keys someone pastes in Your AI (raea docs/onboarding.feature OB2): kept on this computer only (the Mac's login
// Keychain, or DPAPI-sealed files on Windows: secret-store.ts), never
// sent to raea-api, and handed to an agent as the environment variable its provider reads when raea starts it. Which
// provider an agent takes a key for is the agent's own word: an ACP auth method's _meta "api-key" {provider}.

/** The variable each provider's tools read. */
export const KEY_ENV: Record<string, string> = {
  anthropic: "ANTHROPIC_API_KEY",
  openai: "OPENAI_API_KEY",
  google: "GEMINI_API_KEY",
  moonshot: "MOONSHOT_API_KEY",
  // every model on one key, run through OpenCode (onboard-ai.ts PRESETS)
  openrouter: "OPENROUTER_API_KEY",
  // not an AI: made.app makes images and video for `raea gen` (raea io/gen-core made.rs), whichever AI asks
  made: "MADE_API_KEY",
}

/** Key methods whose agent doesn't name their provider in _meta "api-key", by their id. Google Antigravity's
 *  (antigravity-acp 1.5.0) doesn't: it reads GEMINI_API_KEY only once this method is picked, and with the variable alone
 *  it still says it isn't signed in. */
const UNTAGGED: Record<string, string> = { "gemini-api-key": "google" }

/** Whether an ACP auth method takes an API key, and the provider whose key, when it says or is known. */
export const isKeyMethod = (m: { id: string; _meta?: Record<string, unknown> | null }) => !!m._meta?.["api-key"] || m.id in UNTAGGED
export const keyProvider = (m: { id: string; _meta?: Record<string, unknown> | null }): string | undefined =>
  (m._meta?.["api-key"] as { provider?: string } | undefined)?.provider ?? UNTAGGED[m.id]

/** The key method an agent signs in with when its provider's key is already in the environment it was started with. */
export const keyMethodIn = <M extends { id: string; _meta?: Record<string, unknown> | null }>(methods: M[], env: Record<string, string> | undefined): M | undefined =>
  methods.find((m) => {
    const p = keyProvider(m)
    return !!p && !!KEY_ENV[p] && !!env?.[KEY_ENV[p]]
  })

// keys are letters, digits, - _ and . (sk-ant-..., sk-proj-..., AIza...); anything else is refused before the store
const KEY = /^[A-Za-z0-9_.-]{16,400}$/
const SERVICE = () => process.env.RAEA_KEYS_KEYCHAIN ?? "raea-ai-keys"

export interface Keys {
  get(provider: string): Promise<string | null>
  set(provider: string, key: string): Promise<void>
  delete(provider: string): Promise<void>
}

/** The keys kept on this computer; a test passes its own map. */
export function keys(memory?: Map<string, string>): Keys {
  if (memory) return { get: async (p) => memory.get(p) ?? null, set: async (p, k) => void memory.set(p, check(p, k)), delete: async (p) => void memory.delete(p) }
  const s = store(SERVICE())
  return { get: s.get, set: (p, k) => s.set(p, check(p, k)), delete: s.delete }
}

function check(provider: string, key: string): string {
  if (!KEY_ENV[provider]) throw new Error(`raea doesn't know where ${provider} keys go.`)
  if (!KEY.test(key.trim())) throw new Error("That doesn't look like an API key. Copy the whole key from your provider's page and paste it again.")
  return key.trim()
}

/** The environment that carries every stored key to an agent raea starts. */
export async function keyEnv(k: Keys = keys()): Promise<Record<string, string>> {
  const out: Record<string, string> = {}
  for (const [p, name] of Object.entries(KEY_ENV)) {
    const v = await k.get(p)
    if (v) out[name] = v
  }
  // OpenRouter runs on OpenCode, which would otherwise answer on its own free models: start it on an OpenRouter model
  // (one it lists with only this key; the person can switch models in OpenCode)
  if (out.OPENROUTER_API_KEY && !process.env.OPENCODE_CONFIG_CONTENT) out.OPENCODE_CONFIG_CONTENT = JSON.stringify({ model: OPENROUTER_MODEL })
  return out
}

/** OpenCode's first model when OpenRouter is the way in (raea docs/onboarding.feature OB2): the zoo's Claude Sonnet */
export const OPENROUTER_MODEL = `openrouter/${raea.claude_sonnet_5_5.openrouter}`
