// A workflow's own page, #/workflows/<id> (11-23, Shane: "the workflow builder should be a full page editor, not a
// sidebar: if I click a workflow show me the full page editor experience, then allow me to switch into edit mode with
// versioning control"; and "triggers and New trigger obsolete: just part of building the flows").
//   View: the whole line read top to bottom (how it starts, what New project asks, each step, Delivered), and beside it
//         its projects, its details (link, address, who works it, who signs off) and its versions.
//   Edit: the same page becomes the builder (workflow.js editWorkflow, drawn here): How it starts is a card at the top
//         of the line, not another page. Save keeps the result as the next version, with a note if you give one.
//   A version: any earlier one shown read-only, with Restore (saved as the next version, so nothing is lost).
// The API: GET/PATCH /v1/triggers/:id, GET /v1/triggers/:id/versions[/:n], POST …/versions/:n/restore.
import { esc, api, ago } from "/app.js"
import { STATUS } from "/base.js"
import { toast, dropdown, icon, copy, ask, logo } from "/ui.js"
import * as PUB from "/publishcard.js"
import { upgrade } from "/plan.js"
import * as ASK from "/wfask.js"
import * as B from "/boards.js"
import { flowOf, STOPS } from "/flow.js"
import { editWorkflow } from "/workflow.js"
import { APPS } from "/studio/apps.js"
import { select } from "/select.js"
import { lineOf, partyName, partyRow } from "/whopick.js"

let S = null // { el, id, mode, b, a, t, flow, versions, projects, clients, libraries, prints, ver, close, changed, uses }

const KIND = { form: "New project or its link", webhook: "A webhook", schedule: "A schedule", board: "A change in a tool" }
const REPEAT = [["+1d", "Every day"], ["+1w", "Every week"], ["+1m", "Every month"], ["", "Once"]]
const app = (id) => APPS[id]?.name ?? (id ? id[0].toUpperCase() + id.slice(1) : "A tool")
const who = (t) => (t.assignee ? partyName(t.assignee) : "Whoever starts it")
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`

/** how it starts, as a sentence */
function startLine(t) {
  if (t.kind === "form") return "New project in the studio, or its link sent to anyone"
  if (t.kind === "webhook") return "Another app posts to its address"
  if (t.kind === "schedule") {
    const r = REPEAT.find(([v]) => v === (t.schedule?.repeat ?? ""))?.[1] ?? "On a schedule"
    const at = t.schedule?.at ? new Date(t.schedule.at).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : ""
    return `${r}${at ? `, next ${at}` : ""}`
  }
  const w = t.watch ?? {}
  const sg = APPS[w.app]?.signals?.find((x) => x[2] === w.signal && (x[3] || "") === (w.field || "")) ?? APPS[w.app]?.signals?.find((x) => x[2] === w.signal)
  const item = APPS[w.app]?.item ?? "card"
  if (!sg || sg[2] === "new") return `A ${app(w.app)} ${item} added in “${w.where ?? ""}”`
  return `A ${app(w.app)} ${item} in “${w.where ?? ""}”: ${sg[1].toLowerCase()}${w.value ? ` “${w.value}”` : ""}`
}

/* ---------- loading ---------- */

async function load(id) {
  const [c, t, versions, p, clients, libraries, prints] = await Promise.all([
    B.load(true),
    api(`/v1/triggers/${encodeURIComponent(id)}`),
    api(`/v1/triggers/${encodeURIComponent(id)}/versions`).then((r) => r.data ?? []).catch(() => []),
    api("/v1/projects?limit=100").then((r) => r.data ?? []).catch(() => []),
    api("/v1/clients").then((r) => r.data ?? []).catch(() => []),
    api("/v1/libraries").then((r) => r.data ?? []).catch(() => []),
    api("/v1/references/boards").then((r) => r.data ?? []).catch(() => []),
  ])
  const b = c.boards.find((x) => x.id === id) ?? { id, name: t.name, kind: t.kind, app: t.watch?.app ?? null, url: t.url, agent: t.agent }
  const a = c.agents.find((x) => x.id === t.agent)
  return { b, a, agents: c.agents, t, flow: a ? flowOf(b, a, t) : { questions: t.input ?? [], steps: t.steps ?? [] }, versions, projects: p.filter((x) => x.from === id), clients, libraries, prints }
}

/* ---------- the read-only line ---------- */

const fieldKind = (f) => (f.type === "choice" ? `One of ${f.options?.length ?? 0}` : { text: "Short text", long: "Text", email: "Email", url: "Link", date: "Date", file: "File", document: "Document" }[f.type] ?? f.type)
function lineHtml({ t, questions, steps, agents, a }) {
  const stepHtml = (s) => {
    if (s.kind === "person") {
      const what = s.decides === "fill" ? "Fills in answers" : "Approves or sends it back"
      const by = s.who === "assignee" || !s.who ? who(t) : s.who
      return `<li class="wfp-node wfp-person"><span class="wfp-dot">${icon("hand", 15)}</span><div class="wfp-card"><div class="wfp-ch"><b>${esc(s.name || "A person checks")}</b><span class="wfp-tag">A person</span></div>
        <p>${esc(what)} · ${esc(by)}${s.stop ? ` · the ${esc(STOPS[s.stop]?.name ?? s.stop)} stop` : ""}</p>
        ${s.questions?.length ? `<ul class="wfp-qs">${s.questions.map((q) => `<li><span>${esc(q.label)}</span><small>${esc(fieldKind(q))}${q.required ? "" : " · optional"}</small></li>`).join("")}</ul>` : ""}</div></li>`
    }
    const ag = agents.find((x) => x.id === s.agent) ?? a
    return `<li class="wfp-node wfp-agent"><span class="wfp-dot">${ag ? B.headIcon(ag.look, 15) : icon("sparkles", 15)}</span><div class="wfp-card"><div class="wfp-ch"><b>${esc(s.name || "Makes it")}</b><span class="wfp-tag">${esc(ag?.name ?? "The agent")}</span></div>
      ${s.makes ? `<p>${esc(s.makes)}</p>` : ""}
      ${s.checks?.length ? `<div class="wfp-checks">${s.checks.map((c) => `<span>${icon("check", 12)}${esc(c)}</span>`).join("")}</div>` : ""}
      ${s.checks?.length ? `<small class="wfp-quiet">${s.onFail === "stop" ? "A failed check stops for a person" : "A failed check goes back to the agent to fix"}</small>` : ""}</div></li>`
  }
  return `<ol class="wfp-line">
    <li class="wfp-node wfp-start"><span class="wfp-dot">${t.kind === "form" ? icon("form", 15) : B.boardIcon({ kind: t.kind, app: t.watch?.app }, 15)}</span><div class="wfp-card"><div class="wfp-ch"><b>Starts from</b><span class="wfp-tag">${esc(KIND[t.kind] ?? t.kind)}</span></div><p>${esc(startLine(t))}</p>${t.kind === "schedule" && t.note ? `<p class="wfp-quiet">Each time it's given: ${esc(t.note)}</p>` : ""}</div></li>
    <li class="wfp-node wfp-ask"><span class="wfp-dot">${icon("form", 15)}</span><div class="wfp-card"><div class="wfp-ch"><b>${t.kind === "form" ? "New project asks" : "Each project asks"}</b><span class="wfp-tag">${plural(questions.length, "question")}</span></div>
      ${questions.length ? `<ul class="wfp-qs">${questions.map((q) => `<li><span>${esc(q.label)}${q.required ? "" : ""}</span><small>${esc(fieldKind(q))}${q.required ? "" : " · optional"}${q.type === "choice" && q.options?.length ? `: ${esc(q.options.slice(0, 4).join(", "))}${q.options.length > 4 ? "…" : ""}` : ""}</small></li>`).join("")}</ul>` : `<p class="wfp-quiet">Nothing: it starts from a brief.</p>`}</div></li>
    ${steps.map(stepHtml).join("")}
    <li class="wfp-node wfp-end"><span class="wfp-dot">${icon("check", 15)}</span><div class="wfp-card"><div class="wfp-ch"><b>Delivered</b>${t.deliver?.length ? `<span class="wfp-tag">Also sent to ${plural(t.deliver.length, "place")}</span>` : ""}</div><p>${esc(t.reply?.via === "email" ? "Emailed to whoever asked, and into the library" : t.reply?.via === "item" ? `Back on its ${app(t.watch?.app)} ${APPS[t.watch?.app]?.item ?? "card"}, and into the library` : t.reply?.via === "webhook" ? "Posted back to the app that asked, and into the library" : "Into the library, on the project")}</p>
      ${t.deliver?.length ? `<ul class="wfp-qs">${t.deliver.map((d) => `<li><span>${DELIVER[d.via]?.icon ?? ""} ${esc(deliverWords(d, t))}</span><small>${esc(DELIVER[d.via]?.name ?? d.via)}</small></li>`).join("")}</ul>` : ""}</div></li>
  </ol>`
}

/* ---------- where a delivery also goes (11-23, Shane: "delivered has an option to notify, send to a 3rd party app or
   email a link to an email"; a client's delivery email is the default for an email left empty) ---------- */
const DELIVER = {
  email: { name: "Email a link", icon: icon("mail", 13), placeholder: "name@company.com" },
  slack: { name: "Send to Slack", icon: icon("chat", 13), placeholder: "#launches" },
  webhook: { name: "Send to another app", icon: icon("webhook", 13), placeholder: "https://hooks.zapier.com/…" },
  // posted to social accounts (11-25, Shane): the project stops at Publish in Needs you for a person to press, unless
  // the workflow publishes without asking
  publish: { name: "Publish", icon: icon("send", 13), placeholder: "" },
}
let pubAccounts = null
/** the accounts a Publish row picks from, read when a workflow's page draws (never as this file loads: the page's
 *  workspace isn't known yet) and drawn into the row when they arrive */
const readAccounts = () => PUB.accounts().then((s) => { const was = pubAccounts; pubAccounts = s; const rows = S?.el?.querySelector("#wfd-rows"); if (rows && was !== s) rows.innerHTML = deliverRowsHtml() })
const acctName = (id) => { const a = pubAccounts?.accounts?.find((x) => x.id === id); return a ? `${a.title}${a.name ? ` ${a.name}` : ""}` : null }
const clientOf = (t) => S?.clients.find((c) => c.id === t.client)
function deliverWords(d, t) {
  if (d.via === "publish") { const n = (d.accounts ?? []).map(acctName).filter(Boolean); return `${n.length ? n.join(", ") : `${(d.accounts ?? []).length} account${(d.accounts ?? []).length === 1 ? "" : "s"}`}${d.auto ? " (without asking)" : " (after you press Publish)"}` }
  if (d.via === "email") return d.to || `${clientOf(t)?.name ?? "The client"}'s delivery email${clientOf(t)?.email ? ` (${clientOf(t).email})` : ""}`
  if (d.via === "webhook") { try { return new URL(d.to).host } catch { return d.to } }
  return d.to
}
/* ---------- what it subscribes to (11-23, Shane: "what libraries it uses and what fingerprints it uses part of the
   workflow ... the agent just has rules applied generally to what workflow it gets put in") ---------- */
