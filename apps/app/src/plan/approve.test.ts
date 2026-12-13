// PL8c: a task on an item closes when the person approves that item or any version of it.
import { readPlan } from "@raea/task"
import { describe, expect, it } from "vitest"
import type { Item } from "@/model/types"
import { approvedEdits } from "./approve"

const PLAN = readPlan({
  title: "Spring",
  keywords: ["TODO | DONE DROPPED"],
  tasks: [
    {
      title: "Cut",
      tasks: [
        {
          id: "t-hero",
          keyword: "TODO",
          title: "Hero cut",
          props: {
            ITEM: "i-cut-1",
          },
        },
        {
          id: "t-board",
          keyword: "TODO",
          title: "Storyboard approved",
          props: {
            ITEM: "i-board",
          },
        },
        {
          id: "t-beats",
          keyword: "DONE",
          title: "Beat map",
          props: {
            ITEM: "i-cut-1",
          },
        },
        {
          id: "t-grade",
          keyword: "TODO",
          title: "Grade",
        },
      ],
    },
  ],
})
const item = (id: string, replaces?: string) => ({ id, project: "p", type: "watch", status: "done", ...(replaces && { replaces }) }) as unknown as Item
const ITEMS = [item("i-cut-1"), item("i-cut-2", "i-cut-1"), item("i-cut-3", "i-cut-2"), item("i-board")]

describe("closing follows the work (PL8c)", () => {
  it("approving any version of an item closes the open tasks on it, and only those", () => {
    expect(approvedEdits(PLAN, ITEMS[2], ITEMS)).toEqual([{ op: "state", ref: "t-hero", state: "done" }])
    expect(approvedEdits(PLAN, ITEMS[0], ITEMS)).toEqual([{ op: "state", ref: "t-hero", state: "done" }])
    expect(approvedEdits(PLAN, ITEMS[3], ITEMS)).toEqual([{ op: "state", ref: "t-board", state: "done" }])
    expect(approvedEdits(PLAN, item("i-other"), ITEMS)).toEqual([])
  })
})
