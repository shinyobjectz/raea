// A board's workflow: what New project asks, then each step from there to Delivered, in order. A step is either
//   a person's     { kind: "person", name, stop, who, decides, questions }  someone fills in or decides: approves or
//                  sends back. `stop` is the agent's stop it is (plan, spend, first_cut, deliver: agents.ts REVIEWS), or
//                  null for a check of the board's own; `who` is "assignee", "link" (anyone with the review link) or an
//                  email; `decides` is "approve" or "fill" (answers `questions`, asked there)
//   an agent's     { kind: "agent", name, agent, makes, checks, onFail }    the agent makes something and checks it
//                  before it moves on: `checks` are lines it must pass ("9:16", "under 30 s"); `onFail` "retry" or "stop"
// Agents stay the housing for skills, memory and tools: a step names which agent does it (null: the board's own).
// Where it's kept: the API change (src/harness/steps.ts, plan.ts) keeps a board's questions and steps on its trigger
// (trigger.input, trigger.steps). Until that's deployed, the live API keeps questions per agent (its Input) and stops
// per agent (its review): saving writes those, and the rest of the workflow (the steps, where options come from) is
// kept in this browser. A trigger that comes back with a `steps` key means the API has the change.
import { api, state } from "/app.js"

export const STOPS = {
  plan: { name: "Plan", line: "Approve the plan", makes: "A plan: the idea, the shots, and what it will cost", agentName: "Plans it" },
  spend: { name: "Spend", line: "Approve before it spends on generation", makes: "What it will pay for, and why", agentName: "Prices the generation" },
  first_cut: { name: "Rough cut", line: "Review the first cut", makes: "A first cut", agentName: "Makes the first cut" },
  deliver: { name: "Delivery", line: "Approve before it delivers", makes: "The finished files, named and sized", agentName: "Finishes it" },
}
export const ORDER = ["plan", "spend", "first_cut", "deliver"]
/** check lines a team often wants, offered as one click */
export const CHECK_IDEAS = ["3 videos", "9:16", "Under 30 s", "Brand logo in the last 2 s", "Captions on", "Hook in the first 2 s", "No music under the voice", "Check model scores it 7 or more", "Named Game_Network_Version"]

const rid = () => `s-${Math.random().toString(36).slice(2, 8)}`
export const newStep = (kind, agent = null) => kind === "person"
  ? { id: rid(), kind, name: "A person checks", stop: null, who: "assignee", decides: "approve", questions: [] }
  : { id: rid(), kind, name: "Makes it", agent, makes: "", checks: [], onFail: "retry" }

/** the steps an agent's stops make today: before each stop, the agent makes what it shows there */
export function defaultSteps(a) {
  const review = ORDER.filter((r) => (a?.review ?? []).includes(r))
  const steps = []
  for (const r of review) {
    steps.push({ id: rid(), kind: "agent", name: STOPS[r].agentName, agent: null, makes: STOPS[r].makes, checks: [...(a?.rules?.[r]?.needs ?? [])], onFail: "retry" })
    steps.push({ id: rid(), kind: "person", name: a?.stages?.[r]?.name ?? STOPS[r].name, stop: r, who: a?.rules?.[r]?.who ?? "assignee", decides: "approve", questions: [] })
  }
  if (!review.includes("deliver")) steps.push({ id: rid(), kind: "agent", name: "Finishes and delivers", agent: null, makes: "The finished files", checks: [], onFail: "retry" })
  return steps
}

/** the agent's stops a workflow keeps, in the API's order (it keeps them as a set) */
export const reviewOf = (steps) => ORDER.filter((r) => steps.some((s) => s.kind === "person" && s.stop === r))
/** whether the steps' stops come in the API's order (the live API can't keep another) */
export const inOrder = (steps) => { const seen = steps.filter((s) => s.kind === "person" && s.stop).map((s) => ORDER.indexOf(s.stop)); return seen.every((v, i) => !i || v > seen[i - 1]) }

