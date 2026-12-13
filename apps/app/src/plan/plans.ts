// Each project's plan as the page has it (raea docs/plan.feature PL4): the brief's plan as JSON, read through the host
// (host/plan.ts, which runs `raea goal tasks`), changed by plan edits (@raea/task) the page makes at once and the host
// then writes back where each task is written, and read again when it changes on disk (an agent outside raea, a person
// in their editor). Nothing here is React state:
// the to-do list, the board, the composer, raea's own work and the agents' tools all share it, and a component reads
// it with usePlans.
import { useEffect, useSyncExternalStore } from "react"
import { applyEdits, newId, newPlan, readPlan, type Plan, type PlanEdit, type PlanFile } from "@raea/task"
import { world } from "@/model/data"
import { workspaceNameOf } from "@/model/workspace"
import { APP_KEYWORDS } from "./keywords"

/** A plan's value from its JSON text (what the page keeps); none for an empty or broken one */
function fileOf(text: string | undefined): PlanFile | undefined {
  if (!text) return undefined
  try {
    return JSON.parse(text) as PlanFile
  } catch {
    return undefined
  }
}

interface Kept {
  /** the plan's value as JSON */
  text: string
  /** the file's stamp when last read (host/plan.ts), null before the host has answered or when there's no file */
  stamp: string | null
  /** edits sent and not answered yet: a read from disk waits until they are */
  pending: number
  /** the host's calls for this project, one after another */
  queue: Promise<unknown>
}

const kept = new Map<string, Kept>()
const subs = new Set<() => void>()
let snapshot: Readonly<Record<string, string>> = {}
/** the demo world (RAEA_DEMO) keeps nothing: its plans live in the page */
let local = false

function changed() {
  snapshot = Object.fromEntries([...kept].map(([p, k]) => [p, k.text]))
  subs.forEach((f) => f())
}
const subscribe = (f: () => void) => (subs.add(f), () => void subs.delete(f))

/** No host: plans are the page's only (the demo world). */
export const keepPlansInPage = () => void (local = true)

const titleOf = (project: string) => world.projects.find((p) => p.id === project)?.name ?? project

