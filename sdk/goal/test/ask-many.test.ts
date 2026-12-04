import { expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readdirSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

// a stop's windows in one `raea ask --batch` (12-04): one after another its 18 beats took 7.7 minutes, and six `raea
// ask`s at once was a raea cloud box's ceiling, each decoding its cut. One batch reads the brief and each cut once and
// asks every window by reference (docs/ask.feature AK3b). A child with a stand-in raea (a second a run), since RAEA is
// read once, as goal.ts is loaded; on raea's runtime (no async spawn) and under node's spawn alike
for (const how of ["askClefMany", "askClefManyAsync"]) {
  test(`${how} asks every job in one raea ask --batch and gives each job its answers in its rules' order`, () => {
    const dir = mkdtempSync(path.join(tmpdir(), "raea-ask-many-"))
    const log = path.join(dir, "runs.log")
    const script = `
      import { ${how} as ask } from ${JSON.stringify(path.join(import.meta.dir, "../src/packs/goal.ts"))}
      const jobs = Array.from({ length: 6 }, (_, i) => ({ file: "out/cut " + i + "'s.mp4", says: i % 2 ? ["The product is on screen from 1 s to 2 s", "Someone speaks"] : ["one"], ...(i < 5 ? { from: String(i), to: String(i + 1.5) } : {}) }))
      const t0 = Date.now()
      const got = await ask(${JSON.stringify(dir)}, jobs)
      console.log(JSON.stringify({ ms: Date.now() - t0, n: got.map((r) => r.length), file: got[1][0].file, ids: got[1].map((a) => a.id), to: got[4][0].to, end: got[5][0].to }))
    `
    const r = spawnSync("bun", ["-e", script], { encoding: "utf8", env: { ...process.env, RAEA_REAL: path.join(import.meta.dir, "fixtures/fake-ask/raea"), FAKE_ASK_LOG: log } })
    expect(r.stderr.trim().split("\n").filter((l) => /error/i.test(l))).toEqual([])
    const o = JSON.parse(r.stdout.trim().split("\n").at(-1)!)
    expect(o.ms).toBeLessThan(3_000)
    expect(o.n).toEqual([1, 2, 1, 2, 1, 2])
    expect(o.file).toBe("out/cut 1's.mp4")
    expect(o.ids).toEqual(["own-the-product-is-on-screen-from", "own-someone-speaks"])
    expect([o.to, o.end]).toEqual([5.5, null])
    const runs = readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l))
    expect(runs.length).toBe(1)
    expect(runs[0].slice(0, 1).concat(runs[0].slice(3))).toEqual(["ask", "--json", "--jobs", "6"])
    expect(readdirSync(path.join(dir, "review"))).toEqual([])
  })
}

test("a job the batch doesn't answer says why", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "raea-ask-short-"))
  const script = `
    import { askClefMany } from ${JSON.stringify(path.join(import.meta.dir, "../src/packs/goal.ts"))}
    try { askClefMany(${JSON.stringify(dir)}, [{ file: "out/a.mp4", says: ["one"] }]) ; console.log("no error") } catch (e) { console.log(String(e.message)) }
  `
  // a raea that answers nothing (it only says its arguments back)
  const r = spawnSync("bun", ["-e", script], { encoding: "utf8", env: { ...process.env, RAEA_REAL: "/bin/echo" } })
  expect(r.stdout).toContain("raea ask answered 0 of 1 about out/a.mp4: ask --batch")
})