/** what keeps a workflow from saving, said in the editor */
export function problems(steps) {
  const out = []
  const stops = steps.filter((s) => s.kind === "person" && s.stop).map((s) => s.stop)
  const twice = stops.find((s, i) => stops.indexOf(s) !== i)
  if (twice) out.push(`Two steps are both the ${STOPS[twice].name} stop: make one of them a check of its own.`)
  steps.forEach((s, i) => {
    if (!String(s.name ?? "").trim()) out.push(`Step ${i + 1} needs a name.`)
    if (s.kind === "agent" && !String(s.makes ?? "").trim()) out.push(`Say what “${s.name || `step ${i + 1}`}” makes.`)
    if (s.kind === "person" && s.decides === "fill" && !s.questions?.length) out.push(`“${s.name || `Step ${i + 1}`}” fills in answers: give it a question.`)
  })
  if (steps.length > 16) out.push("A workflow has at most 16 steps.")
  return out
}

/* ---------- this browser's copy ---------- */

const localKey = (id) => `raea-flow:${state.ws}:${id}`
export function readLocal(id) { try { return JSON.parse(localStorage.getItem(localKey(id)) ?? "null") } catch { return null } }
export function writeLocal(id, flow) { try { localStorage.setItem(localKey(id), JSON.stringify({ ...flow, at: Date.now() })) } catch {} }

/** whether the API keeps workflows on triggers (the change in src/harness/steps.ts is deployed) */
export const apiKeepsFlows = (trigger) => !!trigger && Object.hasOwn(trigger, "steps")

/** a board's workflow as the editor starts it: { questions, sources: { key: source key }, steps, where } where is
 *  "api" (the trigger keeps it), "browser" (steps kept here) or "new" (made from the agent's stops just now) */
export function flowOf(b, a, trigger) {
  if (apiKeepsFlows(trigger) && trigger.steps) {
    const questions = trigger.input ?? []
    return { questions, sources: Object.fromEntries(questions.filter((f) => f.source).map((f) => [f.key, f.source])), steps: trigger.steps, where: "api" }
  }
  const mine = readLocal(b.id)
  // only a workflow asks questions (11-25): an agent has none
  const questions = trigger?.input ?? []
  const sources = { ...(mine?.sources ?? {}), ...Object.fromEntries(questions.filter((f) => f.source).map((f) => [f.key, f.source])) }
  // steps kept here are used while they agree with the agent's stops; someone changed those elsewhere: start again
  const agree = mine?.steps && reviewOf(mine.steps).join() === ORDER.filter((r) => a.review.includes(r)).join()
  return { questions, sources, steps: agree ? mine.steps : defaultSteps(a), where: agree ? "browser" : "new" }
}

/** a board's sources, for New project: { key: source key } (the trigger's fields, else this browser's) */
export function sourcesOf(b) {
  const own = Object.fromEntries((b.fields ?? []).filter((f) => f.source).map((f) => [f.key, f.source]))
  return { ...(readLocal(b.id)?.sources ?? {}), ...own }
}

/** saves a workflow where it can go: the trigger (once the API keeps it), else the agent's Input and stops, and this
 *  browser's copy. Resolves where it went: "api" or "browser" */
export async function saveFlow(b, a, trigger, { questions, sources, steps, extra = null }) {
  const withSources = questions.map((f) => (sources[f.key] ? { ...f, source: sources[f.key] } : f))
  // extra: what the workflow page's own fields add (its name, how it starts, who signs off, a version note)
  if (apiKeepsFlows(trigger) && b.kind !== "agent") {
    await api(`/v1/triggers/${b.id}`, { method: "PATCH", body: JSON.stringify({ ...(extra ?? {}), input: withSources, steps }) })
    writeLocal(b.id, { sources })
    return "api"
  }
  const body = {}
  const review = reviewOf(steps)
  if (review.join() !== ORDER.filter((r) => a.review.includes(r)).join()) body.review = review
  if (body.review) await api(`/v1/agents/${a.id}`, { method: "PATCH", body: JSON.stringify(body) })
  writeLocal(b.id, { sources, steps })
  return "browser"
}
