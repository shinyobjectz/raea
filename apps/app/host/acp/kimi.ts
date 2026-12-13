// Kimi Code's own files, read and never written: which of Kimi's two account systems a login should sign in at, and the
// hosts its login talks to. Its home is KIMI_CODE_HOME, else ~/.kimi-code: config.toml (the provider Kimi signed in
// with: its API's base_url and its login's oauth_host), `region` (the system its installer guessed) and credentials/.
import { readFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { readPrefs, writePref } from "../app-prefs.ts"
import type * as Wire from "../wire.ts"

/** Kimi's two account systems: kimi.ai ("global", outside mainland China) and kimi.com ("mainland-cn"), as its CLI
 *  names them (kimi login --help); an account exists on one only. */
export type KimiRegion = Wire.KimiRegion
export const isKimiRegion = (v: unknown): v is KimiRegion => v === "global" || v === "mainland-cn"

/** Kimi Code's home for an environment (the agent's, when it has one of its own). */
export const kimiHome = (env: Record<string, string | undefined> = process.env) => env.KIMI_CODE_HOME || path.join(env.HOME || os.homedir(), ".kimi-code")

export interface KimiConfig {
  /** the API Kimi's sessions call: https://api.kimi.ai/coding/v1 or https://api.kimi.com/coding/v1 */
  baseUrl?: string
  /** where its login gets and refreshes tokens: https://auth.kimi.ai or https://auth.kimi.com */
  oauthHost?: string
  /** the name its token is kept under (oauth/kimi-code, oauth/kimi-code-env-…) */
  oauthKey?: string
  /** a login finished once: Kimi keeps signing in at the system its provider names */
  pinned: boolean
}

const PROVIDER = "providers/managed:kimi-code"

/** What config.toml says about Kimi's own provider; {pinned: false} when there's no file or no login in it. */
export function kimiConfig(home = kimiHome()): KimiConfig {
  let text: string
  try {
    text = readFileSync(path.join(home, "config.toml"), "utf8")
  } catch {
    return { pinned: false }
  }
  const t = tables(text)
  const p = t.get(PROVIDER) ?? {}
  const o = t.get(`${PROVIDER}/oauth`)
  return { baseUrl: p.base_url || undefined, oauthHost: o?.oauth_host || undefined, oauthKey: o?.key || undefined, pinned: !!o }
}

/** The string values of a TOML file's tables, by their dotted name with its parts joined by "/" (quotes taken off):
 *  enough of TOML for Kimi's config, which is flat tables of strings. */
export function tables(text: string): Map<string, Record<string, string>> {
  const out = new Map<string, Record<string, string>>([["", {}]])
  let at = out.get("")!
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    const head = /^\[\s*([^[\]]+?)\s*\]\s*(#.*)?$/.exec(line)
    if (head) {
      const name = [...head[1].matchAll(/"((?:[^"\\]|\\.)*)"|'([^']*)'|([A-Za-z0-9_-]+)/g)].map((m) => m[1] ?? m[2] ?? m[3]).join("/")
      at = out.get(name) ?? {}
      out.set(name, at)
      continue
    }
    const kv = /^([A-Za-z0-9_-]+)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|'([^']*)')\s*(#.*)?$/.exec(line)
    if (kv) at[kv[1]] = kv[2] !== undefined ? kv[2].replace(/\\(["\\])/g, "$1") : kv[3]
  }
  return out
}

/** The account system a Kimi host belongs to: kimi.ai's or kimi.com's; none for any other. */
export function regionOfHost(url?: string): KimiRegion | undefined {
  let host = ""
  try {
    host = new URL(url ?? "").hostname
  } catch {
    return undefined
  }
  if (/(^|\.)kimi\.ai$/.test(host)) return "global"
  if (/(^|\.)kimi\.com$/.test(host)) return "mainland-cn"
  return undefined
}

/** The region file Kimi's installer writes: its guess from the device, not the account's system (a Mac signed in at
 *  kimi.ai can say mainland-cn here), so it counts only when there's nothing better. */
export function regionMarker(home = kimiHome()): KimiRegion | undefined {
  try {
    const v = readFileSync(path.join(home, "region"), "utf8").trim()
    return isKimiRegion(v) ? v : undefined
  } catch {
    return undefined
  }
}

/** Mainland China's system by the device's timezone or language, else kimi.ai's (the same guess Your AI's question
 *  starts on: src/onboarding/steps/AI.tsx kimiRegion). */
export function likelyRegion(tz = Intl.DateTimeFormat().resolvedOptions().timeZone ?? "", lang = process.env.LC_ALL || process.env.LANG || Intl.DateTimeFormat().resolvedOptions().locale || ""): KimiRegion {
  return /^Asia\/(Shanghai|Chongqing|Harbin|Urumqi|Kashgar)$/.test(tz) || /^zh[-_](CN|Hans)/i.test(lang) ? "mainland-cn" : "global"
}

/** The system the person said their account is on (Your AI's question, or Plugins' choice), kept in app-prefs. */
export const savedRegion = (): KimiRegion | undefined => {
  const v = readPrefs().kimiRegion
  return isKimiRegion(v) ? v : undefined
}
export const saveRegion = (r: KimiRegion) => writePref("kimiRegion", r)

export type RegionWhy = Wire.KimiRegionAnswer["why"]

/** Where a Kimi login signs in, and why:
 *   asked   the person picked it for this login
 *   pinned  Kimi signed in once, and its config names the system (none when its host is neither: Kimi keeps its own)
 *   saved   the person's earlier pick
 *   marker  Kimi's installer's guess (~/.kimi-code/region)
 *   set     RAEA_KIMI_REGION
 *   guess   the device's timezone or language
 *  A bare `kimi login` keeps whatever system Kimi is pinned to and otherwise goes to kimi.com, so a Kimi raea installed
 *  fresh is always given one; a pinned one gets its own system by name, which a marker saying otherwise can't move. */
export function kimiRegion(asked?: KimiRegion, home = kimiHome(), env: Record<string, string | undefined> = process.env): Wire.KimiRegionAnswer {
  if (asked) return { region: asked, why: "asked" }
  const cfg = kimiConfig(home)
  if (cfg.pinned) return { region: regionOfHost(cfg.oauthHost) ?? regionOfHost(cfg.baseUrl), why: "pinned" }
  const saved = savedRegion()
  if (saved) return { region: saved, why: "saved" }
  const marker = regionMarker(home)
  if (marker) return { region: marker, why: "marker" }
  if (isKimiRegion(env.RAEA_KIMI_REGION)) return { region: env.RAEA_KIMI_REGION, why: "set" }
  return { region: likelyRegion(), why: "guess" }
}
