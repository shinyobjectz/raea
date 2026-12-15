// Workflows: every way the workspace makes something, one card each. A workflow is what New project asks, then each
// step in order (a person decides, or an agent makes something and checks it) until it's delivered. The card shows
// that line as it is; clicking it opens the line to change (workflow.js). Data: a workflow is a board (boards.js),
// its steps are flow.js's. Projects started on it are counted from /v1/projects.
import { empty, newCard } from "/empty.js"
import { icon, toast } from "/ui.js"
import { esc, api, panel, setTitleCount } from "/app.js"
import * as B from "/boards.js"
import * as F from "/flow.js"
import * as WP from "/wfpage.js"
import { campaigns } from "/campaigns.js"
import agentsPage from "/agents.js"

let root = null
let loading = null // mount's load(), which the rail's + waits for
let flows = [] // [{ b, a, steps, questions, projects, waiting }]
let filter = ""
let tab = "workflows" // or "agents": who the workflows' steps are made by, kept here (12-02: agents are a function of workflows)
let agentsEl = null // where agents.js draws its cards

const CSS = `
.wfl { max-width: 1040px; margin: 0 auto; padding: 8px clamp(16px, 3vw, 48px) 48px; }
.wfl-tabs { display: inline-flex; gap: 2px; padding: 3px; margin: 0 0 18px; border-radius: 11px; background: color-mix(in srgb, var(--ink) 6%, transparent); }
.wfl-tabs button { border: 0; background: none; padding: 6px 14px; border-radius: 8px; font-size: 13.5px; font-weight: 500; color: var(--ink-3); display: inline-flex; align-items: center; gap: 7px; transition: color .15s, background .15s; }
.wfl-tabs button:hover { color: var(--ink); }
.wfl-tabs button[aria-selected="true"] { background: var(--card); color: var(--ink); box-shadow: 0 1px 2px rgba(20,20,22,.10), 0 0 0 1px color-mix(in srgb, var(--ink) 6%, transparent); }
.wfl-tabs button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.wfl-tabs .n { font-size: 12px; color: var(--ink-4); font-variant-numeric: tabular-nums; }
.wfl-agents > .page { padding: 0; max-width: none; }
.wfl-intro { color: var(--ink-3); font-size: 14px; line-height: 1.5; margin: 0 0 18px; max-width: 640px; }
.wfl-list { display: flex; flex-direction: column; gap: 12px; }
.wfl-card { border: 1px solid var(--line); border-radius: 14px; background: var(--card); padding: 16px 18px; cursor: pointer; text-align: left; transition: border-color .15s, box-shadow .15s; }
.wfl-card:hover, .wfl-card:focus-visible { border-color: var(--ink-4, #b9b8bd); box-shadow: 0 6px 18px -12px rgba(20,20,22,.35); outline: none; }
.wfl-top { display: flex; align-items: center; gap: 10px; margin-bottom: 12px; }
.wfl-top h3 { margin: 0; font-size: 15.5px; font-weight: 600; }
.wfl-top .grow { flex: 1; }
.wfl-by { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; color: var(--ink-3); }
.wfl-n { font-size: 13px; color: var(--ink-3); white-space: nowrap; }
.wfl-n b { color: var(--accent-ink); font-weight: 600; }
.wfl-line { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; list-style: none; margin: 0; padding: 0; }
.wfl-line li { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; padding: 5px 9px; border-radius: 999px; border: 1px solid var(--line); background: none; white-space: nowrap; }
.wfl-line li.wfl-start { font-weight: 500; }
.wfl-line .wfl-to { border: 0; background: none; padding: 0; color: var(--ink-4, #b9b8bd); }
.wfl-line .head { flex: none; display: inline-block; margin: 0; background-size: contain; background-repeat: no-repeat; image-rendering: pixelated; }
.wfl-empty { border: 1px dashed var(--line); border-radius: 14px; padding: 36px 24px; text-align: center; color: var(--ink-3); }
.wfl-empty p { max-width: 520px; margin: 0 auto 16px; line-height: 1.5; }
`
let styled = false
const style = () => { if (styled) return; styled = true; const s = document.createElement("style"); s.textContent = CSS; document.head.append(s) }

