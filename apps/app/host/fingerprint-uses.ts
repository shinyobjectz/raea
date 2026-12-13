// What agents have really done with the fingerprint and the rules (Shane 11-16: "how/when is the agent running the
// fingerprints model or training it or managing the data. im not entirely sure ive ever seen an agent use it"), read
// from the sessions the app keeps (~/.raea/sessions, sessions.ts): every tool call that ran `raea fingerprint VERB`
// or called a rules tool, counted once by its call's id. Each file is read once, then only what
// was added to it since, so the page can ask whenever it opens.
import { closeSync, existsSync, openSync, readdirSync, readSync, statSync } from "node:fs"
import path from "node:path"
import { fingerprintVerbs } from "../src/fingerprint/score.ts"
import { SESSIONS_DIR } from "./sessions.ts"

export interface Uses {
  /** calls that ran a fingerprint verb, by verb (score, which, teach…) */
  verbs: Record<string, number>
  /** rules tools and taste checks, by name */
  rules: Record<string, number>
  /** chats that did any of it */
  chats: number
  /** when the newest of those chats was last written */
  last?: string
}

interface Seen {
  size: number
  /** call id → what it did */
  acts: Map<string, string>
  rest: string
}
const seen = new Map<string, Seen>()

/** What one tool call did, when it's one of these: "fp:score", "rules:rule_add". */
export function actOf(u: { title?: unknown; rawInput?: unknown }): string[] {
  const input = u.rawInput && typeof u.rawInput === "object" ? (u.rawInput as Record<string, unknown>) : {}
  const cmd = typeof input.command === "string" ? input.command : ""
  const title = typeof u.title === "string" ? u.title : ""
  const out = fingerprintVerbs(cmd).map((v) => `fp:${v.verb}`)
  const tool = /(?:^|__)(rules_read|rule_add|rule_check)\b/.exec(title)?.[1]
  if (tool) out.push(`rules:${tool}`)
  return out
}

function scan(file: string, s: Seen) {
  const size = statSync(file).size
  if (size < s.size) Object.assign(s, { size: 0, acts: new Map(), rest: "" })
  if (size === s.size) return
  const fd = openSync(file, "r")
  try {
    const buf = Buffer.alloc(4 << 20)
    let at = s.size
    while (at < size) {
      const n = readSync(fd, buf, 0, Math.min(buf.length, size - at), at)
      if (!n) break
      at += n
      const lines = (s.rest + buf.toString("utf8", 0, n)).split("\n")
      s.rest = lines.pop() ?? ""
      for (const l of lines) {
        if (!/fingerprint|rule_add|rule_check|rules_read/.test(l)) continue
        try {
          const u = JSON.parse(l) as { sessionUpdate?: string; toolCallId?: string; title?: unknown; rawInput?: unknown }
          if ((u.sessionUpdate !== "tool_call" && u.sessionUpdate !== "tool_call_update") || !u.toolCallId) continue
          const acts = actOf(u)
          if (acts.length) s.acts.set(u.toolCallId, acts.join(" "))
        } catch {
          // a line cut off mid-write is read whole next time
        }
      }
    }
    s.size = at
  } finally {
    closeSync(fd)
  }
}

/** Every agent's fingerprint and rules work so far, from the kept sessions. */
export function uses(dir = SESSIONS_DIR()): Uses {
  const out: Uses = { verbs: {}, rules: {}, chats: 0 }
  if (!existsSync(dir)) return out
  let last = 0
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".jsonl"))) {
    const file = path.join(dir, f)
    const s = seen.get(file) ?? { size: 0, acts: new Map(), rest: "" }
    seen.set(file, s)
    try {
      scan(file, s)
    } catch {
      continue
    }
    if (!s.acts.size) continue
    out.chats++
    last = Math.max(last, statSync(file).mtimeMs)
    for (const acts of s.acts.values())
      for (const a of acts.split(" ")) {
        const [k, v] = a.split(":")
        const into = k === "fp" ? out.verbs : out.rules
        into[v] = (into[v] ?? 0) + 1
      }
  }
  if (last) out.last = new Date(last).toISOString()
  return out
}
