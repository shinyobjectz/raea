// The to-do list's rows (TodoPanel.tsx, docs/feed-tasks.feature FT2): the tasks the app already has, as one list a
// project (in the Inbox, each of the workspace's projects in turn). Two kinds, both already kept elsewhere:
//   - a task in the project's plan (brief.ts's `plan`, raea docs/plan.feature: what the composer, the board, raea's own work
//     and every agent write). Linked to an item, it stands where the item does (plan/words.ts standing: the work is
//     the truth);
//   - a round of edits sent on an item, one row for the round ("6 notes on “Head v5”"), until its agent plans it:
//     each note is a task its agent marks working and done (model/tasks.ts), and the plan's tasks written from them
//     (FROM) stand in their place.
// Nothing is kept here: a row is read from the plan or the comment each time, and every change is written back to it.
import type { Plan, Task } from "@raea/task"
import { latest } from "@/brief/format"
import type { Comment, Item } from "@/model/types"
import { nameOf } from "@/plan/words"

export type TodoState = "todo" | "making" | "review" | "done"

interface Row {
  /** stable while the task is: the project and the task's id, or the comment's id on its item */
  key: string
  project: string
  text: string
  state: TodoState
  done: boolean
  /** how many tasks it sits under in the plan (a subtask is 1) */
  depth: number
}
export type Todo =
  | (Row & { kind: "task"; task: Task; item?: Item })
  /** a round of edits sent on an item together, the notes its agent hasn't planned yet; `comment` is its first */
  | (Row & { kind: "edit"; comment: Comment; notes: Comment[]; on: Item })

/** Where a plan's task stands: its own keyword, or its linked item's status (a test's result is read by the board;
 *  here a test that is done is done, anything else is to review). Dropped tasks and headings aren't to do: null. */
function taskState(t: Task, items: Item[]): { state: TodoState; item?: Item } | null {
  if (!t.state || t.state === "dropped") return null
  const item = t.item ? items.find((i) => i.id === latest(t.item!, items)) : undefined
  if (!item) return { state: t.state }
  const s = item.status
  return { state: s === "done" ? "done" : s === "making" ? "making" : s === "planned" ? "todo" : "review", item }
}

/** A sent edit as a row; a comment that was never sent, or is only a note, is no task. */
function editState(c: Comment): TodoState | null {
  if (!c.sent) return null
  if (c.resolved || c.task?.state === "done") return "done"
  return c.task?.state === "working" ? "making" : "todo"
}

/** How many of a task's parents are tasks. */
function depthOf(t: Task, plan: Plan): number {
  let n = 0
  for (let at = t.parent; at; ) {
    const p = plan.entries.find((x) => x.ref === at)
    if (!p) break
    if (p.state) n++
    at = p.parent
  }
  return n
}

/** What a plan's tasks say they came from (FROM, any number, by spaces or commas): a round's message id covers the
 *  round, ITEM#COMMENT one note of it. */
function plannedFrom(plan: Plan | undefined): Set<string> {
  return new Set((plan?.tasks ?? []).flatMap((t) => (t.from ?? "").split(/[\s,]+/).filter(Boolean)))
}

/** A round's words: what it is and what it's on, never the person's notes pasted in as tasks (Shane 11-14, of six notes
 *  listed word for word: "these dont help and make no sense"). */
const roundText = (n: number, on: Item) => `${n === 1 ? "A note" : `${n} notes`} on “${on.title}”`

/** Each project's rows, in `projects`' order: its plan's tasks as written, then the rounds of edits sent on its items,
 *  oldest first. A round is one row until its agent plans it: the tasks it writes from the notes (FROM the round, or
 *  ITEM#COMMENT for one note) are the to-dos, and the notes they cover leave the round. */
export function todosOf(projects: string[], plans: Record<string, Plan | undefined>, items: Item[]): Todo[] {
  return projects.flatMap((project) => {
    const plan = plans[project]
    const tasks: Todo[] = plan
      ? plan.tasks.flatMap((task) => {
          const st = taskState(task, items)
          return st ? [{ kind: "task" as const, key: `${project}:${task.ref}`, project, text: task.text, state: st.state, done: st.state === "done", depth: depthOf(task, plan), task, item: st.item }] : []
        })
      : []
    const planned = plannedFrom(plan)
    const edits: Todo[] = items
      .filter((i) => i.project === project)
      .flatMap((on) => {
        const rounds = new Map<string, Comment[]>()
        for (const c of on.comments ?? []) {
          if (!editState(c) || planned.has(c.sent!) || planned.has(`${on.id}#${c.id}`)) continue
          rounds.set(c.sent!, [...(rounds.get(c.sent!) ?? []), c])
        }
        return [...rounds].map(([sent, notes]): Todo => {
          const states = notes.map((c) => editState(c)!)
          const state: TodoState = states.every((s) => s === "done") ? "done" : states.includes("making") ? "making" : "todo"
          return { kind: "edit", key: `${on.id}#${sent}`, project, text: roundText(notes.length, on), state, done: state === "done", depth: 0, comment: notes[0], notes, on }
        })
      })
      .sort((a, b) => (a.kind === "edit" && b.kind === "edit" ? a.comment.when.localeCompare(b.comment.when) : 0))
    return [...tasks, ...edits]
  })
}

/** Open rows first as they stand, then the done ones: what the list shows above and under its "done" fold. */
export function split(rows: Todo[]): { open: Todo[]; done: Todo[] } {
  return { open: rows.filter((r) => !r.done), done: rows.filter((r) => r.done) }
}

/** Who a row names: a plan task's agents (by id, or an @name no agent has yet), the agents on a round's notes (each
 *  with its subagent) once. */
export function namesOn(row: Todo): string[] {
  if (row.kind === "task") return row.task.agents
  return [...new Set(row.notes.flatMap((c) => (c.task ? [c.task.sub ? `${c.task.by} · ${c.task.sub}` : c.task.by] : [])))]
}

/** The names to show for who a row names. */
export const shownNames = (row: Todo) => (row.kind === "task" ? row.task.agents.map((r) => nameOf(row.project, r)) : namesOn(row))