const img = (src, size) => (src ? `<img src="${esc(src)}" alt="" width="${size}" height="${size}" style="border-radius:4px;object-fit:cover">` : "")
const libIcon = (l, size = 16) => img(S.clients.find((c) => c.id === l.client)?.logo, size) || icon("folder", size)
const printIcon = (b, size = 16) => img(b.brand?.icon || b.brand?.logo, size) || icon(b.kind === "brand" ? "briefcase" : "fingerprint", size)
function usesDd(ids, all, ic, none) {
  const got = (ids ?? []).map((id) => all.find((x) => x.id === id)).filter(Boolean)
  return got.length ? `<span class="wfp-uses">${got.map((x) => `<span>${ic(x, 14)}${esc(x.name)}</span>`).join("")}</span>` : `<span class="wfp-quiet">${none}</span>`
}
function mountUses() {
  // each list also makes what it lists (12-01, feedback: "Nothing here yet" with no way on). A new one is ticked.
  const made = (key, list, opt, sel) => (x) => { list.push(x); S.uses[key] = [...(S.uses[key] ?? []), x.id]; sel().setOptions(list.map(opt)); sel().value = S.uses[key]; S.changed?.(); return null }
  const libOpt = (l) => ({ value: l.id, label: l.name, icon: libIcon(l) })
  const printOpt = (b) => ({ value: b.id, label: b.name, icon: printIcon(b), hint: b.kind === "brand" ? "Brand" : "Concept" })
  let libs, prints
  // who signs its projects off (none: whoever starts each one) and who they keep in the loop
  const whoAt = S.el.querySelector("#wfs-who")
  if (whoAt) {
    S.who = { assignee: lineOf(S.t.assignee), loop: (S.t.loop ?? []).map(lineOf) }
    whoAt.replaceWith(partyRow({ assignee: S.t.assignee, loop: S.t.loop ?? [], empty: "Whoever starts it", onChange: (v) => { S.who = v; S.changed?.() } }).el)
  }
  const put = (at, o) => { const host = S.el.querySelector(at); if (!host) return null; const x = select(o); host.replaceWith(x.el ?? x); return x }
  libs = put("#wfs-libs", { multi: true, placeholder: S.libraries.length ? "Client's and shared" : "No libraries yet", empty: "No libraries yet", emptyHint: "Make one below.", options: S.libraries.map(libOpt), value: S.uses.libraries, onChange: (v) => { S.uses.libraries = v; S.changed?.() },
    create: () => [{ key: "library", label: "New library", placeholder: "Spring campaign", make: (name) => api("/v1/libraries", { method: "POST", body: JSON.stringify({ name, about: "" }) }).then(made("libraries", S.libraries, libOpt, () => libs)) }] })
  prints = put("#wfs-prints", { multi: true, placeholder: S.prints.length ? "None" : "No fingerprints yet", empty: "No fingerprints yet", emptyHint: "Make one below, or look a brand up on Fingerprints.", options: S.prints.map(printOpt), value: S.uses.fingerprints, onChange: (v) => { S.uses.fingerprints = v; S.changed?.() },
    create: () => [{ key: "print", label: "New fingerprint", hint: "A content type, by name", placeholder: "UGC testimonials", make: (name) => api("/v1/references/boards", { method: "POST", body: JSON.stringify({ name, kind: "concept" }) }).then(made("fingerprints", S.prints, printOpt, () => prints)) }] })
}

