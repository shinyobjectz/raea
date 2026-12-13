// Closing follows the work (raea docs/plan.feature PL8c): a task on an item (ITEM) closes DONE when the person
// approves that item or any version of it, stamped CLOSED, with no agent asked. The store calls this when an item turns
// done while the page has it (store.tsx); a task an agent or the person closed already is left as it is.
import { isClosed, type Plan, type PlanEdit } from "@raea/task"
import { versionChain } from "@/model/rules"
import type { Item } from "@/model/types"
import { editPlan, planOf } from "./plans"

/** The edits that close the plan's open tasks on the approved item's version chain. */
export function approvedEdits(plan: Plan, approved: Item, items: readonly Item[]): PlanEdit[] {
  const byId = new Map(items.map((i) => [i.id, i]))
  const root = (i: Item) => versionChain(i, byId)[0].id
  const chain = root(approved)
  const onChain = (id: string) => id === approved.id || (byId.has(id) && root(byId.get(id)!) === chain)
  return plan.tasks.filter((t) => t.item && !isClosed(t.state) && onChain(t.item)).map((t) => ({ op: "state", ref: t.ref, state: "done" }))
}

/** Closes the tasks on an item the person just approved, in its project's plan. */
export function closeApproved(approved: Item, items: readonly Item[]) {
  if (!approved.project) return
  const edits = approvedEdits(planOf(approved.project), approved, items)
  if (edits.length) editPlan(approved.project, edits).catch((e: Error) => console.warn(`the approved item's tasks weren't closed in the plan: ${e.message}`))
}
