// A method's parts as its editor shows them (methodedit.js): raea cloud's method (its method.ts) is the loop each project
// is told (text), its clock (minutes), each kind of step's limit (steps) and raea's other words to the agent by part
// (strategy). raea's default holds every part; a workspace keeps only the parts it changes (PATCH /v1/settings
// {method}), and a workflow only those it changes over its workspace's (PATCH /v1/triggers/:id {method}). Every part
// here is read from the API's default (GET /v1/settings/method), in its order, so a part raea adds shows with no change
// here. Pure: no page, no network, so the tests read it.

/** the parts of a method, by group, each a key ("text", "minutes.run", "steps.render", "strategy.box") */
export const GROUPS = [
  { id: "text", title: "How each project is worked", about: "The loop every project is told in its first message." },
  { id: "minutes", title: "The clock", about: "Minutes: the run's limit, when the first delivery is due, and when to stop improving." },
  { id: "steps", title: "Step limits", about: "Minutes a step of each kind may take before it's stopped." },
  { id: "strategy", title: "What the agent is told", about: "raea's other words to the agent: its system prompt, its notes, its first message around the brief, the stop tool, the footage note and the chat." },
]

/** a part's value in a method's overrides (a workspace's or a workflow's), or undefined when it doesn't change it */
export function valueIn(o, key) {
  if (!o) return undefined
  if (key === "text") return o.text
  const [group, part] = key.split(".")
  return o[group]?.[part]
}

/** a part's name as people read it: "hand_over" -> "Hand over", "minutes.run" -> "Run" */
export const nameOf = (key) => {
  const k = key.includes(".") ? key.split(".")[1] : "The loop"
  return (k[0].toUpperCase() + k.slice(1)).replace(/_/g, " ")
}

/** every part of the default, in its order: text, then minutes, steps and strategy as the API lists them */
export function keysOf(def) {
  return ["text", ...["minutes", "steps", "strategy"].flatMap((g) => Object.keys(def?.[g] ?? {}).map((k) => `${g}.${k}`))]
}

/**
 * each part as a level shows it: its value as worked by, whose it is, and what it would be without this level's own.
 *   def    raea's default method (whole)
 *   above  the overrides this level sits on: a workflow's workspace's; none for a workspace
 *   own    this level's overrides
 * from: "here" (this level changed it), "workspace" (the level above did), or "raea" (raea's default)
 */
export function rowsOf(def, above, own) {
  return keysOf(def).map((key) => {
    const group = key.includes(".") ? key.split(".")[0] : "text"
    const base = valueIn(def, key)
    const up = valueIn(above, key)
    const mine = valueIn(own, key)
    const inherited = up ?? base
    return { key, group, name: nameOf(key), kind: group === "minutes" || group === "steps" ? "minutes" : "words", value: mine ?? inherited, inherited, from: mine !== undefined ? "here" : up !== undefined ? "workspace" : "raea" }
  })
}

/** the method a PATCH sends to set one part: only that part, so the rest stay as they are */
export function patchOf(key, value) {
  if (key === "text") return { text: value }
  const [group, part] = key.split(".")
  return { [group]: { [part]: value } }
}
/** the method a PATCH sends to take this level's change of a part away (null: the level above's, else raea's) */
export const resetOf = (key) => patchOf(key, null)

/** a value as typed into a part's field, as the API takes it: minutes as a number; words as they are. null: not one */
export function parsed(row, typed) {
  if (row.kind === "minutes") {
    const n = Number(String(typed).trim())
    return Number.isFinite(n) && n > 0 ? n : null
  }
  return typeof typed === "string" && typed.trim() ? typed : null
}

/** the parts one version changed from the one before it (each version holds the method whole, as overrides): their
 *  keys, newest version first as the API lists them */
export function versionChanges(versions, def) {
  const keys = keysOf(def)
  return versions.map((v, i) => {
    const before = versions[i + 1]?.method ?? null
    return { ...v, changed: keys.filter((k) => JSON.stringify(valueIn(v.method, k)) !== JSON.stringify(valueIn(before, k))) }
  })
}

/** how many parts this level changes */
export const changedHere = (rows) => rows.filter((r) => r.from === "here").length
