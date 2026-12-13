import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

// The agent adapters that ship inside the app (bundle-agents.mjs puts them beside host.mjs at a build, in agents/),
// so a first turn needs no download from npm. In the two weeks to 11-29 about two people in three never got a turn, at
// the same rate on Windows, Mac and Linux, and what failed most was this download: `npx -y PKG` behind a proxy, a
// corporate certificate, an antivirus holding a file, a home folder npm couldn't write. An adapter here is started by
// the app's own Node with its script, no npm and no shell. The registry's newer version still comes, in the
// background, for the next start (registry.ts spawnOf).
//
//   agents/agents.json   {"agents": {"claude-acp": {"package": "@scope/name@1.2.3", "entry": "claude-acp/node_modules/.../index.js"}}}

export interface Bundled {
  /** the package spec it was built from, as the registry writes one (name@version) */
  package: string
  /** its script, for Node */
  entry: string
}

/** Where the app's bundled adapters are: RAEA_BUNDLED_AGENTS, else agents/ beside this file (host.mjs in an app). */
export const bundledDir = (env: Record<string, string | undefined> = process.env) => env.RAEA_BUNDLED_AGENTS ?? path.join(path.dirname(fileURLToPath(import.meta.url)), "agents")

/** The adapter the app carries for an agent, when it carries one whose script is really there. */
export function bundledAgent(id: string, dir = bundledDir()): Bundled | undefined {
  let list: { agents?: Record<string, { package?: unknown; entry?: unknown }> }
  try {
    list = JSON.parse(readFileSync(path.join(dir, "agents.json"), "utf8"))
  } catch {
    return undefined
  }
  const a = list.agents?.[id]
  if (!a || typeof a.package !== "string" || typeof a.entry !== "string") return undefined
  const entry = path.resolve(dir, a.entry)
  // never a script outside the folder, whatever the list says
  if (!entry.startsWith(path.resolve(dir) + path.sep) || !existsSync(entry)) return undefined
  return { package: a.package, entry }
}

/** The ids of the adapters the app carries. */
export function bundledIds(dir = bundledDir()): string[] {
  try {
    const list = JSON.parse(readFileSync(path.join(dir, "agents.json"), "utf8")) as { agents?: Record<string, unknown> }
    return Object.keys(list.agents ?? {}).filter((id) => bundledAgent(id, dir))
  } catch {
    return []
  }
}
