// Onboarding's state and events on this computer (raea docs/onboarding.feature OB-0, OB-E5, OB-M), and signing in by raea's
// device link ("I started on the web", OB-L). The page asks through POST /host/onboard (onboard.ts):
//   load                    -> {state, firstRun, signedIn, required, plan, install, person?, starters: approved|all}
//                              required: raea.app asks for an account before anything (RAEA_SIGNIN=optional lifts it,
//                              =required sets it on a dev host); a fresh test account's sign-in (raea-api
//                              RAEA_ONBOARDING_FRESH) forgets this computer's copy of the run too
//   save {patch}            -> {state}   merged; kept in ~/.raea/onboarding.json, and in raea-api when signed in
//   event {name, step?, data?}           -> {kept}   the funnel: raea-api's, by account or by this install's random id
//   link-start              -> {code, url, expires}   a link code, its page opened in the browser by the page
//   link-start {provider}   -> {url, expires}         Google's or Apple's sign-in in the browser, ending at this computer's
//                                                     loopback address with a code only this host redeems
//                                                     (desktop-signin.ts): no code shown, nothing to press but sign-in
//   link-status             -> {state: waiting|signed-in|failed, error?}
// Signed out, state lives on this computer only; signing in uploads it once (the account's own state wins where both have a
// step), so nothing is asked twice. firstRun: no finished onboarding here or on the account, the account isn't one that
// worked before onboarding shipped, and raea.app is the one asking (RAEA_APP_BUNDLE) or RAEA_ONBOARDING=1; with
// RAEA_ONBOARDING=skip never. A dev host and the e2e runs see no onboarding unless asked. Load waits on raea-api for
// LOAD_MS at most; when it doesn't answer, a signed-in Mac that set itself up, finished here, or last heard its account
// had finished (accounts_done) opens into the app.
// Events from a signed-out install go out only while counting is on (state.counting !== false, Settings -> Diagnostics).

import { randomUUID } from "node:crypto"
import { hostname } from "node:os"
import { API, keepTrouble, keychain, readAccount, writeAccount, type Secrets } from "./auth.ts"
import { readState, saveState } from "./onboard.ts"
import { desktopSignIn, type Signed } from "./desktop-signin.ts"
import type { Link } from "./wire.ts"
import { OS, osWords } from "../src/lib/machine.ts"
import { installedApp } from "./installed.ts"
import { machineId } from "./machine.ts"

export type State = {
  step?: string
  path?: string
  answers?: Record<string, unknown>
  done_at?: number | null
  /** when this computer set itself up from the web's answers (its AI connected, its first project made): this computer only */
  mac_setup_at?: number | null
  install?: string
  counting?: boolean
  uploaded?: boolean
  /** the accounts (by user id) that raea-api last said have finished onboarding, on raea.io, in the app or from before
   *  onboarding shipped: what load goes by for an account when raea-api doesn't answer */
  accounts_done?: string[]
}

type Remote = { state: State | null; plan?: string; existing?: boolean; fresh?: boolean; here: State }

/** How long load waits on raea-api, all told. It used to wait 15 s, with the window on its loading shapes all that
 *  time, whenever raea-api hung (a captive network, a blocked country). */
export const LOAD_MS = 4_000

/** Why a request got no answer at all, in a person's words with the code after: Node's fetch fails with "fetch failed"
 *  and the reason in its cause (a DNS miss, a refused or reset connection, an untrusted certificate), or a timeout. */
export function netTrouble(e: unknown): string {
  const err = e as { name?: string; message?: string; cause?: { code?: string; message?: string }; system?: string }
  const why = node(err)
  // macOS's own connection was tried too (net-system.ts) and failed: what it said, after Node's reason
  return err?.system ? `${why}; macOS's own connection said: ${err.system}` : why
}

function node(err: { name?: string; message?: string; cause?: { code?: string; message?: string } }): string {
  if (err?.name === "TimeoutError" || err?.name === "AbortError") return "no answer in 15 s"
  const code = err?.cause?.code ?? ""
  if (/^(ENOTFOUND|EAI_AGAIN)$/.test(code)) return `it couldn't look up raea.io's address, ${code}`
  if (/^(ECONNREFUSED|ECONNRESET|EPIPE|UND_ERR_SOCKET)$/.test(code)) return `the connection was cut, ${code}`
  if (/^(ETIMEDOUT|ENETUNREACH|EHOSTUNREACH|UND_ERR_CONNECT_TIMEOUT)$/.test(code)) return `no route to raea.io, ${code}`
  if (/CERT|SELF_SIGNED|UNABLE_TO_VERIFY|ERR_TLS/.test(code)) return osWords(`raea.io's certificate wasn't trusted, so something sits between this Mac and raea.io, ${code}`)
  // TLS that isn't TLS: something on the way answered in raea.io's place, a proxy or a network's block page
  if (/^ERR_SSL_|^EPROTO$/.test(code)) return osWords(`something on this Mac's network answered in raea.io's place, ${code}`)
  return code || err?.cause?.message || err?.message || "no answer"
}

