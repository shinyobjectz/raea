// A method's editor (workflows and strategies are iterated on here, not in code): on a workflow's page (wfpage.js) and
// on Settings › How agents work (settings.js). Every part of raea's method is shown as it's worked by at this level,
// each marked as raea's, the workspace's or changed here; a part is edited or reset (back to what it inherits) on its
// own, and each save is a version: a workflow's in its page's Versions, the workspace's listed here.
// The API: GET /v1/settings/method (raea's default and the workspace's own), PATCH /v1/settings {method} and
// GET /v1/settings/method/versions; PATCH /v1/triggers/:id {method, version_note}. The parts are methodparts.js's.
import { esc, ago, api } from "/base.js"
import { toast, ask, icon } from "/ui.js"
import { GROUPS, rowsOf, patchOf, resetOf, parsed, versionChanges, changedHere, nameOf } from "/methodparts.js"

const FROM = { here: "Changed here", workspace: "Workspace's", raea: "raea's" }

/**
 * draws the editor into `el`.
 *   level     "workflow" | "workspace"
 *   read()    -> { def, above, own }: raea's default, the overrides this level sits on, this level's own
 *   save(patch, note) -> saves one part's change (a PATCH): each is a version
 *   versions() -> the workspace's versions ({n, at, by, method}), newest first; none on a workflow (its page lists them)
 *   canEdit   whether the person may change it
 *   saved()   after a save (a workflow's page reads its versions again)
 */
export async function methodEditor(el, o) {
  css()
  const st = { open: null, only: false, rows: [], def: null, vers: null }
  const load = async () => {
    const [{ def, above, own }, vers] = await Promise.all([o.read(), o.versions ? o.versions().catch(() => null) : null])
    st.def = def
    st.rows = rowsOf(def, above, own)
    st.vers = vers
  }
  try {
    await load()
  } catch (e) {
    el.innerHTML = `<p class="mth-quiet">Couldn't read how it's worked: ${esc(e.message)}</p>`
    return
  }
  const lvl = o.level === "workflow" ? "this workflow" : "this workspace"
  const draw = () => {
    const n = changedHere(st.rows)
    const shown = st.only ? st.rows.filter((r) => r.from !== "raea") : st.rows
    el.innerHTML = `<div class="mth">
      <div class="mth-top"><p>${n ? `${n} part${n === 1 ? "" : "s"} changed for ${lvl}.` : `Nothing changed for ${lvl}: it's worked by ${o.level === "workflow" ? "its workspace's and raea's" : "raea's"} words.`} Each save is a version.</p>
        <label class="mth-only"><input type="checkbox" data-only ${st.only ? "checked" : ""}> Only what's changed</label></div>
      ${GROUPS.map((g) => {
        const rows = shown.filter((r) => r.group === g.id)
        if (!rows.length) return ""
        return `<section class="mth-group"><h4>${esc(g.title)}</h4><p class="mth-quiet">${esc(g.about)}</p>${rows.map(partHtml).join("")}</section>`
      }).join("")}
      ${st.vers ? versionsHtml() : ""}</div>`
    wire()
  }
  const partHtml = (r) => {
    const editing = st.open === r.key
    const field = r.kind === "minutes"
      ? `<input class="mth-num" type="number" min="0.5" step="0.5" value="${esc(String(r.value))}" data-field aria-label="${esc(r.name)} in minutes">`
      : `<textarea class="mth-area" rows="${Math.min(18, Math.max(3, String(r.value).split("\n").length + 1))}" data-field aria-label="${esc(r.name)}">${esc(r.value)}</textarea>`
    const val = r.kind === "minutes" ? `<span class="mth-min">${esc(String(r.value))} min</span>` : `<pre class="mth-text" data-expand>${esc(r.value)}</pre>`
    return `<div class="mth-part" data-key="${esc(r.key)}" data-from="${r.from}">
      <div class="mth-head"><b>${esc(r.name)}</b><span class="mth-from mth-${r.from}">${FROM[r.from]}</span><span class="mth-grow"></span>
        ${o.canEdit && !editing ? `${r.from === "here" ? `<button class="ghost mth-btn" data-reset title="Back to ${o.level === "workflow" ? "what it inherits" : "raea's"}">Reset</button>` : ""}<button class="ghost mth-btn" data-edit>${icon("edit", 13)}Edit</button>` : ""}</div>
      ${editing ? `${field}<div class="mth-acts">${r.from === "here" ? `<small class="mth-quiet">Inherits: ${esc(r.kind === "minutes" ? `${r.inherited} min` : `${String(r.inherited).slice(0, 90)}…`)}</small>` : ""}<span class="mth-grow"></span><button class="ghost" data-cancel>Cancel</button><button class="primary" data-save>Save</button></div>` : val}
    </div>`
  }
  const versionsHtml = () => {
    const vs = versionChanges(st.vers, st.def)
    return `<section class="mth-group"><h4>Versions</h4>${vs.length ? `<ol class="mth-vers">${vs.map((v) => `<li><b>Version ${v.n}</b><small>${esc(ago(v.at))} · ${esc(v.by)}</small><span>${v.changed.length ? esc(v.changed.map(nameOf).join(", ")) : "No change"}</span></li>`).join("")}</ol>` : `<p class="mth-quiet">Each save is kept here as a version.</p>`}</section>`
  }
  const act = async (patch, note) => {
    try {
      await o.save(patch, note)
      await load()
      st.open = null
      draw()
      o.saved?.()
      return true
    } catch (e) {
      toast(`Couldn't save: ${e.message}`)
      return false
    }
  }
  const wire = () => {
    el.querySelector("[data-only]")?.addEventListener("change", (e) => { st.only = e.target.checked; draw() })
    el.querySelectorAll(".mth-part").forEach((p) => {
      const r = st.rows.find((x) => x.key === p.dataset.key)
      p.querySelector("[data-expand]")?.addEventListener("click", (e) => e.currentTarget.classList.toggle("open"))
      p.querySelector("[data-edit]")?.addEventListener("click", () => { st.open = r.key; draw(); el.querySelector(`.mth-part[data-key="${CSS.escape(r.key)}"] [data-field]`)?.focus() })
      p.querySelector("[data-cancel]")?.addEventListener("click", () => { st.open = null; draw() })
      p.querySelector("[data-save]")?.addEventListener("click", async () => {
        const v = parsed(r, p.querySelector("[data-field]").value)
        if (v === null) return toast(r.kind === "minutes" ? "Minutes are a number above 0" : "Write something, or Reset it")
        if (v === r.value) { st.open = null; return draw() }
        if (await act(patchOf(r.key, v), `${r.name} changed`)) {
          const now = st.rows.find((x) => x.key === r.key)
          toast(now.from === "here" ? `${r.name} saved` : `${r.name} is the same as ${FROM[now.from]}: it inherits it`)
        }
      })
      p.querySelector("[data-reset]")?.addEventListener("click", async () => {
        if (!(await ask({ title: `Reset ${r.name}?`, body: `It goes back to ${o.level === "workflow" ? "what this workflow inherits (its workspace's, else raea's)" : "raea's"}. The change stays in the versions.`, ok: "Reset" }))) return
        if (await act(resetOf(r.key), `${r.name} reset`)) toast(`${r.name} reset`)
      })
    })
  }
  draw()
}

