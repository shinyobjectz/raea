// Ideate's voice on this computer is raea's, on the plan the person's raea account pays for (Shane, 11-25: voice comes
// with Studio (11-26, Shane: "studio to allow for audio not pro since pro is so cheap"; it was Pro and Studio 11-25), unlimited for Enterprise; the local voice this folder had, `raea voice`
// with Parakeet and Pocket TTS, is gone from the app). raea-api keeps the month's minutes (apps/site/api/src/voice.ts,
// /v1/voice): this asks it with the computer's device token, so the page and the local cloud's Worker never hold it.
//
// The Worker takes this as its voice meter (raea cloud's harness/voice-minutes.ts VoiceMeter, env.VOICE_LOCAL.account):
//   status()            the month's minutes; signed out, or raea-api out of reach, is none (Ideate types)
//   token()             a short-lived token to hear and speak with; a refusal is thrown as the API said it
//                       ({ status: 402, code: "plan_required" | "voice_spent" })
//   heard(seconds)      more of the microphone heard
//   spoke(chars)        characters Cartesia spoke, for its grant (raea-api counts them apart from the minutes)
//   complete(body)      a turn's thinking on raea's model while there are minutes (the fast one, for talking); null
//                       without them, and the turn is the person's own AI's (brain.ts)
import { API } from "../auth.ts"

export interface Minutes {
  object: "voice.minutes"
  plan: string
  month: string
  unlimited: boolean
  included: number
  used: number
  left: number | null
  resets_at: string
}
const NONE: Minutes = { object: "voice.minutes", plan: "", month: "", unlimited: false, included: 0, used: 0, left: 0, resets_at: "" }
/** how long the month's minutes are believed before they're asked for again */
const FRESH_MS = 30_000
const has = (m: Minutes) => m.unlimited || (m.left ?? 0) > 0

export function accountVoice(o: { token: () => Promise<string | null>; api?: () => string; fetcher?: typeof fetch; now?: () => number; log?: (line: string) => void }) {
  const api = o.api ?? API
  const fetcher = o.fetcher ?? fetch
  const now = o.now ?? Date.now
  let last: { at: number; m: Minutes } | undefined
  const keep = (m: Minutes) => ((last = { at: now(), m }), m)

  async function call(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<Response> {
    const t = await o.token()
    if (!t) throw Object.assign(new Error("Sign in to raea to talk with Ideate (Settings → Account). You can still type"), { status: 402, code: "plan_required" })
    return fetcher(`${api()}${path}`, { method, headers: { authorization: `Bearer ${t}`, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: signal ?? AbortSignal.timeout(20_000) })
  }
  /** a refusal as raea-api said it: {error: code, message} */
  async function refused(r: Response): Promise<Error> {
    const j = (await r.json().catch(() => ({}))) as { error?: string; message?: string }
    return Object.assign(new Error(j.message ?? j.error ?? `raea refused the voice (${r.status})`), { status: r.status, code: j.error ?? null })
  }

  async function status(): Promise<Minutes> {
    if (last && now() - last.at < FRESH_MS) return last.m
    if (!(await o.token())) return NONE
    const r = await call("GET", "/v1/voice").catch(() => null)
    // out of reach, or a raea-api without voice yet: none, and the last answer isn't kept so it's asked again
    if (!r?.ok) return NONE
    return keep((await r.json()) as Minutes)
  }

  return {
    status,
    async token(): Promise<{ token: string; expires_at: number; voice?: string }> {
      const r = await call("POST", "/v1/voice/token")
      if (!r.ok) {
        last = undefined
        throw await refused(r)
      }
      const j = (await r.json()) as { token: string; expires_at: number; voice?: string; minutes?: Minutes }
      if (j.minutes) keep(j.minutes)
      return { token: j.token, expires_at: j.expires_at, ...(j.voice ? { voice: j.voice } : {}) }
    },
    async heard(seconds: number): Promise<void> {
      if (!(seconds > 0)) return
      const r = await call("POST", "/v1/voice/heard", { seconds }).catch((e: Error) => (o.log?.(`hearing wasn't counted: ${e.message}`), null))
      if (r?.ok) keep((await r.json()) as Minutes)
    },
    /** characters Cartesia spoke: counted by raea-api against Cartesia's grant (never against the minutes) */
    async spoke(chars: number): Promise<void> {
      if (!(chars > 0)) return
      await call("POST", "/v1/voice/heard", { seconds: 0, spoken_chars: Math.round(chars) }).catch((e: Error) => (o.log?.(`speaking wasn't counted: ${e.message}`), null))
    },
    async complete(body: Record<string, unknown>, signal?: AbortSignal): Promise<Response | null> {
      if (!has(await status())) return null
      const r = await call("POST", "/v1/voice/complete", body, signal).catch((e: Error) => (o.log?.(`raea's model wasn't reached: ${e.message}`), null))
      if (r?.ok && r.body) return r
      // used up between the count and the ask, or the model is down: their own AI answers this turn
      if (r?.status === 402) last = undefined
      return null
    },
  }
}
