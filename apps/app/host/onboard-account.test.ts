import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { afterEach, beforeEach, expect, test } from "vitest"
import { account, LOAD_MS } from "./onboard-account.ts"

// who is signed in is never this computer's own ~/.raea/account.json: none, unless a test writes one
beforeEach(() => void (process.env.RAEA_ACCOUNT = "/nonexistent/raea-test/account.json"))
afterEach(() => {
  for (const k of ["RAEA_ACCOUNT", "RAEA_ONBOARDING_FILE", "RAEA_ONBOARDING"]) delete process.env[k]
})

// Signing in with Google or Apple (host/desktop-signin.ts) when this Mac's keychain won't keep the token, as a Mac user
// with no login keychain hit it: the step says so instead of waiting for the browser forever.

test("a token the keychain refuses fails the sign-in with a reason, not an endless wait", async () => {
  const fake = (async () => Response.json({ token: "tok", device: "dev", user: { id: "u1", email: "a@b.c" } })) as typeof fetch
  const secrets = { get: async () => null, set: async () => Promise.reject(new Error("Command failed: /usr/bin/security -i")), delete: async () => undefined }
  const a = account({ token: async () => null, secrets, fetch: fake })
  const { url } = await a.linkStart("google")
  const u = new URL(url)
  await fetch(`${u.searchParams.get("redirect")}?code=K&state=${u.searchParams.get("state")}`)
  await expect.poll(() => a.linkStatus().state).toBe("failed")
  expect(a.linkStatus().error).toContain("keychain wouldn't keep the sign-in")
})

// raea's device link (a code for app.raea.io/link), the same refusal: macOS's keychain prompt cancelled. Before, the
// token's keep threw in a loop nobody awaited, and the step waited the code's whole 15 minutes saying nothing.
test("a linked token the keychain refuses fails the link with a reason, not 15 minutes of waiting", async () => {
  const fake = (async (url: string) =>
    String(url).endsWith("/auth/link/code")
      ? Response.json({ device_code: "D", user_code: "ABCD-EFGH", verification_uri_complete: "https://app.raea.io/link?code=ABCD-EFGH", expires_in: 900, interval: 0.01 })
      : Response.json({ token: "tok", device: "dev", user: { id: "u1", email: "a@b.c" } })) as typeof fetch
  const secrets = {
    get: async () => null,
    set: async () => Promise.reject(new Error("Command failed: /usr/bin/security -i\nSecKeychainItemCreateFromContent (<default>): The authorization was canceled by the user.")),
    delete: async () => undefined,
  }
  const a = account({ token: async () => null, secrets, fetch: fake })
  const { code } = await a.linkStart()
  expect(code).toBe("ABCD-EFGH")
  await expect.poll(() => a.linkStatus().state).toBe("failed")
  expect(a.linkStatus().error).toContain("keychain wouldn't keep the sign-in")
})

// Continue on raea.io when this computer can't reach raea-api at all (bug_17efedaf6cf94a75, 11-14: the step said only "no
// answer", and raea-api never saw the request): a dropped connection is tried again, and one that never comes says why.
test("Continue on raea.io: a connection that fails once is tried again; one that never comes says why, not 'no answer'", async () => {
  const fail = (code: string) => Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error(code), { code }) })
  let tries = 0
  const flaky = (async () => {
    if (++tries === 1) throw fail("ECONNRESET")
    return Response.json({ device_code: "D", user_code: "WXYZ", verification_uri_complete: "https://raea.io/link/?code=WXYZ", expires_in: 900, interval: 60 })
  }) as typeof fetch
  const a = account({ token: async () => null, fetch: flaky })
  expect((await a.linkStart()).code).toBe("WXYZ")
  expect(tries).toBe(2)

  const down = account({ token: async () => null, fetch: (async () => Promise.reject(fail("ENOTFOUND"))) as typeof fetch })
  const err = await down.linkStart().then(() => "", (e: Error) => e.message)
  expect(err).toContain("couldn't reach raea.io")
  expect(err).toContain("ENOTFOUND")
  expect(err).toContain("VPN")
}, 10_000)

