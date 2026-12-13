import { createServer, type Server } from "node:http"
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterAll, beforeAll, expect, test } from "vitest"
import { keychain, signIn, type Secrets } from "./auth"

// a stand-in for raea-api's two sign-in routes: the code, then pending once, then the tokens
let asks = 0
let refreshes = 0
/** what the host sent: the token swap's machine, and the token signing out said */
const sent: { machine?: string; signout?: string } = {}
const spent = new Set<string>()
let server: Server
beforeAll(async () => {
  server = createServer(async (req, res) => {
    res.setHeader("content-type", "application/json")
    if (req.url === "/auth/github/refresh") {
      let body = ""
      for await (const c of req) body += c
      refreshes++
      // GitHub's refresh tokens swap once: a spent or dead one is bad_refresh_token, which raea-api answers 401
      const { refresh_token } = JSON.parse(body) as { refresh_token: string }
      if (spent.has(refresh_token) || refresh_token.startsWith("ghr_dead")) return (res.statusCode = 401), res.end(JSON.stringify({ error: "signed_out" }))
      spent.add(refresh_token)
      return res.end(JSON.stringify({ token: "ghu_fresh0000000000", refresh_token: "ghr_fresh0000000000", expires_in: 28800 }))
    }
    if (req.url === "/auth/signout") return (sent.signout = req.headers.authorization), res.end(JSON.stringify({ ok: true }))
    if (req.url === "/auth/github/token") {
      let body = ""
      for await (const c of req) body += c
      sent.machine = (JSON.parse(body) as { machine?: string }).machine
    }
    if (req.url === "/auth/github/code") return res.end(JSON.stringify({ device_code: "dc", user_code: "ABCD-1234", verification_uri: "https://github.com/login/device", expires_in: 900, interval: 0 }))
    if (asks++ === 0) return (res.statusCode = 202), res.end(JSON.stringify({ pending: true, interval: 0 }))
    res.end(JSON.stringify({ token: "a".repeat(64), device: "dev-1", user: { id: "u-1", email: "octo@example.com", login: "octo" }, github: { token: "ghu_fake0123456789", scope: "repo", refresh_token: "ghr_fake0123456789", expires_in: 28800 } }))
  })
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok))
  process.env.RAEA_API = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  process.env.RAEA_ACCOUNT = path.join(mkdtempSync(path.join(tmpdir(), "raea-auth-")), "account.json")
  process.env.RAEA_MACHINE_ID = "test-mac"
})
afterAll(() => server.close())

function memory(): Secrets & { all: Map<string, string> } {
  const all = new Map<string, string>()
  return { all, get: async (n) => all.get(n) ?? null, set: async (n, v) => void all.set(n, v), delete: async (n) => void all.delete(n) }
}

test("a refused write is a failed sign-in, not a crashed host", async () => {
  const secrets = memory()
  secrets.set = async () => { throw new Error("refusing to store device-token: not a token") }
  asks = 0
  const auth = signIn(secrets)
  await auth.start()
  await expect.poll(async () => (await auth.status()).state).toBe("failed")
  expect(await auth.status()).toMatchObject({ error: /not a token/ })
})

