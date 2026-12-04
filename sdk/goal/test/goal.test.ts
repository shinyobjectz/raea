// The rule packs (MK29, ported from Rust's goal gate tests): run rules pass or say why, says rules need a fresh critic;
// any goal carries rules.
import { expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { CLEF_AT_ONCE, clefVerdict, judge, lastVerdict, NO_CRITIC, newest } from "../src/packs/goal.ts"
import { goalCheck } from "../src/run.ts"
import { project, put } from "./project.ts"

const goal = (rules: unknown[]) => ({ kind: "rules", aim: "tests pass", rules })
const VERDICT = "review/judge/rules.json"

test("a command passes or says why", async () => {
  const d = project(goal([{ id: "ok", run: "true" }, { id: "bad", run: "echo broke; exit 3" }]))
  const r = await goalCheck({ cwd: d })
  const run = r.findings.filter((x) => x.check === "run")
  expect(run).toHaveLength(1)
  expect(run[0].says).toContain("exits 3")
  expect(run[0].says).toContain("broke")
})

test("a command past its timeout fails", async () => {
  const d = project(goal([{ id: "slow", run: "sleep 5", timeout: 1 }]))
  const r = await goalCheck({ cwd: d })
  expect(r.findings.find((x) => x.check === "run")?.says).toContain("still running after 1 s")
})

test("words need a fresh critic", async () => {
  const d = project(goal([{ id: "friendly", says: "the reply is friendly" }]))
  put(d, "work.txt", "the work")
  const says = async () => (await goalCheck({ cwd: d })).findings.filter((x) => x.check === "says")
  // no critic in this session: it says so, and names no tool or agent to run
  expect((await says())[0].fix).toBe(NO_CRITIC)
  const later = Math.floor(Date.now() / 1000) + 5
  mkdirSync(path.join(d, "review/judge"), { recursive: true })
  writeFileSync(path.join(d, VERDICT), JSON.stringify({ at: later, by: "claude", rules: { friendly: { pass: true, why: "it says hello warmly" } } }))
  expect(await says()).toEqual([])
  // the critic's own file (and raea's report) don't count as the work changing
  expect(newest(d)!).toBeLessThan(later * 1000)
  writeFileSync(path.join(d, VERDICT), JSON.stringify({ at: 1, rules: { friendly: { pass: true, why: "" } } }))
  expect((await says())[0].says).toContain("changed after")
  writeFileSync(path.join(d, VERDICT), JSON.stringify({ at: later, rules: { friendly: { pass: false, why: "it is curt" } } }))
  expect((await says())[0].says).toContain("it is curt")
})

test("the check asks this session's critic itself", async () => {
  const d = project(goal([{ id: "friendly", says: "the reply is friendly" }]))
  put(d, "work.txt", "the work")
  const heard: { auth: string | null; cwd: string; prompt: string }[] = []
  const server = Bun.serve({
    port: 0,
    async fetch(req) {
      const b = (await req.json()) as { cwd: string; prompt: string }
      heard.push({ auth: req.headers.get("authorization"), ...b })
      return Response.json({ text: 'thinking... {"rules": {"friendly": {"pass": true, "why": "it says hello warmly"}}}' })
    },
  })
  process.env.RAEA_JUDGE_URL = `http://127.0.0.1:${server.port}/host/judge`
  process.env.RAEA_JUDGE_TOKEN = "t0k"
  try {
    const r = await goalCheck({ cwd: d })
    expect(r.findings.filter((x) => x.check === "says")).toEqual([])
    expect(heard).toHaveLength(1)
    expect(heard[0].auth).toBe("Bearer t0k")
    expect(heard[0].prompt).toContain("friendly: the reply is friendly")
    // judged once: a second check reads the kept verdict
    await goalCheck({ cwd: d })
    expect(heard).toHaveLength(1)
  } finally {
    delete process.env.RAEA_JUDGE_URL
    delete process.env.RAEA_JUDGE_TOKEN
    server.stop(true)
  }
})

test("a rule with a piece to watch goes to clef, any other to the agent", async () => {
  const g = goal([
    { id: "plan", says: "plan.md names every cut" },
    { id: "cut", says: "out/a.mp4 opens on the hook" },
  ])
  const d = project(g)
  put(d, "out/a.mp4", "video")
  const clefAsked: string[] = []
  const agentAsked: string[] = []
  const v = await judge(g as never, d, {
    ask: (_dir, file, says) => (clefAsked.push(file), says.map(() => ({ choice: "true" }))),
    agent: async (_cwd, p) => (agentAsked.push(p), '{"rules": {"plan": {"pass": false, "why": "cut 3 is missing"}}}'),
  })
  // out/ holds a video, so both are about a piece: clef judges both, and nothing asks the agent
  expect(agentAsked).toEqual([])
  expect(Object.keys(v.rules).sort()).toEqual(["cut", "plan"])
  const bare = project(g)
  const v2 = await judge(g as never, bare, {
    ask: (_dir, file, says) => (clefAsked.push(file), says.map(() => ({ choice: "true" }))),
    agent: async (_cwd, p) => (agentAsked.push(p), '{"rules": {"plan": {"pass": false, "why": "cut 3 is missing"}, "cut": {"pass": false, "why": "no cut yet"}}}'),
  })
  expect(agentAsked).toHaveLength(1)
  expect(agentAsked[0]).toContain("plan: plan.md names every cut")
  expect(v2.rules.plan?.why).toBe("cut 3 is missing")
  expect(v2.by).toBe("agent")
})

test("file rules are deliverables", async () => {
  const d = project(goal([{ id: "export", file: "out/final.txt" }]))
  expect((await goalCheck({ cwd: d })).findings.map((x) => [x.check, x.says])).toEqual([["deliverables", "missing: out/final.txt"]])
  put(d, "out/final.txt", "done")
  expect((await goalCheck({ cwd: d })).passed).toBe(true)
})

test("the verdict is the last JSON with rules", () => {
  const t = 'the shape is {"rules": {"ID": ...}} so: {"x": 1} then {"rules": {"a": {"pass": true, "why": "seen"}}}'
  expect(lastVerdict(t)?.rules.a?.pass).toBe(true)
  expect(lastVerdict("no json here")).toBeNull()
})

test("a check runs only at its moments", async () => {
  const d = project(goal([{ id: "bad", run: "exit 1" }]))
  // run rules hold at done, not at an edit
  expect((await goalCheck({ cwd: d, at: "edit" })).checks).not.toContain("run")
  expect((await goalCheck({ cwd: d, at: "done" })).checks).toContain("run")
})

test("clef judges a rule on the file it names, else on every video made, and says when there's nothing to watch", async () => {
  const d = mkdtempSync(path.join(tmpdir(), "raea-goal-clef-"))
  mkdirSync(path.join(d, "out/cuts"), { recursive: true })
  for (const f of ["out/cuts/a_9x16.mp4", "out/cuts/b_9x16.mp4"]) writeFileSync(path.join(d, f), "x")
  const g = { name: "rules", rules: [{ id: "named", says: "In out/cuts/a_9x16.mp4, from 0 s to 3 s, the host is speaking" }, { id: "all", says: "No caption covers a face" }] } as never
  const asked: string[] = []
  const rules = await clefVerdict(g, d, (_dir, file, says, from, to) => {
    asked.push(`${file} ${from ?? ""}-${to ?? ""} ${says.length}`)
    return says.map((q) => ({ choice: q.includes("caption") && file.includes("b_") ? "false" : "true", says: "said" }))
  })
  expect(asked.sort()).toEqual(["out/cuts/a_9x16.mp4 - 1", "out/cuts/a_9x16.mp4 0-3 1", "out/cuts/b_9x16.mp4 - 1"])
  expect(rules.named?.pass).toBe(true)
  expect(rules.all?.pass).toBe(false)
  expect(rules.all?.why).toBe("out/cuts/b_9x16.mp4: said")
  const empty = mkdtempSync(path.join(tmpdir(), "raea-goal-clef-"))
  expect((await clefVerdict(g, empty, () => [])).all?.why).toContain("names no file on disk")
})

test("a reading kept beside a file isn't the work changing", () => {
  const d = mkdtempSync(path.join(tmpdir(), "raea-newest-"))
  mkdirSync(path.join(d, "out/cuts"), { recursive: true })
  const cut = path.join(d, "out/cuts/a_b_c_v1_9x16.mp4")
  writeFileSync(cut, "x")
  utimesSync(cut, 1000, 1000)
  for (const ext of ["words.json", "scene.json", "check.json", "floor.json", "montage.json"]) writeFileSync(path.join(d, `out/cuts/a_b_c_v1_9x16.${ext}`), "{}")
  expect(newest(d)).toBe(1_000_000)
  writeFileSync(path.join(d, "out/cuts/a_b_c_v1_9x16.render.json"), "{}")
  expect(newest(d)!).toBeGreaterThan(1_000_000)
})

test("clef hears several cuts at once, and the critic reads while it does", async () => {
  const d = mkdtempSync(path.join(tmpdir(), "raea-goal-clef-at-once-"))
  mkdirSync(path.join(d, "out/cuts"), { recursive: true })
  const names = ["a", "b", "c", "d", "e", "f", "g", "h"]
  for (const n of names) writeFileSync(path.join(d, `out/cuts/${n}_9x16.mp4`), "x")
  const g = { name: "rules", rules: [{ id: "seen", says: "No caption covers a face" }] } as never
  let now = 0, most = 0
  const rules = await clefVerdict(g, d, async (_dir, _file, says) => {
    most = Math.max(most, ++now)
    await new Promise((ok) => setTimeout(ok, 20))
    now--
    return says.map(() => ({ choice: "true", says: "fine" }))
  })
  // a caller's own ask is held to CLEF_AT_ONCE (24): all eight at once
  expect(most).toBe(Math.min(CLEF_AT_ONCE, names.length))
  expect(rules.seen?.pass).toBe(true)
})
