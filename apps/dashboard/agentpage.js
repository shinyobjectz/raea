// An agent's own page, #/agents/<id> (11-23, Shane: "a clean and sensible full page UI for editing and adding things
// like skills, tools, Monid/made access options"). Every change saves as it's made, as the agent sheet did. Gone from it:
// where it stops for you and how many at once, since both are the workflow's now ("stops for you is what the workflow
// chooses"; "always and only the workflow manages throughput").
//   Main: what it does and who for · its skills (from a link, a SKILL.md or a zip of its folder; never written here) ·
//         its tools (editing, judging, web search on Parallel, data on Monid, generation on made, and particular models
//         and data endpoints browsed in the sidebar) and what's on its computer · its connections (the apps and
//         accounts it may reach, switched and connected in the sidebar) · its rules (how it treats the libraries
//         and fingerprints a workflow gives it, which are the workflow's to pick; research) · what it may spend. Shane 11-23: "tools", not "the market"; "don't call it a marketplace".
//   Side: what it's on now · the workflows it works in · details.
// The API: GET/PATCH /v1/agents/:id (harness/agents.ts), /v1/skills, /v1/skills/import, /v1/market (the tools'
// catalogue), /v1/composio/{accounts,toolkits,connect}, /v1/integrations, /v1/references/boards.
import { esc, api, ago, panel } from "/app.js"
import { toast, dropdown, icon, ask, form, select, providerOf } from "/ui.js"
import * as B from "/boards.js"
import { portrait } from "/portraits.js"
import { composioHere, STATUS } from "/base.js"

let S = null // { el, id, a, agents, boards, projects, skills, prints, clients, libraries, integrations, accounts }

const PERIOD = { day: "a day", week: "a week", month: "a month", project: "a project", total: "in all" }
/** its tool groups (agents.ts TOOLS), each as the service behind it */
const TOOLS = [
  // Shane 11-23: "edits project files (eg the ones that allow it to render)"
  { id: "edit", name: "Edits project files", what: "The project's own files on its computer, the ones raea renders from: compositions, scenes, captions, cuts", by: "raea", ic: "layers" },
  { id: "judge", name: "Checks its own work", what: "Asks a judging model about its pictures, sound and video before it hands them over", by: "Clef", ic: "eye" },
  { id: "web", name: "Searches the web", what: "Searches and reads pages: references, trends, store listings, news", by: "Parallel", ic: "search" },
  // Shane 11-24: every Pro, Studio and Enterprise agent has it unless it's switched off here
  { id: "social", name: "Searches social", what: "Public posts, videos, comments and ads on TikTok, Instagram, YouTube and Meta's Ad Library: an account's posts, a topic's, what people said. On by default with Pro, Studio and Enterprise", by: "raea", ic: "comment" },
  { id: "data", name: "Pulls data", what: "Paid data endpoints: app stores, reviews, other social networks, company and people data, scrapers", by: "Monid", ic: "gauge" },
  { id: "generate", name: "Generates media", what: "Pictures, video, voices and music from made's models (Kling, Veo, Flux, ElevenLabs…)", by: "made", ic: "sparkles" },
]
/** what's installed on every agent's computer (the box: sdk/cloud/deploy/fly/Dockerfile): shown as tools it has, with
 *  the commands it runs, not switched (11-23, Shane: tools apart from scopes, and "too vanilla") */
const COMPUTER = [
  { name: "Shell and files", what: "Runs commands and keeps its work in the project's own repo", logos: ["git-scm.com"], cmds: ["bash", "git"] },
  { name: "raea and ffmpeg", what: "Renders, cuts and checks video, sound and 3D", logos: ["raea.io", "ffmpeg.org"], cmds: ["raea", "ffmpeg"] },
  { name: "Mobile game tools", what: "Takes a game's Android build from Google Play and opens it into a kit: 3D models, art, sounds, icon", logos: ["android.com"], cmds: ["raea-game-fetch", "raea-game-kit", "apkeep"] },
]
const logoOf = (d, size = 20) => `<img src="https://api.raea.cloud/logo/${d}" alt="" width="${size}" height="${size}" style="width:${size}px;height:${size}px;border-radius:5px;display:block" loading="lazy">`
const ACCESS = {
  library: { name: "Libraries", opts: [["edit", "Uses their files in the work"], ["look", "Looks only, for ideas"], ["off", "Off"]] },
  fingerprints: { name: "Fingerprints", opts: [["match", "Matches them closely"], ["inspire", "Takes the idea, never copies"], ["off", "Off"]] },
  research: { name: "Research on the client", opts: [["use", "In every brief"], ["off", "Off"]] },
}

const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`
const img = (src, size = 18) => (src ? `<img src="${esc(src)}" alt="" style="width:${size}px;height:${size}px;border-radius:5px;object-fit:cover;display:block">` : "")
const printIcon = (b, size = 16) => img(b.brand?.icon || b.brand?.logo, size) || icon(b.kind === "brand" ? "briefcase" : "fingerprint", size)
const clientIcon = (c, size = 16) => img(c?.logo, size) || icon("briefcase", size)

async function load(id) {
  const [c, p, k, f, cl, lb, ig, ca, sm] = await Promise.all([
    B.load(true), api("/v1/projects?limit=200"), api("/v1/skills").catch(() => ({ data: [] })), api("/v1/references/boards").catch(() => ({ data: [] })),
    api("/v1/clients").catch(() => ({ data: [] })), api("/v1/libraries").catch(() => ({ data: [] })), api("/v1/integrations").catch(() => ({ data: [] })),
    api("/v1/composio/accounts").catch(() => ({ data: [] })),
    // the workspace's sign-ins and the models each offers (admins read it; anyone else gets the fixed list)
    api("/v1/settings/models").catch(() => null),
  ])
  const a = c.agents.find((x) => x.id === id)
  if (!a) return null
  return { a, agents: c.agents, boards: c.boards, projects: (p.data ?? []).filter((x) => x.agent === id), skills: k.data ?? [], prints: f.data ?? [], clients: cl.data ?? [], libraries: lb.data ?? [], integrations: ig.data ?? [], accounts: ca.data ?? [], signins: sm ? (sm.data ?? []).filter((x) => x.ok !== false) : null }
}

async function patch(body, said = "Saved") {
  try {
    const next = await api(`/v1/agents/${S.id}`, { method: "PATCH", body: JSON.stringify(body) })
    Object.assign(S.a, next)
    B.forget()
    toast(said)
    draw()
    return true
  } catch (e) { toast(`Couldn't: ${e.message}`); return false }
}

/** the models an agent can run on (harness/models.ts): Claude, or the workspace's Google sign-in (Settings › Models) */
const MODELS = [
  ["raea-cloud", "Claude"],
  ["gemini-4-neon", "Gemini 4 Neon"],
  ["gemini-4-hydrogen", "Gemini 4 Hydrogen"],
  ["gemini", "Gemini, Google's pick"],
]
/** the coding agent it runs as on raea cloud's box (harness/agents.ts ENGINES; 11-24, Shane: "pair an agent with an
 *  ACP provider like Claude or Antigravity"): automatic follows the model. Each has the models it runs */
