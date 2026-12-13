import { readPlan } from "@raea/task"
import { describe, expect, it } from "vitest"
import type { Comment, Item } from "@/model/types"
import { namesOn, split, todosOf } from "./todo"

// a plan as plan.ts has it: a stage heading, tasks under it, one with a subtask
const plan = readPlan({
  title: "P",
  keywords: ["TODO MAKING REVIEW | DONE DROPPED"],
  tasks: [
    {
      title: "Cut",
      tasks: [
        {
          id: "t-cut",
          keyword: "TODO",
          title: "Cut the open",
          props: {
            AGENT: "a-grade @nobody",
          },
          tasks: [
            {
              keyword: "TODO",
              title: "Trim the titles",
            },
          ],
        },
        {
          keyword: "DONE",
          title: "Pick the song",
        },
        {
          keyword: "DROPPED",
          title: "Old idea",
        },
        {
          keyword: "TODO",
          title: "Grade it",
          props: {
            ITEM: "i-1",
          },
        },
      ],
    },
  ],
})
const comment = (id: string, c: Partial<Comment>): Comment => ({ id, text: `fix  ${id}`, author: { kind: "person", name: "You" }, when: `2026-11-13T10:0${id.length}:00Z`, ...c }) as Comment
const item = (id: string, c: Partial<Item>): Item => ({ id, type: "watch", title: id, project: "p", status: "posted", about: [], notes: [], when: "2026-11-13T09:00:00Z", ...c }) as Item

describe("the to-do list's rows", () => {
  const items = [
    item("i-1", { status: "making" }),
    item("i-2", { comments: [comment("a", {}), comment("bb", { sent: "n1" }), comment("ccc", { sent: "n1", task: { state: "working", by: "Grade", sub: "cuts", at: "" } }), comment("dddd", { sent: "n1", task: { state: "done", by: "Grade", at: "" } })] }),
    item("i-3", { project: "other", comments: [comment("z", { sent: "n9" })] }),
  ]
  const rows = todosOf(["p"], { p: plan }, items)
  it("is the plan's tasks as written, then each round of edits sent on the project's items as one row that says what it is, never the notes' own words; headings, dropped tasks and unsent comments aren't to do", () => {
    expect(rows.map((r) => `${r.kind}:${r.text}:${r.state}`)).toEqual(["task:Cut the open:todo", "task:Trim the titles:todo", "task:Pick the song:done", "task:Grade it:making", "edit:3 notes on “i-2”:making"])
    const round = rows.at(-1)!
    expect(round.kind === "edit" && round.notes.map((c) => c.id)).toEqual(["bb", "ccc", "dddd"])
  })
  it("a round's notes leave it as its agent plans them (Shane 11-14): a task FROM a note takes that note, FROM the round takes it all", () => {
    const planned = (from: string) => readPlan({ tasks: [{ keyword: "TODO", title: "Rebuild the jaw hinge", props: { FROM: from } }] })
    const edits = (from: string) => todosOf(["p"], { p: planned(from) }, items).filter((r) => r.kind === "edit")
    expect(edits("i-2#bb i-2#ccc").map((r) => r.text)).toEqual(["A note on “i-2”"])
    expect(edits("i-2#bb, i-2#ccc, i-2#dddd")).toEqual([])
    expect(edits("n1")).toEqual([])
    // done when every note in it is
    expect(edits("i-2#bb i-2#ccc").map((r) => r.done)).toEqual([true])
  })
  it("keys a task by its id (#N before it has one), and says how deep it sits", () => {
    expect(rows.filter((r) => r.kind === "task").map((r) => [r.key, r.depth])).toEqual([["p:t-cut", 0], ["p:#2", 1], ["p:#3", 0], ["p:#5", 0]])
  })
  it("a linked task stands where its item does", () => {
    const linked = rows.find((r) => r.text === "Grade it")!
    expect(linked.kind === "task" && linked.item?.id).toBe("i-1")
    expect(todosOf(["p"], { p: plan }, [item("i-1", { status: "done" })]).find((r) => r.text === "Grade it")!.done).toBe(true)
  })
  it("folds the done ones away and names who has each", () => {
    const { open, done } = split(rows)
    expect([open.length, done.length]).toEqual([4, 1])
    // a task's agents by id, and an @name no agent has; a round's agents by name, each with its subagent, once
    expect(rows.map(namesOn)).toEqual([["a-grade", "@nobody"], [], [], [], ["Grade · cuts", "Grade"]])
  })
  it("the Inbox is each project's rows in turn; a project with no plan still lists its edits", () => {
    expect(todosOf(["other", "p"], { p: plan }, items).map((r) => r.project)).toEqual(["other", "p", "p", "p", "p", "p"])
  })
})
