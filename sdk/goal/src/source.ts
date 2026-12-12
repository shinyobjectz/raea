// raea check's Rust sources, run through `raea check-source ID ARGS -o OUT.json` (apps/check source.rs): the floor, the
// record. run.ts is their one orchestrator; a source never runs the check it is part of.
import { spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { RAEA } from "./media.ts"

/** what a source answered: its report (what it wrote to -o) and the lines it printed, or why it refused (what it said
 *  after REFUSED) */
export type Answer = { report: Record<string, unknown>; lines?: string[] } | { refused: string }

/** `raea check-source ID ARGS -o OUT.json`, its answer. A source that wrote nothing and didn't refuse broke: thrown */
export function checkSource(id: string, args: string[], cwd: string, spawn: typeof spawnSync = spawnSync): Answer {
  const dir = mkdtempSync(path.join(os.tmpdir(), `raea-source-${id}-`))
  try {
    const out = path.join(dir, "out.json")
    const r = spawn(RAEA, ["check-source", id, ...args, "-o", out], { cwd, encoding: "utf8", maxBuffer: 1 << 24 })
    const said = String(r.stderr || r.stdout || "").trim()
    if (existsSync(out)) return { report: JSON.parse(readFileSync(out, "utf8")), lines: String(r.stdout ?? "").split("\n").filter(Boolean) }
    const refused = /\bREFUSED\s+(.*)/s.exec(said)
    if (refused) return { refused: refused[1].trim() }
    throw new Error(`raea check-source ${id} wrote no report (exit ${r.status ?? r.signal ?? r.error?.message}): ${said.slice(-300)}`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