async function host<T>(body: Record<string, unknown>): Promise<T> {
  const r = await fetch("/host/plan", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  if (!r.ok) throw new Error((await r.text()) || `the host answered ${r.status}`)
  return (await r.json()) as T
}

function entry(project: string): Kept {
  let k = kept.get(project)
  if (!k) {
    k = { text: JSON.stringify(newPlan(titleOf(project), APP_KEYWORDS)), stamp: null, pending: 0, queue: Promise.resolve() }
    kept.set(project, k)
    // told after the render that asked for it, never during it
    queueMicrotask(() => {
      changed()
      void readPlanOf(project)
    })
  }
  return k
}

function inTurn<T>(k: Kept, f: () => Promise<T>): Promise<T> {
  const next = k.queue.then(f, f)
  k.queue = next.catch(() => undefined)
  return next
}

/** The plan's text read again from the project's folder; kept unless edits are on their way (their answer brings it).
 *  `name`: an agent is about to read it, so a task written without an id (by hand) is given one first. */
export function readPlanOf(project: string, name = false): Promise<void> {
  const k = entry(project)
  if (local) return Promise.resolve()
  return inTurn(k, async () => {
    const r = await host<{ text?: string | null; stamp?: string | null; same?: boolean }>({ op: "read", workspace: workspaceNameOf(project), project, stamp: k.stamp, ...(name && { name }) }).catch(() => undefined)
    if (!r || r.same || typeof r.text !== "string" || k.pending) return
    k.stamp = r.stamp ?? null
    if (r.text === k.text) return
    k.text = r.text
    changed()
  })
}

/** The plan's text as the page has it now. */
export const planText = (project: string): string => entry(project).text

const parsed = new Map<string, Plan>()
/** The plan read, the same value for the same text. */
export function planOf(project: string): Plan {
  const text = planText(project)
  let p = parsed.get(text)
  if (!p) {
    if (parsed.size > 64) parsed.clear()
    p = readPlan(fileOf(text))
    parsed.set(text, p)
  }
  return p
}
/** A plan read from text already in hand (a usePlans snapshot). */
export const planFrom = (text: string | undefined): Plan => {
  if (text === undefined) return readPlan(undefined)
  let p = parsed.get(text)
  if (!p) {
    p = readPlan(fileOf(text))
    parsed.set(text, p)
  }
  return p
}

/** Plans read from a usePlans snapshot, by project. */
export const plansFrom = (texts: Readonly<Record<string, string>>): Record<string, Plan> => Object.fromEntries(Object.entries(texts).map(([p, t]) => [p, planFrom(t)]))

/** Each named project's plan text, read from its folder the first time; re-renders when any plan changes. */
export function usePlans(projects: readonly string[] = []): Readonly<Record<string, string>> {
  const all = useSyncExternalStore(subscribe, () => snapshot, () => snapshot)
  const key = projects.join("\0")
  useEffect(() => {
    for (const p of key ? key.split("\0") : []) entry(p)
  }, [key])
  return all
}

/** The plans as they are now, outside React (an agent's tool, raea's own work). */
export const plansNow = (): Readonly<Record<string, string>> => snapshot

/** Each add without an id is given one here, so the page and the host name the new task alike. */
function named(text: string, edits: readonly PlanEdit[]): PlanEdit[] {
  const taken = new Set(readPlan(fileOf(text)).entries.flatMap((t) => (t.id ? [t.id] : [])))
  return edits.map((e) => {
    if (e.op !== "add" || e.id) return e
    const id = newId(taken)
    taken.add(id)
    return { ...e, id }
  })
}

/** Whether an edit names a task by its place (#N), which holds only in the text it was counted in. */
const byPlace = (e: PlanEdit) => [e.op === "add" ? undefined : e.ref, "under" in e ? e.under : undefined, "before" in e ? e.before : undefined, "after" in e ? e.after : undefined].some((r) => r && /^#\d+$/.test(r))

/** Makes the edits now, in the page, and on the brief's plan through the host. Throws what's wrong with them at once (a task
 *  that isn't there, a day that isn't one); answers with each edit's task id, the text once it's written and the text
 *  they were made on (`base`: what Undo puts back, the file's own when another writer had changed it). */
export function editPlan(project: string, edits: readonly PlanEdit[]): Promise<{ text: string; refs: string[]; base: string }> {
  const k = entry(project)
  const before = k.text
  const sent = named(before, edits)
  const here = applyEdits(fileOf(before), sent)
  const text = JSON.stringify(here.file)
  k.text = text
  changed()
  if (local) return Promise.resolve({ text, refs: here.refs, base: before })
  k.pending++
  return inTurn(k, async () => {
    let r: { text: string | null; stamp?: string | null; refs?: string[]; base?: string }
    try {
      r = await host({ op: "apply", workspace: workspaceNameOf(project), project, edits: sent, title: titleOf(project), ...(sent.some(byPlace) && { expect: before }) })
    } catch (e) {
      // the file had changed under the edit (a task an agent removed): it's read again as it is, after this. The
      // stamp is forgotten, since the file is unchanged while the page's text holds the edit that didn't land
      k.pending--
      k.stamp = null
      console.warn(`the plan of ${project}: ${(e as Error).message}`)
      void readPlanOf(project)
      throw e
    }
    k.pending--
    // the e2e host keeps nothing: the page's plan is the plan
    if (typeof r.text !== "string") return { text: k.text, refs: here.refs, base: before }
    k.stamp = r.stamp ?? null
    // the file's text once the last edit sent is in it (earlier answers would take the later edits out a moment)
    if (!k.pending && r.text !== k.text) {
      k.text = r.text
      changed()
    }
    return { text: r.text, refs: r.refs ?? here.refs, base: r.base ?? before }
  })
}

/** Undo: `text` written back only while the plan is still `base` (here, and on disk). False when it has changed since. */
export function putPlan(project: string, text: string, base: string): Promise<boolean> {
  const k = entry(project)
  if (k.text !== base) return Promise.resolve(false)
  k.text = text
  changed()
  if (local) return Promise.resolve(true)
  k.pending++
  return inTurn(k, async () => {
    const r = await host<{ text: string | null; stamp?: string | null; put?: boolean; kept?: boolean }>({ op: "put", workspace: workspaceNameOf(project), project, text, base })
      .catch((e: Error) => {
        // not written: the file as it is, read again after this
        k.stamp = null
        void readPlanOf(project)
        throw e
      })
      .finally(() => k.pending--)
    // the e2e host keeps nothing: the page's plan is the plan
    if (r.kept === false) return true
    k.stamp = r.stamp ?? null
    // changed on disk since: the file as it is
    if (!r.put && typeof r.text === "string") {
      k.text = r.text
      changed()
    }
    return !!r.put
  })
}

/** Reads every named project's plan again every few seconds while mounted (an agent outside raea edits it), and
 *  when the window comes back into focus. */
export function usePlanWatch(projects: readonly string[], every = 3000) {
  const key = projects.join("\0")
  useEffect(() => {
    if (!key || local) return
    const ps = key.split("\0")
    const look = () => ps.forEach((p) => void readPlanOf(p))
    const t = window.setInterval(look, every)
    window.addEventListener("focus", look)
    return () => {
      window.clearInterval(t)
      window.removeEventListener("focus", look)
    }
  }, [key, every])
}
