// What a first open needs from this computer (raea docs/onboarding.feature OB-E1, OB-N): POST /host/onboard {op, ...}
//   app                 -> {bundle, inApplications, translocated, canMove}   where raea.app is running from
//   move                -> {moved, to}   raea.app copied into /Applications and started from there; this one closes
//   prefetch            -> {git, uv, registry: {state, error?}}   the tools a first run needs, fetched in the background
//                          from the host's start, so the AI step never waits on a 150 MB download it could have had
//   preflight           -> {checks: [{id, ok, error?, fix?}]}   what a first turn needs from this computer, each tried
//                          (preflight.ts); tried once at the app's start too, and its failures counted
//   load, save {patch}, event {name, step?, data?}, link-start, link-status: onboarding's state, the funnel and the
//                          link sign-in (onboard-account.ts)
//   ai-find, ai-connect {id, method?, region?}, ai-status {id}, ai-cancel {id}, ai-region, ai-code {id, code},
//                          ai-key {provider, key}, images, openrouter-signin, made-key {key}, fal-key {key}: Your AI and images (onboard-ai.ts)
// Move to Applications is what LetsMove does for Mac apps: a copy made with ditto (keeping the signature), its quarantine
// taken off so Gatekeeper doesn't translocate it again, the copy started and this window asked to close (window.pid,
// as Restart to update does). A copy outside a translocation is moved to the Trash once the new one is started.
// RAEA_NO_OPEN=1: nothing is started or closed, the copy is still made (tests point RAEA_APPLICATIONS at a folder).

import { providerPrefs, setProviderPrefs } from "./app-prefs.ts"
import { isKimiRegion } from "./acp/kimi.ts"
import { execFile } from "node:child_process"
import { existsSync } from "node:fs"
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import path from "node:path"
import { registry } from "./acp/registry.ts"
import { tool } from "./tools.ts"
import { account } from "./onboard-account.ts"
import { yourAI } from "./onboard-ai.ts"
import { installedApp } from "./installed.ts"
import { preflight, preflightEvent, type Check } from "./preflight.ts"
import { track } from "./telemetry.ts"

const APPLICATIONS = () => process.env.RAEA_APPLICATIONS ?? "/Applications"
const STATE = () => process.env.RAEA_ONBOARDING_FILE ?? path.join(homedir(), ".raea/onboarding.json")
const UPDATES = () => process.env.RAEA_UPDATE_DIR ?? path.join(homedir(), ".raea/update")

const run = (bin: string, args: string[]) =>
  new Promise<string>((ok, fail) => execFile(bin, args, { maxBuffer: 1 << 20 }, (e, out, err) => (e ? fail(new Error(`${path.basename(bin)}: ${String(err).trim() || e.message}`)) : ok(out))))

export interface Where {
  bundle: string | null
  inApplications: boolean
  translocated: boolean
  canMove: boolean
}

/** Where raea.app runs from (RAEA_APP_BUNDLE, set by its launch.sh); a dev host has no bundle and nothing to move. */
export function where(bundle = process.env.RAEA_APP_BUNDLE ?? null): Where {
  if (!bundle) return { bundle: null, inApplications: false, translocated: false, canMove: false }
  const inApplications = path.dirname(bundle) === APPLICATIONS() || bundle.startsWith(path.join(homedir(), "Applications") + "/")
  const translocated = bundle.includes("/AppTranslocation/")
  return { bundle, inApplications, translocated, canMove: !inApplications }
}

/** Copies the running raea.app into Applications and starts it there; the old one closes. */
export async function move(w = where()): Promise<{ moved: boolean; to: string }> {
  if (!w.bundle || !w.canMove) throw new Error("raea is already in Applications")
  const to = path.join(APPLICATIONS(), "raea.app")
  const staging = `${to}.moving`
  await rm(staging, { recursive: true, force: true })
  await run("/usr/bin/ditto", [w.bundle, staging])
  // a raea.app already there (an older download) goes to the Trash, not deleted
  if (existsSync(to)) await trash(to)
  await rename(staging, to)
  await run("/usr/bin/xattr", ["-dr", "com.apple.quarantine", to]).catch(() => {})
  if (process.env.RAEA_NO_OPEN === "1") return { moved: true, to }
  await run("/usr/bin/open", ["-n", to])
  if (!w.translocated) await trash(w.bundle).catch(() => {})
  const pid = Number(await readFile(path.join(UPDATES(), "window.pid"), "utf8").catch(() => ""))
  if (pid > 0) setTimeout(() => process.kill(pid, "SIGTERM"), 300)
  return { moved: true, to }
}

async function trash(p: string) {
  const bin = path.join(homedir(), ".Trash")
  await mkdir(bin, { recursive: true })
  await rename(p, path.join(bin, `${path.basename(p, ".app")} ${Date.now()}.app`))
}

type Fetch = { state: "waiting" | "ready" | "failed"; error?: string }

