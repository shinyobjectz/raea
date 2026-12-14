// a source started ahead through sh (source.ts sourceAhead), against a stand-in raea: stopped before it answers, it
// ends with whatever it started and its folder goes at once, not at the 15-minute sweep; read, it answers and goes too
import { expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { sourceAhead } from "../src/source.ts"

/** a stand-in raea in a folder of its own, its script `body`; the folder, and the raea-ahead- folder the call made */
function standIn(body: string, start: (bin: string, d: string) => ReturnType<typeof sourceAhead>) {
  const d = mkdtempSync(path.join(os.tmpdir(), "raea-stand-in-"))
  const bin = path.join(d, "raea")
  writeFileSync(bin, `#!/bin/sh\n${body.replaceAll("$D", d)}\n`, { mode: 0o755 })
  const before = new Set(readdirSync(os.tmpdir()))
  const a = start(bin, d)
  const made = readdirSync(os.tmpdir()).filter((n) => n.startsWith("raea-ahead-") && !before.has(n))
  expect(made.length).toBe(1)
  return { d, a, dir: path.join(os.tmpdir(), made[0]) }
}

/** whether `f` holds within a few seconds (bounded: 100 looks, 50 ms apart) */
function soon(f: () => boolean): boolean {
  for (let i = 0; i < 100 && !f(); i++) spawnSync("sleep", ["0.05"])
  return f()
}

const alive = (pid: string) => spawnSync("kill", ["-0", pid], { stdio: "ignore" }).status === 0

test("stopped before it answers: the source and what it started end at once, and its folder is gone", () => {
  // the stand-in starts a child of its own, says both, and waits on it as a source stepping frames would
  const { d, a, dir } = standIn('sleep 60 & echo "$$ $!" > "$D/pids"\nwait', (bin, d) => sourceAhead("notes", ["/p/edit.tsx"], d, bin))
  expect(soon(() => existsSync(path.join(d, "pids")))).toBe(true)
  const pids = readFileSync(path.join(d, "pids"), "utf8").trim().split(" ")
  expect(pids.every(alive)).toBe(true)
  a.stop()
  expect(existsSync(dir)).toBe(false)
  expect(soon(() => !pids.some(alive))).toBe(true)
  a.stop()
  rmSync(d, { recursive: true, force: true })
})

test("read: its answer (a refusal here), and its folder gone", () => {
  const { d, a, dir } = standIn('echo "REFUSED a.tsx: no such file" >&2\nexit 2', (bin, d) => sourceAhead("notes", ["/p/a.tsx"], d, bin))
  expect(a.read()).toEqual({ refused: "a.tsx: no such file" })
  expect(existsSync(dir)).toBe(false)
  rmSync(d, { recursive: true, force: true })
})
