// OpenCode as an AI of its own: signed in with the person's OpenCode account (OpenCode Go, Zen, a provider they added
// there), not only as the thing an OpenRouter key runs. An OpenRouter key raea keeps (Your AI's, or one added for
// pictures) still reaches OpenCode as OPENROUTER_API_KEY, but only when OpenCode has no sign-in of its own: with that
// variable set OpenCode opens on an OpenRouter model (checked on 2.3.2), which would put someone who pays for OpenCode
// Go on OpenRouter credits.
import { keyEnv, type Keys } from "../keys.ts"
import { probe, type Probe } from "./probe.ts"
import type { Spawn } from "./registry.ts"

/** OpenCode's free models (opencode/big-pickle and the opencode/*-free ones): what it lists with no sign-in at all. Any
 *  other model (opencode-go/*, openrouter/*, a provider the person added, a paid opencode/* one) is a sign-in of its own. */
export const isFreeOpenCodeModel = (value: string) => value.startsWith("opencode/") && (value === "opencode/big-pickle" || value.endsWith("-free"))

/** Whether a probe of OpenCode lists models beyond its free ones. */
export const openCodeSignedIn = (p: Probe) => p.state === "ready" && (p.models?.options ?? []).some((m) => !isFreeOpenCodeModel(m.value))

let kept: { at: number; own: Promise<boolean> } | undefined
/** how long a look at OpenCode's own sign-in is trusted: signing in or out in OpenCode is seen within it */
const KEEP_MS = 30_000

/** Whether OpenCode is signed in to an account of its own, by starting `spawn` once (a probe with none of raea's keys
 *  in its environment). Kept for a short while: every chat and every look at the AIs asks. */
export function openCodeOwnSignIn(spawn: () => Promise<Spawn>, timeout?: number): Promise<boolean> {
  if (!kept || Date.now() - kept.at > KEEP_MS) {
    const own = spawn()
      .then((s) => probe(s, { env: {}, timeout }))
      .then(openCodeSignedIn, () => false)
    kept = { at: Date.now(), own }
  }
  return kept.own
}

/** Forgets the look kept: a test's own stand-in, or a sign-in that just changed OpenCode's account. */
export function forgetOpenCodeSignIn() {
  kept = undefined
}

/** The environment for one of OpenCode's sessions: every key raea keeps for agents, without OPENROUTER_API_KEY when
 *  OpenCode is signed in to an account of its own (so its own default model stands, not an OpenRouter one). */
export async function openCodeEnv(k: Keys, spawn: () => Promise<Spawn>, timeout?: number): Promise<Record<string, string>> {
  const env = await keyEnv(k)
  if (env.OPENROUTER_API_KEY && (await openCodeOwnSignIn(spawn, timeout))) delete env.OPENROUTER_API_KEY
  return env
}