test("a fresh test account's sign-in forgets this Mac's finished run instead of uploading it (raea-api RAEA_ONBOARDING_FRESH)", async () => {
  const { mkdtempSync, readFileSync, writeFileSync } = await import("node:fs")
  const { tmpdir } = await import("node:os")
  const file = `${mkdtempSync(`${tmpdir()}/onb-`)}/onboarding.json`
  writeFileSync(file, JSON.stringify({ install: "11111111-2222-3333-4444-555555555555", step: "done", done_at: 1, answers: { makes: ["games"] } }))
  process.env.RAEA_ONBOARDING_FILE = file
  const sent: string[] = []
  const fake = (async (url: string, init?: RequestInit) => {
    sent.push(`${init?.method} ${new URL(url).pathname}`)
    return Response.json({ state: null, plan: "free", existing: false, fresh: true })
  }) as typeof fetch
  try {
    const l = await account({ token: async () => "tok", fetch: fake }).load()
    expect(l.state).toMatchObject({ install: "11111111-2222-3333-4444-555555555555" })
    expect(l.state.step).toBeUndefined()
    expect(l.state.answers).toBeUndefined()
    expect(sent).toEqual(["GET /v1/onboarding"])
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ install: "11111111-2222-3333-4444-555555555555", uploaded: true })
  } finally {
    delete process.env.RAEA_ONBOARDING_FILE
  }
})

// Onboarding on raea.io (Shane, 11-08): a signed-in Mac waits on the website, then sets itself up once, and nothing it
// saves undoes the account's finish there.
test("setup is web until raea.io's onboarding is finished, then mac until this Mac has set itself up; saves never send done: false", async () => {
  const { mkdtempSync, writeFileSync } = await import("node:fs")
  const { tmpdir } = await import("node:os")
  const file = `${mkdtempSync(`${tmpdir()}/onb-`)}/onboarding.json`
  writeFileSync(file, JSON.stringify({ install: "11111111-2222-3333-4444-555555555555", uploaded: true }))
  process.env.RAEA_ONBOARDING_FILE = file
  process.env.RAEA_ONBOARDING = "1"
  let remote: Record<string, unknown> | null = { step: "plan", answers: { makes: ["ads"], agent: "claude-acp" }, done_at: null }
  const puts: Record<string, unknown>[] = []
  const fake = (async (_url: string, init?: RequestInit) => {
    if (init?.method === "PUT") {
      puts.push(JSON.parse(String(init.body)))
      return Response.json({ state: remote })
    }
    return Response.json({ state: remote, plan: "free", existing: false })
  }) as typeof fetch
  try {
    const a = account({ token: async () => "tok", fetch: fake })
    expect((await a.load()).setup).toBe("web")
    remote = { ...remote, step: "done", done_at: 5 }
    expect((await a.load()).setup).toBe("mac")
    await a.save({ answers: { agent: "claude-acp" } })
    await a.save({ mac_setup_at: 9 })
    expect(puts.every((p) => p.done !== false)).toBe(true)
    expect((await a.load()).setup).toBeNull()
  } finally {
    delete process.env.RAEA_ONBOARDING_FILE
    delete process.env.RAEA_ONBOARDING
  }
})

// B4 (0.1.4 review): raea-api down, answering 503 or hanging (offline, a captive network, mainland China), a signed-in
// Mac that had finished setting itself up from raea.io opened into onboarding's in-app run, after 15 s of loading
// shapes, and its funnel counted a first run. Its ~/.raea/onboarding.json had mac_setup_at and no done_at.

const INSTALL = "11111111-2222-3333-4444-555555555555"

/** this computer: its onboarding file, and who is signed in (account.json) */
function mac(local: Record<string, unknown>, user = "u1") {
  const dir = mkdtempSync(`${tmpdir()}/onb-`)
  const file = `${dir}/onboarding.json`
  writeFileSync(file, JSON.stringify({ install: INSTALL, uploaded: true, ...local }))
  process.env.RAEA_ONBOARDING_FILE = file
  process.env.RAEA_ONBOARDING = "1"
  signedIn(dir, user)
  return { dir, file }
}
function signedIn(dir: string, user: string) {
  writeFileSync(`${dir}/account.json`, JSON.stringify({ user: { id: user, email: `${user}@example.com`, login: user }, device: "d" }))
  process.env.RAEA_ACCOUNT = `${dir}/account.json`
}
const token = async () => "tok"
const refused = (async () => Promise.reject(new TypeError("fetch failed"))) as typeof fetch
const unavailable = (async () => Response.json({ error: "unavailable" }, { status: 503 })) as typeof fetch

