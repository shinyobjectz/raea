// Who: the one picker for a party (apps/dashboard/docs/home.feature HM3; Shane 12-03: a stop is assigned to you, and starting a project
// names who signs it off and who is in the loop: people, or "other agents via mcp or on sprites"). A party is a line
// the API reads as it is (projects.ts checkAssignee): "email:ana@studio.com", "agent:ag_1" (one of the workspace's agents,
// which reviews on its own Sprite), "mcp:claude-code:ana@studio.com" (an outside agent signed in over MCP as a member).
//   partyRow({ assignee, loop })    the New project sheet's quiet row: "Signs off: You" and "In the loop: +"; a sheet
//                                   field whose value is { assignee, loop } as party lines (assignee null: whoever starts it)
//   pickParty(anchor, o)            one party picked under an element: its line, or null
//   pickLoop(anchor, lines)         the loop picked: its lines, or null when it's left as it was
//   partyName(line) / lineOf(a)     a line as people read it ("You", "Reviewer", "Claude Code (ana@…)"); an Assignee as a line
// Everywhere a party is picked (a workflow's "Who signs off" and "In the loop", a step's "Who signs it off", a project's
// "Signs off") it's this picker, so the lists and the words are the same.
import { icon } from "/ui.js"
import { pick } from "/select.js"
import { api, state } from "/app.js"
import { headIcon } from "/boards.js"
import { style as tokenLook } from "/tokens.js"

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c])
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
let known = new Map() // line -> { label, icon } from the last list read, and names the API gave
const me = () => String(state.me?.email ?? state.settings?.you?.email ?? "").toLowerCase()

