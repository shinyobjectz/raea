// Admin: raea's own staff (CLOUD_STAFF_EMAILS) look after every customer here. A customer is a client
// org: its own workspace and WorkOS organisation. The page is the list of them with this month's numbers and anything
// wrong (failed or stuck projects, a service down); one opens to change its name and plan, see and invite its people,
// open it, or remove it. "New workspace" makes the workspace, its organisation and its first admins in one go ("Add a
// client" is the rail's, for a workspace's own clients).
import { ask, form, flow, toast, contextMenu, icon } from "/ui.js"
import { newCard } from "/empty.js"
import { api, esc, ago, panel, state, switchTo, drawActions, wsLogo, loadWsLogos } from "/app.js"
import { details, pill } from "/details.js"

let root = null, data = null, q = ""
const PLANS = [["free", "Free"], ["pro", "Pro"], ["studio", "Studio"], ["enterprise", "Enterprise"]]
const money = (n) => (n == null ? "–" : n < 10 ? `$${n.toFixed(2)}` : `$${Math.round(n)}`)
const planName = (p) => PLANS.find((x) => x[0] === p)?.[1] ?? "Free"
/** a time the API gives in seconds or milliseconds */
const ms = (t) => (t && t < 1e12 ? t * 1000 : t)
const own = (w) => w.id === "default"
const mark = (w) => (wsLogo(w.id) ? `<img class="ad-mark" src="${wsLogo(w.id)}" alt="">` : `<span class="ad-mark">${esc((w.name || "·")[0].toUpperCase())}</span>`)

async function load() {
  try { data = await api("/v1/admin/overview") } catch (e) { data = { error: e.message } }
  // runs whose eval failed a check (run-eval.ts): what each run left, audited at its end
  if (data && !data.error) data.evals = (await api("/v1/admin/evals?days=14").catch(() => null))?.data ?? null
  render()
  // each client's logo, then drawn again with them
  if (data?.workspaces?.length) loadWsLogos(data.workspaces.map((w) => w.id)).then(() => root && render())
}

function render() {
  if (!root) return
  if (data?.error) return void (root.innerHTML = `<div class="page"><div class="empty">${esc(data.error)}</div></div>`)
  if (!data) return void (root.innerHTML = `<div class="page"><div class="empty">Loading…</div></div>`)
  const t = data.totals, h = data.health
  const down = [...(h.servers ?? []).filter((s) => !s.ok).map((s) => `${s.workspace}'s server: ${s.note}`), ...Object.entries(h.keys ?? {}).filter(([, ok]) => !ok).map(([k]) => `${k} key missing`), ...Object.entries(h.bindings ?? {}).filter(([, ok]) => !ok).map(([k]) => `${k} not bound`), ...(h.errors ?? []).map((e) => `${e.workspace}: ${e.error}`)]
  const rows = (data.workspaces ?? []).filter((w) => !q || `${w.name} ${w.id} ${w.plan ?? ""}`.toLowerCase().includes(q))
  if (root.closest(".sp-work")) {
    root.innerHTML=`<div class="sw-admin">${down.length?`<p>${esc(down.join(" · "))}</p>`:""}
      <details><summary>Usage and service health</summary><p>${t.active_7d} active · ${t.projects_month} projects · ${money(t.charged_usd)} charged · ${t.failed_7d} failed · ${t.stuck} stuck</p>${evalsBlock(rows)}</details>
      ${rows.map(w=>`<button class="sw-row" data-ws="${esc(w.id)}">${mark(w)}<span><strong>${esc(w.name)}</strong><small>${esc(w.id)}</small></span>${w.error?"Unreachable":esc(w.plan)}${icon("chev")}</button>`).join("")}
      ${rows.length?"":"<p>No workspaces match</p>"}<button data-new>New workspace</button></div>`
    return
  }
  root.innerHTML = `<div class="page ad">
    <div class="ad-stats">
      <div><b>${t.workspaces}</b><span>Workspaces</span></div>
      <div><b>${t.active_7d}</b><span>Active this week</span></div>
      <div><b>${t.projects_month}</b><span>Projects this month</span></div>
      <div><b>${money(t.charged_usd)}</b><span>Charged · ${money(t.margin_usd)} margin</span></div>
      <div class="${t.failed_7d || t.stuck ? "warn" : ""}"><b>${t.failed_7d + t.stuck}</b><span>${t.failed_7d} failed · ${t.stuck} stuck</span></div>
    </div>
    ${down.length ? `<div class="ad-down">${icon("power", 15)}<span>${down.map(esc).join(" · ")}</span></div>` : `<div class="ad-ok">${icon("check", 15)}<span>Every service answering: ${(h.servers ?? []).length} server${(h.servers ?? []).length === 1 ? "" : "s"}, ${Object.keys(h.keys ?? {}).join(", ")}</span></div>`}
    ${evalsBlock(rows)}
    <div class="set ad-list">${rows.map((w) => `<button class="ad-row" data-ws="${esc(w.id)}">${mark(w)}
      <span class="ad-n"><b>${esc(w.name)}</b><small>${own(w) ? "raea's own" : esc(w.id)}${w.last_activity ? ` · active ${ago(ms(w.last_activity))}` : " · no activity yet"}</small></span>
      ${w.error ? pill("Unreachable", "bad") : `<span class="ad-c"><b>${w.projects?.this_month ?? 0}</b><small>projects</small></span><span class="ad-c"><b>${money(w.spend?.charged)}</b><small>this month</small></span>${(w.failed_7d?.length || 0) + (w.stuck?.length || 0) ? pill(`${(w.failed_7d?.length || 0) + (w.stuck?.length || 0)} to look at`, "bad") : ""}${pill(planName(w.plan), w.plan === "enterprise" || w.plan === "studio" ? "ok" : "")}`}
      </button>`).join("") || `<div class="empty">No workspaces match</div>`}${q ? "" : newCard("New workspace", "data-new", "A customer's, with its first admins")}</div>
  </div>`
}