const ENGINES = [
  [null, "Automatic", "models", "Follows its model: Claude's run on Claude Code, Gemini's on Antigravity, GPT's on Codex"],
  ["claude-acp", "Claude Code", "claude", "On the workspace's Claude Pro or Max, or its Anthropic key"],
  ["antigravity-acp", "Antigravity", "gemini", "Google's coding agent, on the workspace's Google AI plan"],
  ["codex-acp", "Codex", "openai", "OpenAI's coding agent, on the workspace's ChatGPT plan or OpenAI key"],
]
const isGemini = (m) => /^gemini(-|$)/.test(m ?? ""), isGpt = (m) => /^(gpt|codex)(-|$)/.test(m ?? "")
const engineOf = (e) => ENGINES.find(([id]) => id === (e ?? null)) ?? ENGINES[0]
/** what Claude Code offers on any Claude sign-in, by family (the box's agent picks the newest of each) */
const CLAUDE_MODELS = [["claude-opus", "Claude Opus"], ["claude-sonnet", "Claude Sonnet"], ["claude-haiku", "Claude Haiku"]]
const ENGINE_PROVIDER = { "claude-acp": "claude", "antigravity-acp": "google", "codex-acp": "openai" }
/** the models the workspace's connected sign-ins offer (11-25, Shane: every agent can pick, or default to, an engine,
 *  model and provider connected in its workspace): [[provider, label, [[id, name]…]]…]; null when they can't be read */
function modelSignins() {
  if (!S.signins) return null
  return S.signins.map((k) => [k.provider, k.label || providerOf(k.provider).name, k.provider !== "claude" ? (k.models ?? []).map((m) => [m.id, m.name || m.id]) : CLAUDE_MODELS])
}
const modelName = (m) => {
  if (!m || m === "raea-cloud" || m === "raea-cloud-flash") return "Automatic"
  for (const [, , ms] of modelSignins() ?? []) { const x = ms.find(([id]) => id === m); if (x) return x[1] }
  return (MODELS.find(([id]) => id === m) ?? CLAUDE_MODELS.find(([id]) => id === m))?.[1] ?? m
}

/* ---------- sections ---------- */

function aboutHtml() {
  const { a } = S
  return `<section class="agp-card"><h2>What it does</h2>
    <textarea class="agp-job" id="agp-job" rows="3" placeholder="What it does, in a sentence or two: its projects get this in every brief">${esc(a.job)}</textarea>
    ${S.clients.length ? `<div class="agp-row"><span class="agp-k">Works for</span><span class="agp-v" id="agp-client"></span></div>` : ""}</section>`
}

