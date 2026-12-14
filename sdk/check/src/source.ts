// raea check's Rust sources, run through `raea check-source ID ARGS -o OUT.json` (engine/runtime/check source.rs): the floor, the
// record, and the sources of a target the goal packs don't read (a composition's world, notes and scene, and a model's
// mesh). run.ts is their one orchestrator; a source never runs the check it is part of.
import { spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { type Finding, findingId, readFinding } from "raea/check"
import { RAEA } from "./media.ts"
import { say } from "../../../zoo/prompts.ts"

/** the sources whose findings are `ID.rule`, beside the goal packs' */
export const SOURCES = ["world", "notes", "scene", "mesh"]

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
  throw new Error(say("err.check.source.no_report", { id, exit: String(exit), said: String(said.slice(-300)) }))
}

/** a source started ahead: `read` waits for its answer; `stop` ends it at once, with whatever it started, and removes
 *  its folder. Reading stops it too, so whichever comes first, it is stopped once and nothing is left running */
export type Ahead<T = Answer> = { read: () => T; stop: () => void }

/** checkSource started now and answered when read, so it runs while the check waits on another source: through sh,
 *  detached from the check in a process group of its own (set -m), as raea's runtime has no async spawn (floor.ts
 *  floorAhead). Read, it is waited for up to 10 minutes, then broken; where sh can't start it, it runs when read.
 *  `bin`: the raea that runs it (a test's stand-in) */
export function sourceAhead(id: string, args: string[], cwd: string, bin = RAEA): Ahead {
  sweep("raea-ahead-")
  const dir = mkdtempSync(path.join(os.tmpdir(), `raea-ahead-${id}-`))
  // the source runs in a process group of its own, led by the pid kept in `pid`, so stopping it ends what it started
  // too: perl's setpgrp, because sh's `set -m` gives no group without a terminal (dash, Linux's sh)
  const inner = 'D="$1"; B="$2"; shift 2; "$B" check-source "$@" -o "$D/out.json" > "$D/stdout" 2> "$D/stderr"; echo $? > "$D/done"'
  const bg = `B="$1"; D="$2"; shift 2; perl -e "setpgrp(0,0); exec @ARGV" sh -c '${inner}' source "$D" "$B" "$@" > /dev/null 2>&1 < /dev/null & echo $! > "$D/pid"`
  if (spawnSync("sh", ["-c", bg, "sh", bin, dir, id, ...args], { cwd }).status !== 0) {
    rmSync(dir, { recursive: true, force: true })
    return { read: () => checkSource(id, args, cwd), stop: () => {} }
  }
  const file = (f: string) => path.join(dir, f)
  const read = (f: string) => (existsSync(file(f)) ? readFileSync(file(f), "utf8") : "")
  let stopped = false
  const stop = () => {
    if (stopped) return
    stopped = true
    // still running: its whole group, the source and what it started
    const pid = read("pid").trim()
    if (/^\d+$/.test(pid) && !existsSync(file("done"))) spawnSync("kill", ["-TERM", "--", `-${pid}`], { stdio: "ignore" })
    rmSync(dir, { recursive: true, force: true })
  }
  return {
    read: () => {
      try {
        for (let i = 0; i < 12_000 && !existsSync(file("done")); i++) spawnSync("sleep", ["0.05"])
        if (!existsSync(file("done"))) throw new Error(say("err.check.source.no_answer", { id }))
        return answered(id, dir, read("stdout"), read("stderr"), read("done").trim())
      } finally {
        stop()
      }
    },
    stop,
  }
}

/** the folders a check killed before it could stop its sources left in the temp folder under `prefix` (sourceAhead's,
 *  floorAhead's): gone after 15 minutes */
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
