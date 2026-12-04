import { expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

// raea's own runtime has no async spawn, so clefVerdict asks every question through one shell (askClefMany): six at
// once, each answer in its job's order (12-04: one after another, a stop's 18 beats took 7.7 minutes). A child with a
// stand-in raea (a second an ask), since RAEA is read once, as goal.ts is loaded
test("askClefMany asks every job at once, CLEF_AT_ONCE at a time, and keeps each job's answers", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "raea-ask-many-"))
  const script = `
    import { askClefMany } from ${JSON.stringify(path.join(import.meta.dir, "../src/packs/goal.ts"))}
    const jobs = Array.from({ length: 6 }, (_, i) => ({ file: "out/cut " + i + "'s.mp4", says: i % 2 ? ["one", "two"] : ["one"], from: "1", to: "2" }))
    const t0 = Date.now()
    const got = askClefMany(${JSON.stringify(dir)}, jobs)
    console.log(JSON.stringify({ ms: Date.now() - t0, n: got.map((r) => r.length), file: got[1][0].file }))
  `
  const r = spawnSync("bun", ["-e", script], { encoding: "utf8", env: { ...process.env, RAEA_REAL: path.join(import.meta.dir, "fixtures/fake-ask/raea") } })
  expect(r.stderr.trim().split("\n").filter((l) => /error/i.test(l))).toEqual([])
  const o = JSON.parse(r.stdout.trim().split("\n").at(-1)!)
  expect(o.ms).toBeLessThan(3_000)
  expect(o.n).toEqual([1, 2, 1, 2, 1, 2])
  expect(o.file).toBe("out/cut 1's.mp4")
})