/** a workflow's (wfpage.js): its parts over its workspace's and raea's; a save is one of its versions */
export const workflowMethod = (el, id, saved) => el && methodEditor(el, {
  level: "workflow",
  canEdit: true,
  read: async () => {
    const [m, t] = await Promise.all([api("/v1/settings/method"), api(`/v1/triggers/${encodeURIComponent(id)}`)])
    return { def: m.default, above: m.method, own: t.method ?? null }
  },
  save: (method, note) => api(`/v1/triggers/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ method, version_note: note }) }),
  saved,
})
/** the workspace's (settings.js, Settings › How agents work): its parts over raea's; an admin edits it, each save a
 *  version listed under it */
export const workspaceMethod = (el, canEdit, saved) => el && methodEditor(el, {
  level: "workspace",
  canEdit,
  read: async () => {
    const m = await api("/v1/settings/method")
    return { def: m.default, above: null, own: m.method }
  },
  versions: () => api("/v1/settings/method/versions").then((j) => j.data ?? []),
  save: (method) => api("/v1/settings", { method: "PATCH", body: JSON.stringify({ method }) }),
  saved,
})

function css() {
  if (document.getElementById("method-css")) return
  const s = document.createElement("style")
  s.id = "method-css"
  s.textContent = `
.mth { display: flex; flex-direction: column; gap: 14px; }
.mth-top { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.mth-top p { margin: 0; flex: 1; font-size: 13px; }
.mth-only { font-size: 12.5px; display: inline-flex; gap: 6px; align-items: center; color: var(--muted); }
.mth-group h4 { margin: 0 0 2px; font-size: 13px; font-weight: 600; }
.mth-quiet { color: var(--muted); font-size: 12px; margin: 0 0 8px; }
.mth-part { border: 1px solid var(--line); border-radius: 10px; padding: 8px 10px; margin-bottom: 6px; background: var(--card); }
.mth-part[data-from="here"] { border-color: color-mix(in srgb, var(--accent, #6d43e0) 55%, var(--line)); }
.mth-head { display: flex; align-items: center; gap: 8px; font-size: 13px; }
.mth-grow { flex: 1; }
.mth-from { font-size: 11px; padding: 1px 7px; border-radius: 99px; background: var(--hover, rgba(127,127,127,.12)); color: var(--muted); }
.mth-from.mth-here { background: color-mix(in srgb, var(--accent, #6d43e0) 16%, transparent); color: var(--accent, #6d43e0); font-weight: 600; }
.mth-from.mth-workspace { background: color-mix(in srgb, #1fb8a2 16%, transparent); color: #128a79; }
.mth-btn { font-size: 12px; padding: 2px 8px; display: inline-flex; gap: 4px; align-items: center; }
.mth-text { margin: 6px 0 0; white-space: pre-wrap; font: 12px/1.45 var(--mono, ui-monospace, monospace); color: var(--muted); max-height: 4.4em; overflow: hidden; cursor: pointer; }
.mth-text.open { max-height: none; color: inherit; }
.mth-min { display: block; margin-top: 4px; font-size: 12.5px; }
.mth-area { width: 100%; box-sizing: border-box; margin-top: 6px; font: 12px/1.45 var(--mono, ui-monospace, monospace); padding: 8px; border-radius: 8px; border: 1px solid var(--line); background: var(--bg); color: inherit; resize: vertical; }
.mth-num { margin-top: 6px; width: 90px; padding: 4px 6px; border-radius: 6px; border: 1px solid var(--line); background: var(--bg); color: inherit; }
.mth-acts { display: flex; align-items: center; gap: 8px; margin-top: 6px; }
.mth-vers { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; font-size: 12.5px; }
.mth-vers li { display: flex; gap: 8px; align-items: baseline; flex-wrap: wrap; }
.mth-vers small { color: var(--muted); }
`
  document.head.append(s)
}