export function account(o: { token: () => Promise<string | null>; secrets?: Secrets; fetch?: typeof fetch } = { token: async () => null }) {
  const go = o.fetch ?? fetch
  /** why the last call to raea-api got no answer at all (netTrouble), for the message the person reads */
  let unreached = ""
  async function api(method: string, path: string, body?: unknown, token?: string | null, signal: AbortSignal = AbortSignal.timeout(15_000)) {
    const r = await go(`${API()}${path}`, {
      method,
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    }).catch((e: unknown) => {
      unreached = netTrouble(e)
      console.warn(`[account] ${method} ${path}: ${unreached}`)
      return null
    })
    if (!r) return null
    const j = (await r.json().catch(() => ({}))) as Record<string, unknown>
    return { status: r.status, json: j }
  }

  async function local(): Promise<State> {
    const s = (await readState()) as State
    if (!s.install) return saveState({ ...s, install: randomUUID() }) as Promise<State>
    return s
  }

  /** The account's onboarding, merged with this computer's the first time after signing in; whether the account has
   *  finished is kept here (accounts_done) each time raea-api says. */
  async function remote(token: string, here: State, user?: string): Promise<Remote | null> {
    const by = AbortSignal.timeout(LOAD_MS)
    const r = await api("GET", "/v1/onboarding", undefined, token, by)
    if (!r || r.status !== 200) return null
    let { state, plan, existing, fresh } = r.json as Remote
    // a fresh test account with nothing saved yet: this computer's earlier run is forgotten, not uploaded into it
    if (fresh && !state) here = (await saveState({ install: here.install, counting: here.counting, uploaded: true })) as State
    if (!here.uploaded && (here.step || here.answers)) {
      const up = await api("PUT", "/v1/onboarding", { step: state?.step ?? here.step, path: state?.path ?? here.path, answers: { ...(here.answers ?? {}), ...(state?.answers ?? {}) }, ...(state?.done_at ?? here.done_at ? { done: true } : {}) }, token, by)
      if (up?.status === 200) state = (up.json as { state: State }).state
      // an upload cut off by load's wait is tried again on the next load, not marked done
      if (up) here = (await saveState({ ...here, uploaded: true })) as State
    }
    if (user) here = await keepDone(here, user, !!(state?.done_at || existing))
    return { state, plan, existing, fresh, here }
  }

  /** this computer's copy of whether an account has finished onboarding, written only when it changes */
  async function keepDone(here: State, user: string, done: boolean): Promise<State> {
    const ids = here.accounts_done ?? []
    if (ids.includes(user) === done) return here
    return (await saveState({ ...here, accounts_done: done ? [...ids, user] : ids.filter((id) => id !== user) })) as State
  }

  // this computer's state is read, merged and written one save at a time: About you saves on every click, and two saves
  // reading the same file at once lost one's answers
  let writing: Promise<unknown> = Promise.resolve()
  function locally<T>(f: () => Promise<T>): Promise<T> {
    const run = writing.then(f)
    writing = run.catch(() => undefined)
    return run
  }

  /** the desktop app (on any system: installed.ts) is used signed in; a dev host or an e2e run only when it asks */
  const required = () => process.env.RAEA_SIGNIN === "required" || (installedApp() && process.env.RAEA_SIGNIN !== "optional")
  const wanted = () => process.env.RAEA_ONBOARDING !== "skip" && (installedApp() || process.env.RAEA_ONBOARDING === "1")

  let link: Link | null = null
  let cancel: (() => void) | null = null
  const deviceName = () => hostname().replace(/\.local$/, "")

  /** a device token taken: kept in the keychain, the account written beside it */
  async function keep(t: Signed) {
    await (o.secrets ?? keychain()).set("device-token", t.token)
    await writeAccount({ user: { ...t.user, login: (await readAccount())?.user.login ?? t.user.email }, device: t.device })
  }

  return {
    async load() {
      const token = await o.token()
      const user = token ? (await readAccount())?.user : undefined
      const r = token ? await locally(async () => remote(token, await local(), user?.id)) : null
      const here = r?.here ?? (await locally(local))
      const state: State = { ...here, ...(r?.state ?? {}), install: here.install, counting: here.counting }
      // raea-api not answering (down, a 503, hanging, offline, blocked): signed in, this computer goes by what it has.
      // It set itself up from raea.io's answers, finished the in-app run, or last heard the account had finished.
      // Without this, a finished Mac opened into onboarding's in-app run, and its funnel counted a first run.
      // mac_setup_at only counts while raea-api is silent: another account signed in here still finishes on raea.io.
      const done = !!(state.done_at || r?.existing || (!r && token && (here.mac_setup_at || here.done_at || (user && here.accounts_done?.includes(user.id)))))
      // the person, for "<name>'s studio" when there's no site; every starter, approved or not, only when the host says
      const person = user?.login
      // onboarding happens on raea.io (Shane, 11-08): signed in, "web" while the account hasn't finished it there, then
      // "mac" until this computer has set itself up from its answers; a Mac that finished the old in-app run (done_at here)
      // or an account from before onboarding is set up already
      const setup = !wanted() || !token || !r ? null : !done ? "web" : here.mac_setup_at || here.done_at || r.existing ? null : "mac"
      return { state, firstRun: wanted() && !done, signedIn: !!token, required: required(), plan: r?.plan ?? "free", install: here.install, person, starters: process.env.RAEA_STARTERS === "all" ? "all" : "approved", setup }
    },
    async save(patch: State) {
      const { here, answers, next } = await locally(async () => {
        const here = await local()
        const answers = { ...(here.answers ?? {}), ...(patch.answers ?? {}) }
        const next: State = { ...here, ...patch, answers }
        await saveState(next as Record<string, unknown>)
        return { here, answers, next }
      })
      const token = await o.token()
      if (token) {
        // done only ever goes up from here: a Mac that hasn't finished must not undo the account's finish on raea.io
        const r = await api("PUT", "/v1/onboarding", { step: next.step, path: next.path, answers, ...(next.done_at ? { done: true } : {}) }, token)
        if (r?.status === 200) return { state: { ...next, ...(r.json as { state: State }).state, install: here.install } }
      }
      return { state: next }
    },
    async event(e: { name: string; step?: string; data?: Record<string, unknown> }) {
      const token = await o.token()
      if (token) {
        const r = await api("POST", "/v1/onboarding/events", { events: [e] }, token)
        return { kept: (r?.json.kept as number) ?? 0 }
      }
      const here = await local()
      if (here.counting === false) return { kept: 0 }
      const r = await api("POST", "/onboarding/events", { install: here.install, events: [e] })
      return { kept: (r?.json.kept as number) ?? 0 }
    },
    /** Signing in: with Google or Apple, their sign-in handing back to this computer (desktop-signin.ts); without one,
     *  raea's device link, a code for app.raea.io/link asked about until it's linked. */
    async linkStart(provider?: "google" | "apple") {
      cancel?.()
      cancel = null
      if (provider) {
        const s = await desktopSignIn({ api: API(), provider, deviceName: deviceName(), fetch: o.fetch })
        const mine = { state: "waiting" as const }
        link = mine
        cancel = s.cancel
        // a token that can't be kept (no keychain, a refused write) fails the step too, never leaves it waiting
        s.done.then(keep).then(
          () => void (link === mine && (link = { state: "signed-in" })),
          (e: Error) => void (link === mine && e.message !== "cancelled" && (link = { state: "failed", error: keepTrouble(e) })),
        )
        return { url: s.url, expires: s.expires }
      }
      // a connection that fails outright is tried again twice, a second apart then two, before the person is told why:
      // one user's Mac never reached raea-api at all (bug_17efedaf6cf94a75, 11-14: every /auth/link/code raea-api saw
      // that hour answered 200), and "no answer" was all the step said
      let r = await api("POST", "/auth/link/code", { device_name: deviceName() })
      for (let wait = 1000; !r && wait <= 2000; wait *= 2) {
        await new Promise((ok) => setTimeout(ok, wait))
        r = await api("POST", "/auth/link/code", { device_name: deviceName() })
      }
      if (!r) throw new Error(osWords(`This Mac couldn't reach raea.io (${unreached || "no answer"}). If a VPN, a proxy or a firewall app${OS === "mac" ? " (Little Snitch, LuLu)" : ""} is on, let raea through, then try again.`))
      if (r.status !== 200) throw new Error(`raea.io didn't give a link code (it answered ${r.status}). Try again in a moment.`)
      const { device_code, user_code, verification_uri_complete, expires_in, interval } = r.json as { device_code: string; user_code: string; verification_uri_complete: string; expires_in: number; interval: number }
      const mine = { state: "waiting" as const }
      link = mine
      const until = Date.now() + expires_in * 1000
      // a linked token the keychain won't keep (macOS's prompt cancelled, no login keychain) fails the link with a
      // reason: uncaught, it left the step waiting the whole 15 minutes with nothing said (Shane 11-14: "i get a
      // passkey prompt and no signin")
      void (async () => {
        while (link === mine && Date.now() < until) {
          await new Promise((ok) => setTimeout(ok, interval * 1000))
          if (link !== mine) return
          const t = await api("POST", "/auth/link/token", { device_code, machine: await machineId().catch(() => undefined) })
          if (!t || t.status === 202) continue
          if (t.status !== 200) return void (link = { state: "failed", error: (t.json.message as string) ?? `raea answered ${t.status}` })
          await keep(t.json as Signed)
          if (link === mine) link = { state: "signed-in" }
          return
        }
        if (link === mine) link = { state: "failed", error: "The code expired after 15 minutes. Get a new code to try again." }
      })().catch((e: Error) => void (link === mine && (link = { state: "failed", error: keepTrouble(e) })))
      return { code: user_code, url: verification_uri_complete, expires: until }
    },
    linkStatus: () => link ?? { state: "failed", error: "No link code was asked for." },
  }
}