/** an Assignee ({ via, id, name }) as a party line; a line or a bare email as it is */
const VIA = /^(email|slack|asana|linear|agent|mcp):/
export function lineOf(a) {
  if (!a) return null
  if (typeof a === "string") return !VIA.test(a) && EMAIL.test(a) ? `email:${a.toLowerCase()}` : a
  const l = `${a.via}:${a.via === "email" || a.via === "mcp" ? String(a.id).toLowerCase() : a.id}`
  // a name the API already gave it is kept, so it reads as a name before the lists are in
  if (a.name && !known.has(l)) known.set(l, { value: l, label: a.name })
  return l
}
/** an outside agent's line as people read it: "Claude Code (ana@studio.com)" */
const mcpWords = (id) => {
  const i = id.indexOf(":")
  const tool = id.slice(0, i).split(/[-_.]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(" ")
  return `${tool || "An agent"} (${id.slice(i + 1)})`
}
/** a party line as people read it; "You" for the signed-in person; `empty` for none */
export function partyName(line, { you = true, empty = "You" } = {}) {
  if (!line) return empty
  const l = lineOf(line)
  if (you && l === `email:${me()}`) return "You"
  if (known.has(l)) return known.get(l).label
  const [via, ...rest] = l.split(":")
  const id = rest.join(":")
  return via === "mcp" ? mcpWords(id) : id
}

/** the people, agents and connected outside agents of the workspace, as pick() options (value: a party line) */
async function load(force) {
  const [people, agents, outside] = await Promise.all([
    api("/v1/settings/people").then((j) => j.data ?? []).catch(() => []),
    api("/v1/agents").then((j) => j.data ?? []).catch(() => []),
    // outside agents seen over the workspace's MCP server lately (HM8); none until it's there
    api("/v1/mcp/parties").then((j) => j.data ?? []).catch(() => []),
  ])
  const items = [
    ...people.map((p) => ({ value: `email:${String(p.email).toLowerCase()}`, label: String(p.email).toLowerCase() === me() ? "You" : p.name || p.email, icon: icon("user", 14), group: "People here" })),
    ...agents.map((a) => ({ value: `agent:${a.id}`, label: a.name, icon: headIcon(a.look, 14), group: "Agents" })),
    ...outside.map((o) => ({ value: `mcp:${o.id}`, label: o.name ?? mcpWords(o.id), icon: icon("terminal", 14), group: "Connected agents" })),
  ]
  // the signed-in person first
  items.sort((a, b) => (b.label === "You") - (a.label === "You"))
  for (const x of items) known.set(x.value, x)
  return { items, at: Date.now() }
}
/** "Someone by email": a party that isn't in the lists */
const byEmail = () => [{ key: "email", label: "Someone by email", placeholder: "name@company.com", make: async (v) => { if (!EMAIL.test(v)) throw new Error("That isn't an email address"); const value = `email:${v.toLowerCase()}`; known.set(value, { value, label: v.toLowerCase(), icon: icon("user", 14) }); return { value, label: v.toLowerCase() } } }]

/* the AI component library's picker (vendor/ai-home, ai/src/home.tsx), read the first time a party is
   picked; until it's in, or if it can't be read, the dashboard's own (select.js) */
let lib = null
function library() {
  if (!lib) {
    if (!document.querySelector('link[href="/vendor/ai/ai.css"]')) document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/vendor/ai/ai.css" }))
    lib = import("/vendor/ai-home/home.js").catch(() => null)
  }
  return lib
}
const ROLE = { owner: "Owner", admin: "Admin", member: "Member" }
/** everyone a stop or a loop can name, each with what they're doing now: an agent on a project, and since when */
async function parties({ agents = true } = {}) {
  const [{ items }, people, projects] = await Promise.all([
    load(),
    api("/v1/settings/people").then((j) => j.data ?? []).catch(() => []),
    api("/v1/projects?limit=100").then((j) => j.data ?? []).catch(() => []),
  ])
  const roleOf = new Map(people.map((p) => [`email:${String(p.email).toLowerCase()}`, ROLE[p.role] ?? ""]))
  const busy = new Map()
  for (const t of projects) if (t.status === "working" && !busy.has(`agent:${t.agent}`)) busy.set(`agent:${t.agent}`, t)
  return items.filter((x) => agents || x.value.startsWith("email:")).map((x) => {
    const at = busy.get(x.value)
    const person = x.value.startsWith("email:")
    return {
      line: x.value, name: x.label, kind: person ? "person" : "agent",
      detail: person ? roleOf.get(x.value) || x.value.slice(6) : x.value.startsWith("mcp:") ? "Connected agent" : at ? undefined : "Agent",
      ...(person ? {} : at ? { status: "working", task: at.title, since: at.updated_at } : { status: "idle" }),
    }
  })
}

/** one party under an element: its line, "" for `none` (no one named), or null (Esc). agents: false leaves the agents
 *  out (Spend) */
export async function pickParty(anchor, { value = null, label = "Who signs it off", agents = true, none = null } = {}) {
  const L = await library()
  if (L) return L.pickParty(anchor, { parties: await parties({ agents }), value: lineOf(value) ?? (none ? "" : `email:${me()}`), none, placeholder: agents ? "Find a person or an agent" : "Find a person" })
  return pickPlain(anchor, { value, label, agents, none })
}
function pickPlain(anchor, { value = null, label = "Who signs it off", agents = true, none = null } = {}) {
  const first = none ? [{ value: "", label: none, icon: icon("users", 14) }] : []
  return pick(anchor, {
    label, placeholder: "Find a person or an agent", value: lineOf(value) ?? (none ? "" : null),
    load: async (force) => { const r = await load(force); return { ...r, items: [...first, ...(agents ? r.items : r.items.filter((x) => x.value.startsWith("email:")))] } },
    create: byEmail, empty: "No one here yet",
  })
}
/** the loop under an element: its lines, or null when it's left as it was. The library's picker adds one at a time,
 *  and picking someone already in it takes them out */
export async function pickLoop(anchor, lines = []) {
  const L = await library()
  if (!L) return pickLoopPlain(anchor, lines)
  const now = lines.map(lineOf)
  const all = (await parties()).map((p) => (now.includes(p.line) ? { ...p, detail: "In the loop · pick to take out" } : p))
  const v = await L.pickParty(anchor, { parties: all, placeholder: "Add people or agents to the loop" })
  if (v == null || v === "") return null
  return now.includes(v) ? now.filter((l) => l !== v) : [...now, v]
}
function pickLoopPlain(anchor, lines = []) {
  return pick(anchor, { multi: true, label: "In the loop", placeholder: "Find people or agents", value: lines.map(lineOf), load, create: byEmail })
}

/** the New project sheet's row: who signs it off (the workflow's assignee, else You) and who is in the loop (the
 *  workflow's, plus whoever is added). A sheet field (sheet.js shape) whose value is { assignee, loop } as party lines;
 *  assignee null when it's left as You (the API makes whoever starts it the assignee) */
export function partyRow({ assignee = null, loop = [], empty = "You", onChange = null } = {}) {
  tokenLook()
  let signs = lineOf(assignee)
  let ring = loop.map(lineOf).filter(Boolean)
  const w = document.createElement("div")
  w.className = "tk-row"
  w.setAttribute("role", "group")
  w.setAttribute("aria-label", "Who")
  const value = () => ({ assignee: signs, loop: [...ring] })
  const changed = () => { w.dispatchEvent(new Event("input", { bubbles: true })); onChange?.(value()) }
  // the tokens' look (tokens.js): one set token says who signs off, one per party in the loop with its x (the first
  // says "In the loop"), and a dashed + to add one ("+ In the loop" while it's empty)
  const draw = () => {
    w.innerHTML = `<span class="tk set"><button type="button" class="tk-b" data-signs aria-haspopup="dialog"><span class="tk-l">Signs off</span><b>${esc(partyName(signs, { empty }))}</b></button></span>${ring.map((l, i) => `<span class="tk set"><button type="button" class="tk-b" data-loop aria-haspopup="dialog">${i ? "" : `<span class="tk-l">In the loop</span>`}<b>${esc(partyName(l))}</b></button><button type="button" class="tk-x" data-out="${i}" aria-label="Take ${esc(partyName(l))} out of the loop">${icon("close", 12)}</button></span>`).join("")}<span class="tk"><button type="button" class="tk-b" data-loop aria-haspopup="dialog" aria-label="Add to the loop">${icon("plus", 13)}${ring.length ? "" : `<span class="tk-l">In the loop</span>`}</button></span>`
  }
  w.addEventListener("click", async (e) => {
    const out = e.target.closest("[data-out]")
    if (out) { ring.splice(Number(out.dataset.out), 1); draw(); changed(); return }
    if (e.target.closest("[data-signs]")) {
      const you = empty === "You"
      const v = await pickParty(e.target.closest("[data-signs]"), { value: signs ?? (you ? `email:${me()}` : null), none: you ? null : empty })
      if (v != null) { signs = v === "" || (you && v === `email:${me()}`) ? null : v; draw(); changed() }
      return
    }
    if (e.target.closest("[data-loop]")) {
      const v = await pickLoop(e.target.closest("[data-loop]"), ring)
      if (Array.isArray(v)) { ring = v; draw(); changed() }
    }
  })
  draw()
  // the names come with the lists: read once, then drawn again with them
  load().then(draw, () => {})
  return { el: w, get: value, draft: value, set: () => {}, check: () => null, focus: () => w.querySelector("button")?.focus(), target: () => w.querySelector("button"), dispose: () => {} }
}
