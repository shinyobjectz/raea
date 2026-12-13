// Forms: everything that starts a project, each said in one sentence. A web form anyone with its link fills in, a webhook
// another app posts to, a schedule, or a card moving in a tool (Trello, Asana, Linear, Jira). They're raea cloud's triggers.
import { ask, choose, form, flow, toast, copy, logo, icon } from "/ui.js"
import { empty, newCard } from "/empty.js"
import { esc, ago, api, panel, setTitleCount } from "/app.js"
import { STATUS } from "/base.js"
import * as B from "/boards.js"
import { pickParty, partyName } from "/whopick.js"
import { details, pill, copyRow, wireCopies, wireName, copyMenu } from "/details.js"
import { APPS, HOW, levelsOf } from "/studio/apps.js"

/** the tools a card (an issue, a task, a message) can start projects from, in the studio's words (site/studio/apps.js) */
const TOOLS = Object.entries(APPS).filter(([, a]) => a.uses.includes("trigger") && a.signals)
/** a watch's change, in its tool's words: [id, label, generic signal, field, example] */
const signalOf = (w) => APPS[w?.app]?.signals?.find((x) => x[2] === w.signal && (x[3] || "") === (w.field || "")) ?? APPS[w?.app]?.signals?.find((x) => x[2] === w?.signal)

let root = null
let loading = null // mount's load(), which the rail's + waits for
let triggers = []
let projects = []
let agents = []
let filter = ""
let want = null // a form to open once loaded (#/forms/<id>)
/** a form's tile: the tool's own logo for a card in a tool */
const tile = (t, size = 20) => (t.kind === "board" && t.watch?.app ? logo(t.watch.app, size) : ICON[t.kind])
const asBoard = (t) => ({ id: t.id, name: t.name, agent: t.agent, kind: t.kind, app: t.kind === "board" ? t.watch?.app : null, url: t.url })

const ICON = {
  form: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><rect x="4" y="2.8" width="12" height="14.4" rx="2"/><path d="M7 7h6M7 10h6M7 13h3.5"/></svg>`,
  webhook: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M8.5 11.5a3 3 0 004.2 0l2.6-2.6a3 3 0 00-4.2-4.2l-.9.9"/><path d="M11.5 8.5a3 3 0 00-4.2 0l-2.6 2.6a3 3 0 004.2 4.2l.9-.9"/></svg>`,
  schedule: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="10" cy="10" r="7"/><path d="M10 6v4l2.5 2"/></svg>`,
  board: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="2.8" y="3.5" width="14.4" height="13" rx="2"/><path d="M7.5 3.5v13M12.5 3.5v13"/></svg>`,
}
const KIND = { form: "Web form", webhook: "Webhook", schedule: "Schedule", board: "From a tool" }
const app = (a) => APPS[a]?.name ?? (a ? a[0].toUpperCase() + a.slice(1) : "a tool")

function every(repeat) {
  const m = /(\d+)([hdwmy])/.exec(repeat ?? "")
  if (!m) return null
  const unit = { h: "hour", d: "day", w: "week", m: "month", y: "year" }[m[2]]
  return m[1] === "1" ? `every ${unit}` : `every ${m[1]} ${unit}s`
}
/** what a form does, as a sentence */
function sentence(t) {
  if (t.kind === "form") return "Anyone with the link fills in a short form"
  if (t.kind === "webhook") return "Another app posts to its address"
  if (t.kind === "schedule") {
    const at = t.schedule?.at ? new Date(t.schedule.at) : null
    const when = at ? at.toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" }) : ""
    return every(t.schedule?.repeat) ? `${every(t.schedule.repeat)[0].toUpperCase()}${every(t.schedule.repeat).slice(1)}, from ${when}` : `Once, ${when}`
  }
  const w = t.watch ?? {}
  const item = APPS[w.app]?.item ?? "card", sg = signalOf(w)
  if (!sg) return `When a ${app(w.app)} ${item} in “${w.where}” changes`
  return sg[2] === "new" ? `When a ${app(w.app)} ${item} is added in “${w.where}”` : `When a ${app(w.app)} ${item} in “${w.where}”: ${sg[1].toLowerCase()} “${w.value}”`
}
const started = (t) => projects.filter((p) => p.from === t.id)
const fields = (t) => (t.input?.length ? t.input : t.brief) ?? []

