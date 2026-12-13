// Agents: who does the work. A card each (its portrait, its name, what it does, what it's on now); a card opens the
// agent's own page, #/agents/<id> (agentpage.js: its skills, tools, market picks, what it may use and spend). Where it
// stops for you and how many it works on at once are the workflow's (11-23). Every agent wears the same pixel bot
// (faces.js, 11-30); its name is set on its page. The API's agent (cloud/src/harness/agents.ts).
import { ask, form, flow, toast } from "/ui.js"
import { esc, api, panel, setTitleCount } from "/app.js"
import * as B from "/boards.js"
import { portrait } from "/portraits.js"
import * as AP from "/agentpage.js"

let root = null
let loading = null // mount's load(), which the rail's + waits for
let agents = [], projects = [], boards = [], skills = [], prints = [] // prints: fingerprints (/v1/references/boards)
let filter = ""

// a new agent's first look, from the originals every API version takes (kept by the API; faces.js draws one bot for all)
const FIRST_LOOKS = { finish: ["graphite", "cream", "vermilion", "sage"], gear: ["headphones", "cap", "beanie", "none"] }
// how an agent's spending is capped: per day, week, month, or per project (each project its own allowance)
const PERIOD = { day: "a day", week: "a week", month: "a month", project: "a project", total: "in all" }

const doing = (a) => {
  const mine = projects.filter((p) => p.agent === a.id)
  const w = mine.filter((p) => p.status === "working").length
  const y = mine.filter((p) => ["needs_you", "needs_info", "failed"].includes(p.status)).length
  const d = mine.filter((p) => p.status === "done" || p.status === "delivered").length
  return { w, y, d, text: w || y ? [w && `${w} working`, y && `${y} need${y === 1 ? "s" : ""} you`].filter(Boolean).join(" · ") : d ? `Idle · ${d} delivered` : "Idle" }
}
const worksOn = (a) => boards.filter((b) => b.agent === a.id)
const openAgent = (a) => { if (a) location.hash = `#/agents/${encodeURIComponent(a.id)}` }

function render() {
  if (!root) return
  setTitleCount(agents.length)
  const shown = filter ? agents.filter((a) => `${a.name} ${a.job}`.toLowerCase().includes(filter)) : agents
  root.innerHTML = `<div class="page"><div class="agents">${shown.map((a, i) => {
    const d = doing(a), on = worksOn(a)
    return `<article class="agent${filter && i === 0 ? " top" : ""}" data-id="${a.id}" tabindex="0">
      <div class="ag-top">${portrait(a.look, 52)}${a.primary ? `<span class="pill">Default</span>` : ""}</div>
      <h3>${esc(a.name)}</h3>
      <p class="ag-job">${esc(a.job || "Does whatever a project asks.")}</p>
      <div class="ag-foot"><span class="ag-now"><i class="dot${d.w ? " ok" : d.y ? " wait" : ""}"></i>${esc(d.text)}</span><span class="grow"></span>${on.map((b) => `<span class="b-chip" title="${esc(b.name)}">${B.boardIcon(b, 14)}</span>`).join("")}</div>
    </article>`
  }).join("")}<button class="agent add" data-new><span>+</span>New agent</button></div></div>`
  root.querySelector("[data-new]").onclick = newAgent
}

async function load() {
  const [c, p, k, f] = await Promise.all([B.load(true), api("/v1/projects?limit=100"), api("/v1/skills").catch(() => ({ data: [] })), api("/v1/references/boards").catch(() => ({ data: [] }))])
  agents = c.agents.sort((a, b) => Number(b.primary) - Number(a.primary) || a.created_at - b.created_at)
  boards = c.boards
  projects = p.data || []
  skills = k.data || []
  prints = f.data || []
  render()
}

/* ---------- changes: each saves at once ---------- */

