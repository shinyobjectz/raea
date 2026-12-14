// Edit comments as tasks (docs/review.feature R3, Shane 11-09: "edit comments become tasks... the agent should mark
// complete too... see what comment the agent or an agent is working, if multiple subagents, and which are done"). An
// edit is queued until the person sends it; sent, it's a task the agent marks working as it starts it and done when its
// change is in (comment_task, feed_post's answers, or `raea show --on ITEM --done ID` from outside raea).
import { pinLabel } from "./pin"
import type { Comment, Item } from "./types"
import { withTask, type TaskChange } from "./taskChange.ts"

export { withTask, type TaskChange }

/** Where a comment stands as a task: queued (an edit not sent yet), todo (sent, nobody on it), working, done; null
 *  for a note, which never reaches the agent. */
export type TaskState = "queued" | "todo" | "working" | "done"

export function taskState(c: Comment, isEdit: boolean): TaskState | null {
  if (c.task) return c.task.state
  if (c.sent) return "todo"
  return isEdit && !c.resolved ? "queued" : null
}

/** A comment the person reopens, or a done task they say isn't: the task goes back to being an edit to send again;
 *  anything else just reopens. */
export function reopened(c: Comment): Comment {
  if (c.task?.state !== "done") return { ...c, resolved: false }
  const { task: _task, sent: _sent, ...rest } = c
  return { ...rest, resolved: false, kind: "edit" }
}

/** How an agent plans a round of notes (Shane 11-14, of the person's notes listed word for word as to-dos: "fix how
 *  claude makes these todos or any agent these dont help and make no sense and make sure plannign is now integral"):
 *  the work they ask for, as tasks in the project's plan in the agent's own words, each FROM the notes it answers, so
 *  the to-do list (feed/todo.ts) shows those tasks in place of the round. `outside`: an agent outside raea, which edits
 *  the plan with `raea goal tasks` and marks notes with `raea show`. */
export function planNotesLine(itemId: string, outside: boolean): string {
  const where = outside ? "in the project's plan, brief.ts's `plan`, with `raea goal tasks --apply` (the raea skill's plan.md)" : "with plan_add, in the project's plan"
  const from = outside ? `props: { FROM: "${itemId}#ID ..." }, the notes it answers, space-separated` : `from: the notes it answers as "${itemId}#ID", space-separated`
  const settle = outside ? `raea show --on ${itemId} --done ID --note LINE` : `comment_task with state "done" and a line`
  return `Plan them first, ${where}: write the work these notes ask for as tasks in your own words, saying what you'll change, where, and what done looks like ("Rebuild the jaw hinge so the mouth opens without tearing", not "jaw looks broken"). One task for notes that are one fix, its steps as checks. Give each task ${from}, so the person's to-do list shows your tasks in place of their notes. A note that asks for nothing (an approval, a thank-you) gets no task: settle it with ${settle}. Then work the tasks in order, marking and closing each in the plan as you go.`
}

/** The tasks a sent note hands an agent, for its prompt: each comment's id (with where it's pinned), how to plan
 *  them, then how to mark them. `said`: the note's own words, which are its comments (one, or numbered): each is then
 *  named by its id against them rather than said a second time (Shane 11-16: "why we append and sometimes duplciate
 *  notes to the agent ... anything batched or sent automatically for the user is also consolidated for agent
 *  consulmption"); without them, or a comment they don't hold, each is listed with its words. `refs`: what more a
 *  comment has for the agent, by its id (a picture of its moment with what was drawn: notes.ts frameRefs). Empty when
 *  the note carries no comments. */
export function taskLines(item: Pick<Item, "id" | "type" | "comments">, ids: string[] | undefined, said?: string, refs: Record<string, string> = {}): string {
  const cs = (ids ?? []).map((id) => item.comments?.find((c) => c.id === id)).filter((c): c is Comment => !!c)
  if (!cs.length) return ""
  const flat = (s: string) => s.replace(/\s+/g, " ").trim()
  const ref = (c: Comment) => (refs[c.id] ? ` (${refs[c.id]})` : "")
  const keyed = !!said && cs.every((c) => flat(said).includes(flat(c.text)))
  const lines = keyed
    ? [cs.length === 1 ? `This note is ${cs[0].id}${ref(cs[0])}.` : `Its notes by number: ${cs.map((c, n) => `${n + 1} is ${c.id}${ref(c)}`).join("; ")}.`]
    : [`The person's notes on item ${item.id}:`, ...cs.map((c) => `- ${c.id}${c.pin ? ` [${pinLabel(c.pin, item)}]` : ""}: ${flat(c.text)}${ref(c)}`)]
  return [
    ...lines,
    planNotesLine(item.id, false),
    `As you start a note's work, call comment_task with item ${item.id}, its id in comments and state "working" (sub: the subagent's name, when you split them among subagents). Post the next version with feed_post answers: [the ids it settles], or call comment_task with state "done" and a one-line note when a note is settled another way or can't be.`,
  ].join("\n")
}

/** comment_task's input, as an agent sends it. */
export interface CommentTaskInput {
  item: string
  comments: string[]
  state: string
  sub?: string
  note?: string
}

type Update = (id: string, f: (i: Item) => Item) => void

/** comment_task in an agent's session: the item found in its project and the comments marked; throws what's wrong
 *  before anything changes. */
export function markComments(items: Item[], project: string, by: string, input: CommentTaskInput, update: Update) {
  const it = items.find((i) => i.id === input.item && i.project === project)
  if (!it) throw new Error(`no item ${input.item} in this project; feed_items lists them`)
  if (input.state !== "working" && input.state !== "done") throw new Error('state is "working" or "done"')
  const ch: TaskChange = { comments: Array.isArray(input.comments) ? input.comments.map(String) : [], state: input.state, by, sub: input.sub, note: input.note }
  withTask(it, ch)
  update(it.id, (i) => withTask(i, ch))
  return { item: it.id, comments: ch.comments, state: ch.state }
}

/** feed_post's answers: checked before the version is posted (a wrong id refuses the post), then the comments marked
 *  done with that version once its id is known. Nothing when it names none. */
export function answering(items: Item[], project: string, by: string, input: { replaces?: string; answers?: unknown }, update: Update): ((version: string) => void) | undefined {
  const ids = Array.isArray(input.answers) ? input.answers.map(String).filter(Boolean) : []
  if (!ids.length) return undefined
  const it = input.replaces ? items.find((i) => i.id === input.replaces && i.project === project) : undefined
  if (!it) throw new Error("answers names comments on the item this version replaces: give replaces too")
  withTask(it, { comments: ids, state: "done", by })
  return (version) => update(it.id, (i) => withTask(i, { comments: ids, state: "done", by, version }))
}