function render() {
  if (!root) return
  const shown = filter ? triggers.filter((t) => [t.name, sentence(t), KIND[t.kind], t.note, ...fields(t).map((f) => f.label)].join(" ").toLowerCase().includes(filter)) : triggers
  setTitleCount(triggers.length)
  if (!triggers.length) {
    root.innerHTML = `<div class="page">${empty({ art: "trigger", title: "Nothing starts work yet", line: "A form anyone can fill in, a webhook, a schedule or a change in a tool starts a project.", action: { label: "New trigger" } })}</div>`
    root.querySelector("[data-new]").onclick = () => newForm()
    return
  }
  root.innerHTML = `<div class="page"><div class="rows">${shown.map((t, i) => `
    <article class="row${filter && i === 0 ? " top" : ""}" data-id="${t.id}" tabindex="0" aria-selected="${panel.id === t.id}">
      <span class="tile" title="${KIND[t.kind]}">${tile(t)}</span>
      <div class="row-main"><h3>${esc(t.name)}</h3><p>${esc(sentence(t))}</p></div>
      <div class="row-meta"><b>${t.fired ? `${t.fired} project${t.fired === 1 ? "" : "s"}` : "Not used yet"}</b>${t.last_fired_at ? ago(t.last_fired_at) : ""}</div>
      <button class="switch" role="switch" aria-checked="${!t.paused}" aria-label="${t.paused ? "Paused" : "Live"}" title="${t.paused ? "Paused: turn on" : "Live: pause"}"></button>
    </article>`).join("") || `<div class="empty">No matches</div>`}${filter ? "" : newCard("New trigger", "data-new", "A form, a webhook, a schedule or a tool")}</div></div>`
  root.querySelector("[data-new]")?.addEventListener("click", () => newForm())
}

async function load() {
  const [t, p, c] = await Promise.all([api("/v1/triggers"), api("/v1/projects?limit=100"), B.load().catch(() => ({ agents }))])
  agents = c.agents
  triggers = t.data || []
  projects = p.data || []
  render()
  if (want) { const t = triggers.find((x) => x.id === want); want = null; if (t) show(t) }
  else if (panel.id && triggers.some((x) => x.id === panel.id)) show(triggers.find((x) => x.id === panel.id))
}

/* ---------- actions ---------- */

/** one change to a form, saved at once (the details view's in-place edits) */
async function patch(t, body, said = "Saved") {
  try { await api(`/v1/triggers/${t.id}`, { method: "PATCH", body: JSON.stringify(body) }); B.forget(); toast(said); load() } catch (e) { toast(`Couldn't save: ${e.message}`) }
}
/** who signs its projects off: the same picker as everywhere (whopick.js); none is whoever starts each one */
async function signsOff(t, at) {
  const v = await pickParty(at, { value: t.assignee, none: "Whoever starts it" })
  if (v !== null) patch(t, { assignee: v || null }, v ? `${partyName(v)} signs off` : "Whoever starts it signs off")
}
async function editNote(t) {
  const v = await ask({ title: "What each project is given", input: "text", value: t.note || "", placeholder: "Three new hook variants for the top game this week, 9:16, TikTok.", ok: "Save", required: false })
  if (v !== null && v !== (t.note || "")) patch(t, { note: v })
}
async function setPaused(t, paused) {
  try { await api(`/v1/triggers/${t.id}`, { method: "PATCH", body: JSON.stringify({ paused }) }); toast(paused ? `Paused: ${t.name}` : `Live: ${t.name}`); load() } catch (e) { toast(`Couldn't: ${e.message}`) }
}
async function remove(t) {
  if (!(await ask({ title: `Delete “${t.name}”?`, body: "Projects it already started stay. Its link or address stops working.", ok: "Delete", danger: true }))) return
  try { await api(`/v1/triggers/${t.id}`, { method: "DELETE" }); toast("Deleted"); if (panel.id === t.id) panel.close(); load() } catch (e) { toast(`Couldn't: ${e.message}`) }
}
async function runNow(t) {
  try { await api(`/v1/triggers/${t.id}/fire`, { method: "POST", body: "{}" }); toast("Started a project"); load() } catch (e) { toast(`Couldn't: ${e.message}`) }
}
function curl(t) {
  const body = Object.fromEntries(fields(t).map((f) => [f.key, f.type === "choice" ? (f.options?.[0] ?? "") : f.label]))
  return `curl -X POST ${t.url} \\\n  -H 'content-type: application/json' \\\n  -d '${JSON.stringify(Object.keys(body).length ? body : { brief: "What you need" })}'`
}

