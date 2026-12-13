// Signing in to raea with GitHub, by its device flow through raea-api (~/raea apps/site/api src/auth.ts): start() asks
// for a code and opens github.com/login/device, then the host asks the API every few seconds until the person has
// entered it, and keeps what comes back in the macOS Keychain (service "raea", RAEA_KEYCHAIN overrides): raea's device
// token as "device-token", and the person's GitHub token, for their repos, as "github-token" with its refresh token as
// "github-refresh" (raea's OAuth app's tokens expire in 8 hours; github() swaps the refresh token through the API
// before then). Who is signed in (user id, email, GitHub login, when the GitHub token expires: nothing secret) is
// ~/.raea/account.json. The engine never needs any of it: signing in is
// the feed's alone. RAEA_API names the API (https://api.raea.io).
//
// The page drives it through POST /host/auth {op: "start" | "status" | "signout"}; status() is what it shows, and the
// page asks for it while a code is up.

import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import path from "node:path"
import { store } from "./secret-store.ts"
import { OS } from "../src/lib/machine.ts"
import { machineId } from "./machine.ts"

export interface Account {
  user: { id: string; email: string; login: string }
  device: string
  /** when the GitHub token expires (ms); none when it doesn't */
  githubExpires?: number
}

export type AuthState =
  | { state: "signed-out" }
  | { state: "waiting"; code: string; url: string; expires: number }
  | { state: "signed-in"; account: Account }
  | { state: "failed"; error: string }

/** Where secrets go: the Keychain on a Mac, DPAPI-sealed files on Windows (secret-store.ts); a test hands in its own. */
export interface Secrets {
  get(name: string): Promise<string | null>
  set(name: string, value: string): Promise<void>
  delete(name: string): Promise<void>
}

export const API = () => (process.env.RAEA_API ?? "https://api.raea.io").replace(/\/$/, "")
const ACCOUNT = () => process.env.RAEA_ACCOUNT ?? path.join(homedir(), ".raea/account.json")
// tokens are hex or GitHub's [A-Za-z0-9_]; anything else is refused before it reaches the store
const TOKEN = /^[A-Za-z0-9_]{16,255}$/

/** This computer's own: "Mac" or "PC", for words a person reads. */
export const MACHINE = () => (process.platform === "win32" ? "PC" : "Mac")

/** raea's sign-in on this computer: the login Keychain on a Mac, DPAPI-sealed files on Windows (secret-store.ts). */
export function keychain(service = process.env.RAEA_KEYCHAIN ?? "raea"): Secrets {
  const s = store(service)
  return {
    get: s.get,
    async set(name, value) {
      if (!TOKEN.test(value)) throw new Error(`refusing to store ${name}: not a token`)
      await s.set(name, value)
    },
    delete: s.delete,
  }
}

async function post(route: string, body: unknown): Promise<{ status: number; json: any }> {
  // offline, DNS or a refused connection is status 0, said as such by trouble(); a hung API gives up after 20 s
  const res = await fetch(API() + route, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) }).catch(() => null)
  if (!res) return { status: 0, json: {} }
  return { status: res.status, json: await res.json().catch(() => ({})) }
}

/** What went wrong, in words the Settings page shows as they are: never a bare status code. */
export function trouble(r: { status: number; json: { message?: string; error?: string } }): string {
  const host = new URL(API()).host
  const said = r.json.message ?? r.json.error ?? ""
  if (r.status === 0) return `Can't reach ${host}. Check this ${MACHINE()}'s connection and try again.`
  if (/github: 429|rate.?limit/i.test(said) || r.status === 429) return "GitHub is limiting sign-in requests right now. Try again in a minute."
  if (/expired/i.test(said)) return "The code expired before it was entered. Start again for a new one."
  if (/access_denied|denied/i.test(said)) return "Sign-in was cancelled on GitHub. Start again when you're ready."
  if (r.status >= 500) return `${host} isn't answering properly (${r.status}${said ? `: ${said}` : ""}). Try again shortly.`
  return said || `${host} refused the request (${r.status}).`
}

/** A sign-in that couldn't be kept, in words: macOS refused the keychain write (its prompt cancelled or denied, or no
 *  login keychain to write to), or Windows' DPAPI did, else the error as it is. Every way in says the same
 *  (onboard-account.ts, signIn). */
export function keepTrouble(e: Error): string {
  if (/DPAPI/.test(e.message)) return `You signed in, but Windows wouldn't keep the sign-in. Try again. (${e.message.replace(/^Windows wouldn't keep the secret \(DPAPI\): /, "")})`
  return OS === "mac" && /security|keychain|SecKeychain/i.test(e.message)
    ? "You signed in, but this Mac's keychain wouldn't keep the sign-in. Try again, and allow raea if macOS asks."
    : e.message
}

const wait = (s: number) => new Promise((ok) => setTimeout(ok, s * 1000))

export const readAccount = () => readFile(ACCOUNT(), "utf8").then((s) => JSON.parse(s) as Account, () => null)
export async function writeAccount(a: Account) {
  await mkdir(path.dirname(ACCOUNT()), { recursive: true })
  await writeFile(ACCOUNT(), JSON.stringify(a, null, 2) + "\n")
}