test("device flow: a code, then the tokens in the secrets and who in account.json", async () => {
  asks = 0
  const secrets = memory()
  const opened: string[] = []
  const auth = signIn(secrets, { open: (u) => opened.push(u) })
  expect(await auth.status()).toEqual({ state: "signed-out" })
  const started = await auth.start()
  expect(started).toMatchObject({ state: "waiting", code: "ABCD-1234" })
  expect(opened).toEqual(["https://github.com/login/device"])
  await expect.poll(async () => (await auth.status()).state).toBe("signed-in")
  expect(secrets.all.get("device-token")).toBe("a".repeat(64))
  expect(secrets.all.get("github-token")).toBe("ghu_fake0123456789")
  expect(secrets.all.get("github-refresh")).toBe("ghr_fake0123456789")
  const kept = JSON.parse(readFileSync(process.env.RAEA_ACCOUNT!, "utf8"))
  expect(kept.user.login).toBe("octo")
  // the GitHub token is good for 8 hours, so it's handed out as is; a minute from expiry it's refreshed first
  expect(await auth.github()).toBe("ghu_fake0123456789")
  writeFileSync(process.env.RAEA_ACCOUNT!, JSON.stringify({ ...kept, githubExpires: Date.now() + 30_000 }))
  expect(await auth.github()).toBe("ghu_fresh0000000000")
  expect(secrets.all.get("github-refresh")).toBe("ghr_fresh0000000000")
  // a new host reads the same sign-in back
  expect(await signIn(secrets).status()).toMatchObject({ state: "signed-in", account: { device: "dev-1" } })
  // which machine this is went with the swap, as a hash (machine.ts), so signing in again here is the same computer
  expect(sent.machine).toMatch(/^[0-9a-f]{64}$/)
  expect(sent.machine).not.toContain("test-mac")
  expect(await auth.signOut()).toEqual({ state: "signed-out" })
  // signing out tells raea-api, with the computer's own token, so the account doesn't keep it signed in
  expect(sent.signout).toBe(`Bearer ${"a".repeat(64)}`)
  expect(secrets.all.size).toBe(0)
  expect(await signIn(secrets).status()).toEqual({ state: "signed-out" })
})

/** signed in with GitHub, its token a minute from expiry and `refresh` as its refresh token */
async function nearExpiry(refresh: string) {
  const secrets = memory()
  await secrets.set("device-token", "c".repeat(64))
  await secrets.set("github-token", "ghu_old0000000000")
  await secrets.set("github-refresh", refresh)
  writeFileSync(process.env.RAEA_ACCOUNT!, JSON.stringify({ user: { id: "u-1", email: "octo@example.com", login: "octo" }, device: "dev-1", githubExpires: Date.now() + 30_000 }))
  return secrets
}

test("two asks for GitHub's token at expiry swap its refresh token once, and raea stays signed in", async () => {
  const secrets = await nearExpiry("ghr_once0123456789")
  const auth = signIn(secrets)
  refreshes = 0
  // repo.ts's sharing and its commit asking at once: before, the second swap of a spent token signed raea out
  expect(await Promise.all([auth.github(), auth.github(), auth.github()])).toEqual(["ghu_fresh0000000000", "ghu_fresh0000000000", "ghu_fresh0000000000"])
  expect(refreshes).toBe(1)
  expect(secrets.all.get("device-token")).toBe("c".repeat(64))
  expect(await auth.status()).toMatchObject({ state: "signed-in" })
})

test("a refresh GitHub refuses forgets GitHub's tokens alone: raea's sign-in stays", async () => {
  const secrets = await nearExpiry("ghr_dead0123456789")
  const auth = signIn(secrets)
  expect(await auth.github()).toBeNull()
  expect(secrets.all.has("github-token")).toBe(false)
  expect(secrets.all.has("github-refresh")).toBe(false)
  expect(secrets.all.get("device-token")).toBe("c".repeat(64))
  const kept = JSON.parse(readFileSync(process.env.RAEA_ACCOUNT!, "utf8"))
  expect(kept).toMatchObject({ user: { id: "u-1" }, device: "dev-1" })
  expect(kept.githubExpires).toBeUndefined()
  expect(await auth.status()).toMatchObject({ state: "signed-in" })
  // and with no GitHub token left, there's nothing to refresh
  expect(await auth.github()).toBeNull()
})

test.runIf(process.platform === "darwin")("the Keychain keeps a token and refuses what isn't one", async () => {
  const k = keychain(`raea-test-${process.pid}`)
  try {
    await k.set("device-token", "b".repeat(64))
    expect(await k.get("device-token")).toBe("b".repeat(64))
    await expect(k.set("device-token", "x -w y; rm")).rejects.toThrow(/not a token/)
  } finally {
    await k.delete("device-token")
  }
  expect(await k.get("device-token")).toBeNull()
})