/** given: the kind, when it's already been picked (New workflow); a click's event is never one */
export function newForm(given = null) {
  return flow(() => makeForm(typeof given === "string" ? given : null))
}
async function makeForm(given) {
  const kind = given ?? await choose({
    title: "New trigger",
    body: "What starts a project?",
    size: "wide", // its tool step is a grid of tiles, and a flow keeps its first width
    options: [
      { value: "form", icon: ICON.form, label: "A web form", hint: "A link anyone can fill in" },
      { value: "board", icon: ["trello", "asana", "slack"].map((a) => logo(a, 16)).join(""), label: "A change in a tool", hint: "Trello, Asana, Linear, Slack…" },
      { value: "webhook", icon: ICON.webhook, label: "A webhook", hint: "Another app posts to it" },
      { value: "schedule", icon: ICON.schedule, label: "A schedule", hint: "Every day, week or month" },
    ],
  })
  if (!kind) return
  const { agents: team } = await B.load()
  const who = { key: "agent", label: "Who works it", type: "choice", options: team.map((a) => ({ value: a.id, label: a.name, icon: B.headIcon(a.look, 13) })), value: (team.find((a) => !a.primary) ?? team[0])?.id }
  let body = null
  if (kind === "form") {
    const v = await form({ title: "A web form", fields: [{ key: "name", label: "Name", type: "line", placeholder: "Creative requests" }, who], ok: "Make it" })
    if (v) body = { kind, name: v.name, agent: v.agent }
  } else if (kind === "webhook") {
    const v = await form({ title: "A webhook", fields: [{ key: "name", label: "Name", type: "line", placeholder: "From our CRM" }, who], ok: "Make it" })
    if (v) body = { kind, name: v.name, agent: v.agent }
  } else if (kind === "schedule") {
    const v = await form({ title: "A schedule", fields: [
      { key: "name", label: "Name", type: "line", placeholder: "Weekly UA refresh" },
      { key: "repeat", label: "How often", type: "choice", options: [{ value: "+1d", label: "Every day" }, { value: "+1w", label: "Every week" }, { value: "+1m", label: "Every month" }, { value: "", label: "Once" }], value: "+1w" },
      { key: "note", label: "What each project is given", type: "text", placeholder: "Three new hook variants for the top game this week, 9:16, TikTok." },
      who,
    ], ok: "Make it" })
    if (v) { const at = new Date(Date.now() + 3600_000); at.setMinutes(0, 0, 0); body = { kind, name: v.name, note: v.note, schedule: { at: at.toISOString(), repeat: v.repeat || null }, agent: v.agent } }
  } else {
    // first the tool, then its setup in that tool's own words (Asana: Project › Section, "Moves to section")
    const a = await choose({ title: "Which tool?", compact: true, options: TOOLS.map(([id, x]) => ({ value: id, label: x.name, icon: logo(id, 18), hint: levelsOf(id) })) })
    if (!a) return
    const t = APPS[a]
    // how to point the tool at it comes after it's made, with its link to copy
    const v = await form({ title: `From ${t.name}`, fields: [
      { key: "where", label: `${t.name} ${t.levels[0].toLowerCase()}`, type: "line", placeholder: `Its ${levelsOf(a).toLowerCase()}, like Inkwhorl UA`, required: true },
      { key: "signal", label: `Start when a ${t.item}`, type: "choice", options: t.signals.map(([id, label]) => ({ value: id, label })), value: t.signals[0][0] },
      { key: "value", label: "Is", type: "line", placeholder: t.signals[0][4] || "", hint: `Not needed for “${t.signals.find((x) => x[2] === "new")?.[1] ?? "new"}”`, required: false },
      who,
    ], ok: "Make it" })
    if (v) {
      const sg = t.signals.find((x) => x[0] === v.signal)
      body = { kind, name: `${t.name} · ${v.where}`, agent: v.agent, watch: { app: a, where: v.where, signal: sg[2], value: sg[2] === "new" ? "" : v.value, field: sg[3] || "", filters: [] }, reply: { via: "item", to: "" } }
    }
  }
  if (!body) return
  try {
    const { agent, ...rest } = body
    const t = await api(`/v1/agents/${agent ?? (await api("/v1/agents/primary")).id}/triggers`, { method: "POST", body: JSON.stringify(rest) })
    B.forget()
    // a tool's change arrives at its link: the next step says where to paste it, with the link to copy
    const how = body.kind === "board" && HOW[body.watch?.app]
    if (how && t?.url) await ask({ title: "Paste its link", body: how, reveal: t.url, sticky: false, ok: "Done" })
    if (given) return t?.id ?? null
    toast("Made it")
    await load()
    if (t?.id) show(triggers.find((x) => x.id === t.id) ?? t)
  } catch (e) { toast(`Couldn't make it: ${e.message}`) }
}