function skillsHtml() {
  const mine = (S.a.skills ?? []).map((id) => S.skills.find((k) => k.id === id)).filter(Boolean)
  return `<section class="agp-card" id="agp-skills"><h2>Skills <small>${mine.length || ""}</small></h2>
    <p class="agp-sub">What it knows how to do: each is instructions it follows on a project that calls for it.</p>
    ${mine.length ? `<div class="agp-list">${mine.map((k) => `<div class="agp-item"><span class="agp-ic">${icon("sparkles", 16)}</span><div class="agp-t"><b>${esc(k.name)}</b><small>${esc(k.description || k.output || "No description yet")}</small></div>
      <button class="agp-mini" data-skill-view="${esc(k.id)}">View</button><button class="agp-x" data-skill-rm="${esc(k.id)}" aria-label="Remove ${esc(k.name)}" title="Remove">${icon("close", 14)}</button></div>`).join("")}</div>` : `<p class="agp-empty">No skills yet: it works from what it does and the workflow's steps. Add one from a link, or drop a SKILL.md or a zip of its folder here.</p>`}
    <button class="agp-add" id="agp-skill-add">${icon("plus", 14)}Add a skill</button><input type="file" id="agp-skill-file" accept=".md,.markdown,.txt,.zip,text/markdown,application/zip" hidden></section>`
}

function toolsHtml() {
  const { a } = S
  const on = new Set(a.tools ?? [])
  return `<section class="agp-card"><h2>Scopes</h2>
    <p class="agp-sub">What it's allowed to do. ${a.tools_auto ? "Chosen from what it does. Switch any to choose them yourself." : `You chose these. <button class="agp-link" id="agp-tools-auto">Go back to what its job calls for</button>`}</p>
    <div class="agp-list">${TOOLS.map((t) => `<div class="agp-item"><span class="agp-ic">${icon(t.ic, 16)}</span><div class="agp-t"><b>${t.name} <span class="agp-by">${t.by}</span></b><small>${t.what}</small>
      ${t.id === "web" && on.has("web") ? `<div class="agp-seg" role="group" aria-label="What it does with the web">${[["use", "Uses what it finds"], ["look", "Only looks things up"]].map(([v, l]) => `<button data-web="${v}" aria-pressed="${(a.access?.web ?? "look") === v}">${l}</button>`).join("")}</div>` : ""}</div>
      <button class="switch" role="switch" data-tool="${t.id}" aria-checked="${on.has(t.id)}" aria-label="${esc(t.name)}"></button></div>`).join("")}</div>
</section>
    ${kitHtml()}`
}

/** the tools it has to work with: what's installed on its computer, then what was added from the catalogue */
function kitHtml() {
  const picks = S.a.picks ?? []
  const tile = (head, name, what, foot, x = "") => `<div class="agp-tool">${x}<div class="agp-tlogo">${head}</div><b>${name}</b><small>${what}</small>${foot}</div>`
  return `<section class="agp-card"><h2>Tools <small>${COMPUTER.length + picks.length}</small></h2>
    <p class="agp-sub">What it has to work with: the tools installed on its computer, and any you add.</p>
    <div class="agp-tools">
      ${COMPUTER.map((t) => tile(t.logos.map((d) => logoOf(d, 20)).join(""), esc(t.name), esc(t.what), `<div class="agp-cmds">${t.cmds.map((c) => `<code>${esc(c)}</code>`).join("")}</div><span class="agp-tag">Installed</span>`)).join("")}
      ${picks.map((p) => tile(p.logo ? img(`https://api.raea.cloud${p.logo}`, 20) : icon(p.kind === "data" ? "gauge" : "sparkles", 18), esc(p.name), esc(p.maker || (p.kind === "data" ? "Data" : "Model")), `${p.price ? `<div class="agp-cmds"><code>${esc(p.price)}</code></div>` : ""}<span class="agp-tag added">Added</span>`, `<button class="agp-x agp-tx" data-pick-rm="${esc(p.id)}" aria-label="Remove ${esc(p.name)}" title="Remove">${icon("close", 13)}</button>`)).join("")}
      <button class="agp-tool agp-tadd" id="agp-pick-add"><span class="agp-tlogo">${icon("plus", 18)}</span><b>Add a tool</b><small>Models and data from the catalogue</small></button>
    </div></section>`
}

/** the apps and accounts it may reach (Composio's, as composio:<app>, and the workspace's integrations), managed in the
 *  sidebar (connectionsPanel) */
function connectionsHtml() {
  if (!composioHere()) return ""
  const mine = connectionsOf()
  return `<section class="agp-card"><h2>Plugins <small>${mine.length || ""}</small></h2>
    <p class="agp-sub">The apps and accounts it may reach: a client's Slack, Drive, Trello, Notion. It only reaches the ones switched on here.</p>
    ${mine.length ? `<div class="agp-list">${mine.map((x) => `<div class="agp-item"><span class="agp-ic">${x.logo ? img(x.logo, 18) : icon("plug", 16)}</span><div class="agp-t"><b>${esc(x.name)}</b><small>${esc(x.note)}</small></div>
      <button class="agp-x" data-conn-rm="${esc(x.id)}" aria-label="Remove ${esc(x.name)}" title="Take away">${icon("close", 14)}</button></div>`).join("")}</div>` : `<p class="agp-empty">None yet: it works from the brief and its libraries.</p>`}
    <button class="agp-add" id="agp-conn-add">${icon("plug", 14)}Manage access</button></section>`
}
/** what it may reach, each with its name, logo and a note */
function connectionsOf() {
  return (S.a.integrations ?? []).map((id) => {
    if (id.startsWith("composio:")) {
      const slug = id.slice(9), acct = S.accounts.find((x) => x.toolkit === slug)
      return { id, name: acct?.name || slug.replace(/^./, (c) => c.toUpperCase()), logo: acct?.logo || null, note: acct ? (acct.status === "active" ? "Connected" : "Waiting for its sign-in") : "Not connected yet" }
    }
    const i = S.integrations.find((x) => x.id === id)
    return i ? { id, name: i.name, logo: null, note: i.kind === "connections" ? `raea.io: ${(i.providers ?? []).join(", ")}` : "Integration" } : null
  }).filter(Boolean)
}

function usesHtml() {
  const { a } = S
  const acc = a.access ?? {}
  const seg = (k) => `<div class="agp-seg" role="group" aria-label="${ACCESS[k].name}">${ACCESS[k].opts.map(([v, l]) => `<button data-acc="${k}" data-v="${v}" aria-pressed="${acc[k] === v}">${l}</button>`).join("")}</div>`
  // which libraries and fingerprints are each workflow's to say (11-23, Shane: "the agent just has rules applied
  // generally to what workflow it gets put in"); here only how it treats them
  const wfs = S.boards.filter((b) => b.agent === a.id)
  const where = wfs.length ? `Which ones: set on ${wfs.length === 1 ? "its workflow" : "each workflow"}, ${wfs.map((b) => `<a href="#/workflows/${encodeURIComponent(b.id)}">${esc(b.name)}</a>`).join(", ")}.` : "Which ones: set on each workflow it's put in."
  return `<section class="agp-card"><h2>Rules</h2>
    <p class="agp-note agp-rules-note">How it treats what a workflow gives it. ${where}</p>
    <div class="agp-row"><span class="agp-k">Libraries</span><div class="agp-v">${seg("library")}</div></div>
    <div class="agp-row"><span class="agp-k">Fingerprints</span><div class="agp-v">${seg("fingerprints")}</div></div>
    <div class="agp-row"><span class="agp-k">Research</span><div class="agp-v">${seg("research")}</div></div>
    ${effectsRow(acc.effects ?? "medium")}</section>`
}

/* raea's effects library (Libraries › Effects; the API's effects.ts): a switch, and how much it's used while on (11-30,
   Shane: "a simple on/off with high medium low usage of these templates") */
const EFFECTS = [["low", "Low"], ["medium", "Medium"], ["high", "High"]]
const EFFECTS_SAID = { off: "Off: it makes its own motion graphics", low: "A piece or two where a beat calls for it", medium: "Where a moment needs motion: hooks, numbers, scene changes", high: "First: most on-screen words, transitions and numbers come from it" }
function effectsRow(v) {
  const on = v !== "off"
  return `<div class="agp-row agp-fx"><span class="agp-k"><a href="#/libraries/effects" title="Open the effects library">Effects</a></span><div class="agp-v">
    <button class="switch" role="switch" id="agp-fx" aria-checked="${on}" aria-label="Effects library"></button>
    ${on ? `<div class="agp-seg" role="group" aria-label="How much it uses the effects library">${EFFECTS.map(([k, l]) => `<button data-fx="${k}" aria-pressed="${v === k}">${l}</button>`).join("")}</div>` : ""}
    <small class="agp-fx-said">${EFFECTS_SAID[v]}</small></div></div>`
}

function spendHtml() {
  const b = S.a.budget
  return `<section class="agp-card"><h2>Spend</h2>
    <p class="agp-sub">What it may spend on paid tools (web, social, data, generation, judging). Rendering on its own computer costs nothing.</p>
    <div class="agp-spend"><span class="agp-dollar">$</span><input id="agp-usd" inputmode="decimal" placeholder="No limit" value="${b ? esc(String(b.usd)) : ""}"><span id="agp-per"></span></div></section>`
}

function sideHtml() {
  const { a, projects } = S
  const working = projects.filter((p) => p.status === "working").length
  const waiting = projects.filter((p) => ["needs_you", "needs_info", "failed"].includes(p.status)).length
  const wfs = S.boards.filter((b) => b.agent === a.id)
  return `<section class="agp-box"><h3>Now <small>${working ? `${working} working` : "Idle"}${waiting ? ` · <b class="wait">${waiting} need${waiting === 1 ? "s" : ""} you</b>` : ""}</small></h3>
      ${projects.length ? `<div class="agp-plist">${projects.slice(0, 8).map((p) => `<a href="#/projects/${esc(p.id)}"><span>${esc(p.title)}</span><small>${esc(STATUS[p.status] ?? p.status)}</small></a>`).join("")}</div>` : `<p class="agp-empty">No projects yet.</p>`}</section>
    <section class="agp-box"><h3>Workflows <small>${wfs.length || ""}</small></h3>
      ${wfs.length ? `<div class="agp-plist">${wfs.map((b) => `<a href="#/workflows/${encodeURIComponent(b.id)}"><span class="agp-wf">${B.boardIcon(b, 14)}${esc(b.name)}</span></a>`).join("")}</div>` : `<p class="agp-empty">Not in a workflow yet. A workflow says where it stops for you and how many it works on at once.</p>`}</section>
    <section class="agp-box"><h3>Details</h3><dl class="agp-dl">
      <dt>Made</dt><dd>${esc(ago(a.created_at < 1e12 ? a.created_at * 1000 : a.created_at))}</dd>
      <dt>Engine</dt><dd><button class="agp-model" id="agp-engine" title="Change the coding agent it runs as">${icon(engineOf(a.engine)[2], 14)} ${esc(engineOf(a.engine)[1])}${icon("chevron", 12)}</button></dd>
      <dt>Model</dt><dd><button class="agp-model" id="agp-model" title="Change its model">${esc(modelName(a.model))}${icon("chevron", 12)}</button></dd>
      ${a.primary ? `<dt>Default</dt><dd>New projects go to it unless a workflow says</dd>` : ""}
    </dl></section>`
}

function headHtml() {
  const { a } = S
  return `<header class="agp-top">
    <a class="agp-back" href="#/chats/@${encodeURIComponent(a.id)}" title="Back to chatting with ${esc(a.name)}">${icon("back", 15)}<span>Chat</span></a>
    <span class="agp-face" id="agp-face">${portrait(a.look, 40)}</span>
    <input class="agp-name" id="agp-name" value="${esc(a.name)}" maxlength="60" aria-label="Name">
    ${a.primary ? `<span class="agp-pill">Default</span>` : ""}
    <span class="agp-grow"></span>
    <button class="agp-icon" id="agp-more" aria-label="More" title="More">${icon("more", 17)}</button></header>`
}

function draw() {
  if (!S) return
  const keep = document.activeElement?.id
  S.el.innerHTML = `<div class="agp">${headHtml()}<div class="agp-grid"><div class="agp-main">${aboutHtml()}${skillsHtml()}${toolsHtml()}${connectionsHtml()}${usesHtml()}${spendHtml()}</div><div class="agp-side">${sideHtml()}</div></div></div>`
  wire()
  if (keep) S.el.querySelector(`#${keep}`)?.focus()
}

/* ---------- wiring ---------- */

function mountSelect(at, o) {
  const host = S.el.querySelector(at)
  if (!host) return
  const s = select(o)
  host.replaceWith(s.el ?? s)
}

