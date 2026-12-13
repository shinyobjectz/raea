// Onboarding's state, wherever the page runs (raea docs/onboarding.feature OB-0): on the desktop the feed's host keeps
// it (host/onboard-account.ts: on this computer, and on the account when signed in); on the web, raea-api directly. Every
// call here resolves; a host or API that can't be reached means no onboarding rather than a broken first screen.

import { api, WEB } from "@/host"
import { host } from "./host"

export type Step = "welcome" | "signin" | "about" | "ai" | "agent" | "machine" | "workspace" | "project" | "connect" | "plan" | "landed" | "done"
export type Path = "desktop" | "web" | "not-mac" | "paid" | "signed-out"
export type Makes = "ads" | "social" | "motion" | "games" | "3d" | "other"

export interface Answers {
  makes?: Makes[]
  for?: "own" | "clients" | "company" | "game"
  team?: "solo" | "small" | "large"
  site?: string
  source?: string
  /** the AI picked in Your AI: a preset id (claude-acp, codex-acp, kimi, gemini) */
  agent?: string
  /** every AI connected in Your AI; `agent` is the main one */
  agents?: string[]
  /** the starter Your project made, and the workspace and channel it made */
  starter?: string
  workspace?: string
  channel?: string
  /** when Make it was pressed (ms), for the funnel's time to first item */
  made_at?: number
  platform?: string
  waitlist?: string
  /** a big footage folder added during Connect, read once onboarding is done (its source id) */
  footageLater?: string | null
}

export interface State {
  /** when this computer set itself up from raea.io's answers (host/onboard-account.ts setup) */
  mac_setup_at?: number | null
  step?: Step
  path?: Path
  answers?: Answers
  done_at?: number | null
  install?: string
  counting?: boolean
}

export interface Loaded {
  state: State
  firstRun: boolean
  signedIn: boolean
  /** raea.app is used signed in: signed out, only the way in shows (host/onboard-account.ts) */
  required?: boolean
  plan: string
  /** the signed-in person's name, for "<name>'s studio" */
  person?: string
  /** which starters can be offered: those Shane approved, or every one (RAEA_STARTERS=all) */
  starters?: "approved" | "all"
  /** signed in on raea.app: "web" until onboarding is finished on raea.io, then "mac" until this computer has set itself up */
  setup?: "web" | "mac" | null
}

const SKIP: Loaded = { state: {}, firstRun: false, signedIn: false, plan: "free" }

/** raea's helper can still be starting when the window opens: asked again for a few seconds before giving up. */
async function hostLoad(tries = 20): Promise<Loaded> {
  for (let i = 1; ; i++) {
    try {
      return await host<Loaded>("/host/onboard", { op: "load" })
    } catch (e) {
      if (i >= tries) throw e
      await new Promise((ok) => setTimeout(ok, 500))
    }
  }
}

export async function load(): Promise<Loaded> {
  try {
    if (!WEB) return await hostLoad()
    const r = await api("/v1/onboarding")
    if (!r.ok) return SKIP
    const j = (await r.json()) as { state: State | null; plan: string; existing: boolean }
    return { state: j.state ?? {}, firstRun: !j.existing && !j.state?.done_at, signedIn: true, plan: j.plan }
  } catch {
    return SKIP
  }
}

/** Saves a step's answers; answers merge into what's there. */
export async function save(patch: State): Promise<State> {
  try {
    if (!WEB) return (await host<{ state: State }>("/host/onboard", { op: "save", patch })).state
    const r = await api("/v1/onboarding", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...patch, done: patch.done_at ? true : undefined }) })
    return r.ok ? ((await r.json()) as { state: State }).state : patch
  } catch {
    return patch
  }
}

/** One funnel event; never waited on, never fails the screen. */
export function event(name: string, step?: Step, data?: Record<string, unknown>) {
  const body = { name, step, data }
  const p = WEB ? api("/v1/onboarding/events", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ events: [body] }) }) : host("/host/onboard", { op: "event", ...body })
  void Promise.resolve(p).catch(() => {})
}