test("raea-api refused or answering 503: a signed-in Mac that set itself up from raea.io opens into the app; a first run still gets onboarding", async () => {
  for (const [how, down] of [["refused", refused], ["503", unavailable]] as const) {
    mac({ mac_setup_at: 9, answers: { agent: "claude-acp" } })
    expect(await account({ token, fetch: down }).load(), how).toMatchObject({ firstRun: false, signedIn: true, setup: null })
    // finished the in-app run here
    mac({ step: "done", done_at: 7 })
    expect((await account({ token, fetch: down }).load()).firstRun, how).toBe(false)
    // nothing finished on this computer or heard of the account: onboarding, as before
    mac({})
    expect((await account({ token, fetch: down }).load()).firstRun, how).toBe(true)
  }
})

test("a hanging raea-api holds load for LOAD_MS (3-5 s), not 15 s, and the finished Mac opens into the app", async () => {
  expect(LOAD_MS).toBeGreaterThanOrEqual(3_000)
  expect(LOAD_MS).toBeLessThanOrEqual(5_000)
  mac({ mac_setup_at: 9 })
  const hang = (async (_url: string, init?: RequestInit) =>
    new Promise((_ok, no) => init?.signal?.addEventListener("abort", () => no(new DOMException("timed out", "TimeoutError"))))) as typeof fetch
  const t0 = Date.now()
  const l = await account({ token, fetch: hang }).load()
  expect(Date.now() - t0).toBeLessThan(LOAD_MS + 1_000)
  expect(l).toMatchObject({ firstRun: false, setup: null })
}, 20_000)

test("whenever raea-api answers, this Mac keeps whether the account has finished, and goes by it when raea-api doesn't answer", async () => {
  // an account from before onboarding shipped (existing), on a Mac with nothing of its own finished
  const { dir, file } = mac({})
  const api = { up: true, body: { state: null, plan: "pro", existing: true } as Record<string, unknown> }
  const f = (async () => (api.up ? Response.json(api.body) : Promise.reject(new TypeError("fetch failed")))) as typeof fetch
  const a = account({ token, fetch: f })
  expect((await a.load()).firstRun).toBe(false)
  expect(JSON.parse(readFileSync(file, "utf8")).accounts_done).toEqual(["u1"])
  api.up = false
  expect(await a.load()).toMatchObject({ firstRun: false, setup: null })
  // another account signed in on this computer: the first one's finish isn't its
  signedIn(dir, "u2")
  expect((await a.load()).firstRun).toBe(true)
  // raea-api says the account hasn't finished (a fresh test account): forgotten here too
  signedIn(dir, "u1")
  api.up = true
  api.body = { state: { step: "about", done_at: null }, plan: "free", existing: false }
  expect((await a.load()).setup).toBe("web")
  expect(JSON.parse(readFileSync(file, "utf8")).accounts_done).toEqual([])
  api.up = false
  expect((await a.load()).firstRun).toBe(true)
})

test("this Mac's answers from before signing in, their upload cut off by load's wait, go up on the next load", async () => {
  const { file } = mac({ uploaded: false, step: "about", answers: { makes: ["games"] } })
  let put = false
  const puts: unknown[] = []
  const f = (async (_url: string, init?: RequestInit) => {
    if (init?.method !== "PUT") return Response.json({ state: null, plan: "free", existing: false })
    if (!put) return Promise.reject(new DOMException("timed out", "TimeoutError"))
    puts.push(JSON.parse(String(init.body)))
    return Response.json({ state: { step: "about", answers: { makes: ["games"] }, done_at: null } })
  }) as typeof fetch
  const a = account({ token, fetch: f })
  await a.load()
  expect(JSON.parse(readFileSync(file, "utf8")).uploaded).toBe(false)
  put = true
  await a.load()
  expect(puts).toEqual([{ step: "about", answers: { makes: ["games"] } }])
  expect(JSON.parse(readFileSync(file, "utf8")).uploaded).toBe(true)
})