function wire() {
  const q = (s) => S.el.querySelector(s)
  const { a } = S
  const name = q("#agp-name")
  name.onblur = () => name.value.trim() && name.value.trim() !== a.name && patch({ name: name.value.trim() }, "Name saved")
  name.onkeydown = (e) => e.key === "Enter" && name.blur()
  const job = q("#agp-job")
  job.onblur = () => job.value.trim() !== (a.job ?? "") && patch({ job: job.value.trim() }, "Saved")
  // an engine whose provider has no sign-in here can't be picked (Automatic always can: it runs on what's connected)
  dropdown(q("#agp-engine"), () => {
    const have = modelSignins()
    return ENGINES.map(([id, label, ic, hint]) => ({
      label: id && have && !have.some(([p]) => p === ENGINE_PROVIDER[id]) ? `${label} (connect it in Settings › Models)` : label,
      icon: icon(ic, 16), hint, checked: (a.engine ?? null) === id,
      disabled: !!(id && have && !have.some(([p]) => p === ENGINE_PROVIDER[id])),
      onSelect: () => patch({ engine: id, ...(id === "antigravity-acp" && !isGemini(a.model) ? { model: "gemini-4-neon" } : id === "claude-acp" && (isGemini(a.model) || isGpt(a.model)) ? { model: "raea-cloud" } : id === "codex-acp" && !isGpt(a.model) ? { model: "raea-cloud" } : {}) }, `Runs as ${label}`), // its model moves to one the engine runs: Antigravity's Neon, else Automatic
    }))
  })
  // Automatic (whatever's connected, Claude first), then each connected sign-in's models; an engine keeps it to its provider's
  dropdown(q("#agp-model"), () => {
    const cur = a.model === "raea-cloud-flash" ? "raea-cloud" : a.model
    const auto = { label: "Automatic: what's connected", checked: cur === "raea-cloud", onSelect: () => patch({ model: "raea-cloud" }, "Runs on what's connected") }
    const pick = ([id, name]) => ({ label: name, checked: cur === id, onSelect: () => patch({ model: id }, `Runs on ${name}`) })
    const have = modelSignins()
    if (!have) return [auto, ...MODELS.filter(([id]) => id !== "raea-cloud" && (a.engine !== "claude-acp")).map(pick)]
    const fits = have.filter(([p]) => !a.engine || ENGINE_PROVIDER[a.engine] === p)
    if (!fits.length) return [auto, "-", { label: a.engine ? "Nothing connected for this engine: Settings › Models" : "Nothing connected yet: Settings › Models", disabled: true, onSelect() {} }]
    // one sign-in: its models in this menu; several: one submenu each
    return [auto, "-", ...(fits.length === 1 ? fits[0][2].map(pick) : fits.map(([p, label, ms]) => ({ label, icon: icon(providerOf(p).icon, 16), checked: ms.some(([id]) => id === cur), items: ms.map(pick) })))]
  })
  dropdown(q("#agp-more"), () => [
    { label: "Make it the default", icon: "star", hidden: a.primary, onSelect: () => patch({ primary: true }, `${a.name} is the default`) },
    { label: "Duplicate", icon: "copy", onSelect: async () => { try { const n = await api(`/v1/agents/${a.id}/duplicate`, { method: "POST", body: "{}" }); B.forget(); toast("Duplicated"); location.hash = `#/agents/${n.id}` } catch (e) { toast(`Couldn't: ${e.message}`) } } },
    "-",
    { label: "Delete…", danger: true, disabled: a.primary, onSelect: async () => {
      if (!(await ask({ title: `Delete ${a.name}?`, body: "Its workflows stop starting projects. Projects it finished stay.", ok: "Delete", danger: true }))) return
      try { await api(`/v1/agents/${a.id}`, { method: "DELETE" }); B.forget(); toast("Deleted"); location.hash = "#/agents" } catch (e) { toast(`Couldn't: ${e.message}`) }
    } },
  ], { align: "end" })

  // who it works for
  if (S.clients.length) mountSelect("#agp-client", { options: [{ value: "", label: "Every client", icon: icon("users", 16) }, ...S.clients.map((c) => ({ value: c.id, label: c.name, icon: clientIcon(c) }))], value: a.client ?? "", onChange: (v) => patch({ client: v || null }, v ? `Works for ${S.clients.find((c) => c.id === v)?.name}` : "Works for every client") })

  // skills
  S.el.querySelectorAll("[data-skill-rm]").forEach((b) => (b.onclick = () => patch({ skills: a.skills.filter((x) => x !== b.dataset.skillRm) }, "Skill removed")))
  S.el.querySelectorAll("[data-skill-view]").forEach((b) => (b.onclick = () => viewSkill(S.skills.find((k) => k.id === b.dataset.skillView))))
  // a skill is never written here (Shane 11-23): it's one the workspace has, or one from a link, a file or a zip
  const file = q("#agp-skill-file")
  file.onchange = () => { const f = file.files?.[0]; file.value = ""; if (f) skillFromFile(f) }
  dropdown(q("#agp-skill-add"), () => {
    const free = S.skills.filter((k) => !a.skills.includes(k.id))
    return [
      { label: "From a link…", icon: "link", hint: "A GitHub folder or repo, or a SKILL.md", onSelect: skillFromLink },
      { label: "From a file…", icon: "upload", hint: "A SKILL.md, or a zip of its folder", onSelect: () => file.click() },
      ...(free.length ? ["-", ...free.map((k) => ({ label: k.name, hint: (k.description || "").slice(0, 70), icon: "sparkles", onSelect: () => patch({ skills: [...a.skills, k.id] }, `Added ${k.name}`) }))] : []),
    ]
  })
  const card = q("#agp-skills")
  card.ondragover = (e) => { if ([...(e.dataTransfer?.items ?? [])].some((i) => i.kind === "file")) { e.preventDefault(); card.classList.add("drop") } }
  card.ondragleave = (e) => { if (!card.contains(e.relatedTarget)) card.classList.remove("drop") }
  card.ondrop = (e) => { e.preventDefault(); card.classList.remove("drop"); const f = e.dataTransfer?.files?.[0]; if (f) skillFromFile(f) }

  // tools
  S.el.querySelectorAll("[data-tool]").forEach((b) => (b.onclick = () => {
    const id = b.dataset.tool
    const tools = a.tools.includes(id) ? a.tools.filter((x) => x !== id) : [...a.tools, id]
    const t = TOOLS.find((x) => x.id === id)
    patch({ tools }, tools.includes(id) ? `${t.name}: on` : `${t.name}: off`)
  }))
  q("#agp-tools-auto")?.addEventListener("click", () => patch({ tools: null }, "Tools follow its job again"))
  S.el.querySelectorAll("[data-web]").forEach((b) => (b.onclick = () => patch({ access: { web: b.dataset.web } }, b.dataset.web === "use" ? "It can use what it finds" : "It only looks things up")))

  // tools from the catalogue, and connections: each managed in the sidebar
  S.el.querySelectorAll("[data-pick-rm]").forEach((b) => (b.onclick = () => patch({ picks: a.picks.filter((p) => p.id !== b.dataset.pickRm) }, "Removed")))
  q("#agp-pick-add").onclick = toolsPanel
  S.el.querySelectorAll("[data-conn-rm]").forEach((b) => (b.onclick = () => patch({ integrations: a.integrations.filter((x) => x !== b.dataset.connRm) }, "Taken away")))
  if (q("#agp-conn-add")) q("#agp-conn-add").onclick = connectionsPanel

  // what it may use
  S.el.querySelector("#agp-fx")?.addEventListener("click", () => { const on = (S.a.access?.effects ?? "medium") !== "off"; patch({ access: { effects: on ? "off" : "medium" } }, on ? "Effects library: off" : "Effects library: on, medium") })
  S.el.querySelectorAll("[data-fx]").forEach((b) => (b.onclick = () => patch({ access: { effects: b.dataset.fx } }, `Effects library: ${b.textContent.toLowerCase()}`)))
  S.el.querySelectorAll("[data-acc]").forEach((b) => (b.onclick = () => patch({ access: { [b.dataset.acc]: b.dataset.v } }, `${ACCESS[b.dataset.acc].name}: ${ACCESS[b.dataset.acc].opts.find(([v]) => v === b.dataset.v)[1].toLowerCase()}`)))

  // spend
  const per = ["day", "week", "month", "project", ...(a.budget?.period === "total" ? ["total"] : [])]
  let period = a.budget?.period ?? "month"
  const usd = q("#agp-usd")
  const saveSpend = () => {
    const v = usd.value.trim()
    const n = parseFloat(v)
    const next = v === "" || !(n >= 0) ? null : { usd: n, period }
    if (JSON.stringify(next) === JSON.stringify(a.budget ?? null)) return
    patch({ budget: next }, next ? `Up to $${n} ${PERIOD[period]}` : "No spending limit")
  }
  usd.onblur = saveSpend
  usd.onkeydown = (e) => e.key === "Enter" && usd.blur()
  mountSelect("#agp-per", { options: per.map((v) => ({ value: v, label: PERIOD[v] })), value: period, onChange: (v) => { period = v; saveSpend() } })
}

