import { createHash } from "node:crypto"
import { describe, expect, it } from "vitest"
import { desktopSignIn } from "./desktop-signin.ts"

// The Mac's half of signing in with Google or Apple (raea docs/onboarding.feature OB-E1): the browser's last step is
// played by fetching the loopback address as raea-api's redirect would; raea-api's token route is a stand-in that checks
// the verifier against the challenge the sign-in URL carried, as src/desktop.ts does. raea-api's half: its test/apple.sh.

const API = "https://api.test"
type Sent = { code: string; verifier: string }

function start(token: (s: Sent, challenge: string) => Response, ttlMs?: number) {
  let challenge = ""
  const sent: Sent[] = []
  const fake = (async (url: string, init?: RequestInit) => {
    expect(url).toBe(`${API}/auth/desktop/token`)
    const s = JSON.parse(String(init?.body)) as Sent
    sent.push(s)
    return token(s, challenge)
  }) as typeof fetch
  return desktopSignIn({ api: API, provider: "google", deviceName: "Test Mac", fetch: fake, ttlMs }).then((s) => {
    const u = new URL(s.url)
    challenge = u.searchParams.get("challenge")!
    return { s, u, sent, back: (q: Record<string, string>) => fetch(`${u.searchParams.get("redirect")}?${new URLSearchParams(q)}`) }
  })
}
const pkce = (v: string) => createHash("sha256").update(v).digest("base64url")

describe("desktop sign-in", () => {
  it("opens the provider's sign-in through raea-api, and swaps the code that comes back with its own verifier", async () => {
    const { s, u, sent, back } = await start((b, ch) => (pkce(b.verifier) === ch ? Response.json({ token: "tok", device: "dev", user: { id: "u1", email: "a@b.c" } }) : Response.json({ message: "bad" }, { status: 400 })))
    expect(u.origin + u.pathname).toBe(`${API}/auth/google/desktop`)
    expect(u.searchParams.get("redirect")).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/raea\/signed-in$/)
    expect(u.searchParams.get("device_name")).toBe("Test Mac")
    const page = await back({ code: "K1", state: u.searchParams.get("state")! })
    expect(page.status).toBe(200)
    expect(await page.text()).toContain("Signed in to raea")
    await expect(s.done).resolves.toMatchObject({ token: "tok", user: { id: "u1" } })
    expect(sent).toEqual([{ code: "K1", verifier: expect.any(String), machine: expect.stringMatching(/^[0-9a-f]{64}$/) }])
  })

  it("turns away an answer without this sign-in's state, then takes the real one; the port closes after", async () => {
    const { s, u, sent, back } = await start(() => Response.json({ token: "tok", device: "dev", user: { id: "u1", email: "a@b.c" } }))
    expect((await back({ code: "forged", state: "someone-elses" })).status).toBe(404)
    expect(sent).toHaveLength(0)
    await back({ code: "K2", state: u.searchParams.get("state")! })
    await expect(s.done).resolves.toMatchObject({ token: "tok" })
    await expect(back({ code: "K3", state: u.searchParams.get("state")! })).rejects.toThrow()
  })

  it("says why when the provider or raea refuses", async () => {
    const a = await start(() => Response.json({}))
    await a.back({ error: "Google sign-in was cancelled (access_denied)", state: a.u.searchParams.get("state")! })
    await expect(a.s.done).rejects.toThrow("cancelled (access_denied)")
    const b = await start(() => Response.json({ message: "this sign-in was used or took too long; sign in again" }, { status: 410 }))
    const page = await b.back({ code: "K", state: b.u.searchParams.get("state")! })
    expect(page.status).toBe(502)
    await expect(b.s.done).rejects.toThrow("took too long")
  })

  it("gives up after its time, and when cancelled", async () => {
    const a = await start(() => Response.json({}), 50)
    await expect(a.s.done).rejects.toThrow("longer than ten minutes")
    const b = await start(() => Response.json({}))
    b.s.cancel()
    await expect(b.s.done).rejects.toThrow("cancelled")
  })
})