/** GitHub's token fields from the API, stored: the token, its refresh token, and when it expires. */
async function keepGitHub(secrets: Secrets, g: { token: string; refresh_token?: string; expires_in?: number }): Promise<number | undefined> {
  await secrets.set("github-token", g.token)
  if (g.refresh_token) await secrets.set("github-refresh", g.refresh_token)
  return g.expires_in ? Date.now() + g.expires_in * 1000 : undefined
}

export function signIn(secrets: Secrets = keychain(), opts: { open?: (url: string) => void; device?: string } = {}) {
  let now: AuthState = { state: "signed-out" }
  let run = 0
  /** the GitHub refresh under way, which every ask during it waits on (github()) */
  let refreshing: Promise<string | null> | null = null

  /** GitHub's tokens forgotten, and when they'd expire: raea's device token and who is signed in stay */
  async function forgetGitHub(account: Account) {
    await secrets.delete("github-token")
    await secrets.delete("github-refresh")
    const { githubExpires: _, ...rest } = account
    await writeAccount(rest)
  }

  async function refreshGitHub(account: Account): Promise<string | null> {
    const refresh = await secrets.get("github-refresh")
    if (!refresh) return forgetGitHub(account).then(() => null)
    const r = await post("/auth/github/refresh", { refresh_token: refresh })
    if (r.status === 401) return forgetGitHub(account).then(() => null)
    if (r.status !== 200) throw new Error(r.json.message ?? `api: ${r.status}`)
    await writeAccount({ ...account, githubExpires: await keepGitHub(secrets, r.json) })
    return r.json.token
  }

  async function poll(id: number, deviceCode: string, interval: number) {
    while (id === run && now.state === "waiting" && Date.now() < now.expires) {
      await wait(interval)
      if (id !== run) return
      const r = await post("/auth/github/token", { device_code: deviceCode, device_name: opts.device ?? "feed", machine: await machineId().catch(() => undefined) })
      if (r.status === 202) { interval = Math.max(interval, r.json.interval ?? interval); continue }
      // a dropped connection mid-wait is asked again, not a failed sign-in: the code is still good until it expires
      if (r.status === 0) continue
      if (r.status !== 200) { now = { state: "failed", error: trouble(r) }; return }
      try {
        await secrets.set("device-token", r.json.token)
        const account: Account = { user: r.json.user, device: r.json.device, githubExpires: await keepGitHub(secrets, r.json.github) }
        await writeAccount(account)
        now = { state: "signed-in", account }
      } catch (e) {
        now = { state: "failed", error: keepTrouble(e as Error) }
      }
      return
    }
    if (id === run && now.state === "waiting") now = { state: "failed", error: "The code expired before it was entered. Start again for a new one." }
  }

  return {
    /** Asks for a code and starts asking the API for the token; opens GitHub's page when given a way to. */
    async start(): Promise<AuthState> {
      const r = await post("/auth/github/code", {})
      if (r.status !== 200) return (now = { state: "failed", error: trouble(r) })
      const id = ++run
      now = { state: "waiting", code: r.json.user_code, url: r.json.verification_uri, expires: Date.now() + r.json.expires_in * 1000 }
      opts.open?.(r.json.verification_uri)
      void poll(id, r.json.device_code, r.json.interval ?? 5)
      return now
    },
    async status(): Promise<AuthState> {
      if (now.state === "waiting" || now.state === "failed") return now
      const token = await secrets.get("device-token")
      const account = token ? await readAccount() : null
      return (now = account ? { state: "signed-in", account } : { state: "signed-out" })
    },
    /** Drops a code that's up (nothing was stored yet). */
    async cancel(): Promise<AuthState> {
      run++
      now = { state: "signed-out" }
      return this.status()
    },
    /** Signs this computer out: raea-api revokes its token (11-26: it used to only be forgotten here, so the account
     *  kept a signed-in computer for every sign-in), then the keychain forgets it. Offline, it's forgotten here alone;
     *  signing in again on this computer reuses its device either way (machine.ts). */
    async signOut(): Promise<AuthState> {
      run++
      const token = await secrets.get("device-token")
      if (token) await fetch(API() + "/auth/signout", { method: "POST", headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) }).catch(() => null)
      await secrets.delete("device-token")
      await secrets.delete("github-token")
      await secrets.delete("github-refresh")
      await rm(ACCOUNT(), { force: true })
      return (now = { state: "signed-out" })
    },
    /** raea's device token, for the host's calls to the API. */
    token: () => secrets.get("device-token"),
    /** The person's GitHub token, refreshed first when it expires within a minute; null when there's none (or GitHub's
     *  sign-in ran out). Only ever GitHub's: raea's own sign-in is never touched here. It used to sign this Mac out of
     *  raea when a refresh came back 401, and GitHub's refresh tokens are good for one swap, so two asks a minute from
     *  expiry (repo.ts's sharing and its commit at once) swapped the same one twice, the second got bad_refresh_token,
     *  and raea signed out (Shane 11-17: "logins sometimes break make me redo onboarding"). One refresh at a time now,
     *  and a refresh GitHub refuses forgets GitHub's tokens alone. */
    async github(): Promise<string | null> {
      const account = await readAccount()
      const token = await secrets.get("github-token")
      if (!account || !token || !account.githubExpires || account.githubExpires - Date.now() > 60_000) return token
      refreshing ??= refreshGitHub(account).finally(() => (refreshing = null))
      return refreshing
    },
  }
}