/** The first run's downloads, started once and read any time. */
export function prefetcher(o: { tool?: typeof tool; registry?: typeof registry } = {}) {
  const status: Record<string, Fetch> = { git: { state: "waiting" }, uv: { state: "waiting" }, registry: { state: "waiting" } }
  let started = false
  const track = (k: string, p: Promise<unknown>) =>
    p.then(
      () => (status[k] = { state: "ready" }),
      (e: Error) => (status[k] = { state: "failed", error: e.message }),
    )
  return {
    start() {
      if (started) return
      started = true
      const t = o.tool ?? tool
      void track("git", t("git"))
      void track("uv", t("uv"))
      void track("registry", (o.registry ?? registry)())
    },
    status: () => structuredClone(status),
  }
}

export async function readState(): Promise<Record<string, unknown>> {
  return JSON.parse(await readFile(STATE(), "utf8").catch(() => "{}"))
}

/** Written whole, then renamed over the old file: saves in flight at once (each About you click saves) used to
 *  interleave into a file that no longer parsed, and every load after failed. */
export async function saveState(state: Record<string, unknown>) {
  await mkdir(path.dirname(STATE()), { recursive: true })
  const part = `${STATE()}.${process.pid}.${Math.random().toString(36).slice(2)}.part`
  await writeFile(part, JSON.stringify(state, null, 2))
  await rename(part, STATE())
  return state
}

export function onboarding(o: { token: () => Promise<string | null> } = { token: async () => null }) {
  const fetches = prefetcher()
  const acct = account(o)
  const ai = yourAI()
  // the desktop app fetches from its first start (on any system: installed.ts); a dev host only when asked
  // (RAEA_PREFETCH=1), so tests stay offline
  if (installedApp() || process.env.RAEA_PREFETCH === "1") fetches.start()
  // this computer's own checks, tried once a start and kept; asked again by the page only when one failed
  let checks: Promise<Check[]> | null = null
  const checked = (again = false) => (checks = again || !checks ? preflight() : checks)
  if (installedApp()) void checked().then((c) => track("preflight", preflightEvent(c)), () => {})
  return {
    async ask(b: Record<string, unknown>): Promise<unknown> {
      switch (b.op) {
        case "app":
          return where()
        case "move":
          return move()
        case "prefetch":
          fetches.start()
          return fetches.status()
        case "preflight":
          return { checks: await checked(b.again === true) }
        case "load":
          return acct.load()
        case "save":
          if (!b.patch || typeof b.patch !== "object") throw new Error("save needs {patch}")
          return acct.save(b.patch as Record<string, unknown>)
        case "event":
          if (typeof b.name !== "string") throw new Error("event needs {name}")
          return acct.event({ name: b.name, step: b.step as string | undefined, data: b.data as Record<string, unknown> | undefined })
        case "link-start":
          return acct.linkStart(b.provider === "google" || b.provider === "apple" ? b.provider : undefined)
        case "link-status":
          return acct.linkStatus()
        case "ai-find":
          return ai.find(Array.isArray(b.ids) ? b.ids.filter((x): x is string => typeof x === "string") : undefined)
        case "ai-connect":
          if (typeof b.id !== "string") throw new Error("ai-connect needs {id}")
          return ai.connect(b.id, typeof b.method === "string" ? b.method : undefined, isKimiRegion(b.region) ? b.region : undefined)
        case "ai-models":
          if (typeof b.id !== "string") throw new Error("ai-models needs {id}")
          return ai.models(b.id)
        case "ai-prefs":
          if (typeof b.id !== "string") throw new Error("ai-prefs needs {id}")
          return { prefs: b.prefs === undefined ? providerPrefs(b.id) : setProviderPrefs(b.id, b.prefs) }
        case "ai-name-chat":
          if (typeof b.id !== "string" || typeof b.text !== "string" || !b.text.trim()) throw new Error("ai-name-chat needs {id, text}")
          return ai.nameChat(b.id, b.text)
        case "ai-status":
          return ai.status(String(b.id))
        case "ai-cancel":
          if (typeof b.id !== "string") throw new Error("ai-cancel needs {id}")
          return ai.cancel(b.id)
        case "ai-region":
          return ai.region()
        case "ai-code":
          return ai.code(String(b.id), String(b.code ?? ""))
        case "ai-key":
          return ai.key(String(b.provider), String(b.key ?? ""))
        case "images":
          return ai.images()
        case "openrouter-signin":
          return ai.openRouterStart()
        case "made-key":
          return ai.madeKey(String(b.key ?? ""))
        case "fal-key":
          return ai.falKey(String(b.key ?? ""))
        case "reset":
          // tests and a person trying it again (RAEA_ONBOARDING=1 only): this computer's onboarding forgotten
          if (process.env.RAEA_ONBOARDING !== "1") throw new Error("reset is for RAEA_ONBOARDING=1 runs")
          await rm(STATE(), { force: true })
          return { reset: true }
        default:
          throw new Error(`no onboard op ${String(b.op)}`)
      }
    },
  }
}