async function patch(a, body, said = "Saved") {
  try {
    const next = await api(`/v1/agents/${a.id}`, { method: "PATCH", body: JSON.stringify(body) })
    Object.assign(a, next)
    B.forget()
    toast(said)
    render()
    return true
  } catch (e) { toast(`Couldn't: ${e.message}`); return false }
}
export async function newAgent() {
  // one sheet: the form and its save, then its panel (every agent wears the same bot, faces.js: no look to pick)
  const made = await flow(async () => (await makeAgent()) || null)
  if (!made) return
  B.forget()
  openAgent(made)
}
async function makeAgent() {
  const clients = await api("/v1/clients").then((j) => j.data ?? []).catch(() => [])
  return form({ title: "New agent", body: "Its skills, tools and what it may use are set on its page next.", fields: [
    { key: "name", label: "Name", type: "line", placeholder: "End card designer", required: true },
    { key: "job", label: "What it does", type: "text", placeholder: "Makes end cards and store screenshots for Inkwhorl's games, in each game's own look.", required: false },
    clients.length ? { key: "client", label: "Works for", type: "choice", options: [{ value: "", label: "Every client" }, ...clients.map((c) => ({ value: c.id, label: c.name }))], value: "" } : null,
  ].filter(Boolean), ok: "Make it", submit: async (v) => {
    // made on the sheet: a refusal keeps the form open with why
    const a = await api("/v1/agents", { method: "POST", body: JSON.stringify({ name: v.name, job: v.job, ...(v.client ? { client: v.client } : {}), instances: null, look: { finish: FIRST_LOOKS.finish[agents.length % 4], gear: FIRST_LOOKS.gear[(agents.length + 1) % 4] } }) })
    toast("Agent made")
    await load()
    return agents.find((x) => x.id === a.id) ?? a
  } })
}
async function duplicate(a) {
  try { const n = await api(`/v1/agents/${a.id}/duplicate`, { method: "POST", body: "{}" }); toast("Duplicated"); B.forget(); openAgent(n) } catch (e) { toast(`Couldn't: ${e.message}`) }
}
async function remove(a) {
  if (a.primary) return toast("Make another agent the default first")
  if (!(await ask({ title: `Delete ${a.name}?`, body: `Its workflows stop starting projects${worksOn(a).length ? ` (${worksOn(a).map((b) => b.name).join(", ")})` : ""}. Projects it finished stay.`, ok: "Delete", danger: true }))) return
  try { await api(`/v1/agents/${a.id}`, { method: "DELETE" }); toast("Deleted"); load() } catch (e) { toast(`Couldn't: ${e.message}`) }
}

/** which fingerprints an agent is held to: its projects get their references, rules and skills in every brief */
async function setFingerprints(a) {
  if (!prints.length) {
    if (await ask({ title: "No fingerprints yet", body: "A fingerprint is a client's look or a format you love: work marked good and bad, its rules and skills. Make one, then hold agents to it.", ok: "Open Fingerprints" })) location.hash = "#/fingerprints"
    return
  }
  const v = await form({ title: `Fingerprints ${a.name} is held to`, body: "Its projects get each one in every brief: its references, rules and skills.", fields: [{ key: "fingerprints", label: "Fingerprints", type: "multi", options: prints.map((b) => ({ value: b.id, label: b.name })), value: a.fingerprints ?? [] }], ok: "Save" })
  if (v) patch(a, { fingerprints: v.fingerprints }, v.fingerprints.length ? `Held to ${v.fingerprints.length === 1 ? prints.find((b) => b.id === v.fingerprints[0])?.name : `${v.fingerprints.length} fingerprints`}` : "Held to no fingerprint")
}

function items(a) {
  return [
    { label: "Open", kbd: "↵", onSelect: () => openAgent(a) },
    "-",
    { label: "Make default", hidden: a.primary, onSelect: () => patch(a, { primary: true }, `${a.name} is the default`).then(load) },
    { label: "Duplicate", onSelect: () => duplicate(a) },
    "-",
    { label: "Open its workflow", icon: "panel", hidden: !worksOn(a).length, onSelect: () => { location.hash = `#/workflows/${encodeURIComponent(worksOn(a)[0].id)}` } },
    { label: "Fingerprints…", icon: "sparkles", onSelect: () => setFingerprints(a) },
    "-",
    { label: "Delete…", danger: true, disabled: a.primary, onSelect: () => remove(a) },
  ]
}

export default {
  title: "Agents",
  placeholder: "Search agents",
  // nothing in the header (11-23): a new agent is the last card
  actions: () => [],
  mount(el, arg) {
    root = el
    filter = ""
    el.addEventListener("click", (e) => { if (AP.pageOpen()) return; const c = e.target.closest(".agent[data-id]"); if (c) openAgent(agents.find((x) => x.id === c.dataset.id)) })
    el.addEventListener("keydown", (e) => { if (AP.pageOpen()) return; const c = e.target.closest(".agent[data-id]"); if (c && e.key === "Enter") openAgent(agents.find((x) => x.id === c.dataset.id)) })
    loading = arg ? AP.mountPage(el, arg) : load()
  },
  // the same page, another address: an agent's page or the list
  open(arg) {
    if (!root) return
    if (arg) { loading = AP.mountPage(root, arg); return }
    AP.unmountPage()
    loading = load()
  },
  ready: () => loading,
  unmount() { AP.unmountPage(); root = null },
  refresh: () => (AP.pageOpen() ? AP.refreshPage() : load()),
  search(q, meta) {
    if (AP.pageOpen()) { if (!q) return; location.hash = "#/chats"; return }
    filter = q.toLowerCase(); render(); if (q) { const n = root?.querySelectorAll(".agent[data-id]").length ?? 0; meta(n ? `${n} found` : "Nothing found") }
  },
  menu(t) { if (AP.pageOpen()) return null; const c = t.closest(".agent[data-id]"); const a = c && agents.find((x) => x.id === c.dataset.id); return a ? items(a) : null },
}
