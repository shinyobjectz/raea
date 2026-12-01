// The taste pack (docs/goal.feature MK47): every rule a project registers runs inside the loop. The person's, the
// workspace's and the project's taste lines (with their checks: raea's forms, raea's checks by name, a project's own
// .ts check such as a story check) and a person's signed asks are run by `raea check`, the instrument, over each
// composition's newest render; their findings become the goal check's, so none runs only when an agent remembers to.
// What needs a render that isn't there waits, and says so; it never fails the goal.
import { spawnSync } from "node:child_process"
import { check, found } from "raea/check"
import type { Job } from "../facts.ts"
import { RAEA, Unmet } from "../media.ts"

type Said = { check: string; level: "error" | "warn" | "note"; says: string; fix?: string | null; by?: string; about?: { name?: string }[] }
type Report = { unread?: Said[]; compositions?: { file: string; composition?: string; findings: Said[]; waits: { rule: string; for: string }[] }[]; asks?: unknown }

/** `raea check ROOT --no-render --json`, read; null when the instrument couldn't run */
export function tasteReport(root: string): Report | null {
  const r = spawnSync(RAEA, ["check", root, "--no-render", "--json"], { cwd: root, encoding: "utf8", maxBuffer: 1 << 26, env: { ...process.env, RAEA_RECORD: "off" } })
  const text = String(r.stdout ?? "")
  const at = text.indexOf("{")
  if (at < 0) return null
  try {
    return JSON.parse(text.slice(at)) as Report
  } catch {
    return null
  }
}

export const tastePack = check<Job>({ id: "taste", text: "every taste line and signed ask the project is held to", over: "job", at: ["publish", "done"] }, async (j) => {
  const r = tasteReport(j.root)
  if (!r) throw new Unmet("raea check didn't answer here, so the taste lines wait")
  for (const u of r.unread ?? []) found({ says: u.says, level: u.level })
  for (const c of r.compositions ?? []) {
    // raea's own floor is the floor and stills packs' already; here, only what the taste lines and asks found
    for (const f of c.findings.filter((x) => x.by !== "raea")) found({ says: `${f.check}: ${f.says}`, level: f.level, about: [c.file], ...(f.fix ? { fix: f.fix } : {}) })
  }
})