const EVERY = { "+1d": "Every day", "+1w": "Every week", "+1m": "Every month" }
/** how its projects start, in a few words: the first chip on its line */
function startChip(b, q) {
  const asks = q ? ` · asks ${q} question${q === 1 ? "" : "s"}` : ""
  if (b.kind === "schedule") return `${icon("clock", 13)}${EVERY[b.schedule?.repeat] ?? "Once"}, on its own`
  if (b.kind === "webhook") return `${icon("webhook", 13)}An app posts to its webhook`
  if (b.kind === "board") return `${B.boardIcon(b, 13)}A ${esc(b.app ? b.app[0].toUpperCase() + b.app.slice(1) : "tool")} card${b.watch?.where ? ` in ${esc(b.watch.where)}` : ""}`
  return `${icon("form", 13)}New project or its link${asks}`
}
const arrow = `<li class="wfl-to" aria-hidden="true">→</li>`
function lineHtml(f) {
  const q = f.questions.length
  const step = (s) => s.kind === "person"
    ? `<li class="wfl-p" title="A person ${s.decides === "fill" ? "fills in answers" : "approves or sends back"}">${icon("hand", 13)}${esc(s.name || "A person checks")}</li>`
    : `<li class="wfl-a" title="${esc(s.makes || "")}${s.checks?.length ? ` · checks: ${esc(s.checks.join(", "))}` : ""}">${B.headIcon((f.agents.find((x) => x.id === s.agent) ?? f.a).look, 12)}${esc(s.name || "Makes it")}</li>`
  return `<ol class="wfl-line">
    <li class="wfl-start">${startChip(f.b, q)}</li>
    ${f.steps.map((s) => arrow + step(s)).join("")}
    ${arrow}<li class="wfl-end">${icon("check", 13)}Delivered</li></ol>`
}
function cardHtml(f) {
  return `<article class="wfl-card" tabindex="0" data-id="${esc(f.b.id)}">
    <div class="wfl-top">${f.b.kind === "form" ? icon("workflow", 18) : B.boardIcon(f.b, 18)}<h3>${esc(f.b.name)}</h3>
      <span class="wfl-by">${B.headIcon(f.a.look, 13)}${esc(f.a.name)}</span><span class="grow"></span>
      <span class="wfl-n">${f.waiting ? `<b>${f.waiting} need${f.waiting === 1 ? "s" : ""} you</b> · ` : ""}${f.projects} project${f.projects === 1 ? "" : "s"}</span></div>
    ${lineHtml(f)}</article>`
}

function render() {
  if (!root) return
  const shown = flows.filter((f) => !filter || `${f.b.name} ${f.a.name} ${f.steps.map((s) => s.name).join(" ")}`.toLowerCase().includes(filter))
  const agentCount = flows[0]?.agents.length ?? agentsKnown
  const tabs = `<div class="wfl-tabs" role="tablist" aria-label="Workflows and their agents">
    <button type="button" role="tab" data-tab="workflows" aria-selected="${tab === "workflows"}">Workflows<span class="n">${flows.length || ""}</span></button>
    <button type="button" role="tab" data-tab="campaigns" aria-selected="${tab === "campaigns"}">Campaigns</button>
    <button type="button" role="tab" data-tab="agents" aria-selected="${tab === "agents"}">Agents<span class="n">${agentCount || ""}</span></button></div>`
  if (tab === "agents") {
    // the tabs once, then agents.js keeps its own cards under them
    if (!agentsEl?.isConnected) {
      root.innerHTML = `<div class="wfl">${tabs}<p class="wfl-intro">Agents make a workflow's steps. Each has its own skills, tools and model; a workflow names which agent makes each step.</p><div class="wfl-agents"></div></div>`
      agentsEl = root.querySelector(".wfl-agents")
      agentsPage.mount(agentsEl, "")
    } else root.querySelector(".wfl-tabs").outerHTML = tabs
    wireTabs()
    return
  }
  if (agentsEl) { agentsPage.unmount(); agentsEl = null }
  if (tab === "campaigns") {
    if (root.querySelector(".wfl-campaigns")) return
    root.innerHTML = `<div class="wfl">${tabs}<div class="wfl-campaigns"></div></div>`
    wireTabs()
    return campaigns(root.querySelector(".wfl-campaigns"), flows)
  }
  setTitleCount(flows.length)
  root.innerHTML = `<div class="wfl">${tabs}
    ${flows.length
      ? `<div class="wfl-list">${shown.map(cardHtml).join("") || `<div class="wfl-empty"><p>No matches</p></div>`}${filter ? "" : newCard("New workflow", "data-new", "How one kind of work gets made, from how it starts to delivered")}</div>`
      : empty({ art: "flow", title: "No workflows yet", line: "A workflow is how one kind of work gets made: how it starts, who makes it, who signs off.", action: { label: "New workflow" } })}
  </div>`
  root.querySelector("[data-new]")?.addEventListener("click", make)
  wireTabs()
}
let agentsKnown = 0
const wireTabs = () => root.querySelectorAll(".wfl-tabs [data-tab]").forEach((b) => (b.onclick = () => (location.hash = b.dataset.tab === "workflows" ? "#/workflows" : `#/workflows/${b.dataset.tab}`)))