/** the runs whose eval failed a check, the last 14 days: each run's project, the checks and why */
function evalsBlock(rows) {
  const ev = (data.evals ?? []).filter((e) => !q || rows.some((w) => w.id === e.workspace))
  if (data.evals == null) return ""
  if (!ev.length) return `<div class="ad-ok">${icon("check", 15)}<span>Every run in the last 14 days passed its checks</span></div>`
  const nameOf = (id) => data.workspaces.find((w) => w.id === id)?.name ?? id
  return `<div class="set ad-evals"><div class="ad-eh"><b>Run checks failed</b><small>${ev.length} run${ev.length === 1 ? "" : "s"}, last 14 days</small></div>${ev.slice(0, 30).map((e) => `<div class="ad-ev">
      <span class="ad-n"><b>${esc(e.title || e.project)}</b><small>${esc(nameOf(e.workspace))} · ${esc(e.project)} · ${esc(e.response)} · ${ago(e.at)}</small></span>
      <ul>${e.checks.filter((c) => c.passed === false).map((c) => `<li>${pill(c.name, c.id === "notes_made" || c.id === "nothing_hidden" ? "bad" : "")} ${esc(c.why)}</li>`).join("")}</ul>
    </div>`).join("")}</div>`
}

/* ---------- one client ---------- */