/* ---------- skills: from a link, a file or a zip, never written here (Shane 11-23) ---------- */

/** a skill read-only, in the sidebar: to change one, add its new version from its link or file */
function viewSkill(k) {
  if (!k) return
  const used = (k.agents ?? []).map((x) => x.name)
  panel.show({ id: "agp-skill", key: k.id, title: k.name, sub: esc(k.description || "No description"),
    body: `<div class="agp-pn"><pre class="agp-md">${esc(k.instructions || "No instructions.")}</pre>
      <p class="agp-pe">${used.length ? `Used by ${esc(used.join(", "))}. ` : ""}To change it, add its new version from its link or file.</p></div>` })
}
async function added(k, from) {
  if (!S.skills.some((x) => x.id === k.id)) S.skills.push(k)
  await patch({ skills: [...new Set([...S.a.skills, k.id])] }, `Added ${k.name}${from ? ` from ${from}` : ""}`)
}
async function skillFromLink() {
  const k = await form({ title: "A skill from a link", body: "A GitHub folder or repo that holds a SKILL.md, or a SKILL.md's own link.", fields: [
    { key: "url", label: "Link", type: "line", placeholder: "https://github.com/owner/repo/tree/main/skills/castle-ads", required: true },
  ], ok: "Add it", submit: async (v) => api("/v1/skills/import", { method: "POST", body: JSON.stringify({ url: v.url.trim(), ...(S.a.client ? { client: S.a.client } : {}) }) }) })
  if (k) added(k)
}
async function skillFromFile(f) {
  const zip = /\.zip$/i.test(f.name) || /zip/.test(f.type)
  if (!zip && !/\.(md|markdown|txt)$/i.test(f.name)) return toast("A skill is a SKILL.md, or a zip of its folder")
  toast(`Reading ${f.name}…`)
  try {
    // api() sets its own headers: the Blob's type is the request's content type
    const body = new Blob([f], { type: zip ? "application/zip" : "text/markdown" })
    const k = await api(`/v1/skills/import?name=${encodeURIComponent(f.name)}${S.a.client ? `&client=${encodeURIComponent(S.a.client)}` : ""}`, { method: "POST", body })
    added(k, f.name)
  } catch (e) { toast(`Couldn't: ${e.message}`) }
}

/* ---------- the sidebar: searching and managing tools and connections ---------- */

const debounce = (f, ms = 220) => { let t = 0; return (...a) => { clearTimeout(t); t = setTimeout(() => f(...a), ms) } }
const searchBox = (id, ph) => `<label class="agp-search">${icon("search", 15)}<input id="${id}" placeholder="${esc(ph)}" autocomplete="off" spellcheck="false"></label>`

// tools: the catalogue of models and data endpoints (GET /v1/market), by kind
const KINDS = [["", "All"], ["video", "Video"], ["image", "Pictures"], ["audio", "Sound"], ["data", "Data"]]
let tp = null // { q, kind, found, all, loading, err }
let catalogue = null // every tool (GET /v1/market with no words), kept: a search shows its matches at once, then the server's
const matches = (x, q) => q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => `${x.name} ${x.maker ?? ""} ${x.category ?? ""} ${x.kind} ${x.description ?? ""}`.toLowerCase().includes(w))
function toolsPanel() {
  tp = { q: "", kind: "", found: catalogue, loading: false, err: "" }
  panel.show({ id: "agp-tools", title: "Tools", sub: "Models and data it reaches for first. Search, then add.",
    body: `<div class="agp-pn">${searchBox("agp-tq", "Search tools: Kling, voice, Google Play reviews")}
      <div class="agp-chips" id="agp-tk">${KINDS.map(([v, l]) => `<button type="button" data-k="${v}" aria-pressed="${v === ""}">${l}</button>`).join("")}</div>
      <div class="agp-pl" id="agp-tl"></div></div>`,
    onClose: () => (tp = null),
    wire: (root) => {
      const input = root.querySelector("#agp-tq")
      input.oninput = debounce(() => { tp.q = input.value.trim(); searchTools() })
      root.querySelectorAll("#agp-tk [data-k]").forEach((b) => (b.onclick = () => { tp.kind = b.dataset.k; root.querySelectorAll("#agp-tk [data-k]").forEach((x) => x.setAttribute("aria-pressed", String(x === b))); drawTools() }))
      root.querySelector("#agp-tl").onclick = (e) => { const b = e.target.closest("[data-pick]"); if (b) togglePick(b.dataset.pick) }
      setTimeout(() => input.focus(), 60)
      searchTools()
    } })
}
async function searchTools() {
  if (!tp) return
  const q = tp.q
  // at once: the catalogue's matches, if it's here; then what the server finds (it also searches by meaning)
  tp.found = catalogue ? (q ? catalogue.filter((x) => matches(x, q)) : catalogue) : tp.found
  tp.loading = true
  drawTools()
  if (!q && catalogue) { tp.loading = false; return drawTools() }
  try {
    const found = (await api(`/v1/market?q=${encodeURIComponent(q)}`)).data ?? []
    if (!q) catalogue = found
    if (tp && tp.q === q) {
      // the server's first, then the quick matches it didn't return
      const seen = new Set(found.map((x) => x.id))
      Object.assign(tp, { found: [...found, ...(q && catalogue ? catalogue.filter((x) => matches(x, q) && !seen.has(x.id)) : [])], loading: false, err: "" })
    }
  } catch (e) { if (tp) Object.assign(tp, { loading: false, err: e.message }) }
  drawTools()
}
const toolLogo = (x) => (x.logo ? img(`https://api.raea.cloud${x.logo}`, 22) : icon(x.kind === "data" ? "gauge" : "sparkles", 16))
const toolRow = (x, on) => `<div class="agp-pr"><span class="agp-pi">${toolLogo(x)}</span><div class="agp-pt"><b>${esc(x.name)}</b><small>${esc([x.maker, x.price].filter(Boolean).join(" · "))}</small>${x.description ? `<span>${esc(x.description)}</span>` : ""}</div>
  <button type="button" class="agp-pb${on ? " on" : ""}" data-pick="${esc(x.id)}">${on ? `${icon("check", 13)}Added` : "Add"}</button></div>`