/** its settings, in the words of its kind: a name; a schedule's note and how often; a tool's list; who signs off */
async function edit(t) {
  const fieldsFor = [{ key: "name", label: "Name", type: "line", value: t.name, required: true }]
  if (t.kind === "schedule") fieldsFor.push(
    { key: "note", label: "What each project is given", type: "text", value: t.note || "", required: false },
    { key: "repeat", label: "How often", type: "choice", options: [{ value: "+1d", label: "Every day" }, { value: "+1w", label: "Every week" }, { value: "+1m", label: "Every month" }, { value: "", label: "Once" }], value: t.schedule?.repeat ?? "" },
  )
  const T = APPS[t.watch?.app]
  if (t.kind === "board" && T) fieldsFor.push(
    { key: "where", label: `${T.name} ${T.levels[0].toLowerCase()}`, type: "line", value: t.watch?.where ?? "", required: true },
    { key: "signal", label: `Start when a ${T.item}`, type: "choice", options: T.signals.map(([id, label]) => ({ value: id, label })), value: signalOf(t.watch)?.[0] ?? T.signals[0][0] },
    { key: "value", label: "Is", type: "line", value: t.watch?.value ?? "", required: false },
  )
  const v = await form({ title: `Edit ${t.name}`, fields: fieldsFor, ok: "Save" })
  if (!v) return
  const body = { name: v.name }
  if (t.kind === "schedule") Object.assign(body, { note: v.note, schedule: { ...t.schedule, repeat: v.repeat || null } })
  if (t.kind === "board" && T) { const sg = T.signals.find((x) => x[0] === v.signal); body.watch = { ...t.watch, where: v.where, signal: sg[2], field: sg[3] || "", value: sg[2] === "new" ? "" : v.value } }
  try { await api(`/v1/triggers/${t.id}`, { method: "PATCH", body: JSON.stringify(body) }); B.forget(); toast("Saved"); load() } catch (e) { toast(`Couldn't save: ${e.message}`) }
}

/* ---------- a form's details ---------- */

