// What whiteboard_write does to a plan and to the board's file (docs/whiteboards.feature WB3). Pure, so it's tested
// without Excalidraw: the page lays the plan out (plan.ts, scene.ts) and hands the elements here.
//
// The plan owns the elements it lays out (customData.plan); people's own drawing on the board is never touched by an
// agent's write, except an element the agent removes by id. A write re-lays the plan, so its elements win over the
// file's copies (version one past theirs), and plan elements the new plan no longer has are deleted.
import type { BoardPlan, Link, Note, Section } from "./plan"

/** A change to a plan by id: agents name what changes, never where it goes. */
export interface BoardPatch {
  title?: string
  /** sections added, or replaced whole by id */
  sections?: Section[]
  /** notes added to a section, or changed by id (fields given replace the note's) */
  notes?: (Partial<Note> & { id: string; section?: string })[]
  /** links added, or relabelled by from and to */
  links?: Link[]
  /** sections, notes, links ("FROM->TO") or any element on the board, by id */
  remove?: string[]
}

export function applyPatch(plan: BoardPlan, p: BoardPatch): BoardPlan {
  const gone = new Set(p.remove ?? [])
  let sections = plan.sections.map((s) => ({ ...s, notes: [...s.notes] }))
  for (const s of p.sections ?? []) {
    const at = sections.findIndex((x) => x.id === s.id)
    if (at < 0) sections.push({ ...s, notes: [...s.notes] })
    else sections[at] = { ...s, notes: [...s.notes] }
  }
  for (const n of p.notes ?? []) {
    const { section, ...note } = n
    const home = sections.find((s) => s.notes.some((x) => x.id === n.id))
    if (home) {
      const i = home.notes.findIndex((x) => x.id === n.id)
      const merged = { ...home.notes[i], ...note } as Note
      if (section && section !== home.id) {
        home.notes.splice(i, 1)
        target(sections, section).notes.push(merged)
      } else home.notes[i] = merged
    } else {
      if (!section) throw new Error(`note ${n.id} is new, so it needs the section it goes in`)
      if (note.text === undefined) throw new Error(`note ${n.id} is new, so it needs its text`)
      target(sections, section).notes.push(note as Note)
    }
  }
  sections = sections.filter((s) => !gone.has(s.id)).map((s) => ({ ...s, notes: s.notes.filter((n) => !gone.has(n.id)) }))
  const ids = new Set(sections.flatMap((s) => s.notes.map((n) => n.id)))
  const links = [...(plan.links ?? [])]
  for (const l of p.links ?? []) {
    const at = links.findIndex((x) => x.from === l.from && x.to === l.to)
    if (at < 0) links.push(l)
    else links[at] = l
  }
  const kept = links.filter((l) => ids.has(l.from) && ids.has(l.to) && !gone.has(`${l.from}->${l.to}`))
  return { title: p.title ?? plan.title, sections, ...(kept.length ? { links: kept } : {}) }
}

const target = (sections: Section[], id: string) => {
  const s = sections.find((x) => x.id === id)
  if (!s) throw new Error(`there's no section ${id} on the board`)
  return s
}

/** A plan an agent sent, checked: ids unique, links between notes that exist. */
export function checkPlan(plan: BoardPlan) {
  if (!plan || typeof plan.title !== "string" || !Array.isArray(plan.sections)) throw new Error("a plan has a title and sections")
  const seen = new Set<string>(["title"])
  for (const s of plan.sections) {
    for (const id of [s.id, ...(s.notes ?? []).map((n) => n.id)]) {
      if (!id || seen.has(id)) throw new Error(`id ${id || "(none)"} is missing or used twice: ids name things on the board`)
      seen.add(id)
    }
  }
  for (const l of plan.links ?? []) if (!seen.has(l.from) || !seen.has(l.to)) throw new Error(`link ${l.from}->${l.to} joins a note that isn't on the board`)
}

type El = { id: string; version?: number; versionNonce?: number; isDeleted?: boolean; customData?: Record<string, unknown>; [k: string]: unknown }

/** The elements to save for a write: the plan's new layout over the file's copies, the plan's dropped elements and
 *  removed ids deleted. People's elements aren't in the result, so the file's merge keeps them as they are. */
export function planWrite(laid: El[], file: El[], remove: string[] = []): El[] {
  const had = new Map(file.map((e) => [e.id, e]))
  const next = (id: string) => (had.get(id)?.version ?? 0) + 1
  const ids = new Set(laid.map((e) => e.id))
  const gone = new Set(remove)
  const out: El[] = laid.map((e) => ({ ...e, version: next(e.id), versionNonce: 0, customData: { ...e.customData, plan: true } }))
  for (const e of file) {
    if (e.isDeleted || ids.has(e.id)) continue
    // a removed element takes its label with it
    const dropped = (e.customData?.plan && !ids.has(e.id)) || gone.has(e.id) || gone.has(String(e.containerId ?? ""))
    if (dropped) out.push({ ...e, isDeleted: true, version: next(e.id), versionNonce: 0 })
  }
  return out
}

/** The board as an agent reads it: each live element by id, with its text, the frame it's in, what an arrow joins,
 *  and whether the plan laid it out or a person drew it. A label is read as its container's text. */
export function summarize(elements: El[]) {
  const live = elements.filter((e) => !e.isDeleted)
  const label = new Map(live.filter((e) => e.containerId).map((e) => [String(e.containerId), String(e.text ?? "")]))
  return live
    .filter((e) => !e.containerId)
    .map((e) => {
      const text = (e.type === "text" ? e.text : e.type === "frame" ? e.name : label.get(e.id)) as string | undefined
      const start = (e.startBinding as { elementId?: string } | null)?.elementId
      const end = (e.endBinding as { elementId?: string } | null)?.elementId
      return {
        id: e.id,
        kind: e.type as string,
        ...(text ? { text } : {}),
        ...(e.frameId ? { frame: e.frameId as string } : {}),
        ...(start || end ? { from: start, to: end } : {}),
        ...(e.link ? { link: e.link as string } : {}),
        by: e.customData?.plan ? "plan" : "person",
      }
    })
}