function drawTools() {
  const el = document.querySelector("#agp-tl")
  if (!el || !tp) return
  const have = new Set((S.a.picks ?? []).map((p) => p.id))
  const kind = (x) => !tp.kind || x.kind === tp.kind
  const mine = (S.a.picks ?? []).filter(kind)
  const list = (tp.found ?? []).filter(kind)
  el.innerHTML = `${!tp.q && mine.length ? `<h4>Added <small>${mine.length}</small></h4>${mine.map((x) => toolRow(x, true)).join("")}<h4>Every tool</h4>` : ""}
    ${!tp.found && tp.loading ? `<p class="agp-pe">Looking…</p>` : list.length ? list.slice(0, 150).map((x) => toolRow(x, have.has(x.id))).join("") : `<p class="agp-pe">${tp.err ? esc(tp.err) : tp.q ? `Nothing for “${esc(tp.q)}”.` : "No tools here."}</p>`}`
}
async function togglePick(id) {
  const a = S.a
  if (a.picks.some((p) => p.id === id)) { await patch({ picks: a.picks.filter((p) => p.id !== id) }, "Removed"); return drawTools() }
  const x = tp?.found?.find((y) => y.id === id)
  if (!x) return
  // a model needs Generates media on, a data endpoint Pulls data: switched on with it
  const need = x.kind === "data" ? "data" : "generate"
  const body = { picks: [...a.picks, { id: x.id, name: x.name, maker: x.maker, kind: x.kind, price: x.price, logo: x.logo }] }
  if (!(a.tools ?? []).includes(need)) body.tools = [...(a.tools ?? []), need]
  await patch(body, `Added ${x.name}`)
  drawTools()
}

// connections: what's connected in the workspace (Composio's accounts, the workspace's integrations), each switched
// on or off for this agent, and Composio's catalogue to connect another (GET /v1/composio/toolkits, POST .../connect)
let cp = null // { q, found, loading, err }
function connectionsPanel() {
  cp = { q: "", found: null, loading: false, err: "" }
  const back = () => refreshAccounts()
  panel.show({ id: "agp-conns", title: "Plugins", sub: `The apps and accounts ${esc(S.a.name)} may reach. Switch one on, or connect another.`,
    body: `<div class="agp-pn">${searchBox("agp-cq", "Search apps: Slack, Google Drive, Trello, Notion")}<div class="agp-pl" id="agp-cl"></div></div>`,
    onClose: () => { cp = null; removeEventListener("focus", back) },
    wire: (root) => {
      const input = root.querySelector("#agp-cq")
      input.oninput = debounce(() => { cp.q = input.value.trim(); searchApps() })
      root.querySelector("#agp-cl").onclick = (e) => {
        const s = e.target.closest("[data-conn]"); if (s) return toggleConn(s.dataset.conn)
        const c = e.target.closest("[data-connect]"); if (c) connectApp(c.dataset.connect)
      }
      // back from an app's sign-in tab: what's connected is read again
      addEventListener("focus", back)
      setTimeout(() => input.focus(), 60)
      searchApps()
    } })
}
async function refreshAccounts() {
  const ca = await api("/v1/composio/accounts").catch(() => null)
  if (!ca || !S) return
  S.accounts = ca.data ?? []
  draw()
  drawConns()
}
async function searchApps() {
  if (!cp) return
  const q = cp.q
  cp.loading = true
  drawConns()
  try {
    const found = (await api(`/v1/composio/toolkits?q=${encodeURIComponent(q)}`)).data ?? []
    if (cp && cp.q === q) Object.assign(cp, { found, loading: false, err: "" })
  } catch (e) { if (cp) Object.assign(cp, { found: [], loading: false, err: e.message }) }
  drawConns()
}
/** what's connected in the workspace, one row each */
function connected() {
  const seen = new Set(), out = []
  for (const x of S.accounts) {
    if (seen.has(x.toolkit)) continue
    seen.add(x.toolkit)
    const kept = x.client ? S.clients.find((c) => c.id === x.client)?.name : null
    out.push({ id: `composio:${x.toolkit}`, slug: x.toolkit, name: x.name || x.toolkit, logo: x.logo, note: x.status === "active" ? (kept ? `Connected, kept to ${kept}` : "Connected") : "Waiting for its sign-in" })
  }
  // one it was given before the app was connected
  for (const id of S.a.integrations ?? []) if (id.startsWith("composio:") && !seen.has(id.slice(9))) { seen.add(id.slice(9)); out.push({ id, slug: id.slice(9), name: id.slice(9).replace(/^./, (c) => c.toUpperCase()), logo: null, note: "Not connected yet" }) }
  for (const i of S.integrations) out.push({ id: i.id, name: i.name, logo: null, note: i.kind === "connections" ? `raea.io: ${(i.providers ?? []).join(", ")}` : "Integration" })
  return out
}
const appLogo = (x) => (x.logo ? img(x.logo, 22) : icon("plug", 16))
function drawConns() {
  const el = document.querySelector("#agp-cl")
  if (!el || !cp) return
  const on = new Set(S.a.integrations ?? [])
  const q = cp.q.toLowerCase()
  const mine = connected().filter((x) => !q || `${x.name} ${x.slug ?? ""}`.toLowerCase().includes(q))
  const have = new Set(mine.map((x) => x.slug).filter(Boolean))
  const more = (cp.found ?? []).filter((t) => !have.has(t.slug))
  el.innerHTML = `<h4>In this workspace <small>${mine.length || ""}</small></h4>
    ${mine.length ? mine.map((x) => `<div class="agp-pr"><span class="agp-pi">${appLogo(x)}</span><div class="agp-pt"><b>${esc(x.name)}</b><small>${esc(x.note)}</small></div><button class="switch" role="switch" data-conn="${esc(x.id)}" aria-checked="${on.has(x.id)}" aria-label="${esc(x.name)}"></button></div>`).join("") : `<p class="agp-pe">${q ? `Nothing connected matches “${esc(cp.q)}”.` : "Nothing connected yet."}</p>`}
    <h4>Connect another</h4>
    ${!cp.found && cp.loading ? `<p class="agp-pe">Looking…</p>` : more.length ? more.slice(0, 60).map((t) => `<div class="agp-pr"><span class="agp-pi">${appLogo(t)}</span><div class="agp-pt"><b>${esc(t.name)}</b>${t.description ? `<span>${esc(t.description)}</span>` : ""}</div><button type="button" class="agp-pb" data-connect="${esc(t.slug)}">Connect</button></div>`).join("") : `<p class="agp-pe">${cp.err ? esc(cp.err) : q ? `No app called “${esc(cp.q)}”.` : "No apps found."}</p>`}`
}
async function toggleConn(id) {
  const a = S.a
  const next = a.integrations.includes(id) ? a.integrations.filter((x) => x !== id) : [...a.integrations, id]
  await patch({ integrations: next }, next.includes(id) ? "It can reach it now" : "Taken away")
  drawConns()
}
async function connectApp(slug) {
  const t = cp?.found?.find((x) => x.slug === slug)
  const name = t?.name ?? slug
  // the tab opens on the click, before the sign-in link comes back, so the browser doesn't block it
  const win = window.open("about:blank", "_blank")
  try {
    const r = await api("/v1/composio/connect", { method: "POST", body: JSON.stringify({ toolkit: slug }) })
    if (r.redirect_url && win) win.location.href = r.redirect_url
    else { win?.close(); if (r.redirect_url) window.open(r.redirect_url, "_blank", "noopener") }
    if (r.account) S.accounts = [r.account, ...S.accounts.filter((x) => x.id !== r.account.id)]
    await patch({ integrations: [...new Set([...S.a.integrations, `composio:${slug}`])] }, r.redirect_url ? `Sign in to ${name} in the new tab` : `${name} is connected`)
    drawConns()
  } catch (e) { win?.close(); toast(`Couldn't connect ${name}: ${e.message}`) }
}

/* ---------- mounting ---------- */

