import { readFileSync, writeFileSync } from "node:fs"
import os from "node:os"
import type { Recorded } from "./bridge.ts"

// A recording made fit to keep in git as a replay fixture: node host/acp/fixture.ts REC.jsonl OUT.jsonl CWD. What the
// agent says about the person's account (_auth notifications) and the commands it lists (their own skills) are dropped,
// as is the model's usage; the working folder, the home folder and any email address are replaced. What's dropped is
// only what the agent sent unasked, so the replay still matches every message the client sends.

const [from, to, cwd] = process.argv.slice(2)
const DROP = new Set(["available_commands_update", "usage_update"])
const keep = (r: Recorded) => {
  if (r.dir !== "in") return true
  const m = r.msg as { method?: string; params?: { update?: { sessionUpdate?: string } } }
  if (m.method?.startsWith("_auth/")) return false
  return !(m.method === "session/update" && DROP.has(m.params?.update?.sessionUpdate ?? ""))
}
// an agent that streams a tool's arguments sends the folder in pieces, so every prefix of it goes too, longest first
const prefixes = Array.from({ length: cwd.length - 5 }, (_, i) => cwd.slice(0, cwd.length - i))
const scrub = (s: string) =>
  prefixes
    .reduce((t, p) => t.split(p).join("/work"), s)
    .split(os.homedir())
    .join("/home")
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "person@example.com")
const lines = readFileSync(from, "utf8").trim().split("\n").map((l) => JSON.parse(l) as Recorded)
writeFileSync(to, lines.filter(keep).map((r) => scrub(JSON.stringify(r))).join("\n") + "\n")
