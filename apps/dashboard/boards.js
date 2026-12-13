// Boards: each board is one of the workspace's forms (a web form, or a list in Trello, Asana, Linear or Jira), and its
// projects are the ones that form started. New project on a board is that board's form, filled in here; the same form
// is what a client fills in at its link, or what a card brings in from the tool. A board's form is the start of its
// workflow (workflow.js): its questions, then each step a person or an agent takes to Delivered (flow.js keeps it).
import { form, choose, flow, toast, copy, ask, logo, icon } from "/ui.js"
import { api, state, esc } from "/app.js"
import { FORM_ICON, headIcon, boardIcon, posterIcon, whoOf } from "/faceicon.js"
import * as S from "/sources.js"
import * as F from "/flow.js"

let cache = null // { at, ws, boards, agents, triggers }
export { headIcon, boardIcon, posterIcon, whoOf }

/** the boards (forms and tool lists) and the agents, fresh at most every few seconds */
let loading = null // one read at a time: everyone who asks while it's on the way gets the same one
export function load(force = false) {
  if (!force && cache && cache.ws === state.ws && Date.now() - cache.at < 4000) return Promise.resolve(cache)
  if (loading && loading.ws === state.ws) return loading.p
  const p = read().finally(() => { if (loading?.p === p) loading = null })
  loading = { ws: state.ws, p }
  return p
}
/** what the last read brought for this workspace, however old (a page draws it at once, then reads again), or null */
export const known = () => (cache && cache.ws === state.ws ? cache : null)
async function read() {
  const ws = state.ws
  const [t, a] = await Promise.all([api("/v1/triggers"), api("/v1/agents")])
  const agents = a.data || []
  const triggers = t.data || []
  const boards = triggers.filter((x) => x.kind === "form" || x.kind === "board" || x.kind === "webhook" || x.kind === "schedule").map((x) => {
    const ag = agents.find((g) => g.id === x.agent)
    return { id: x.id, name: x.name, kind: x.kind, app: x.kind === "board" ? x.watch?.app : null, url: x.url, agent: x.agent, agentName: ag?.name ?? "", client: x.client ?? null, assignee: x.assignee ?? null, loop: x.loop ?? [], fields: x.input ?? [], paused: x.paused, voice: !!x.voice, watch: x.watch, schedule: x.schedule, note: x.note }
  })
  const got = { at: Date.now(), ws, boards, agents, triggers }
  if (ws === state.ws) cache = got
  return got
}
export const forget = () => (cache = null)

/** the board this workspace was last on ("all" or a board's id) */
export const current = () => localStorage.getItem(`board-on:${state.ws}`) || "all"
export const setCurrent = (id) => localStorage.setItem(`board-on:${state.ws}`, id)

/* ---------- a new project: a board's form, filled in ---------- */

/** a question as the sheet's form asks it: a choice past five options (or synced from a source) is the dropdown */
export function toUi(f, src) {
  const opt = !f.required
  const hint = f.hint || (opt ? "Optional" : "")
  if (f.type === "choice") {
    const typed = (f.options ?? []).map((o) => ({ value: o, label: o }))
    const none = opt ? [{ value: "", label: "Not set" }] : []
    // raea's own clients, brands, games, agents, libraries: the API sends them as they are now, each with its logo
    // (account.ts liveOptions), so the dropdown shows the logos (11-23, Shane: "a dropdown of clients, brands, etc.
    // with their profile pic or logo")
    if (/^raea:(clients|brands|products|agents|libraries)$/.test(src ?? "") && f.options?.length) {
      const items = f.options.map((o) => ({ value: o, label: o, icon: f.logos?.[o] ? `<img src="${esc(f.logos[o])}" alt="" style="width:18px;height:18px;border-radius:5px;object-fit:cover;display:block">` : undefined }))
      return { key: f.key, label: f.label, type: "select", options: [...none, ...items], value: opt ? "" : undefined, hint: f.hint, required: !!f.required, placeholder: `Pick ${/^(a|an|the) /i.test(f.label) ? "" : /^[aeiou]/i.test(f.label) ? "an " : "a "}${f.label.toLowerCase()}` }
    }
    if (src) {
      // the whole list from its source (kept in this browser), its typed options while it can't be fetched
      const s = S.fromKey(src)
      const load = async (force) => { const r = await S.list(s, { force }); return r.items.length ? { ...r, items: [...none, ...r.items] } : { ...r, items: [...none, ...typed], at: 0 } }
      return { key: f.key, label: f.label, type: "select", load, note: S.describe(s).note, options: [...none, ...(S.cached(s)?.items.map((x) => ({ ...x, value: x.name, label: x.name })) ?? typed)], value: opt ? "" : undefined, hint: f.hint, required: !!f.required, placeholder: `Pick ${/^(a|an|the) /i.test(f.label) ? "" : /^[aeiou]/i.test(f.label) ? "an " : "a "}${f.label.toLowerCase()}` }
    }
    return { key: f.key, label: f.label, type: "choice", options: [...none, ...typed], value: opt ? "" : undefined, hint: f.hint, required: !!f.required, placeholder: `Pick ${/^(a|an|the) /i.test(f.label) ? "" : /^[aeiou]/i.test(f.label) ? "an " : "a "}${f.label.toLowerCase()}` }
  }
  const ph = { url: "https://…", email: "name@company.com", date: "2026-12-01", file: "A link to it (Drive, Dropbox, Frame.io)", document: "A link (a Google Doc, a game bible PDF), or paste it" }[f.type] ?? ""
  return { key: f.key, label: f.label, type: f.type === "long" || f.type === "document" ? "text" : "line", placeholder: ph, hint, required: !!f.required }
}