const REPEAT = [["+1d", "Daily"], ["+1w", "Weekly"], ["+1m", "Monthly"], ["", "Once"]]

function show(t) {
  const list = started(t).slice(0, 8)
  const f = fields(t)
  const a = agents.find((x) => x.id === t.agent)
  const who = t.assignee ? partyName(t.assignee) : "Whoever starts it"
  const watching = t.kind === "board" ? `${logo(t.watch?.app, 14)}<span>${esc(app(t.watch?.app))} › ${esc(t.watch?.where)} › ${esc(signalOf(t.watch)?.[1] ?? t.watch?.signal)}${t.watch?.value ? ` “${esc(t.watch.value)}”` : ""}</span>` : ""
  const d = details({
    kind: `Form · ${KIND[t.kind]}`,
    icon: tile(t, 22),
    name: t.name,
    edit: true,
    status: `${pill(t.paused ? "Paused" : "Live", t.paused ? "" : "ok")}<span>${t.fired ? `${t.fired} project${t.fired === 1 ? "" : "s"} started` : "Not used yet"}${t.last_fired_at ? ` · last ${ago(t.last_fired_at)}` : ""}</span>`,
    facts: [
      ["Starts when", t.kind === "board" ? watching : esc(sentence(t)), t.kind === "board" ? { label: "Change", icon: "edit", attr: "data-edit" } : null],
      t.kind === "schedule" ? ["How often", `<div class="seg">${REPEAT.map(([v, l]) => `<button data-repeat="${v}" aria-pressed="${(t.schedule?.repeat ?? "") === v}">${l}</button>`).join("")}</div>`] : null,
      t.kind === "schedule" ? ["Each time", t.note ? esc(t.note) : `<span class="dt-none">No brief yet</span>`, { label: "Edit", icon: "edit", attr: "data-note" }] : null,
      ["Who works it", a ? `${B.headIcon(a.look, 14)} ${esc(a.name)}` : "No agent"],
      ["Signs off", esc(who), { label: "Change", icon: "user", attr: "data-signoff" }],
    ],
    sections: [
      t.kind === "form" ? { title: "Its link", html: copyRow(t.url, true) } : null,
      t.kind === "webhook" ? { title: "Its address", html: `${copyRow(t.url)}<details class="dt-more"><summary>An example request</summary><pre class="code">${esc(curl(t))}</pre></details>` } : null,
      { title: "It asks", count: f.length, action: { label: "Edit workflow", icon: "edit", attr: "data-questions" }, html: f.length ? `<div class="dt-q">${f.map((x) => `<div><b>${esc(x.label)}</b><span>${x.type === "choice" ? `one of ${x.options.length}` : x.type === "long" ? "text" : esc(x.type)}${x.required ? "" : " · optional"}</span></div>`).join("")}</div>` : `<p class="dt-none">No questions: it starts with a brief only.</p>` },
      { title: "Started", count: started(t).length, html: list.length ? `<div class="dt-list">${list.map((p) => `<a href="#/projects/${p.id}">${icon("folder", 15)}<span>${esc(String(p.title).replace(/^Game:\s*/i, ""))}</span>${pill(STATUS[p.status] ?? p.status, p.status === "needs_you" ? "wait" : p.status === "done" || p.status === "delivered" ? "ok" : "")}</a>`).join("")}</div>` : `<p class="dt-none">Nothing yet.</p>` },
    ],
    foot: { danger: { label: "Delete", attr: "data-del" }, buttons: [
      t.kind === "schedule" ? { label: "Run now", icon: "play", attr: "data-run" } : null,
      { label: t.paused ? "Turn on" : "Pause", icon: t.paused ? "play" : "pause", attr: "data-pause", primary: t.paused },
    ] },
  })
  panel.show({
    id: t.id,
    key: JSON.stringify([t.paused, t.fired, t.name, t.note, t.schedule, t.assignee, t.watch, f.length, list.length]),
    ...d,
    onClose: render,
    wire: (el) => {
      wireCopies(el)
      wireName(el, t.name, (name) => patch(t, { name }, "Renamed"))
      el.querySelector("[data-del]").onclick = () => remove(t)
      el.querySelector("[data-edit]")?.addEventListener("click", () => edit(t))
      el.querySelector("[data-note]")?.addEventListener("click", () => editNote(t))
      el.querySelector("[data-signoff]").onclick = (e) => signsOff(t, e.currentTarget)
      el.querySelector("[data-questions]").onclick = () => B.editForm(asBoard(t))
      el.querySelector("[data-run]")?.addEventListener("click", () => runNow(t))
      el.querySelector("[data-pause]").onclick = () => setPaused(t, !t.paused)
      el.querySelectorAll("[data-repeat]").forEach((b) => (b.onclick = () => b.getAttribute("aria-pressed") !== "true" && patch(t, { schedule: { ...t.schedule, repeat: b.dataset.repeat || null } }, "Schedule saved")))
    },
  })
  render()
}