/** the Publish delivery's row: the accounts it posts to, picked from the ones connected, and whether a person presses */
function publishRowHtml(d, i) {
  const s = pubAccounts
  const picked = new Set(d.accounts ?? [])
  const list = s?.accounts ?? []
  const accts = !s ? `<span class="wfd-quiet">Reading your accounts…</span>`
    : !s.available || !list.length ? `<span class="wfd-quiet">${esc(s.upgrade ? "Publishing is part of raea Pro." : s.available ? "No account is connected yet." : s.why || "Publishing isn't set up here.")}</span><button type="button" class="wfd-fix" data-fix="${s.upgrade ? "plan" : "connect"}">${s.upgrade ? "See plans" : "Connect an account"}</button>`
    : list.map((a) => `<button type="button" class="wfd-acct" data-i="${i}" data-a="${esc(a.id)}" aria-pressed="${picked.has(a.id)}">${logo(a.provider, 14) || ""}<span>${esc(a.title)}</span><small>${esc(a.name ?? "")}</small></button>`).join("")
  return `<div class="wfd-row wfd-pub" data-i="${i}"><span class="wfd-ic">${DELIVER.publish.icon}</span><span class="wfd-name">Publish</span>
    <div class="wfd-pubbody"><div class="wfd-accts">${accts}</div>
      <label class="wfd-auto" title="Off: the project stops at Publish in Needs you, and a person sets the caption and presses Publish. On: it's posted as soon as it's delivered, with the caption the agent wrote."><input type="checkbox" data-auto="${i}" ${d.auto ? "checked" : ""}> Publish without asking</label></div>
    <button class="wfd-x" data-x="${i}" aria-label="Remove" title="Remove">${icon("close", 13)}</button></div>`
}
function deliverRowsHtml() {
  const c = clientOf(S.t)
  return S.deliver.map((d, i) => d.via === "publish" ? publishRowHtml(d, i) : `<div class="wfd-row" data-i="${i}"><span class="wfd-ic">${DELIVER[d.via].icon}</span><span class="wfd-name">${DELIVER[d.via].name}</span>
    <input class="wfd-to" data-i="${i}" value="${esc(d.to)}" placeholder="${esc(d.via === "email" && c ? `${c.name}'s delivery email${c.email ? ` (${c.email})` : ""}` : DELIVER[d.via].placeholder)}">
    <button class="wfd-x" data-x="${i}" aria-label="Remove" title="Remove">${icon("close", 13)}</button></div>`).join("")
}
function deliverCardHtml() {
  readAccounts()
  return `<div class="wf-card wfp-endcard"><div class="wf-end-t"><b>Delivered</b><small>${esc(S.t.reply?.via === "item" ? `Back on its ${app(S.t.watch?.app)} card, and into the library` : "Into the library, on the project")}. Also send it to:</small></div>
    <div class="wfd" id="wfd"><div id="wfd-rows">${deliverRowsHtml()}</div><button class="wfd-add" id="wfd-add" type="button">${icon("plus", 13)}Add where it goes</button></div></div>`
}
function wireDeliver() {
  const box = S.el.querySelector("#wfd")
  if (!box) return
  const redraw = () => { box.querySelector("#wfd-rows").innerHTML = deliverRowsHtml(); S.changed?.() }
  box.addEventListener("input", (e) => { const x = e.target.closest(".wfd-to"); if (x) { S.deliver[Number(x.dataset.i)].to = x.value.trim(); S.changed?.() } })
  box.addEventListener("click", (e) => { const x = e.target.closest("[data-x]"); if (x) { S.deliver.splice(Number(x.dataset.x), 1); redraw() } })
  // the Publish row: an account picked or dropped, the way to a plan or a connection, and publishing without asking
  box.addEventListener("click", (e) => {
    const a = e.target.closest(".wfd-acct")
    if (a) { const d = S.deliver[Number(a.dataset.i)], had = new Set(d.accounts ?? []); had.has(a.dataset.a) ? had.delete(a.dataset.a) : had.add(a.dataset.a); d.accounts = [...had]; redraw(); return }
    const fix = e.target.closest("[data-fix]")?.dataset.fix
    if (fix === "plan") upgrade("publish")
    else if (fix) location.hash = globalThis.raeaDesktop ? "#/plugins" : "#/settings"
  })
  box.addEventListener("change", async (e) => {
    const i = e.target.dataset?.auto
    if (i === undefined) return
    const d = S.deliver[Number(i)]
    // switching it on is said out loud once: nobody reads the post before it's public
    if (e.target.checked && !(await ask({ title: "Publish without asking?", body: "Every project this workflow delivers is posted straight to these accounts, with the caption its agent wrote. Nobody reads it first. You can switch this off again here.", ok: "Publish without asking" }))) { e.target.checked = false; return }
    if (e.target.checked) d.auto = true; else delete d.auto
    S.changed?.()
  })
  dropdown(box.querySelector("#wfd-add"), () => Object.entries(DELIVER).map(([via, d]) => ({ label: via === "publish" && pubAccounts?.upgrade ? `${d.name} (Pro)` : d.name, icon: d.icon, disabled: S.deliver.length >= 5 || (via === "publish" && S.deliver.some((x) => x.via === "publish")), onSelect: () => {
    // on a plan that doesn't publish, the plan's card instead of a row that could never post
    if (via === "publish" && pubAccounts?.upgrade) return void upgrade("publish")
    S.deliver.push(via === "publish" ? { via, to: "", accounts: [] } : { via, to: "" }); redraw(); requestAnimationFrame(() => box.querySelector(`.wfd-to[data-i="${S.deliver.length - 1}"]`)?.focus()) } })))
}
function deliverProblems() {
  const p = []
  for (const d of S.deliver ?? []) {
    if (d.via === "publish") { if (!(d.accounts ?? []).length) p.push("Delivered: pick at least one account to publish to"); continue }
    if (d.via === "email" && d.to && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.to)) p.push(`Delivered: “${d.to}” isn't an email address`)
    if (d.via === "email" && !d.to && !clientOf(S.t)) p.push("Delivered: give the email an address (it has no client to default to)")
    if (d.via === "slack" && !/^#?[A-Za-z0-9._-]{1,80}$/.test(d.to)) p.push("Delivered: name the Slack channel (#launches)")
    if (d.via === "webhook" && !/^https:\/\/\S+$/.test(d.to)) p.push("Delivered: another app's address starts https://")
  }
  return p
}

/* ---------- the side: projects, details, versions ---------- */

function versionsHtml() {
  const vs = S.versions
  if (!vs.length) return `<p class="wfp-quiet">Each save is kept here as a version you can look at and go back to.</p>`
  const cur = vs[0].n
  return `<ol class="wfp-vers">${vs.map((v) => `<li${S.ver?.n === v.n ? ' aria-current="true"' : ""}><button data-ver="${v.n}"><b>Version ${v.n}</b>${v.n === cur ? `<span class="wfp-now">Current</span>` : ""}<small>${esc(ago(v.at))} · ${esc(v.by)}</small>${v.note ? `<span class="wfp-vnote">${esc(v.note)}</span>` : ""}</button></li>`).join("")}</ol>`
}
function sideHtml() {
  const { t, a, projects } = S
  const waiting = projects.filter((p) => ["needs_you", "needs_info", "failed"].includes(p.status)).length
  const client = S.clients.find((c) => c.id === t.client)
  return `
    <section class="wfp-box"><h3>Projects <small>${projects.length}${waiting ? ` · <b class="wait">${waiting} need${waiting === 1 ? "s" : ""} you</b>` : ""}</small></h3>
      ${projects.length ? `<div class="wfp-plist">${projects.slice(0, 6).map((p) => `<a href="#/projects/${esc(p.id)}"><span>${esc(String(p.title).replace(/^Game:\s*/i, ""))}</span><small>${esc(STATUS[p.status] ?? p.status)}</small></a>`).join("")}</div>` : `<p class="wfp-quiet">None yet.</p>`}
      <button class="wfp-ghost" id="wfp-start">${icon("plus", 14)}New project on it</button></section>
    <section class="wfp-box"><h3>Details</h3><dl class="wfp-dl">
      <dt>Who works it</dt><dd>${a ? `${B.headIcon(a.look, 14)} ${esc(a.name)}` : "No agent"}</dd>
      <dt>Signs off</dt><dd>${esc(who(t))}</dd>
      <dt>At once</dt><dd>${t.at_once ? `Up to ${plural(t.at_once, "project")}` : "No limit"}</dd>
      ${t.voice ? `<dt>Ideate</dt><dd>New project starts as an ideation session</dd>` : ""}
      ${client ? `<dt>Client</dt><dd>${esc(client.name)}</dd>` : ""}
      <dt>Libraries</dt><dd>${usesDd(t.libraries, S.libraries, libIcon, "The client's and the shared ones")}</dd>
      <dt>Fingerprints</dt><dd>${usesDd(t.fingerprints, S.prints, printIcon, "None")}</dd>
      <dt>Started</dt><dd>${t.fired ? `${plural(t.fired, "project")}${t.last_fired_at ? `, last ${esc(ago(t.last_fired_at))}` : ""}` : "Not used yet"}</dd>
      ${t.kind === "form" && t.url ? `<dt>Its link</dt><dd><button class="wfp-copy" data-copy="${esc(t.url)}">${icon("link", 13)}<span>${esc(t.url.replace(/^https:\/\//, ""))}</span></button></dd>` : ""}
      ${t.kind === "webhook" && t.url ? `<dt>Its address</dt><dd><button class="wfp-copy" data-copy="${esc(t.url)}">${icon("webhook", 13)}<span>${esc(t.url.replace(/^https:\/\//, ""))}</span></button></dd>` : ""}
    </dl></section>
    <section class="wfp-box"><h3>Versions <small>${S.versions.length || ""}</small></h3>${versionsHtml()}</section>`
}

/* ---------- the page ---------- */

function headHtml() {
  const { t, b } = S
  const cur = S.versions[0]
  const verBtn = `<button class="wfp-ver" id="wfp-ver" title="Its versions">${cur ? `Version ${cur.n} · ${esc(ago(cur.at))}` : "No versions yet"}<svg width="10" height="6" aria-hidden="true"><path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.5"/></svg></button>`
  const right = S.mode === "edit"
    ? `<span class="wfp-acts"><input class="wfp-note" id="wfp-note" maxlength="280" placeholder="What changed? (optional)"><button class="ghost" id="wfp-cancel">Discard</button><span id="wfp-act"></span></span>`
    : S.mode === "version"
      ? `<button class="ghost" id="wfp-current">Back to current</button><button class="primary" id="wfp-restore">Restore version ${S.ver.n}</button>`
      : `<button class="wfp-icon" id="wfp-more" aria-label="More" title="More">${icon("more", 17)}</button><button class="primary" id="wfp-edit">${icon("edit", 14)}Edit</button>`
  return `<header class="wfp-top">
    <a class="wfp-back" href="#/workflows" title="All workflows">${icon("back", 15)}<span>Workflows</span></a>
    <span class="wfp-ic">${b.kind === "form" ? icon("workflow", 18) : B.boardIcon(b, 18)}</span>
    <h1>${esc(S.mode === "version" ? S.ver.content?.name ?? t.name : t.name)}</h1>
    <span class="wfp-pill${t.paused ? "" : " live"}">${S.mode === "edit" ? "Editing" : t.paused ? "Paused" : "Live"}</span>
    ${S.mode === "edit" ? `<span class="wfp-verlbl">Saving makes version ${(cur?.n ?? 0) + 1}</span>` : verBtn}
    <span class="wfp-grow"></span>${right}</header>`
}

function draw() {
  if (!S) return
  S.close?.()
  S.close = null
  const viewing = S.mode === "version" ? S.ver.content : null
  const t = viewing ? { ...S.t, ...viewing, schedule: viewing.kind === "schedule" ? { ...S.t.schedule, repeat: viewing.repeat } : S.t.schedule } : S.t
  const questions = viewing ? viewing.input ?? S.flow.questions : S.flow.questions
  const steps = viewing ? viewing.steps ?? S.flow.steps : S.flow.steps
  S.el.innerHTML = `<div class="wfp${S.mode === "edit" ? " editing" : ""}">${headHtml()}
    ${S.mode === "version" ? `<div class="wfp-banner">${icon("clock", 15)}<span>Version ${S.ver.n}, saved ${esc(ago(S.ver.at))} by ${esc(S.ver.by)}${S.ver.note ? `: “${esc(S.ver.note)}”` : ""}. Restoring saves it as version ${S.versions[0].n + 1}; nothing is lost.</span></div>` : ""}
    <div class="wfp-grid"><div class="wfp-main" id="wfp-main">${S.mode === "edit" ? `<div class="wfp-loading">Opening the editor…</div>` : lineHtml({ t, questions, steps, agents: S.agents, a: S.a })}</div>
    ${S.mode === "edit" ? "" : `<div class="wfp-side">${sideHtml()}</div>`}</div></div>`
  wire()
  if (S.mode === "edit") openEditor()
  // the bar to ask the agent for a change (wfask.js): looking at it or editing it, never on an old version
  if (S.mode === "version") ASK.hide()
  else ASK.show({ el: S.el, id: S.id, name: S.t.name, empty: !(S.flow.steps ?? []).length, dirty: () => !!S?.dirty?.(), reload: () => (S ? reload(S.mode === "version" ? "view" : S.mode) : null) })
}

function wire() {
  const q = (s) => S.el.querySelector(s)
  q("#wfp-edit")?.addEventListener("click", () => setMode("edit"))
  q("#wfp-cancel")?.addEventListener("click", async () => {
    if (S.dirty?.() && !(await ask({ title: "Discard your changes?", body: "What you changed since the last save goes.", ok: "Discard", danger: true }))) return
    setMode("view")
  })
  q("#wfp-current")?.addEventListener("click", () => { S.ver = null; setMode("view") })
  q("#wfp-restore")?.addEventListener("click", restore)
  q("#wfp-start")?.addEventListener("click", async () => { const p = await B.fillIn(S.b); if (p) location.hash = `#/projects/${p.id}` })
  S.el.querySelectorAll("[data-copy]").forEach((x) => x.addEventListener("click", () => copy(x.dataset.copy, "Copied")))
  S.el.querySelectorAll("[data-ver]").forEach((x) => x.addEventListener("click", () => showVersion(Number(x.dataset.ver))))
  if (q("#wfp-ver")) dropdown(q("#wfp-ver"), () => S.versions.length
    ? S.versions.slice(0, 12).map((v, i) => ({ label: `Version ${v.n}${i === 0 ? " (current)" : ""}`, hint: `${ago(v.at)} · ${v.by}${v.note ? ` · ${v.note}` : ""}`, checked: S.ver ? S.ver.n === v.n : i === 0, onSelect: () => (i === 0 ? (S.ver = null, setMode("view")) : showVersion(v.n)) }))
    : [{ label: "Each save is kept as a version", disabled: true }])
  if (q("#wfp-more")) dropdown(q("#wfp-more"), () => [
    { label: "New project on it…", icon: "plus", onSelect: () => q("#wfp-start")?.click() },
    { label: "Open its form", hidden: S.t.kind !== "form" || !S.t.url, onSelect: () => window.open(S.t.url, "_blank", "noopener") },
    { label: "Copy its form link", icon: "link", hidden: S.t.kind !== "form" || !S.t.url, onSelect: () => copy(S.t.url, "Form link copied") },
    { label: "Copy its webhook address", icon: "webhook", hidden: S.t.kind !== "webhook", onSelect: () => copy(S.t.url, "Address copied") },
    { label: "Run it now", icon: "play", hidden: S.t.kind !== "schedule", onSelect: runNow },
    "-",
    { label: S.t.paused ? "Turn it on" : "Pause it", icon: S.t.paused ? "play" : "pause", onSelect: () => setPaused(!S.t.paused) },
    "-",
    { label: "Delete workflow…", danger: true, onSelect: async () => { if (await B.deleteBoard(S.b)) location.hash = "#/workflows" } },
  ], { align: "end" })
}

function setMode(mode) {
  S.mode = mode
  if (mode !== "version") S.ver = null
  const want = `#/workflows/${encodeURIComponent(S.id)}${mode === "edit" ? "?edit" : ""}`
  if (location.hash !== want) history.replaceState(null, "", want)
  draw()
}

async function showVersion(n) {
  if (S.versions[0]?.n === n) { S.ver = null; return setMode("view") }
  try { S.ver = await api(`/v1/triggers/${encodeURIComponent(S.id)}/versions/${n}`); setMode("version") } catch (e) { toast(`Couldn't open version ${n}: ${e.message}`) }
}
async function restore() {
  const n = S.ver.n
  if (!(await ask({ title: `Restore version ${n}?`, body: `Its questions, steps and settings become the workflow again, saved as version ${S.versions[0].n + 1}. The versions in between stay.`, ok: "Restore" }))) return
  try {
    await api(`/v1/triggers/${encodeURIComponent(S.id)}/versions/${n}/restore`, { method: "POST", body: "{}" })
    B.forget()
    toast(`Restored version ${n}`)
    await reload("view")
  } catch (e) { toast(`Couldn't restore: ${e.message}`) }
}
async function setPaused(paused) {
  try { await api(`/v1/triggers/${encodeURIComponent(S.id)}`, { method: "PATCH", body: JSON.stringify({ paused }) }); B.forget(); toast(paused ? "Paused" : "It's on"); await reload(S.mode) } catch (e) { toast(`Couldn't: ${e.message}`) }
}
async function runNow() {
  try { await api(`/v1/triggers/${encodeURIComponent(S.id)}/fire`, { method: "POST", body: "{}" }); toast("Started a project"); await reload(S.mode) } catch (e) { toast(`Couldn't: ${e.message}`) }
}

/* ---------- edit mode: the builder, drawn here, with How it starts as its first card ---------- */

/** a dropdown on the start card: the app's own (select.js), mounted where its placeholder is drawn (mountSels), with
 *  the id startExtra reads its value by */
let SELS = []
const sel = (id, options, value) => { SELS.push({ id, options, value }); return `<span data-sel="${id}"></span>` }
function mountSels() {
  for (const o of SELS.splice(0)) {
    const at = S.el.querySelector(`[data-sel="${o.id}"]`)
    if (at) at.replaceWith(select({ id: o.id, options: o.options, value: o.value, onChange: () => S.changed?.() }))
  }
}
function startCardHtml() {
  SELS = []
  const t = S.t
  const T = APPS[t.watch?.app]
  const field = (label, html, hint = "") => `<label class="wfp-f"><span>${label}</span>${html}${hint ? `<small>${hint}</small>` : ""}</label>`
  return `<div class="wf-card wfp-startcard"><div class="wf-head"><span class="wf-t"><b>How it starts</b><small>${esc(KIND[t.kind] ?? t.kind)}</small></span></div>
    <div class="wfp-fields">
      ${field("Name", `<input id="wfs-name" value="${esc(t.name)}" maxlength="80">`)}
      ${t.kind === "schedule" ? field("How often", sel("wfs-repeat", REPEAT.map(([v, l]) => ({ value: v, label: l })), t.schedule?.repeat ?? "")) : ""}
      ${t.kind === "schedule" ? field("What each project is given", `<textarea id="wfs-note" rows="3">${esc(t.note || "")}</textarea>`) : ""}
      ${t.kind === "board" && T ? field(`${esc(T.name)} ${esc(T.levels?.[0]?.toLowerCase() ?? "list")}`, `<input id="wfs-where" value="${esc(t.watch?.where ?? "")}">`) : ""}
      ${t.kind === "board" && T ? field(`Start when a ${esc(T.item)}`, sel("wfs-signal", T.signals.map(([id, label]) => ({ value: id, label })), (T.signals.find(([, , sig, fld]) => t.watch?.signal === sig && (t.watch?.field || "") === (fld || "")) ?? T.signals[0])[0])) : ""}
      ${t.kind === "board" && T ? field("Is", `<input id="wfs-value" value="${esc(t.watch?.value ?? "")}">`) : ""}
      ${(S.agents?.length ?? 0) > 1 ? field("Who works it", sel("wfs-agent", S.agents.map((x) => ({ value: x.id, label: x.name, icon: B.headIcon(x.look, 14) })), t.agent)) : ""}
      ${field("Who", `<span id="wfs-who"></span>`)}
      ${field("At once", sel("wfs-atonce", [0, 1, 2, 3, 5, 10, 20].map((n) => ({ value: String(n), label: n ? `Up to ${n} at a time` : "No limit" })), String(t.at_once ?? 0)))}
      ${field("Libraries", `<span id="wfs-libs"></span>`)}
      ${field("Fingerprints", `<span id="wfs-prints"></span>`)}
      ${field("Ideate", sel("wfs-voice", [{ value: "", label: "Off" }, { value: "on", label: "On" }], t.voice ? "on" : ""))}
      ${S.clients.length ? field("Client", sel("wfs-client", [{ value: "", label: "None" }, ...S.clients.map((c) => ({ value: c.id, label: c.name }))], t.client ?? "")) : ""}
    </div>
    <p class="wfp-quiet wfp-kindnote">To start it another way (a form, a tool, a webhook, a schedule), make a new workflow.</p></div>`
}
/** what the start card changed, as the PATCH it adds (only what changed, so a save never moves a schedule's time) */
function startExtra() {
  const t = S.t, v = (id) => S.el.querySelector(id)?.value
  const out = {}
  const name = v("#wfs-name")?.trim()
  if (name && name !== t.name) out.name = name
  // who signs off and who is in the loop (whopick.js partyRow, mounted in mountUses)
  if (S.who) {
    const was = { assignee: lineOf(t.assignee), loop: (t.loop ?? []).map(lineOf) }
    if (S.who.assignee !== was.assignee) out.assignee = S.who.assignee
    if (JSON.stringify(S.who.loop) !== JSON.stringify(was.loop)) out.loop = S.who.loop
  }
  const ag = v("#wfs-agent")
  if (ag && ag !== t.agent) out.agent = ag
  const n = Number(v("#wfs-atonce") ?? t.at_once ?? 0) || null
  if (n !== (t.at_once ?? null)) out.at_once = n
  const cl = v("#wfs-client")
  if (cl !== undefined && (cl || null) !== (t.client ?? null)) out.client = cl || null
  const vo = v("#wfs-voice")
  if (vo !== undefined && (vo === "on") !== !!t.voice) out.voice = vo === "on"
  if (t.kind === "schedule") {
    const rep = v("#wfs-repeat") ?? ""
    if (rep !== (t.schedule?.repeat ?? "")) out.schedule = { ...t.schedule, repeat: rep || null }
    const note = v("#wfs-note") ?? ""
    if (note !== (t.note || "")) out.note = note
  }
  const T = APPS[t.watch?.app]
  if (t.kind === "board" && T) {
    const sg = T.signals.find((x) => x[0] === v("#wfs-signal")) ?? T.signals[0]
    const w = { ...t.watch, where: v("#wfs-where")?.trim() ?? t.watch?.where, signal: sg[2], field: sg[3] || "", value: sg[2] === "new" ? "" : (v("#wfs-value")?.trim() ?? "") }
    if (JSON.stringify(w) !== JSON.stringify(t.watch)) out.watch = w
  }
  if (S.deliver && JSON.stringify(S.deliver) !== JSON.stringify(t.deliver ?? [])) out.deliver = S.deliver
  if (S.uses && JSON.stringify(S.uses.libraries) !== JSON.stringify(t.libraries ?? [])) out.libraries = S.uses.libraries
  if (S.uses && JSON.stringify(S.uses.fingerprints) !== JSON.stringify(t.fingerprints ?? [])) out.fingerprints = S.uses.fingerprints
  const note = v("#wfp-note")?.trim()
  if (note) out.version_note = note
  return out
}
function startProblems() {
  const v = (id) => S.el.querySelector(id)?.value?.trim()
  const p = []
  if (S.el.querySelector("#wfs-name") && !v("#wfs-name")) p.push("Give it a name")
  if (S.t.kind === "schedule" && S.el.querySelector("#wfs-note") && !v("#wfs-note")) p.push("Say what each scheduled project is given")
  return [...p, ...deliverProblems()]
}

async function openEditor() {
  const main = S.el.querySelector("#wfp-main")
  S.deliver = structuredClone(S.t.deliver ?? [])
  S.uses = { libraries: [...(S.t.libraries ?? [])], fingerprints: [...(S.t.fingerprints ?? [])] }
  const host = {
    show(o) {
      if (!S || S.mode !== "edit") return
      main.innerHTML = o.body
      const act = S.el.querySelector("#wfp-act")
      act.innerHTML = o.act ?? ""
      S.close = () => { o.onClose?.(); S.dirty = null }
      o.wire?.(S.el)
      const save = act.querySelector("#fe-save")
      if (save) save.textContent = `Save as version ${(S.versions[0]?.n ?? 0) + 1}`
      // the start card and the note change it too
      S.el.querySelectorAll(".wfp-startcard input, .wfp-startcard textarea").forEach((x) => x.addEventListener("input", () => S.changed?.()))
      wireDeliver()
      mountSels()
      mountUses()
    },
  }
  try {
    await editWorkflow(S.b, {
      host,
      startHtml: startCardHtml(),
      endHtml: deliverCardHtml(),
      extra: startExtra,
      problems: startProblems,
      ready: ({ changed, dirty }) => { S.changed = changed; S.dirty = dirty },
      saved: () => reload("view"),
    })
  } catch (e) { main.innerHTML = `<p class="wfp-quiet">Couldn't open the editor: ${esc(e.message)}</p>` }
}

async function reload(mode) {
  if (!S) return
  const id = S.id
  const d = await load(id).catch((e) => (toast(`Couldn't load it: ${e.message}`), null))
  if (!S || S.id !== id || !d) return
  Object.assign(S, d)
  setMode(mode)
}

/* ---------- mount ---------- */

export async function mountPage(el, id, { edit = false } = {}) {
  style()
  unmountPage()
  S = { el, id, mode: edit ? "edit" : "view", ver: null, close: null }
  el.innerHTML = `<div class="wfp"><div class="wfp-loading">Opening the workflow…</div></div>`
  // (the accounts a Publish delivery names, read beside the workflow so its line can say them)
  const accts = readAccounts().catch(() => {})
  let d
  try { d = await load(id); await Promise.race([accts, new Promise((r) => setTimeout(r, 1500))]) } catch (e) {
    if (S?.id === id) el.innerHTML = `<div class="wfp"><div class="wfp-loading">${e.status === 404 || /no trigger|not found/i.test(e.message) ? "That workflow is gone." : `Couldn't open it: ${esc(e.message)}`} <a href="#/workflows">All workflows</a></div></div>`
    return
  }
  if (S?.id !== id) return
  Object.assign(S, d)
  draw()
}
export function unmountPage() { S?.close?.(); S = null; ASK.hide() }
export const pageOpen = () => !!S
export const pageDirty = () => !!S?.dirty?.()

let styled = false
function style() {
  if (styled) return
  styled = true
  const s = document.createElement("style")
  s.id = "wfp-css"
  s.textContent = `
.wfp { max-width: 1240px; margin: 0 auto; padding: 4px clamp(16px, 3vw, 40px) 64px; }
.wfp-loading { padding: 64px 0; text-align: center; color: var(--ink-3); }
.wfp-top { position: sticky; top: 0; z-index: 5; display: flex; align-items: center; gap: 10px; padding: 10px 0 14px; background: var(--page); flex-wrap: wrap; }
.wfp-back { display: inline-flex; align-items: center; gap: 6px; color: var(--ink-3); font-size: 13.5px; text-decoration: none; padding: 6px 8px 6px 4px; border-radius: 8px; }
.wfp-back:hover { color: var(--ink); background: rgba(20,20,22,.05); }
.wfp-ic { display: grid; place-items: center; color: var(--ink-2); }
.wfp-top h1 { margin: 0; font-size: 20px; font-weight: 600; letter-spacing: -.01em; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 42vw; }
.wfp-pill { font-size: 12px; font-weight: 500; padding: 3px 9px; border-radius: 999px; background: rgba(20,20,22,.07); color: var(--ink-2); }
.wfp-pill.live { background: var(--ok-soft); color: var(--ok); }
.wfp.editing .wfp-pill { background: var(--accent-soft); color: var(--accent-ink); }
.wfp-ver { display: inline-flex; align-items: center; gap: 7px; height: 30px; padding: 0 10px; border: 1px solid var(--line); border-radius: 8px; background: var(--card); color: var(--ink-2); font: inherit; font-size: 12.5px; }
.wfp-ver:hover { border-color: var(--ink-4, #b9b8bd); color: var(--ink); }
.wfp-verlbl { font-size: 12.5px; color: var(--ink-3); }
.wfp-grow { flex: 1; }
.wfp-top .primary, .wfp-top .ghost { display: inline-flex; align-items: center; gap: 6px; }
.wfp-icon { width: 34px; height: 34px; border: 0; border-radius: 9px; background: none; color: var(--ink-3); display: grid; place-items: center; }
.wfp-icon:hover { background: rgba(20,20,22,.06); color: var(--ink); }
.wfp-note { flex: none; height: 34px; width: min(260px, 24vw); padding: 0 11px; border: 1px solid var(--line); border-radius: 9px; background: var(--card); font: inherit; font-size: 13px; }
.wfp-acts { display: inline-flex; align-items: center; gap: 10px; flex-wrap: nowrap; }
#wfp-act { display: inline-flex; }
#wfp-act .row2 { display: flex; align-items: center; gap: 10px; white-space: nowrap; }
#wfp-act .fe-state { font-size: 12.5px; color: var(--ink-3); }
.wfp-banner { display: flex; align-items: center; gap: 10px; padding: 11px 14px; margin: 0 0 16px; border-radius: 12px; background: var(--col); color: var(--ink-2); font-size: 13.5px; }
.wfp-grid { display: grid; grid-template-columns: minmax(0, 1fr) 320px; gap: 28px; align-items: start; }
.wfp.editing .wfp-grid { grid-template-columns: minmax(0, 860px); justify-content: center; }
.wfp-line { list-style: none; margin: 0; padding: 0; position: relative; }
.wfp-line::before { content: ""; position: absolute; left: 17px; top: 18px; bottom: 18px; width: 2px; background: var(--line); border-radius: 2px; }
.wfp-node { position: relative; display: grid; grid-template-columns: 36px minmax(0, 1fr); gap: 14px; margin-bottom: 14px; }
.wfp-dot { position: relative; z-index: 1; width: 36px; height: 36px; border-radius: 50%; display: grid; place-items: center; background: var(--card); border: 1px solid var(--line); color: var(--ink-2); }
.wfp-node.wfp-person .wfp-dot { background: var(--accent-soft); border-color: transparent; color: var(--accent-ink); }
.wfp-node.wfp-end .wfp-dot { background: var(--ok-soft); border-color: transparent; color: var(--ok); }
.wfp-card { border: 1px solid var(--line); border-radius: 14px; background: var(--card); padding: 13px 16px; min-width: 0; }
.wfp-ch { display: flex; align-items: center; gap: 10px; }
.wfp-ch b { font-size: 14.5px; font-weight: 600; }
.wfp-tag { margin-left: auto; font-size: 12px; color: var(--ink-3); white-space: nowrap; }
.wfp-card p { margin: 6px 0 0; font-size: 13.5px; line-height: 1.5; color: var(--ink-2); }
.wfp-quiet { color: var(--ink-3) !important; font-size: 12.5px; }
.wfp-qs { list-style: none; margin: 10px 0 0; padding: 0; display: flex; flex-direction: column; gap: 2px; }
.wfp-qs li { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; padding: 7px 10px; border-radius: 8px; background: var(--col); font-size: 13px; }
.wfp-qs small { color: var(--ink-3); font-size: 12px; text-align: right; }
.wfp-checks { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
.wfp-checks span { display: inline-flex; align-items: center; gap: 5px; font-size: 12px; padding: 4px 9px; border-radius: 999px; background: var(--ok-soft); color: var(--ok); }
.wfp-side { display: flex; flex-direction: column; gap: 14px; position: sticky; top: 64px; }
.wfp-box { border: 1px solid var(--line); border-radius: 14px; background: var(--card); padding: 14px 16px; }
.wfp-box h3 { margin: 0 0 10px; font-size: 13.5px; font-weight: 600; display: flex; align-items: baseline; gap: 8px; }
.wfp-box h3 small { font-weight: 400; color: var(--ink-3); font-size: 12.5px; }
.wfp-box h3 .wait { color: var(--accent-ink); font-weight: 600; }
.wfp-plist { display: flex; flex-direction: column; margin: 0 -8px 8px; }
.wfp-plist a { display: flex; justify-content: space-between; gap: 10px; padding: 7px 8px; border-radius: 8px; color: var(--ink); text-decoration: none; font-size: 13px; }
.wfp-plist a:hover { background: rgba(20,20,22,.05); }
.wfp-plist a span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wfp-plist small { flex: none; color: var(--ink-3); font-size: 12px; }
.wfp-ghost { display: inline-flex; align-items: center; gap: 6px; border: 0; background: none; color: var(--ink-2); font: inherit; font-size: 13px; padding: 6px 2px; }
.wfp-ghost:hover { color: var(--ink); }
.wfp-dl { margin: 0; display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 8px 14px; font-size: 13px; }
.wfp-dl dt { color: var(--ink-3); }
.wfp-dl dd { margin: 0; min-width: 0; display: flex; align-items: center; gap: 6px; }
.wfp-uses { display: flex; flex-wrap: wrap; gap: 4px 10px; }
.wfp-uses span { display: inline-flex; align-items: center; gap: 5px; }
.wfp-copy { display: inline-flex; align-items: center; gap: 6px; min-width: 0; max-width: 100%; border: 0; background: var(--col); border-radius: 7px; padding: 4px 8px; font: inherit; font-size: 12px; color: var(--ink-2); }
.wfp-copy span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wfp-vers { list-style: none; margin: 0 -8px; padding: 0; display: flex; flex-direction: column; max-height: 320px; overflow-y: auto; }
.wfp-vers button { width: 100%; display: grid; grid-template-columns: 1fr auto; gap: 2px 8px; text-align: left; border: 0; background: none; padding: 8px; border-radius: 8px; font: inherit; color: var(--ink); }
.wfp-vers button:hover, .wfp-vers li[aria-current] button { background: rgba(20,20,22,.05); }
.wfp-vers b { font-size: 13px; font-weight: 600; }
.wfp-vers small { grid-column: 1 / -1; color: var(--ink-3); font-size: 12px; }
.wfp-now { font-size: 11px; font-weight: 600; color: var(--ok); background: var(--ok-soft); padding: 1px 7px; border-radius: 999px; align-self: center; }
.wfp-vnote { grid-column: 1 / -1; font-size: 12.5px; color: var(--ink-2); }
.wfp-startcard { padding-bottom: 12px; }
.wfp-fields { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 12px 14px; padding: 6px 2px 2px; }
.wfp-f { display: flex; flex-direction: column; gap: 5px; font-size: 12.5px; color: var(--ink-3); }
.wfp-f input, .wfp-f select, .wfp-f textarea { font: inherit; font-size: 13.5px; color: var(--ink); padding: 8px 10px; border: 1px solid var(--line); border-radius: 9px; background: var(--card); }
.wfp-f textarea { resize: vertical; }
.wfp-f input, .wfp-f select { height: 40px; box-sizing: border-box; }
.wfp-f select { -webkit-appearance: none; appearance: none; padding-right: 32px; background: var(--card) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6'%3E%3Cpath d='M1 1l4 4 4-4' fill='none' stroke='%238a877f' stroke-width='1.5'/%3E%3C/svg%3E") no-repeat right 12px center; cursor: pointer; }
.wfp-f small { font-size: 11.5px; }
.wfp-kindnote { margin: 10px 2px 0 !important; }
.wfp-startcard .wfp-fields { padding: 8px 18px 4px; }
.wfp-startcard .wfp-kindnote { margin: 12px 18px 2px !important; }
.wfd { padding: 0 18px 16px; display: flex; flex-direction: column; gap: 8px; }
.wfd-row { display: grid; grid-template-columns: 22px 150px minmax(0, 1fr) 30px; align-items: center; gap: 10px; padding: 8px 8px 8px 12px; border: 1px solid transparent; border-radius: 10px; background: var(--page); }
.wfd-ic { display: grid; place-items: center; color: var(--ink-2); }
.wfd-name { font-size: 13px; font-weight: 500; }
.wfd-pub { align-items: start; }
.wfd-pub .wfd-ic, .wfd-pub .wfd-name { padding-top: 7px; }
.wfd-pubbody { display: grid; gap: 8px; }
.wfd-accts { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; min-height: 32px; }
.wfd-acct { display: inline-flex; align-items: center; gap: 6px; height: 30px; padding: 0 10px; border: 1px solid var(--line); border-radius: 999px; background: var(--bg); color: var(--ink); font: inherit; font-size: 13px; cursor: pointer; }
.wfd-acct small { color: var(--ink-2); font-size: 12px; }
.wfd-acct[aria-pressed="true"] { border-color: var(--ink); box-shadow: inset 0 0 0 1px var(--ink); }
.wfd-auto { display: inline-flex; align-items: center; gap: 7px; font-size: 13px; color: var(--ink-2); cursor: pointer; }
.wfd-quiet { font-size: 13px; color: var(--ink-2); }
.wfd-fix { border: 0; background: none; padding: 0; font: inherit; font-size: 13px; font-weight: 600; text-decoration: underline; text-underline-offset: 3px; color: var(--ink); cursor: pointer; }
.wfd-to { font: inherit; font-size: 13.5px; padding: 7px 10px; border: 1px solid var(--line); border-radius: 8px; background: var(--card); min-width: 0; }
.wfd-x { width: 28px; height: 28px; border: 0; border-radius: 7px; background: none; color: var(--ink-3); display: grid; place-items: center; }
.wfd-x:hover { background: rgba(20,20,22,.06); color: var(--ink); }
.wfd-add { align-self: flex-start; display: inline-flex; align-items: center; gap: 6px; border: 0; background: none; padding: 6px 4px; font: inherit; font-size: 13px; font-weight: 500; color: var(--ink-2); }
.wfd-add:hover { color: var(--ink); }
@media (max-width: 640px) { .wfd-row { grid-template-columns: 22px minmax(0, 1fr) 30px; } .wfd-name { display: none; } }
@media (max-width: 980px) { .wfp-grid { grid-template-columns: minmax(0, 1fr); } .wfp-side { position: static; } .wfp-acts { flex-wrap: wrap; } .wfp-note { width: 100%; } }
`
  document.head.append(s)
}