async function show(id) {
  const w = data.workspaces.find((x) => x.id === id)
  if (!w) return
  const people = await api("/v1/settings/people", { ws: id }).then((j) => j.data ?? []).catch(() => null)
  const d = details({
    kind: own(w) ? "raea's own workspace" : "Workspace", icon: mark(w), name: w.name, edit: true,
    status: `${pill(planName(w.plan))} ${esc(w.id)} · since ${new Date(ms(w.created_at)).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" })}`,
    facts: [
      ["Plan", `<span class="seg ad-plan">${PLANS.map(([v, l]) => `<button data-plan="${v}" aria-pressed="${(w.plan ?? "free") === v}">${l}</button>`).join("")}</span>`],
      ["This month", w.spend ? `${money(w.spend.charged)} charged · ${money(w.spend.cost)} cost · ${money(w.spend.margin)} margin` : "–"],
      ["Projects", w.projects ? `${w.projects.this_month ?? 0} this month · ${w.projects.working ?? 0} working · ${(w.projects.needs_you ?? 0) + (w.projects.needs_info ?? 0)} waiting` : "–"],
      (w.failed_7d?.length || w.stuck?.length) ? ["To look at", esc([...(w.failed_7d ?? []).map((f) => `Failed: ${f.title ?? f.id ?? f}`), ...(w.stuck ?? []).map((f) => `Stuck: ${f.title ?? f.id ?? f}`)].slice(0, 4).join(" · "))] : null,
    ],
    sections: [{ title: "People", count: people?.length || "", action: { label: "Invite", icon: "plus", attr: "data-invite" }, html: people == null ? `<p class="muted">Couldn't read its people.</p>` : people.length ? `<ul class="ad-people">${people.map((p) => `<li><span class="set-av sm">${esc((p.name || p.email)[0].toUpperCase())}</span><span class="grow"><b>${esc(p.name || p.email)}</b><small>${esc(p.email)}${p.status !== "active" ? " · invited" : ""}</small></span>${pill(p.role === "admin" ? "Admin" : "Member", p.role === "admin" ? "ok" : "")}<button class="r-x" data-rm="${esc(p.id)}" title="Remove" aria-label="Remove">${icon("trash", 14)}</button></li>`).join("")}</ul>` : `<p class="muted">Nobody yet. Invite their first admin.</p>` }],
    foot: { danger: own(w) ? null : { label: "Remove workspace", attr: "data-del" }, buttons: [{ label: "New key", icon: "key", attr: "data-key" }, { label: "Open workspace", icon: "arrow", attr: "data-open", primary: true }] },
  })
  panel.show({ id: `client:${id}`, ...d, wire: (el) => {
    const patch = (body, said) => api(`/v1/workspaces/${id}`, { method: "PATCH", body: JSON.stringify(body) }).then(() => { Object.assign(w, body); toast(said); render(); show(id) }).catch((e) => toast(`Couldn't: ${e.message}`))
    const nm = el.querySelector("#dt-name"); nm.onchange = () => nm.value.trim() && patch({ name: nm.value.trim() }, "Renamed")
    el.querySelectorAll("[data-plan]").forEach((b) => (b.onclick = () => patch({ plan: b.dataset.plan }, `${w.name} is on ${planName(b.dataset.plan)}`)))
    el.querySelector("[data-invite]").onclick = () => invite(id)
    el.querySelectorAll("[data-rm]").forEach((b) => (b.onclick = async () => { if (await ask({ title: "Remove them?", body: "They lose access to this workspace.", ok: "Remove", danger: true })) api(`/v1/settings/people/${b.dataset.rm}`, { method: "DELETE", ws: id }).then(() => { toast("Removed"); show(id) }).catch((e) => toast(e.message)) }))
    el.querySelector("[data-open]").onclick = () => { panel.close(); switchTo(id) }
    // the confirm and the key it makes are one sheet: the key is the next step, shown once
    el.querySelector("[data-key]").onclick = () => flow(async () => {
      if (!(await ask({ title: "Make a new key?", body: "The old one stops working.", ok: "Make it" }))) return
      try { const r = await api(`/v1/workspaces/${id}/key`, { method: "POST", body: "{}" }); await ask({ title: "Its new key", body: "Shown once.", reveal: r.key ?? r.secret ?? "", ok: "Done" }) } catch (e) { toast(e.message) }
    })
    if (el.querySelector("[data-del]")) el.querySelector("[data-del]").onclick = async () => {
      // typed to confirm: the red button waits for the exact id
      const typed = await ask({ title: `Remove ${w.name}?`, body: `Everything in it goes, for good. Type its id to confirm.`, input: "line", expect: w.id, ok: "Remove", danger: true })
      if (typed !== w.id) return
      api(`/v1/workspaces/${id}`, { method: "DELETE" }).then(() => { panel.close(); toast(`Removed ${w.name}`); load() }).catch((e) => toast(e.message))
    }
  } })
}