async function load() {
  const [c, p] = await Promise.all([B.load(true), api("/v1/projects?limit=100").catch(() => ({ data: [] }))])
  const projects = p.data || []
  agentsKnown = c.agents.length
  flows = c.boards.map((b) => {
    const a = c.agents.find((x) => x.id === b.agent)
    if (!a) return null
    const flow = F.flowOf(b, a, c.triggers.find((t) => t.id === b.id) ?? null)
    const mine = projects.filter((x) => x.from === b.id)
    return { b, a, agents: c.agents, steps: flow.steps, questions: flow.questions ?? [], projects: mine.length, waiting: mine.filter((x) => x.status === "needs_you" || x.status === "needs_info").length }
  }).filter(Boolean)
  return render()
}

async function make() {
  const b = await B.newBoard()
  if (b) load()
}
/** a workflow opens as its own page (wfpage.js), #/workflows/<id>; ?edit opens it in edit mode */
const open = (f) => { if (f) location.hash = `#/workflows/${encodeURIComponent(f.b.id)}` }
const idOf = (arg) => (arg ? decodeURIComponent(String(arg).split("?")[0]) : "")
function showPage(el, arg) {
  const id = idOf(arg)
  root.querySelector(".wfl-campaigns")?.remove()
  tab = ["agents", "campaigns"].includes(id) ? id : "workflows"
  if (id && tab === "workflows") { if (agentsEl) { agentsPage.unmount(); agentsEl = null } return WP.mountPage(el, id, { edit: /[?&]edit\b/.test(location.hash) }) }
  WP.unmountPage()
  loading = load().catch((e) => toast(`Couldn't load workflows: ${e.message}`))
}

export default {
  title: "Workflows",
  placeholder: "Search workflows",
  actions: () => [],
  mount(el, arg) {
    style()
    root = el
    filter = ""
    el.addEventListener("click", (e) => { const c = e.target.closest(".wfl-card"); if (c) open(flows.find((f) => f.b.id === c.dataset.id)) })
    el.addEventListener("keydown", (e) => { const c = e.target.closest(".wfl-card"); if (c && e.key === "Enter") open(flows.find((f) => f.b.id === c.dataset.id)) })
    showPage(el, arg)
  },
  /** the same page, another hash: a workflow's page, or back to the list */
  open(arg) { if (root) showPage(root, arg) },
  ready: () => loading,
  unmount() { WP.unmountPage(); if (agentsEl) { agentsPage.unmount(); agentsEl = null } root = null },
  refresh: () => { if (!panel.id && !WP.pageOpen()) return load() },
  search(q, meta) { if (tab === "agents" && !WP.pageOpen()) return agentsPage.search(q, meta); if (WP.pageOpen()) { if (q) location.hash = "#/workflows"; else return } filter = q.toLowerCase(); render(); if (q) { const n = root?.querySelectorAll(".wfl-card").length ?? 0; meta(n ? `${n} found` : "Nothing found") } },
  menu(t) {
    if (tab === "agents" && !WP.pageOpen()) return agentsPage.menu(t)
    const c = t.closest(".wfl-card"); const f = c && flows.find((x) => x.b.id === c.dataset.id)
    return f ? [{ label: "Open it", icon: "panel", onSelect: () => open(f) }, { label: "Edit it", icon: "edit", onSelect: () => (location.hash = `#/workflows/${encodeURIComponent(f.b.id)}?edit`) }, { label: "New project on it…", icon: "plus", onSelect: async () => { const p = await B.fillIn(f.b); if (p) location.hash = `#/projects/${p.id}` } }, "-", ...B.boardItems(f.b, load)] : null
  },
}
