import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"

// Content marked ready to publish: a video with where it's going, its caption (and any network's own), each network's
// fields, and how it did against each network's checks when it was marked. Kept on this machine (one JSON file, mode
// 600) until it's scheduled or unmarked; the calendar's Ready list is these. Marking ready never posts anything.

export interface Ready {
  key: string
  source: Record<string, unknown>
  caption: string
  targets: { connection: string; network: string; caption?: string; fields?: Record<string, unknown> }[]
  /** per network: pass, warn or fail when it was marked */
  checks: Record<string, "pass" | "warn" | "fail">
  /** who marked it: a person, or an agent's draft waiting for a person */
  by: "person" | "agent"
  at: number
}

const FILE = () => process.env.RAEA_PUBLISH_READY ?? path.join(homedir(), ".raea/publish/ready.json")
const KEY = /^[\w:./@-]{1,600}$/

export function readies(): Ready[] {
  try {
    return JSON.parse(readFileSync(FILE(), "utf8")) as Ready[]
  } catch {
    return []
  }
}

function save(all: Ready[]) {
  mkdirSync(path.dirname(FILE()), { recursive: true })
  writeFileSync(FILE(), JSON.stringify(all, null, 1), { mode: 0o600 })
  return all
}

export function markReady(b: unknown): Ready[] {
  const r = b as Partial<Ready> | null
  if (!r || typeof r.key !== "string" || !KEY.test(r.key)) throw new Error("Which content? A key is needed.")
  if (!r.source || typeof r.source !== "object") throw new Error("Ready content needs its video.")
  if (!Array.isArray(r.targets) || r.targets.length === 0) throw new Error("Pick at least one place it's ready for.")
  if (JSON.stringify(r).length > 64_000) throw new Error("That's too much to keep for one post.")
  const one: Ready = {
    key: r.key,
    source: r.source,
    caption: typeof r.caption === "string" ? r.caption : "",
    targets: r.targets.filter((t) => t && typeof t.connection === "string" && typeof t.network === "string"),
    checks: r.checks && typeof r.checks === "object" ? r.checks : {},
    by: r.by === "agent" ? "agent" : "person",
    at: Date.now(),
  }
  return save([one, ...readies().filter((x) => x.key !== one.key)].slice(0, 500))
}

export const unready = (key: string) => save(readies().filter((x) => x.key !== key))
