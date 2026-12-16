// The account keeps the product, source revision and matrix. Choosing a test never starts a project.
import { api, esc } from "/app.js"
import { toast } from "/ui.js"

const url = "/v1/apps/campaigns"
const post = (input) => api(url, { method: "POST", body: JSON.stringify(input) })
const html = (s) => esc(String(s ?? ""))
const option = (value, text, picked) => `<option value="${html(value)}" ${value === picked ? "selected" : ""}>${html(text)}</option>`
const field = (key, label, value = "", extra = "required") => `<label>${label}<input name="${key}" value="${html(value)}" ${extra}></label>`
const note = (key, label, value = "", required = true) => `<label>${label}<textarea name="${key}" rows="3" ${required ? "required" : ""}>${html(value)}</textarea></label>`
const select = (key, label, choices) => `<label>${label}<select name="${key}">${choices}</select></label>`
const group = (s) => `<div class="cp-flex">${s}</div>`
const css = `<style>
.wfl-campaigns { max-width: 930px; margin-bottom: 60px; }
.wfl-campaigns :is(section,details) { background:var(--card); padding:18px; border:1px solid color-mix(in srgb,var(--ink) 12%,transparent); border-radius:14px; margin-top:12px; }
.wfl-campaigns :is(label,p,small) { color:var(--ink-3); font-size:13px; line-height:1.5; }
.wfl-campaigns label { display:grid; gap:5px; margin:10px 0; min-width:0; }
.wfl-campaigns :is(input,textarea,select,button) { color:var(--ink); padding:9px 12px; font:inherit; background:var(--card); border:1px solid color-mix(in srgb,var(--ink) 16%,transparent); border-radius:9px; min-width:0; }
.wfl-campaigns :is(button,summary) { cursor:pointer; font-weight:550; font-size:14px; }
.wfl-campaigns :is(button:hover,a) { color:var(--accent); }
.wfl-campaigns button[type=submit] { color:var(--card); background:var(--ink); }
.wfl-campaigns button:disabled { opacity:.5; cursor:wait; }
.cp-flex { display:flex; gap:10px; align-items:center; flex-wrap:wrap; }
.cp-flex > label { flex:1 1 160px; }
.wfl-campaigns table { width:100%; font-size:13px; text-align:left; margin:12px 0; }
.wfl-campaigns :is(td,th) { padding:6px; border-bottom:1px solid color-mix(in srgb,var(--ink) 10%,transparent); }
.wfl-campaigns pre { white-space:pre-wrap; overflow-wrap:anywhere; font-size:12px; max-height:300px; overflow:auto; }
.wfl-campaigns summary { overflow-wrap:anywhere; }
</style>`
function setup(data, graph) {
  const seed = data.graphs.find((g) => g.id === graph)
  return `<section><h2>Set up a client and product</h2><p>Once per app or brand. Link a synced library or start one here.</p>
  <form data-action="setup">
  ${group(select("client", "Client", option("", "New client") + data.clients.map((c) => option(c.id, c.name, seed?.client)).join("")) + field("clientName", "New client name"))}
  ${group(field("name", "App or brand") + field("store", "Store URL or package ID, if any", "", ""))}
  ${group(select("library", "Source library", "") + select("graph", "Swipe graph", ""))}
  ${field("audience", "Audience and market") + note("rules", "What can we use or claim?") + field("build", "App version, if known", "", "")}
  <button type="submit">Save product</button></form></section>`
}
function plan(p, base) {
  const x = base?.spec
  return `<section><h2>New campaign</h2>
  <form data-action="plan">${note("brief", "Prompt or full brief") + field("hypothesis", "What should this test tell us?", base?.hypothesis)}
  <details><summary>Testing matrix · ${x ? "Reuse last settings" : "Choose the variables"}</summary>
  ${field("locations", "Locations or settings, separated by commas", x?.locations.join(", ") ?? "Studio")}
  ${group(field("directions", "Concepts", x?.directions ?? 1, 'type="number" min="1" max="25" required') + field("a", "Version A", x?.a ?? "Win") + field("b", "Version B", x?.b ?? "Loss"))}
  ${group(field("hero", "Hero, seconds", x?.hero ?? 50, 'type="number" min="2" required') + field("short", "Cutdown, seconds", x?.short ?? 25, 'type="number" min="1" required'))}
  <p data-count></p></details>
  ${select("mode", "Save to", option("test", "Test projects") + option("work", "Production projects"))}
  <button type="submit">Build matrix</button></form></section>`
}
function run(r, flows, p) {
  const m = r.result, rows = r.cells
  const tests = rows.filter((c) => c.pair).length / 2
  const saved = new Set(r.picks)
  const boards = flows.filter(({ b }) => b.kind === "form" && !b.paused && (!b.client || b.client === p.client) && !b.fields.some((q) => q.type === "file")).map(({ b }) => option(b.id, b.name))
  const date = new Date(r.created).toLocaleDateString()
  return `<details data-id="${html(r.id)}"><summary>${date} · ${rows.length} cuts · ${html(r.hypothesis)} ${r.archived ? " · Archived" : ""}</summary>
    <p>${html(r.brief)}</p><p>Revision ${r.revision} · ${tests} matched pairs · ${rows.length - 2 * tests} exploratory · ${saved.size} shortlisted</p>
    ${m ? `<p>${html(m.version)} · ${m.verified} verified · ${Math.round(m.seconds)} s ${m.usd == null ? "· cost pending" : `· $${m.usd.toFixed(3)}`}</p>` : ""}
    ${m?.project ? `<a href="#/projects/${encodeURIComponent(m.project)}">Open review project</a>` : ""}
    <form data-action="feedback"><div style="overflow:auto;max-height:340px"><table><thead><tr><th>Keep</th><th>Cut</th><th>Concept</th><th>Setting</th><th>Version</th><th>Time</th><th>Pair</th></tr></thead>
    <tbody>${rows.map((c) => `<tr><td><input type="checkbox" name="picks" aria-label="Shortlist ${html(c.id)}" value="${html(c.id)}" ${saved.has(c.id) ? "checked" : ""}></td>${[c.id, c.direction + 1, r.spec.locations[c.location], c.outcome, c.seconds, c.pair || "Solo"].map((v) => `<td>${html(v)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
    ${note("notes", "What worked? What should change?", r.notes, false)}
    ${group(select("rating", "Creative quality", option("", "Unrated") + [1,2,3,4,5].map((n) => option(n, n + " / 5", r.rating)).join("")) + '<button type="submit">Save feedback</button>')}
    <small>Shortlisting keeps your choices here. It never approves or sends a cut.</small></form>
    <details><summary>Frozen brief and evidence</summary><pre>${html(JSON.stringify(r.input, null, 2))}</pre></details>
    <p></p>${group(`<button data-do="download">Export record</button><button data-do="archive">${r.archived ? "Restore" : "Archive"}</button>` + (!r.archived && r.mode === "test" ? '<button data-do="retry">Repeat with same inputs</button>' : ""))}
    ${!r.archived && boards.length ? group(select("board", "Workflow", boards.join("")) + '<button data-do="start">Open project form</button>') : ""}
  </details>`
}

export async function campaigns(el, flows) {
  const graph = new URLSearchParams(location.hash.split("?")[1]).get("graph")
  let data, p, runs, screen = "test", busy = false
  const find = (s) => el.querySelector(s)
  async function load(id, open) {
    data = await api(`${url}?profile=${encodeURIComponent(id || "")}&graph=${encodeURIComponent(graph || "")}`)
    if (!el.isConnected) return
    p = data.active
    runs = data.runs
    draw()
    const target = [...el.querySelectorAll("[data-id]")].find((d) => d.dataset.id === open)
    if (target) { target.open = true; target.scrollIntoView({ block: "nearest" }) }
  }
  function draw() {
    const visible = runs.filter((r) => screen === "archive" ? r.archived : !r.archived && r.mode === screen)
    const current = data.profiles.map((x) => option(x.id, x.clientName + " / " + x.name, p?.id)).join("")
    const base = runs.find((r) => !r.archived && r.mode === (screen === "work" ? "work" : "test"))
    el.innerHTML = css + group(select("profile", "Product", option("", "New product", p?.id ?? "") + current) + '<button data-do="new">Add product</button>') +
      (p ? `<section><h2>${html(p.name)}</h2>
      <p>${html(p.libraryName)} · ${p.count} sources · Revision ${p.revision} · <a href="#/swipe/${encodeURIComponent(p.graph)}">Swipe graph</a></p>
      <details><summary>Refresh sources or edit product</summary><form data-action="refresh">
      ${field("build", "App version", p.build, "") + field("audience", "Audience and market", p.audience) + note("rules", "What can we use or claim?", p.rules)}
      <p>Compare the current synced files with the saved revision. Earlier tests keep their original inputs.</p>
      <button type="submit">Check for changes</button></form></details></section>
      ${plan(p,base)}
      ${select("screen", "Recent campaigns", option("test", "Benchmarks", screen) + option("work", "Client work", screen) + option("archive", "Archive", screen))}
      ${visible.map((r) => run(r, flows, p)).join("") || "<p>No campaigns here yet.</p>"}` : setup(data, graph))
    find("[name=profile]").onchange = (e) => e.target.value ? load(e.target.value).catch(fail) : add()
    if (!p) {
      const f = find("form"), client = f.elements.client
      const set = () => {
        f.elements.clientName.disabled = !!client.value
        f.elements.library.innerHTML = option("", "Create library") + data.libraries.filter((l) => l.client && l.client === client.value).map((l) => option(l.id,l.name)).join("")
        f.elements.graph.innerHTML = option("", "Use client’s ads graph or create one") + data.graphs.filter((g) => g.client && g.client === client.value).map((g) => option(g.id,g.title,graph)).join("")
      }
      client.onchange = set
      set()
      return
    }
    find("[name=screen]").onchange = (e) => { screen = e.target.value; draw() }
    const f = find('[data-action="plan"]')
    f.elements.mode.value = screen === "work" ? "work" : "test"
    f.oninput = () => {
      const n = Number(f.elements.directions.value) * locations(f.elements.locations.value).length
      find("[data-count]").textContent = `${2*n} cuts · ${n - n%2} matched pairs · ${2*(n%2)} exploratory`
    }
    f.oninput()
  }
  function add() { p = null; draw() }
  const fail = (e) => toast(e.message)
  const locations = (s) => s.split(",").map((x) => x.trim()).filter(Boolean)
  async function save(action, node, body = {}) {
    if (busy) return
    const r = runs.find((x) => x.id === node.closest("[data-id]")?.dataset.id)
    if (action === "new") return add()
    if (action === "download") {
      const a = document.createElement("a")
      a.href = URL.createObjectURL(new Blob([JSON.stringify(r, null, 2)], { type: "application/json" }))
      a.download = r.id + ".json"
      a.click()
      URL.revokeObjectURL(a.href)
      return
    }
    if (action === "start") {
      const b = flows.find((x) => x.b.id === node.parentElement.querySelector("select").value)?.b
      if (!b || r.archived) return
      if (p.revision !== r.revision) return toast("Sources changed. Build a campaign on the new revision first.")
      const { projectOn } = await import("/newproject.js")
      const text = JSON.stringify({ ...r.input, brief:r.brief, hypothesis:r.hypothesis, matrix:r.spec, cuts:r.cells }, null, 2)
      const project = await projectOn(b, p.name, { form:true, test:r.mode === "test", campaign:{ id:r.id, text, library:p.library } })
      if (project) location.hash = `#/projects/${project.id}`
      return
    }
    busy = true
    const button = node.querySelector("[type=submit]") ?? node
    button.disabled = true
    try {
      const result = await post({ action, profile:p?.id, id:r?.id, revision:p?.revision, ...body })
      if (action === "refresh") toast(result.changed ? `Revision ${result.revision} · ${result.changed} changes` : "Already up to date")
      if (action === "plan" || action === "retry") screen = result.mode
      if (action === "setup") screen = "test"
      await load(result.profile ?? p?.id, result.id)
    } finally { busy = false; button.disabled = false }
  }
  el.onclick = (e) => {
    const b = e.target.closest("[data-do]")
    if (b) save(b.dataset.do, b).catch(fail)
  }
  el.onsubmit = (e) => {
    e.preventDefault()
    const f = e.target, values = new FormData(f), body = Object.fromEntries(values)
    if (f.dataset.action === "feedback") body.picks = values.getAll("picks")
    if (body.locations) body.locations = locations(body.locations)
    save(f.dataset.action, f, body).catch(fail)
  }
  await load(new URLSearchParams(location.hash.split("?")[1]).get("profile"))
}
