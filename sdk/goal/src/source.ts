// raea check's Rust sources, run through `raea check-source ID ARGS -o OUT.json` (apps/check source.rs): the floor, the
// record, and the sources of a target the goal packs don't read (a composition's world and notes). run.ts is their one
// orchestrator; a source never runs the check it is part of.
import { spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { type Finding, findingId, readFinding } from "raea/check"
import { RAEA } from "./media.ts"

/** the sources whose findings are `ID.rule`, beside the goal packs' */
export const SOURCES = ["world", "notes"]

/** what --only asks of source `id`: undefined, all of it (no --only, or the source named whole); null, none of it;
 *  else its own rule ids. `notes.n1.2` is the notes source's n1.2; a bare id is the world source's when no goal check
 *  (`goalIds`) and no source has it */
export function onlyFor(id: string, only: string[] | undefined, goalIds: Set<string>): string[] | null | undefined {
  if (!only) return undefined
  const mine: string[] = []
  for (const o of only) {
    const [head, ...rest] = o.split(".")
    if (head === id && !rest.length) return undefined
    if (head === id) mine.push(rest.join("."))
    else if (id === "world" && !SOURCES.includes(head) && !goalIds.has(o)) mine.push(o)
  }
  return mine.length ? mine : null
}

/** a source's findings as raea check's: each `ID.rule`, on its file from the project's root (else `file`), its id
 *  made again from those */
export function sourced(id: string, vs: unknown[] | undefined, root: string, file: string | null): Finding[] {
  const out: Finding[] = []
  for (const v of vs ?? []) {
    const x = readFinding(v, "raea check")
    if (!x) continue
    const source = `${id}.${x.source}`
    const where = { ...x.where, file: x.where.file ? path.relative(root, path.resolve(root, x.where.file)) : file }
    out.push({ ...x, source, id: findingId(source, where.file, where.about, x.what), where })
  }
  return out
}

/** what a source answered: its report (what it wrote to -o) and the lines it printed, or why it refused (what it said
 *  after REFUSED) */
export type Answer = { report: Record<string, unknown>; lines?: string[] } | { refused: string }

/** `raea check-source ID ARGS -o OUT.json`, its answer. A source that wrote nothing and didn't refuse broke: thrown */
export function checkSource(id: string, args: string[], cwd: string, spawn: typeof spawnSync = spawnSync): Answer {
  const dir = mkdtempSync(path.join(os.tmpdir(), `raea-source-${id}-`))
  try {
    const r = spawn(RAEA, ["check-source", id, ...args, "-o", path.join(dir, "out.json")], { cwd, encoding: "utf8", maxBuffer: 1 << 24 })
    return answered(id, dir, String(r.stdout ?? ""), String(r.stderr ?? ""), r.status ?? r.signal ?? r.error?.message)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** a source's answer from what it left in `dir` (out.json) and what it printed */
function answered(id: string, dir: string, stdout: string, stderr: string, exit: unknown): Answer {
  const out = path.join(dir, "out.json")
  const said = (stderr || stdout).trim()
  if (existsSync(out)) return { report: JSON.parse(readFileSync(out, "utf8")), lines: stdout.split("\n").filter(Boolean) }
  const refused = /\bREFUSED\s+(.*)/s.exec(said)
  if (refused) return { refused: refused[1].trim() }
  throw new Error(`raea check-source ${id} wrote no report (exit ${exit}): ${said.slice(-300)}`)
}

/** checkSource started now and answered when read, so it runs while the check waits on another source: through sh,
 *  detached from the check, as raea's runtime has no async spawn (floor.ts floorAhead). Read, it is waited for up to
 *  10 minutes, then broken; where sh can't start it, it runs when read */
export function sourceAhead(id: string, args: string[], cwd: string): () => Answer {
  sweep("raea-ahead-")
  const dir = mkdtempSync(path.join(os.tmpdir(), `raea-ahead-${id}-`))
  const bg = 'B="$1"; D="$2"; shift 2; ("$B" check-source "$@" -o "$D/out.json" > "$D/stdout" 2> "$D/stderr"; echo $? > "$D/done") > /dev/null 2>&1 < /dev/null &'
  if (spawnSync("sh", ["-c", bg, "sh", RAEA, dir, id, ...args], { cwd }).status !== 0) {
    rmSync(dir, { recursive: true, force: true })
    return () => checkSource(id, args, cwd)
  }
  const read = (f: string) => (existsSync(path.join(dir, f)) ? readFileSync(path.join(dir, f), "utf8") : "")
  return () => {
    try {
      for (let i = 0; i < 12_000 && !existsSync(path.join(dir, "done")); i++) spawnSync("sleep", ["0.05"])
      if (!existsSync(path.join(dir, "done"))) throw new Error(`raea check-source ${id} gave no answer in 10 minutes`)
      return answered(id, dir, read("stdout"), read("stderr"), read("done").trim())
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
}

/** the folders a check that ended early left in the temp folder under `prefix` (sourceAhead's, floorAhead's): gone
 *  after 15 minutes */
export function sweep(prefix: string): void {
  const tmp = os.tmpdir()
  try {
    for (const n of readdirSync(tmp)) {
      if (!n.startsWith(prefix)) continue
      const d = path.join(tmp, n)
      try {
        if (Date.now() - statSync(d).mtimeMs > 15 * 60_000) rmSync(d, { recursive: true, force: true })
      } catch {}
    }
  } catch {}
}
