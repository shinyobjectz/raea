// Boards as saved views (11-23, Shane: "boards are nothing other than projects sorted by a view, like a mixture of
// tags: a client association, a brand association, a workflow association"). A board is a name and its tags
// (GET /v1/boards, the API's boards.ts): workflows, clients, agents (a brand is its client: fingerprints were deleted,
// and the API reads an old brand tag as its client). It shows the projects every one of its
// non-empty tag lists matches, so several boards can sit on one workflow. A board also has its workflow (Shane, 11-23:
// "boards and workflows are different: workflows are how a board works"): what New project on it runs. That's not a
// filter, and workflows aren't in the Projects picker.
import { boardGroup } from "/status.js"
import { api, esc, state } from "/app.js"
import { checkTestApi, checkWorkspace, requireProjectInput, filesByVersion } from "/project-mode.js"
import { boardFilters, matcher, pickedFilters, tagDelta, tagField } from "/project-tags.js"
import * as ST from "/store.js"
import { form, ask, toast } from "/ui.js"
import { floating, tookEscape } from "/sheet.js"
import { headIcon, boardIcon } from "/boards.js"
import { emojiPicker } from "/emojipick.js"

let cache = null // { at, ws, views, clients }

/** the saved boards and the clients their tags name; fresh at most every few seconds */
let loading = null
export function load(force = false) {
  if (!force && cache && cache.ws === state.ws && Date.now() - cache.at < 4000) return Promise.resolve(cache)
  if (loading && loading.ws === state.ws) return loading.p
  const p = read().finally(() => { if (loading?.p === p) loading = null })
  loading = { ws: state.ws, p }
  return p
}
/** what the last read brought for this workspace, however old, or null */
export const known = () => (cache && cache.ws === state.ws ? cache : null)
async function read() {
  const ws = state.ws
  const [views, clients] = await Promise.all([
    // an API without boards yet (a workspace's object still on older code) is just no boards
    api("/v1/boards").then((j) => j.data ?? []).catch(() => known()?.views ?? []),
    ST.load("clients", { maxAge: 30_000 }).then((j) => j.data ?? []).catch(() => known()?.clients ?? []),
  ])
  const got = { at: Date.now(), ws, views, clients }
  if (ws === state.ws) cache = got
  return got
}
export const forget = () => { cache = null }

export const VIEW_ICON = `<svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><rect x="2.8" y="3.5" width="14.4" height="13" rx="2"/><path d="M7.5 3.5v13"/><path d="M10.5 8h4M10.5 11h3"/></svg>`
export const viewIcon = (size = 16) => VIEW_ICON.replace(/width="16" height="16"/, `width="${size}" height="${size}"`)

/* A board's icon (11-23, Shane: "boards can have an icon, by default whatever their primary association is, a brand or
   a client"): its own (an emoji or an image link), else the first of: its client's logo, its agent's portrait, its workflow's icon, the plain board glyph. */