/** a form's items, in ui.js's order: open; run, pause; edit; copy; go to; delete */
function items(t) {
  const copies = [
    { label: "Link", icon: "link", hidden: t.kind !== "form", onSelect: () => copy(t.url, "Link copied") },
    { label: "Address", icon: "link", hidden: t.kind !== "webhook", onSelect: () => copy(t.url, "Address copied") },
    { label: "A curl example", icon: "copy", hidden: t.kind !== "webhook", onSelect: () => copy(curl(t), "Copied") },
    { label: "Name", icon: "rename", onSelect: () => copy(t.name, "Name copied") },
  ]
  return [
    { label: "Open", kbd: "↵", hidden: panel.id === t.id, onSelect: () => show(t) },
    { label: "Open the form", hidden: t.kind !== "form", onSelect: () => window.open(t.url, "_blank", "noopener") },
    "-",
    { label: "Run now", hidden: t.kind !== "schedule", onSelect: () => runNow(t) },
    { label: t.paused ? "Turn on" : "Pause", onSelect: () => setPaused(t, !t.paused) },
    "-",
    { label: "Edit…", onSelect: () => edit(t) },
    { label: "Edit workflow…", icon: "edit", onSelect: () => B.editForm(asBoard(t)) },
    "-",
    ...copyMenu(copies),
    { label: "See its projects", hidden: !started(t).length, onSelect: () => { B.setCurrent(t.id); location.hash = "#/projects" } },
    "-",
    { label: "Delete…", danger: true, onSelect: () => remove(t) },
  ]
}

export default {
  title: "Triggers",
  placeholder: "Search triggers",
  actions: () => [],
  mount(el, arg) {
    root = el
    filter = ""
    want = arg
    el.addEventListener("click", (e) => {
      const r = e.target.closest(".row")
      if (!r) return
      const t = triggers.find((x) => x.id === r.dataset.id)
      if (e.target.closest(".switch")) { e.stopPropagation(); return setPaused(t, !t.paused) }
      show(t)
    })
    el.addEventListener("keydown", (e) => { const r = e.target.closest(".row"); if (r && e.key === "Enter") show(triggers.find((x) => x.id === r.dataset.id)) })
    loading = load()
  },
  ready: () => loading,
  unmount() { root = null },
  /** #/forms/<id> opens its details (a board's details are its form's) */
  open(id) { const t = id && triggers.find((x) => x.id === id); if (t) show(t); else if (id) want = id; else panel.close() },
  refresh: () => { if (!document.activeElement?.closest?.("#panel input, #panel textarea")) return load() },
  search(q, meta) { filter = q.toLowerCase(); render(); if (q) { const n = root?.querySelectorAll(".row").length ?? 0; meta(n ? `${n} found` : "Nothing found") } },
  menu(t) { const r = t.closest(".row"); const x = r && triggers.find((y) => y.id === r.dataset.id); return x ? items(x) : null },
  panelMenu() { const x = triggers.find((y) => y.id === panel.id); return x ? items(x) : null },
}