/** fills in a board's form and starts its project there (newproject.js); resolves the project, or null */
export const fillIn = (b) => import("/newproject.js").then((m) => m.projectOn(b))

/** which board a new project goes on: asked when there's more than one */
export async function pickBoard(title = "New project") {
  const { boards } = await load()
  if (!boards.length) return "none"
  if (boards.length === 1) return boards[0]
  const id = await choose({ title: title === "New project" ? "Which workflow?" : title, size: "wide", options: [...boards.map((b) => ({ value: b.id, label: b.name, icon: boardIcon(b, 18), hint: `${b.fields.length} question${b.fields.length === 1 ? "" : "s"} · ${b.agentName}` })), { value: "none", label: "Blank project", icon: icon("plus", 18), hint: "No workflow" }] })
  return id === "none" ? "none" : boards.find((b) => b.id === id) ?? null
}

/* ---------- boards themselves ---------- */

/** New workflow: how its projects start, then (for New project or its link) a name and who works it; the other ways
 *  ask their own setup (forms.js newForm) */
export function newBoard() {
  return flow(makeBoard)
}
async function makeBoard() {
  const how = await choose({ title: "New workflow", body: "How do its projects start?", size: "wide", options: [
    { value: "form", icon: FORM_ICON, label: "New project, or its link", hint: "From + here, or a client's link" },
    { value: "board", icon: ["trello", "asana", "slack"].map((a) => logo(a, 16)).join(""), label: "A change in a tool", hint: "Trello, Asana, Linear, Slack…" },
    { value: "webhook", icon: icon("webhook"), label: "A webhook", hint: "Another app posts to it" },
    { value: "schedule", icon: icon("clock"), label: "A schedule", hint: "Every day, week or month" },
  ] })
  if (!how) return null
  if (how !== "form") {
    const id = await (await import("/forms.js")).newForm(how)
    forget()
    const b = id && (await load(true)).boards.find((x) => x.id === id)
    if (b) { toast("Workflow made: now its steps"); editForm(b) }
    return b || null
  }
  const { agents } = await load(true)
  const v = await form({
    title: "Name the workflow",
    fields: [
      { key: "name", label: "Name", type: "line", placeholder: "Creator ads", required: true },
      { key: "agent", label: "Who works it", type: "choice", options: agents.map((a) => ({ value: a.id, label: a.name, icon: headIcon(a.look, 15) })), value: (agents.find((a) => !a.primary) ?? agents[0])?.id },
    ],
    ok: "Make it",
  })
  if (!v) return null
  try {
    const t = await api(`/v1/agents/${v.agent}/triggers`, { method: "POST", body: JSON.stringify({ kind: "form", name: v.name }) })
    forget()
    const { boards } = await load(true)
    const b = boards.find((x) => x.id === t.id)
    toast("Workflow made: now its steps")
    if (b) editForm(b)
    return b
  } catch (e) { toast(`Couldn't make it: ${e.message}`); return null }
}
export async function renameBoard(b) {
  const name = await ask({ title: "Rename workflow", input: "line", value: b.name, ok: "Rename" })
  if (!name || name === b.name) return false
  try { await api(`/v1/triggers/${b.id}`, { method: "PATCH", body: JSON.stringify({ name }) }); forget(); return true } catch (e) { toast(`Couldn't: ${e.message}`); return false }
}
export async function deleteBoard(b) {
  if (!(await ask({ title: `Delete the workflow “${b.name}”?`, body: `Its projects stay, under All projects.${b.kind === "form" ? " Its form's link stops working." : b.kind === "webhook" ? " Its webhook address stops working." : b.kind === "schedule" ? " Its schedule stops." : ` ${b.app ? b.app[0].toUpperCase() + b.app.slice(1) : "The tool"} stops starting projects.`}`, ok: "Delete", danger: true }))) return false
  try { await api(`/v1/triggers/${b.id}`, { method: "DELETE" }); forget(); toast("Workflow deleted"); return true } catch (e) { toast(`Couldn't: ${e.message}`); return false }
}
/** the menu items for one board (the title's dropdown, a right-click) */
export function boardItems(b, after) {
  return [
    { label: "Open the workflow", icon: "workflow", onSelect: () => (location.hash = `#/workflows/${encodeURIComponent(b.id)}`) },
    { label: "Open its form", hidden: b.kind !== "form", onSelect: () => window.open(b.url, "_blank", "noopener") },
    "-",
    { label: "Edit the workflow…", icon: "edit", onSelect: () => editForm(b) },
    { label: "Rename…", onSelect: async () => (await renameBoard(b)) && after?.() },
    "-",
    { label: "Copy its form link", hidden: b.kind !== "form", onSelect: () => copy(b.url, "Form link copied") },
    "-",
    { label: "Delete workflow…", danger: true, onSelect: async () => (await deleteBoard(b)) && after?.("deleted") },
  ]
}

/* ---------- a board's workflow (workflow.js), its form at the top ---------- */

/** opens a board's workflow builder; loaded when first needed (the studio's editor comes with it) */
export const editForm = (b) => import("/workflow.js").then((m) => m.editWorkflow(b))