const escA = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const img = (src, size, round) => `<img class="bv-img" src="${escA(src)}" alt="" width="${size}" height="${size}" style="width:${size}px;height:${size}px;border-radius:${round ? "50%" : `${Math.max(3, Math.round(size / 4))}px`};object-fit:cover;flex:none;display:block" loading="lazy">`
/** where an automatic icon comes from, in words, for the sheet */
function autoOf(v, { boards = [], agents = [] } = {}) {
  const t = v?.tags ?? {}
  const clients = known()?.clients ?? []
  for (const id of t.clients ?? []) { const c = clients.find((x) => x.id === id); if (c?.logo) return { src: c.logo, said: `${c.name}'s logo` } }
  for (const id of t.agents ?? []) { const a = agents.find((x) => x.id === id); if (a) return { agent: a, said: `${a.name}'s portrait` } }
  const wf = boards.find((b) => b.id === (v?.workflow ?? t.workflows?.[0]))
  if (wf) return { workflow: wf, said: `${wf.name}'s icon` }
  return { said: "the board glyph" }
}
export function boardIconHtml(v, ctx = {}, size = 16) {
  const own = v?.icon
  if (own && (/^https:\/\//.test(own) || /^data:image\//.test(own))) return img(own, size)
  if (own) return `<span class="bv-emoji" style="font-size:${Math.round(size * 0.92)}px;line-height:1;width:${size}px;text-align:center;flex:none;display:inline-block">${escA(own)}</span>`
  const a = autoOf(v, ctx)
  if (a.src) return img(a.src, size)
  if (a.agent) return headIcon(a.agent.look, size)
  if (a.workflow) return boardIcon(a.workflow, size)
  return viewIcon(size)
}

/** Older decisions and running work must survive a page of recent history. Read the small
 * index first, then only the statuses with missing work. A full history read is opt-in. */
export async function pageFor(page, views, current, testing, history) {
  if (testing) checkTestApi(page)
  if (!page.has_more) return page
  const ws = state.ws, mode = testing ? "&mode=test" : ""
  const get = async query => {
    checkWorkspace(ws, state.ws)
    const result = await api("/v1/projects" + (query || mode ? "?" + (query + mode).replace(/^&/, "") : ""))
    if (testing) checkTestApi(result)
    return result
  }
  if (history) { const full = await get(""); full.data.sort((a, b) => b.updated_at - a.updated_at); return full }
  const recent = new Map(page.data.map(p => [p.id, p]))
  const queries = views.some(v => v.id === current) ? ["board=" + encodeURIComponent(current) + "&limit=100"] : []
  const refs = await get("view=refs")
  const missing = refs.data.filter(p => !recent.has(p.id) && p.status !== "stopped" && boardGroup(p) !== "done")
  for (const status of new Set(missing.map(p => p.status))) queries.push("status=" + encodeURIComponent(status))
  for (const extra of await Promise.all(queries.map(get))) {
    for (const p of extra.data) if (!recent.has(p.id)) recent.set(p.id, p)
  }
  return { ...page, data: [...recent.values()].sort((a, b) => b.updated_at - a.updated_at), has_more: refs.data.some(p => !recent.has(p.id)) }
}

export function listOf(id, projects, views) {
  const view = views.find(v => v.id === id)
  return view ? projects.filter(matcher(view.tags)) : projects
}

export function viewActions(v, edit, after) {
  return [
    { label: "Edit board…", icon: "edit", onSelect: () => edit(v) },
    "-",
    { label: "Delete board…", danger: true, onSelect: async () => { if (await deleteBoard(v)) await after("deleted") } },
  ]
}
export function boardMenu({ views, boards, agents, testing, showTests, current, switchBoard, newView, editView, afterBoard }) {
  const v = views.find(x => x.id === current)
  return [
    { label: "Production", checked: !testing, onSelect: () => showTests(false) },
    { label: "Tests", checked: testing, onSelect: () => showTests(true) },
    "-",
    { label: "All projects", icon: boardIcon(null, 15), checked: !current, onSelect: () => switchBoard("all") },
    ...views.map(x => ({ label: x.name, icon: boardIconHtml(x, { boards, agents }, 15), checked: x.id === current, onSelect: () => switchBoard(x.id) })),
    "-",
    { label: "New board…", icon: "plus", onSelect: newView },
    ...(v ? ["-", ...viewActions(v, editView, afterBoard)] : []),
  ]
}

/** Selecting a version and files never advances the test or carries an approval over. */
export async function promote(p) {
  const ws = state.ws
  const { names } = await api(`/v1/projects/${p.id}/names`).catch(() => ({ names: {} }))
  const versions = filesByVersion(p.reports ?? [], names ?? {})
  if (ws !== state.ws) return
  if (!versions.length) return toast("No saved files to keep yet")
  const picked = versions.length === 1 ? { version: "0" } : await form({
    title: "Choose a version", ok: "Choose files",
    fields: [{ key: "version", type: "select", label: "Review", value: "0", options: versions.map((v, i) => ({
      value: String(i), label: `${v.step} · ${new Date(v.at).toLocaleString()} · ${v.options.length} files`,
    })) }],
  })
  if (!picked || ws !== state.ws) return
  const { report, at, options } = versions[Number(picked.version)]
  const kept = await form({
    title: "Keep selected files", body: "Start a production review with these files. The test stays private. Nobody will be notified.",
    fields: [{ key: "files", label: `Version ${report + 1}`, type: "multi", options, value: [], placeholder: "Choose files" }],
    ok: "Create review",
    submit({ files }) {
      checkWorkspace(ws, state.ws)
      requireProjectInput(files?.length, "Choose at least one file.")
      const selection = { report, at, files: files.map(Number) }
      return api(`/v1/projects/${p.id}/fork`, { method: "POST", body: JSON.stringify({ selection }) })
    },
  })
  if (kept?.id && ws === state.ws) location.hash = `#/projects/${kept.id}`
}

export function tagChip(tags) {
  if (!tags?.length) return ""
  const text = tags.length === 1 ? tags[0] : `${tags[0]} +${tags.length - 1}`
  return `<span title="${esc(tags.join(" · "))}" style="display:inline-block;vertical-align:middle;max-width:7em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(text)}</span>`
}

async function knownTags(views) {
  const recent = ST.cached("projects")
  const all = recent && !recent.has_more ? recent : await ST.load("/v1/projects?view=refs", { force: true }).catch(() => recent)
  return [...views.flatMap(v => v.tags.project_tags ?? []), ...(all?.data ?? []).flatMap(p => p.tags ?? [])]
}

export async function editTags(p) {
  const ws = state.ws, before = p.tags ?? []
  const options = await knownTags(known()?.views ?? [])
  if (ws !== state.ws) return false
  return form({
    title: "Edit tags", body: p.title, fields: [tagField(before, options)],
    async submit({ project_tags }) {
      if (ws !== state.ws) return false
      const tags = tagDelta(before, project_tags)
      if (!tags.add.length && !tags.remove.length) return false
      await api(`/v1/projects/${encodeURIComponent(p.id)}`, { method: "PATCH", body: JSON.stringify({ tags }) })
      toast("Tags saved")
      return true
    },
  })
}

/** a board's tags in words: "Spirequell · Cogwhimsy" */
export function tagWords(v, { boards = [], agents = [] } = {}) {
  const t = v?.tags ?? {}
  const name = (list, all, f = (x) => x.name) => (list ?? []).map((id) => all.find((x) => x.id === id)).filter(Boolean).map(f)
  return [...name(t.clients, known()?.clients ?? []), ...name(t.agents, agents), ...name(t.workflows, boards), ...(t.project_tags ?? [])].join(" · ")
}

/** New board, or Edit board (11-23, Shane: "it's very confusing how I would do this ... for icon wouldn't we need a
 *  picker or upload option"): its icon (a tile: automatic, an emoji, an uploaded image or a link) beside its name, the
 *  workflow New project runs on it, and, folded into one optional dropdown, whose projects it shows. Resolves the saved
 *  board or null. */
export async function editBoard(v, { boards = [], agents = [] } = {}) {
  const ws = state.ws, c = await load(true)
  const options = await knownTags(c.views)
  if (ws !== state.ws) return null
  const t = v?.tags ?? {}
  const shows = [
    ...boards.map((b) => ({ value: `workflows:${b.id}`, label: b.name, hint: "Workflow", icon: boardIcon(b, 15) })),
    ...c.clients.map((x) => ({ value: `clients:${x.id}`, label: x.name, hint: "Client", icon: x.logo ? img(x.logo, 15) : undefined })),
    ...agents.map((a) => ({ value: `agents:${a.id}`, label: a.name, hint: "Agent", icon: headIcon(a.look, 15) })),
  ]
  const picked = pickedFilters(t)
  for (const value of picked) if (!shows.some(o => o.value === value)) shows.push({ value, label: value.slice(value.indexOf(":") + 1), hint: "Unavailable" })
  const workflows = boards.map((b) => ({ value: b.id, label: b.name, icon: boardIcon(b, 15) }))
  if (v?.workflow && !workflows.some(o => o.value === v.workflow)) workflows.push({ value: v.workflow, label: v.workflow, hint: "Unavailable" })
  const values = await form({
    title: v ? "Edit board" : "New board",
    fields: [
      { key: "head", type: "custom", make: () => headField(v, { boards, agents }) },
      workflows.length && { key: "workflow", label: "New projects use", type: "select", options: [{ value: "", label: "Ask which workflow" }, ...workflows], value: v?.workflow ?? "" },
      shows.length && { key: "shows", label: "Shows projects from", type: "multi", options: shows, value: picked, placeholder: "All workflows, clients and agents" },
      tagField(t.project_tags ?? [], options, true),
    ],
    ok: v ? "Save" : "Make it",
  })
  if (!values || ws !== state.ws) return null
  const tags = boardFilters(values.shows ?? [], values.project_tags)
  try {
    const saved = await api(v ? `/v1/boards/${v.id}` : "/v1/boards", { method: v ? "PATCH" : "POST", body: JSON.stringify({ name: values.head.name, tags, workflow: values.workflow || null, icon: values.head.icon || null }) })
    forget()
    toast(v ? "Board saved" : "Board made")
    return saved
  } catch (e) {
    toast(`Couldn't: ${e.message}`)
    return null
  }
}

/** an image picked to upload, as a small square picture kept with the board (no link to expire): 96 px, cropped to fit */
function shrink(file) {
  return new Promise((res, rej) => {
    const u = URL.createObjectURL(file)
    const im = new Image()
    im.onload = () => {
      const n = 96, cv = Object.assign(document.createElement("canvas"), { width: n, height: n })
      const k = Math.max(n / im.width, n / im.height), w = im.width * k, h = im.height * k
      cv.getContext("2d").drawImage(im, (n - w) / 2, (n - h) / 2, w, h)
      URL.revokeObjectURL(u)
      const webp = cv.toDataURL("image/webp", 0.86)
      res(webp.startsWith("data:image/webp") ? webp : cv.toDataURL("image/png"))
    }
    im.onerror = () => { URL.revokeObjectURL(u); rej(new Error("that file isn't an image")) }
    im.src = u
  })
}
/** the head of the sheet: the icon tile (a click opens the picker) and the name beside it */
function headField(v, ctx) {
  style()
  let icon = v?.icon ?? ""
  const w = document.createElement("div")
  w.className = "sh-f bv-head"
  w.innerHTML = `<div class="bv-hrow"><button type="button" class="bv-tile" aria-haspopup="dialog" title="Choose its icon"></button>
      <div class="bv-name"><label class="sh-l" for="bv-name"><span>Name</span></label><input id="bv-name" class="sh-in" maxlength="80" placeholder="Cogwhimsy" autocomplete="off"></div></div>
    <small class="sh-h bv-said"></small>`
  const tile = w.querySelector(".bv-tile"), name = w.querySelector("#bv-name"), said = w.querySelector(".bv-said")
  name.value = v?.name ?? ""
  const pop = document.createElement("div")
  pop.className = "bv-pick"
  pop.setAttribute("role", "dialog")
  pop.setAttribute("aria-label", "Its icon")
  const fl = floating(tile, pop)
  const draw = () => {
    tile.innerHTML = `${boardIconHtml({ ...(v ?? { tags: {} }), icon }, ctx, 26)}<i>${glyphPen}</i>`
    said.textContent = icon ? (icon.startsWith("data:") ? "Icon: your image" : /^https:/.test(icon) ? "Icon: an image link" : "Icon: an emoji") : `Icon: automatic (${autoOf(v ?? { tags: {} }, ctx).said})`
    picker?.mark(icon)
  }
  const set = (x) => { icon = x; draw(); w.dispatchEvent(new Event("input", { bubbles: true })) }
  // the picker: every emoji, searched by name and the words people use (emojipick.js); Automatic, an upload, or a link
  // pasted into its search
  const auto = autoOf(v ?? { tags: {} }, ctx)
  const file = Object.assign(document.createElement("input"), { type: "file", accept: "image/png,image/jpeg,image/webp,image/svg+xml,image/gif", hidden: true })
  const err = Object.assign(document.createElement("small"), { className: "bv-err", hidden: true })
  const oops = (m) => { err.textContent = m || ""; err.hidden = !m }
  const picker = emojiPicker(pop, {
    auto: { html: boardIconHtml({ ...(v ?? { tags: {} }), icon: null }, ctx, 16), said: auto.said },
    onPick: (x) => { oops(""); set(x); fl.hide(); tile.focus() },
    onUpload: () => file.click(),
  })
  pop.append(err, file)
  picker.mark(icon)
  file.onchange = async () => {
    const f = file.files[0]
    file.value = ""
    if (!f) return
    if (f.size > 8 * 1024 * 1024) return oops("Pick an image under 8 MB")
    try { set(await shrink(f)); oops(""); fl.hide() } catch (e) { oops(e.message) }
  }
  tile.onclick = () => (fl.on ? fl.hide() : (fl.show(), oops(""), picker.focus()))
  // a click outside closes it (the sheet's own dropdowns do the same)
  const outside = (e) => {
    if (!w.isConnected) return document.removeEventListener("pointerdown", outside, true)
    if (fl.on && !pop.contains(e.target) && !tile.contains(e.target)) fl.hide()
  }
  document.addEventListener("pointerdown", outside, true)
  pop.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); tookEscape(); fl.hide(); tile.focus() } })
  draw()
  return {
    el: w,
    get: () => ({ name: name.value.trim(), icon }),
    set: () => {},
    check: () => (name.value.trim() ? null : (name.focus(), "Give it a name")),
    focus: () => name.focus(),
    target: () => name,
    dispose: () => fl.remove(),
  }
}
const glyphPen = `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9M16.4 3.6a2.1 2.1 0 0 1 3 3L7.4 18.6 3 20l1.4-4.4z"/></svg>`
let styled = false
function style() {
  if (styled) return
  styled = true
  document.head.insertAdjacentHTML("beforeend", `<style id="bv-css">
.bv-hrow { display: flex; align-items: flex-end; gap: 12px; }
.bv-tile { position: relative; flex: none; width: 52px; height: 52px; border-radius: 14px; border: 1px solid var(--line, #e6e5e1); background: var(--card); display: grid; place-items: center; cursor: pointer; transition: border-color .15s, box-shadow .15s; }
.bv-tile:hover { border-color: #d3d1ca; }
.bv-tile:focus-visible { outline: none; border-color: var(--brand); box-shadow: 0 0 0 3px var(--brand-ring); }
.bv-tile i { position: absolute; right: -5px; bottom: -5px; width: 20px; height: 20px; border-radius: 50%; background: var(--card); box-shadow: 0 0 0 1px var(--line, #e6e5e1); display: grid; place-items: center; color: var(--ink-2, #44434a); }
.bv-name { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
.bv-said { margin-top: 2px; }
.bv-pick { width: 316px; padding: 8px; border-radius: 14px; background: var(--card); box-shadow: 0 0 0 1px var(--line, #e6e5e1), 0 18px 40px -16px rgba(20,20,22,.28); display: flex; flex-direction: column; gap: 6px; z-index: 5; }
.bv-err { padding: 0 6px 4px; font-size: 12px; color: var(--bad, #b42318); }
</style>`)
}

export async function deleteBoard(v) {
  if (!(await ask({ title: `Delete the board “${v.name}”?`, body: "Only the view goes: its projects stay where they are.", ok: "Delete", danger: true }))) return false
  try { await api(`/v1/boards/${v.id}`, { method: "DELETE" }); forget(); toast("Board deleted"); return true } catch (e) { toast(`Couldn't: ${e.message}`); return false }
}
