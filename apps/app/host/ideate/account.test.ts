// Ideate's voice on the person's raea account (account.ts): the month's minutes, the token, the hearing counted and
// raea's model while there are minutes, asked of raea-api with the device token. A small fetch stands in for raea-api.
import { expect, test } from "vitest"
import { accountVoice } from "./account.ts"

function api(o: { included: number; used?: number }) {
  const asked: { method: string; path: string; auth: string | null; body: any }[] = []
  let used = o.used ?? 0
  const minutes = () => ({ object: "voice.minutes", plan: o.included ? "Pro" : "Free", month: "2026-11", unlimited: false, included: o.included, used, left: Math.max(0, o.included - used), resets_at: "2026-12-01T00:00:00.000Z" })
  const refuse = () => Response.json(o.included ? { error: "voice_spent", message: "this month's voice minutes are used up" } : { error: "plan_required", message: "talking with Ideate comes with raea Pro and Studio" }, { status: 402 })
  const fetcher = (async (u: string, init: RequestInit = {}) => {
    const path = new URL(u).pathname
    const body = init.body ? JSON.parse(String(init.body)) : null
    asked.push({ method: init.method ?? "GET", path, auth: new Headers(init.headers).get("authorization"), body })
    const left = o.included - used > 0
    if (path === "/v1/voice") return Response.json(minutes())
    if (path === "/v1/voice/token") return left ? Response.json({ token: "tok", expires_at: 99, minutes: minutes() }) : refuse()
    if (path === "/v1/voice/heard") return (used += body.seconds / 60), Response.json(minutes())
    if (path === "/v1/voice/complete") return left ? new Response("data: {}\n\n", { headers: { "content-type": "text/event-stream" } }) : refuse()
    return new Response("no", { status: 404 })
  }) as unknown as typeof fetch
  return { asked, fetcher }
}
const voice = (a: ReturnType<typeof api>, token: string | null = "device-token-0000000000") => {
  let t = 0
  return { v: accountVoice({ token: async () => token, api: () => "https://api.test", fetcher: a.fetcher, now: () => t }), tick: (ms: number) => (t += ms) }
}

test("signed out, there are no minutes and nothing is asked of raea", async () => {
  const a = api({ included: 30 })
  const { v } = voice(a, null)
  expect(await v.status()).toMatchObject({ included: 0, left: 0 })
  await expect(v.token()).rejects.toMatchObject({ status: 402, code: "plan_required" })
  expect(await v.complete({ messages: [] })).toBeNull()
  expect(a.asked).toEqual([])
})

test("on a plan: the minutes, a token, the hearing counted, and raea's model, each with the device token", async () => {
  const a = api({ included: 30 })
  const { v } = voice(a)
  expect(await v.status()).toMatchObject({ plan: "Pro", included: 30, left: 30 })
  expect(await v.token()).toEqual({ token: "tok", expires_at: 99 })
  await v.heard(90)
  expect(await v.status()).toMatchObject({ used: 1.5, left: 28.5 })
  expect((await v.complete({ messages: [{ role: "user", content: "hi" }] }))?.headers.get("content-type")).toBe("text/event-stream")
  expect(a.asked.map((x) => `${x.method} ${x.path}`)).toEqual(["GET /v1/voice", "POST /v1/voice/token", "POST /v1/voice/heard", "POST /v1/voice/complete"])
  expect(new Set(a.asked.map((x) => x.auth))).toEqual(new Set(["Bearer device-token-0000000000"]))
  expect(a.asked[2].body).toEqual({ seconds: 90 })
})

test("the minutes are believed for half a minute, then asked for again", async () => {
  const a = api({ included: 30 })
  const { v, tick } = voice(a)
  await v.status()
  await v.status()
  expect(a.asked.length).toBe(1)
  tick(31_000)
  await v.status()
  expect(a.asked.length).toBe(2)
})

test("Free is refused as raea says it, and a turn is their own AI's", async () => {
  const a = api({ included: 0 })
  const { v } = voice(a)
  await expect(v.token()).rejects.toMatchObject({ status: 402, code: "plan_required", message: expect.stringContaining("Pro and Studio") })
  expect(await v.complete({ messages: [] })).toBeNull()
  // the model was never asked: the minutes already said none
  expect(a.asked.some((x) => x.path === "/v1/voice/complete")).toBe(false)
})

test("when the month's minutes run out, the token is refused and the model hands back to their own AI", async () => {
  const a = api({ included: 1 })
  const { v } = voice(a)
  expect(await v.status()).toMatchObject({ left: 1 })
  await v.heard(60)
  await expect(v.token()).rejects.toMatchObject({ status: 402, code: "voice_spent" })
  expect(await v.complete({ messages: [] })).toBeNull()
})

test("raea out of reach is no minutes, never an error in the session", async () => {
  const down = (async () => { throw new Error("offline") }) as unknown as typeof fetch
  const v = accountVoice({ token: async () => "device-token-0000000000", api: () => "https://api.test", fetcher: down })
  expect(await v.status()).toMatchObject({ included: 0, left: 0 })
  expect(await v.complete({ messages: [] })).toBeNull()
  await v.heard(10)
})

test("Cartesia's grant: raea-api is told the characters spoken, apart from the minutes heard", async () => {
  const sent: unknown[] = []
  const v = accountVoice({ token: async () => "dev", api: () => "https://api.test", fetcher: (async (_u: string, init: RequestInit) => (sent.push(JSON.parse(String(init.body))), new Response("{}"))) as unknown as typeof fetch })
  await v.spoke(312.4)
  await v.spoke(0)
  expect(sent).toEqual([{ seconds: 0, spoken_chars: 312 }])
})
