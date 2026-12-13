// A project's plan, the brief's `plan` (host/plan.ts; raea docs/plan.feature PL4, docs/goal.feature MK44): read and
// edited by `raea goal tasks`, edits by id written back where each task is written, Undo's put refused once the plan has
// changed, a plan.org and a loose plan.ts moved into the brief once, and the headless feed's plan tools
// (host/acp/memory.ts) on the same plan. Skipped when no raea is built (RAEA_BIN, else ../../target/release/raea).
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, test } from "vitest"
import { find, readPlan, type PlanFile } from "../../../sdk/task/src/index.ts"
import { memoryFeed } from "./acp/memory.ts"
import { applyPlanFile, putPlanFile, readPlanFile, readPlanNamed } from "./plan.ts"

const built = path.join(import.meta.dirname, "../../../target/release/raea")
const bin = process.env.RAEA_BIN ?? (existsSync(built) ? built : "")
const it = bin ? test : test.skip

let dir = ""
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "raea-plan-"))
  process.env.RAEA_BIN = bin
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const brief = (rest = "") => writeFileSync(path.join(dir, "brief.ts"), `export default brief({\n  title: "Stay",${rest}\n})\nfunction brief<T>(b: T) { return b }\n`)
const planOf = (text: string | null) => readPlan(JSON.parse(text ?? "null") as PlanFile)

it("a brief with no plan has none; the first edit makes plan.ts, titled, with the app's keywords, and the brief imports it", async () => {
  brief()
  expect(await readPlanFile(dir)).toEqual({ text: null, stamp: null })
  const r = await applyPlanFile(dir, [{ op: "add", title: "Light the door", id: "t-door" }], "Stay")
  expect(r.refs).toEqual(["t-door"])
  const p = planOf(r.text)
  expect([p.title, p.doc.keywords, p.entries.map((t) => `${t.keyword ?? ""} ${t.text}`)]).toEqual(["Stay", ["TODO | DONE DROPPED"], ["TODO Light the door"]])
  expect(readFileSync(path.join(dir, "brief.ts"), "utf8").startsWith('import plan from "./plan.ts"\n')).toBe(true)
  expect(existsSync(path.join(dir, "plan.ts"))).toBe(true)
}, 60_000)

it("an edit lands where the task is written, inline in brief.ts, keeping every task it didn't touch", async () => {
  brief(`\n  // kept by hand\n  plan: { title: "Stay", tasks: [{ id: "t-door", keyword: "TODO", title: "Light the door", props: { CUSTOM_ID: "door" } }, { id: "t-hall", keyword: "TODO", title: "The hall" }] },`)
  const r = await applyPlanFile(dir, [{ op: "state", ref: "t-door", state: "making" }])
  const p = planOf(r.text)
  expect(find(p, "t-door")).toMatchObject({ keyword: "MAKING", props: { CUSTOM_ID: "door" } })
  expect(find(p, "t-hall")).toMatchObject({ keyword: "TODO", text: "The hall" })
  const text = readFileSync(path.join(dir, "brief.ts"), "utf8")
  expect(text).toContain("// kept by hand")
  expect(existsSync(path.join(dir, "plan.ts"))).toBe(false)
}, 60_000)

it("an edit naming a task by its place is made only on the plan it was counted in; what Undo puts back is the plan as found", async () => {
  brief(`\n  plan: { tasks: [{ keyword: "TODO", title: "One" }, { keyword: "TODO", title: "Two" }] },`)
  const seen = (await readPlanFile(dir)).text!
  brief(`\n  plan: { tasks: [{ keyword: "TODO", title: "Zero" }, { keyword: "TODO", title: "One" }, { keyword: "TODO", title: "Two" }] },`)
  await expect(applyPlanFile(dir, [{ op: "state", ref: "#1", state: "done" }], undefined, seen)).rejects.toThrow(/has changed since it was read/)
  const three = (await readPlanFile(dir)).text!
  const r = await applyPlanFile(dir, [{ op: "add", title: "Three", id: "t-3" }])
  expect(r.base).toBe(three)
}, 60_000)

it("a read for an agent gives a task written by hand without an id one first, and writes it", async () => {
  brief(`\n  plan: { tasks: [{ keyword: "TODO", title: "Written by hand" }] },`)
  expect(planOf((await readPlanFile(dir)).text).tasks[0].id).toBeUndefined()
  const r = await readPlanNamed(dir)
  expect(planOf(r.text).tasks[0].id).toMatch(/^t-[a-z0-9]{8}$/)
  expect(readFileSync(path.join(dir, "brief.ts"), "utf8")).toMatch(/id: "t-[a-z0-9]{8}"/)
}, 60_000)

it("a plan.org becomes the brief's plan the first time it's read, the old file kept in .raea; a loose plan.ts is registered", async () => {
  brief()
  writeFileSync(path.join(dir, "plan.org"), "#+TITLE: Stay\n#+TODO: TODO | DONE DROPPED\n\n* Look\n** TODO Light the door\n:PROPERTIES:\n:ID:       t-door\n:END:\n- [ ] warm key\n")
  const r = await readPlanFile(dir)
  expect(find(planOf(r.text), "t-door")).toMatchObject({ keyword: "TODO", stage: "Look" })
  expect(existsSync(path.join(dir, "plan.org"))).toBe(false)
  expect(readFileSync(path.join(dir, ".raea", "plan.org.was"), "utf8")).toContain("** TODO Light the door")

  const other = mkdtempSync(path.join(tmpdir(), "raea-plan-loose-"))
  try {
    writeFileSync(path.join(other, "brief.ts"), `export default brief({ title: "Loose" })\nfunction brief<T>(b: T) { return b }\n`)
    writeFileSync(path.join(other, "plan.ts"), `export default { tasks: [{ id: "t-a", keyword: "TODO", title: "A" }] }\n`)
    expect(find(planOf((await readPlanFile(other)).text), "t-a")).toMatchObject({ text: "A" })
    expect(readFileSync(path.join(other, "brief.ts"), "utf8").startsWith('import plan from "./plan.ts"\n')).toBe(true)
  } finally {
    rmSync(other, { recursive: true, force: true })
  }
}, 60_000)

it("Undo's put is written only while the plan is as the page last saw it", async () => {
  brief()
  const a = (await applyPlanFile(dir, [{ op: "add", title: "One", id: "t-1" }], "P")).text!
  const b = (await applyPlanFile(dir, [{ op: "add", title: "Two", id: "t-2" }])).text!
  const c = (await applyPlanFile(dir, [{ op: "add", title: "Three", id: "t-3" }])).text!
  expect(await putPlanFile(dir, a, b)).toMatchObject({ put: false, text: c })
  expect(await putPlanFile(dir, a, c)).toMatchObject({ put: true, text: a })
  expect((await readPlanFile(dir)).text).toBe(a)
}, 90_000)

it("the headless feed's plan tools read and edit the same plan", async () => {
  brief()
  const { tools } = memoryFeed("a-test", "brief", dir)
  await tools("plan_add", { tasks: [{ title: "From an agent", id: "t-agent" }] })
  const read = (await tools("plan_read", {})) as { tasks?: unknown }
  expect(JSON.stringify(read)).toContain("From an agent")
  expect(find(planOf((await readPlanFile(dir)).text), "t-agent")).toBeTruthy()
}, 60_000)