export async function mountPage(el, id) {
  style()
  S = { el, id }
  el.innerHTML = `<div class="agp"><div class="agp-loading">Opening…</div></div>`
  let got = null
  try { got = await load(id) } catch (e) { el.innerHTML = `<div class="agp"><p class="agp-loading">Couldn't open it: ${esc(e.message)}</p></div>`; return }
  if (!S || S.id !== id) return
  if (!got) { el.innerHTML = `<div class="agp"><p class="agp-loading">No such agent. <a href="#/agents">All agents</a></p></div>`; return }
  Object.assign(S, got)
  draw()
}
export function unmountPage() { S = null }
export const pageOpen = () => !!S
export async function refreshPage() {
  if (!S || S.el.contains(document.activeElement) && /INPUT|TEXTAREA/.test(document.activeElement.tagName)) return
  const got = await load(S.id).catch(() => null)
  if (got && S) { Object.assign(S, got); draw() }
}

let styled = false
function style() {
  if (styled) return
  styled = true
  const s = document.createElement("style")
  s.id = "agp-css"
  s.textContent = `
.agp { max-width: 1180px; margin: 0 auto; padding: 4px clamp(16px, 3vw, 40px) 72px; }
.agp-loading { padding: 64px 0; text-align: center; color: var(--ink-3); }
.agp-top { position: sticky; top: 0; z-index: 5; display: flex; align-items: center; gap: 12px; padding: 10px 0 16px; background: var(--page); }
.agp-back { display: inline-flex; align-items: center; gap: 6px; color: var(--ink-3); font-size: 13.5px; text-decoration: none; padding: 6px 8px 6px 4px; border-radius: 8px; }
.agp-back:hover { color: var(--ink); background: rgba(20,20,22,.05); }
.agp-face { display: grid; place-items: center; }
.agp-name { font: inherit; font-size: 21px; font-weight: 600; letter-spacing: -.01em; border: 1px solid transparent; border-radius: 9px; padding: 4px 8px; background: none; min-width: 0; width: min(420px, 40vw); }
.agp-name:hover { border-color: var(--line); }
.agp-name:focus { outline: none; border-color: var(--ink-3); background: var(--card); }
.agp-pill { font-size: 12px; font-weight: 500; padding: 3px 9px; border-radius: 999px; background: rgba(20,20,22,.07); color: var(--ink-2); }
.agp-grow { flex: 1; }
.agp-icon { width: 34px; height: 34px; border: 0; border-radius: 9px; background: none; color: var(--ink-3); display: grid; place-items: center; }
.agp-icon:hover { background: rgba(20,20,22,.06); color: var(--ink); }
.agp-grid { display: grid; grid-template-columns: minmax(0, 1fr) 320px; gap: 28px; align-items: start; }
.agp-main { display: flex; flex-direction: column; gap: 18px; }
.agp-card { border: 1px solid var(--line); border-radius: 16px; background: var(--card); padding: 20px 22px 22px; }
.agp-card h2 { margin: 0 0 4px; font-size: 15.5px; font-weight: 600; display: flex; align-items: baseline; gap: 8px; }
.agp-card h2 small { font-weight: 400; color: var(--ink-3); font-size: 13px; }
.agp-card h3 { margin: 20px 0 8px; font-size: 13px; font-weight: 600; color: var(--ink-2); }
.agp-sub { margin: 0 0 14px; font-size: 13px; line-height: 1.5; color: var(--ink-3); }
.agp-job { width: 100%; box-sizing: border-box; margin-top: 10px; font: inherit; font-size: 14px; line-height: 1.55; padding: 11px 13px; border: 1px solid var(--line); border-radius: 11px; background: var(--page); resize: vertical; }
.agp-job:focus { outline: none; border-color: var(--ink-3); background: var(--card); }
.agp-row { display: grid; grid-template-columns: 130px minmax(0, 1fr); gap: 14px; align-items: start; padding: 14px 0 0; }
.agp-row + .agp-row { border-top: 1px solid var(--line); margin-top: 14px; }
.agp-k { font-size: 13px; font-weight: 500; color: var(--ink-2); padding-top: 7px; }
.agp-v { display: flex; flex-direction: column; gap: 10px; align-items: flex-start; min-width: 0; }
.agp-note { font-size: 12px; color: var(--ink-3); }
.agp-rules-note { margin: -4px 0 10px; line-height: 1.5; }
.agp-rules-note a { color: var(--ink); text-decoration: underline; text-underline-offset: 2px; }
.agp-list { display: flex; flex-direction: column; gap: 8px; }
.agp-item { display: grid; grid-template-columns: 34px minmax(0, 1fr) auto auto; align-items: center; gap: 12px; padding: 12px 12px 12px 14px; border: 1px solid transparent; border-radius: 12px; background: var(--page); }
.agp-ic { width: 34px; height: 34px; border-radius: 9px; background: var(--card); border: 1px solid var(--line); display: grid; place-items: center; color: var(--ink-2); }
.agp-t { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.agp-t b { font-size: 14px; font-weight: 600; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.agp-t small { font-size: 12.5px; line-height: 1.45; color: var(--ink-3); }
.agp-by { font-size: 11px; font-weight: 500; padding: 1px 7px; border-radius: 999px; background: rgba(20,20,22,.06); color: var(--ink-2); }
.agp-mini { border: 1px solid var(--line); background: var(--card); border-radius: 8px; padding: 5px 10px; font: inherit; font-size: 12.5px; color: var(--ink-2); }
.agp-mini:hover { color: var(--ink); border-color: var(--ink-3); }
.agp-x { width: 30px; height: 30px; border: 0; border-radius: 8px; background: none; color: var(--ink-3); display: grid; place-items: center; }
.agp-x:hover { background: rgba(20,20,22,.06); color: var(--ink); }
.agp-item .switch { grid-column: 4; }
.agp-add { margin-top: 12px; display: inline-flex; align-items: center; gap: 7px; border: 1px dashed var(--line); background: none; border-radius: 10px; padding: 8px 13px; font: inherit; font-size: 13px; font-weight: 500; color: var(--ink-2); }
.agp-add:hover { color: var(--ink); border-color: var(--ink-3); }
.agp-link { border: 0; background: none; padding: 0; font: inherit; color: var(--ink); text-decoration: underline; cursor: pointer; }
.agp-empty { margin: 0; font-size: 13px; color: var(--ink-3); }
.agp-fx .agp-v { flex-direction: row; flex-wrap: wrap; align-items: center; gap: 12px; }
.agp-fx .agp-seg { margin-top: 0; }
.agp-fx-said { flex-basis: 100%; font-size: 12px; color: var(--ink-3); }
.agp-fx .agp-k a { color: inherit; text-decoration: underline; text-decoration-color: var(--line); text-underline-offset: 3px; }
.agp-seg { display: inline-flex; padding: 3px; border-radius: 10px; background: rgba(20,20,22,.06); gap: 2px; flex-wrap: wrap; margin-top: 4px; }
.agp-seg button { border: 0; background: none; border-radius: 7px; padding: 6px 11px; font: inherit; font-size: 12.5px; color: var(--ink-2); }
.agp-seg button[aria-pressed="true"] { background: var(--card); color: var(--ink); font-weight: 500; box-shadow: 0 1px 2px rgba(0,0,0,.08); }
.agp-tools { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 10px; }
.agp-tool { position: relative; display: flex; flex-direction: column; align-items: flex-start; gap: 4px; min-height: 148px; padding: 14px 14px 12px; border: 1px solid var(--line); border-radius: 14px; background: var(--card); text-align: left; font: inherit; color: var(--ink); transition: border-color .15s, box-shadow .2s, transform .2s; }
.agp-tool:hover { border-color: var(--ink-3); box-shadow: 0 10px 24px -16px rgba(20,20,22,.35); transform: translateY(-1px); }
.agp-tlogo { display: flex; gap: 6px; align-items: center; height: 36px; padding: 0 8px; margin-bottom: 6px; border-radius: 10px; background: var(--card); box-shadow: 0 0 0 1px var(--line), 0 1px 2px rgba(20,20,22,.05); color: var(--ink-2); }
.agp-tool b { font-size: 13.5px; font-weight: 600; letter-spacing: -.005em; }
.agp-tool small { font-size: 12.5px; line-height: 1.45; color: var(--ink-3); }
.agp-cmds { display: flex; flex-wrap: wrap; gap: 4px; margin-top: auto; padding-top: 8px; }
.agp-cmds code { font: 500 11px/1 var(--mono); padding: 4px 6px; border-radius: 6px; background: rgba(20,20,22,.05); color: var(--ink-2); }
.agp-tag { position: absolute; top: 14px; right: 14px; font-size: 10.5px; font-weight: 600; letter-spacing: .02em; padding: 3px 7px; border-radius: 999px; background: rgba(20,20,22,.05); color: var(--ink-3); }
.agp-tag.added { background: var(--brand-soft, var(--col)); color: var(--brand-ink, var(--ink)); }
.agp-tx { position: absolute; top: 10px; right: 10px; opacity: 0; transition: opacity .15s; background: var(--card); z-index: 1; }
.agp-tool:hover .agp-tx, .agp-tx:focus-visible { opacity: 1; }
.agp-tool:hover .agp-tx ~ .agp-tag { opacity: 0; }
.agp-tadd { border-style: dashed; background: none; justify-content: center; cursor: pointer; color: var(--ink-2); }
.agp-tadd .agp-tlogo { width: 36px; padding: 0; justify-content: center; }
.agp-tadd:hover { color: var(--ink); border-color: var(--ink-3); }
.agp-plain { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.agp-plain li { display: grid; grid-template-columns: 210px minmax(0, 1fr); gap: 12px; font-size: 13px; }
.agp-plain b { font-weight: 500; }
.agp-plain span { color: var(--ink-3); line-height: 1.45; }
.agp-spend { display: flex; align-items: center; gap: 8px; }
.agp-dollar { color: var(--ink-3); }
#agp-usd { width: 120px; font: inherit; font-size: 14px; padding: 8px 11px; border: 1px solid var(--line); border-radius: 9px; background: var(--card); }
.agp-side { display: flex; flex-direction: column; gap: 14px; position: sticky; top: 72px; }
.agp-box { border: 1px solid var(--line); border-radius: 14px; background: var(--card); padding: 15px 16px; }
.agp-box h3 { margin: 0 0 10px; font-size: 13.5px; font-weight: 600; display: flex; align-items: baseline; gap: 8px; }
.agp-box h3 small { font-weight: 400; color: var(--ink-3); font-size: 12.5px; }
.agp-box h3 .wait { color: var(--accent-ink); font-weight: 600; }
.agp-plist { display: flex; flex-direction: column; margin: 0 -8px; }
.agp-plist a { display: flex; justify-content: space-between; gap: 10px; padding: 7px 8px; border-radius: 8px; color: var(--ink); text-decoration: none; font-size: 13px; }
.agp-plist a:hover { background: rgba(20,20,22,.05); }
.agp-plist a > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.agp-plist small { flex: none; color: var(--ink-3); font-size: 12px; }
.agp-wf { display: inline-flex; align-items: center; gap: 7px; }
.agp-dl { margin: 0; display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 8px 14px; font-size: 13px; }
.agp-dl dt { color: var(--ink-3); }
.agp-dl dd { margin: 0; }
.agp-model { display: inline-flex; align-items: center; gap: 4px; margin: -3px 0 -3px -6px; padding: 3px 6px; border: 0; border-radius: 7px; background: none; color: inherit; font: inherit; cursor: pointer; }
.agp-model:hover, .agp-model[aria-expanded="true"] { background: var(--hover, rgba(0,0,0,.05)); }
@media (max-width: 980px) { .agp-grid { grid-template-columns: minmax(0, 1fr); } .agp-side { position: static; } .agp-row { grid-template-columns: 1fr; gap: 6px; } .agp-plain li { grid-template-columns: 1fr; gap: 2px; } }
.agp-card.drop { border-color: var(--ink-3); border-style: dashed; background: color-mix(in srgb, var(--card) 92%, #141416); }
.agp-card .agp-add + .agp-add { margin-left: 8px; }
/* the sidebar (app.js panel): tools and connections, searched and managed */
.agp-pn { display: flex; flex-direction: column; gap: 12px; min-height: 0; }
.agp-search { flex: none; position: sticky; top: -18px; z-index: 2; display: flex; align-items: center; gap: 8px; height: 40px; padding: 0 12px; border-radius: 11px; background: rgba(20,20,22,.05); color: var(--ink-3); box-shadow: 0 0 0 6px var(--card, #fff); }
.agp-search:focus-within { background: rgba(20,20,22,.07); color: var(--ink-2); }
.agp-search input { flex: 1; min-width: 0; border: 0; background: none; outline: none; font: inherit; font-size: 13.5px; color: var(--ink); }
.agp-chips { flex: none; display: flex; flex-wrap: wrap; gap: 6px; }
.agp-chips button { border: 1px solid var(--line); background: none; border-radius: 999px; padding: 4px 11px; font: inherit; font-size: 12.5px; color: var(--ink-2); }
.agp-chips button[aria-pressed="true"] { background: var(--ink); border-color: var(--ink); color: var(--card, #fff); }
.agp-pl { display: flex; flex-direction: column; gap: 2px; }
.agp-pl h4 { margin: 10px 0 4px; font-size: 11.5px; font-weight: 600; letter-spacing: .02em; text-transform: uppercase; color: var(--ink-3); display: flex; gap: 6px; align-items: baseline; }
.agp-pl h4:first-child { margin-top: 0; }
.agp-pl h4 small { font-weight: 500; letter-spacing: 0; }
.agp-pr { display: grid; grid-template-columns: 34px minmax(0, 1fr) auto; align-items: center; gap: 11px; padding: 9px 8px; border-radius: 10px; }
.agp-pr:hover { background: rgba(20,20,22,.035); }
.agp-pi { width: 34px; height: 34px; border-radius: 9px; border: 1px solid var(--line); background: var(--card, #fff); display: grid; place-items: center; color: var(--ink-3); overflow: hidden; }
.agp-pt { min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.agp-pt b { font-size: 13.5px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.agp-pt small { font-size: 12px; color: var(--ink-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.agp-pt span { font-size: 12px; color: var(--ink-3); line-height: 1.4; display: -webkit-box; -webkit-line-clamp: 1; -webkit-box-orient: vertical; overflow: hidden; }
.agp-pb { display: inline-flex; align-items: center; gap: 4px; border: 1px solid var(--line); background: var(--card, #fff); border-radius: 8px; padding: 5px 11px; font: inherit; font-size: 12.5px; font-weight: 500; color: var(--ink); white-space: nowrap; }
.agp-pb:hover { border-color: var(--ink-3); }
.agp-pb.on { background: rgba(20,20,22,.05); border-color: transparent; color: var(--ink-2); }
.agp-pe { margin: 4px 8px; font-size: 13px; color: var(--ink-3); line-height: 1.5; }
.agp-md { margin: 0; white-space: pre-wrap; font: 13px/1.55 var(--mono, ui-monospace, monospace); color: var(--ink-2); background: rgba(20,20,22,.035); border-radius: 10px; padding: 14px 16px; }
`
  document.head.append(s)
}