async function invite(ws) {
  const v = await form({ title: "Invite people", fields: [
    { key: "emails", label: "Emails", type: "emails", placeholder: "name@company.com" },
    { key: "role", label: "Role", type: "choice", segmented: true, options: [{ value: "admin", label: "Admin", icon: icon("key", 14) }, { value: "member", label: "Member", icon: icon("user", 14) }], value: "admin" },
  ], ok: "Send invites" })
  if (!v) return
  // one invite each (POST /v1/settings/people takes one address)
  const sent = await Promise.allSettled(v.emails.map((email) => api("/v1/settings/people", { method: "POST", body: JSON.stringify({ email, role: v.role }), ws })))
  const bad = sent.filter((r) => r.status === "rejected")
  toast(bad.length ? `Couldn't invite ${bad.length === sent.length ? "them" : `${bad.length} of them`}: ${bad[0].reason.message}` : `Invite${v.emails.length === 1 ? "" : "s"} sent to ${v.emails.length === 1 ? v.emails[0] : `${v.emails.length} people`}`)
  show(ws)
}

/** a new client org: its workspace, its WorkOS organisation (by its email domain) and its first admins; its key is
 *  shown once on the same sheet */
async function addClient() {
  const w = await flow(async () => {
    const v = await form({ title: "New workspace", fields: [
      { key: "name", label: "Name", type: "line", placeholder: "Inkwhorl", required: true },
      { key: "plan", label: "Plan", type: "choice", options: PLANS.map(([value, label]) => ({ value, label })), value: "studio" },
      { key: "domain", label: "Their email domain", type: "line", placeholder: "inkwhorlgames.com", required: false },
      { key: "admins", label: "Admins", type: "emails", placeholder: "ana@inkwhorlgames.com", required: false },
    ], ok: "Make it" })
    if (!v) return null
    const admins = v.admins
    try {
      let w, key = null
      try { const r = await api("/v1/admin/clients", { method: "POST", body: JSON.stringify({ name: v.name, plan: v.plan, domain: v.domain || undefined, admins }) }); w = r.workspace; key = r.key }
      catch (e) {
        if (!/404|isn't served|not served/i.test(e.message)) throw e
        // an API before admin clients: the workspace, its plan, then its admins one by one
        w = await api("/v1/workspaces", { method: "POST", body: JSON.stringify({ name: v.name }) })
        if (v.plan !== "free") await api(`/v1/workspaces/${w.id}`, { method: "PATCH", body: JSON.stringify({ plan: v.plan }) })
        for (const email of admins) await api("/v1/settings/people", { method: "POST", body: JSON.stringify({ email, role: "admin" }), ws: w.id })
      }
      toast(`Added ${v.name}${admins.length ? `: ${admins.length} invite${admins.length === 1 ? "" : "s"} sent` : ""}`)
      if (key) await ask({ title: `${v.name}'s key`, body: "Shown once.", reveal: key, ok: "Done" })
      return w
    } catch (e) { toast(`Couldn't add it: ${e.message}`); return null }
  })
  if (!w) return
  const all = await api("/v1/workspaces"); state.workspaces = all.data ?? state.workspaces
  await load(); show(w.id)
}

const rowMenu = (id) => {
  const w = data.workspaces.find((x) => x.id === id)
  return [
    { label: "Open", icon: "panel", onSelect: () => show(id) },
    { label: "Open workspace", icon: "arrow", onSelect: () => switchTo(id) },
    { label: "Invite someone…", onSelect: () => invite(id) },
    "-",
    { label: "Plan", icon: "wallet", items: PLANS.map(([v, l]) => ({ label: l, checked: (w.plan ?? "free") === v, onSelect: () => api(`/v1/workspaces/${id}`, { method: "PATCH", body: JSON.stringify({ plan: v }) }).then(() => { w.plan = v; render(); toast(`${w.name} is on ${l}`) }) })) },
    { label: "Copy id", onSelect: () => navigator.clipboard.writeText(id).then(() => toast("Copied")) },
  ]
}

if (!document.getElementById("ad-css")) document.head.insertAdjacentHTML("beforeend", `<style id="ad-css">
.ad { max-width: 980px; margin: 0 auto; display: flex; flex-direction: column; gap: 14px; }
.ad-stats { display: grid; grid-template-columns: repeat(5, 1fr); gap: 10px; }
@media (max-width: 800px) { .ad-stats { grid-template-columns: repeat(2, 1fr); } }
.ad-stats div { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 12px 14px; display: flex; flex-direction: column; gap: 3px; }
.ad-stats b { font: 600 22px/1.1 var(--sans); font-variant-numeric: tabular-nums; } .ad-stats span { font-size: 12px; color: var(--ink-3); }
.ad-stats .warn b { color: var(--bad); }
.ad-ok, .ad-down { display: flex; align-items: center; gap: 8px; font-size: 12.5px; color: var(--ink-3); padding: 0 4px; }
.ad-down { color: var(--bad); } .ad-ok .ui-ico { color: var(--ok); }
.ad-row { display: flex; align-items: center; gap: 14px; width: 100%; padding: 12px 16px; border: 0; background: none; text-align: left; cursor: pointer; color: var(--ink); border-bottom: 1px solid var(--line); }
.ad-row:last-child { border-bottom: 0; } .ad-row:hover { background: var(--col); }
.ad-list .new-card { flex-direction: column; align-items: flex-start; margin: 10px; width: calc(100% - 20px); box-sizing: border-box; }
img.ad-mark { object-fit: cover; background: var(--card); box-shadow: 0 0 0 1px var(--line); }
.ad-mark { flex: none; width: 34px; height: 34px; border-radius: 9px; background: var(--card); color: var(--ink); box-shadow: 0 0 0 1px var(--line); display: grid; place-items: center; font: 600 14px var(--sans); }
.dt-ic .ad-mark { width: 100%; height: 100%; border-radius: inherit; }
.ad-n { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; } .ad-n small, .ad-c small { color: var(--ink-3); font-size: 12px; }
.ad-c { display: flex; flex-direction: column; align-items: flex-end; min-width: 72px; } .ad-c b { font-variant-numeric: tabular-nums; }
.ad-people { list-style: none; margin: 0; padding: 0; } .ad-people li { display: flex; align-items: center; gap: 10px; padding: 8px 0; border-bottom: 1px solid var(--line); }
.ad-people .grow { display: flex; flex-direction: column; } .ad-people small { color: var(--ink-3); font-size: 12px; }
.set-av.sm { width: 28px; height: 28px; border-radius: 50%; background: linear-gradient(135deg, #f0612e, #c2410c); color: #fff; display: grid; place-items: center; font-weight: 600; font-size: 12px; flex: none; }
.ad-plan button { padding: 4px 10px; }
.ad-evals { padding: 4px 0; } .ad-eh { display: flex; align-items: baseline; gap: 10px; padding: 10px 16px 4px; } .ad-eh small { color: var(--ink-3); font-size: 12px; }
.ad-ev { display: flex; flex-direction: column; gap: 6px; padding: 10px 16px; border-bottom: 1px solid var(--line); } .ad-ev:last-child { border-bottom: 0; }
.ad-ev ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; font-size: 12.5px; color: var(--ink-2); }
</style>`)

export default {
  title: "Admin",
  placeholder: "Search workspaces",
  actions: () => [],
  mount(el, arg) {
    root = el; q = ""
    if (!state.staff) return void (el.innerHTML = `<div class="page"><div class="empty">Admin is for raea's staff.</div></div>`)
    el.addEventListener("click", (e) => { if (e.target.closest("[data-new]")) return addClient(); const r = e.target.closest("[data-ws]"); if (r) show(r.dataset.ws) })
    contextMenu(el, (t) => { const r = t.closest("[data-ws]"); return r ? rowMenu(r.dataset.ws) : null })
    load().then(() => { if (root !== el) return; drawActions(); if (arg) show(arg) })
  },
  unmount() { root = null },
  search(text, meta) { q = text.toLowerCase(); render(); if (text) meta(`${(data?.workspaces ?? []).filter((w) => `${w.name} ${w.id}`.toLowerCase().includes(q)).length} found`) },
  open(arg) { if (arg) show(arg) },
  refresh() { if (!panel.id) return load() },
}
