// A brief's ## Tasks moved into the project's plan, once (raea docs/plan.feature PL4c). Each task becomes a plan
// task with everything its line said: its mark as a keyword, its stage as the heading it's under, @agents as ids,
// #tags, due as a deadline, → item as ITEM, a craft verb as VERB. Then those lines leave the brief, which keeps
// everything else; a line in ## Tasks that wasn't a task stays where it was. An old brief still reads: its tasks are
// moved the first time the page has it. Each task's id comes from its stage and words, so a brief moved twice (two
// pages open on it, or a reload before the brief was saved) adds nothing the second time.
import { dayOf, type PlanEdit } from "@raea/task"
import { parseBrief } from "@/brief/format"
import { agentRef } from "./words"
import { editPlan, planOf, readPlanOf } from "./plans"

/** A brief task's id: t- and eight letters and digits from its stage, its words and which of the same words it is
 *  (FNV-1a, twice over). */
export function briefTaskId(stage: string, text: string, nth: number): string {
  const s = `${stage}\n${text}\n${nth}`
  let a = 0x811c9dc5
  let b = 0x01000193
  for (let i = 0; i < s.length; i++) {
    a = Math.imul(a ^ s.charCodeAt(i), 0x01000193) >>> 0
    b = Math.imul(b ^ s.charCodeAt(s.length - 1 - i), 0x811c9dc5) >>> 0
  }
  return `t-${(a % 36 ** 4).toString(36).padStart(4, "0")}${(b % 36 ** 4).toString(36).padStart(4, "0")}`
}

/** The brief's tasks as plan adds, in order. */
export function briefTaskEdits(project: string, src: string): PlanEdit[] {
  const seen = new Map<string, number>()
  return parseBrief(src).tasks.map((t) => {
    const due = t.due && dayOf(t.due) ? t.due : undefined
    const key = `${t.stage}\n${t.text}`
    const nth = seen.get(key) ?? 0
    seen.set(key, nth + 1)
    return {
      op: "add" as const,
      id: briefTaskId(t.stage, t.text, nth),
      title: t.text || "Untitled task",
      state: t.mark,
      ...(t.stage && { under: t.stage }),
      ...(t.agents.length > 0 && { agents: t.agents.map((a) => agentRef(project, a)) }),
      ...(t.item && { item: t.item }),
      ...(t.tags.length > 0 && { tags: t.tags }),
      ...(due && { deadline: due }),
      // a due day that isn't one (02-30) is kept in words
      ...(t.due && !due && { note: `due ${t.due}` }),
      ...(t.verb && { verb: t.verb }),
    }
  })
}

/** The brief without its task lines, its ### stages, and a ## Tasks heading left with nothing under it. */
export function stripTasks(src: string): string {
  const b = parseBrief(src)
  if (!b.tasks.length) return src
  const lines = src.split("\n")
  const drop = new Set(b.tasks.map((t) => t.line))
  let section = -1
  const sections: number[] = []
  lines.forEach((l, i) => {
    if (l.startsWith("## ")) section = /^##\s+tasks\s*$/i.test(l.trim()) ? (sections.push(i), i) : -1
    else if (section >= 0 && l.startsWith("### ")) drop.add(i)
  })
  for (const at of sections) {
    let end = lines.findIndex((l, i) => i > at && l.startsWith("## "))
    if (end < 0) end = lines.length
    const left = lines.slice(at + 1, end).filter((l, j) => !drop.has(at + 1 + j) && l.trim())
    if (left.length) continue
    for (let i = at; i < end; i++) drop.add(i)
  }
  // no run of blank lines where the section was (Markdown reads one blank line as it reads three)
  return lines
    .filter((_, i) => !drop.has(i))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
}

/** Moves the brief's tasks into the plan: answers with the brief to keep, or undefined when it had none. A task the
 *  plan already has (by its id) isn't added again. The brief is kept as it was when the plan can't take them. */
export async function migrateBrief(project: string, src: string): Promise<string | undefined> {
  const edits = briefTaskEdits(project, src)
  if (!edits.length) return undefined
  await readPlanOf(project)
  const had = new Set(planOf(project).entries.map((t) => t.id))
  const left = edits.filter((e) => !(e.op === "add" && had.has(e.id)))
  if (left.length) await editPlan(project, left)
  return stripTasks(src)
}
