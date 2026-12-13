// The desktop app's settings of this computer, not of a browser: ~/.raea/app-prefs.json (RAEA_APP_PREFS), read by the host
// each time one is needed. Selectable layers (render-layers.ts) and Approve everything (acp/hub.ts) live here.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"
import type { ProviderPrefs } from "../src/model/types.ts"

export const PREFS_FILE = () => process.env.RAEA_APP_PREFS ?? path.join(homedir(), ".raea", "app-prefs.json")

export function readPrefs(): Record<string, unknown> {
  try {
    return JSON.parse(readFileSync(PREFS_FILE(), "utf8")) as Record<string, unknown>
  } catch {
    return {}
  }
}

/** Sets one, keeping the others; written whole and renamed into place, so a reader never sees half a file. */
export function writePref(key: string, value: unknown) {
  const file = PREFS_FILE()
  mkdirSync(path.dirname(file), { recursive: true })
  const part = `${file}.${process.pid}.part`
  writeFileSync(part, JSON.stringify({ ...readPrefs(), [key]: value }, null, 2))
  renameSync(part, file)
}

/** Approve everything (Shane 11-09: "always bypass permissions, no requests for permissions"): every permission an
 *  agent asks for is allowed by the host without asking the person, in every session, whatever it runs on. On unless
 *  the person turns it off in Settings → General. */
export const approveAllOn = () => readPrefs().approveAll !== false

export function approveAllSetting(on?: boolean): { on: boolean } {
  if (on !== undefined) writePref("approveAll", on)
  return { on: approveAllOn() }
}

/** Each AI's defaults on this computer, by its registry id (Settings → Agents → AIs, raea docs/agents.feature A7): the
 *  options, environment and extra arguments every session on it starts with, under an agent's own. */
export function providerPrefs(id: string): ProviderPrefs {
  const all = readPrefs().providers
  const p = all && typeof all === "object" ? (all as Record<string, unknown>)[id] : undefined
  return p && typeof p === "object" ? cleanPrefs(p) : {}
}

/** Sets an AI's defaults, whole; empty ones are dropped. */
export function setProviderPrefs(id: string, p: unknown): ProviderPrefs {
  if (!/^[a-z0-9][a-z0-9._-]*$/i.test(id)) throw new Error(`no AI ${id}`)
  const all = { ...((readPrefs().providers as Record<string, unknown> | undefined) ?? {}) }
  const clean = cleanPrefs(p)
  if (Object.keys(clean).length) all[id] = clean
  else delete all[id]
  writePref("providers", all)
  return clean
}

const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/

/** What's kept of an AI's defaults: options that are strings or booleans, environment with real names, arguments. */
export function cleanPrefs(p: unknown): ProviderPrefs {
  const o = (p && typeof p === "object" ? p : {}) as Record<string, unknown>
  const out: ProviderPrefs = {}
  const options = Object.entries((o.options as Record<string, unknown>) ?? {}).filter(([, v]) => typeof v === "string" || typeof v === "boolean") as [string, string | boolean][]
  if (options.length) out.options = Object.fromEntries(options)
  const env = Object.entries((o.env as Record<string, unknown>) ?? {}).filter(([k, v]) => ENV_NAME.test(k) && typeof v === "string") as [string, string][]
  if (env.length) out.env = Object.fromEntries(env)
  const args = Array.isArray(o.extraArgs) ? o.extraArgs.filter((a): a is string => typeof a === "string" && !!a.trim()) : []
  if (args.length) out.extraArgs = args
  return out
}
