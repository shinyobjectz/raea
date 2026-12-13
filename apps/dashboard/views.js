// Boards as saved views (11-23, Shane: "boards are nothing other than projects sorted by a view, like a mixture of
// tags: a client association, a brand association, a workflow association"). A board is a name and its tags
// (GET /v1/boards, the API's boards.ts): workflows, clients, brands, agents. It shows the projects every one of its
// non-empty tag lists matches, so several boards can sit on one workflow. A board also has its workflow (Shane, 11-23:
// "boards and workflows are different: workflows are how a board works"): what New project on it runs. That's not a
// filter, and workflows aren't in the Projects picker.
import { api, state } from "/app.js"
import * as ST from "/store.js"
import { form, ask, toast } from "/ui.js"
import { floating, tookEscape } from "/sheet.js"
import { headIcon, boardIcon } from "/boards.js"
import { emojiPicker } from "/emojipick.js"

let cache = null // { at, ws, views, clients, brands }

/** the saved boards, the clients and the brand fingerprints their tags name; fresh at most every few seconds */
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
  const [views, clients, brands] = await Promise.all([
    // an API without boards yet (a workspace's object still on older code) is just no boards
    api("/v1/boards").then((j) => j.data ?? []).catch(() => cache?.views ?? []),
    ST.load("clients", { maxAge: 30_000 }).then((j) => j.data ?? []).catch(() => cache?.clients ?? []),
    api("/v1/references/boards").then((j) => (j.data ?? []).filter((b) => b.kind === "brand")).catch(() => cache?.brands ?? []),
  ])
  const got = { at: Date.now(), ws, views, clients, brands }
  if (ws === state.ws) cache = got
  return got
}
export const forget = () => { cache = null }

export const VIEW_ICON = `<svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><rect x="2.8" y="3.5" width="14.4" height="13" rx="2"/><path d="M7.5 3.5v13"/><path d="M10.5 8h4M10.5 11h3"/></svg>`
export const viewIcon = (size = 16) => VIEW_ICON.replace(/width="16" height="16"/, `width="${size}" height="${size}"`)

const brandName = (b) => String(b.name ?? "").replace(/:\s*what works$/i, "")

/* A board's icon (11-23, Shane: "boards can have an icon, by default whatever their primary association is, a brand or
   a client"): its own (an emoji or an image link), else the first of: its brand's logo (the brand's client's), its
   client's logo, its agent's portrait, its workflow's icon, the plain board glyph. */
const escA = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const img = (src, size, round) => `<img class="bv-img" src="${escA(src)}" alt="" width="${size}" height="${size}" style="width:${size}px;height:${size}px;border-radius:${round ? "50%" : `${Math.max(3, Math.round(size / 4))}px`};object-fit:cover;flex:none;display:block" loading="lazy">`
/** where an automatic icon comes from, in words, for the sheet */
function autoOf(v, { boards = [], agents = [] } = {}) {
  const t = v?.tags ?? {}
  const clients = cache?.clients ?? [], brands = cache?.brands ?? []
  for (const id of t.brands ?? []) {
    const br = brands.find((x) => x.id === id)
    const logo = br?.icon || br?.logo || clients.find((c) => c.id === br?.client)?.logo
    if (logo) return { src: logo, said: `${brandName(br)}'s logo` }
  }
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

/** which projects a board shows: for each tag list that isn't empty, one of it matches (as the API's boards.ts) */
export function matcher(tags = {}, agents = []) {
  const t = { workflows: [], clients: [], brands: [], agents: [], ...tags }
  const brandClient = new Map((cache?.brands ?? []).map((b) => [b.id, b.client ?? null]))
  const uses = (a, b) => (agents.find((x) => x.id === a)?.fingerprints ?? []).includes(b)
  return (p) =>
    (!t.workflows.length || t.workflows.includes(p.from ?? "")) &&
    (!t.clients.length || t.clients.includes(p.client ?? "")) &&
    (!t.agents.length || t.agents.includes(p.agent)) &&
    (!t.brands.length || t.brands.some((b) => (p.client && brandClient.get(b) === p.client) || uses(p.agent, b)))
}

/** a board's tags in words: "Spirequell · Cogwhimsy" */
export function tagWords(v, { boards = [], agents = [] } = {}) {
  const t = v?.tags ?? {}
  const name = (list, all, f = (x) => x.name) => (list ?? []).map((id) => all.find((x) => x.id === id)).filter(Boolean).map(f)
  return [...name(t.clients, cache?.clients ?? []), ...name(t.brands, cache?.brands ?? [], brandName), ...name(t.agents, agents)].join(" · ")
}

/** New board, or Edit board (11-23, Shane: "it's very confusing how I would do this ... for icon wouldn't we need a
 *  picker or upload option"): its icon (a tile: automatic, an emoji, an uploaded image or a link) beside its name, the
 *  workflow New project runs on it, and, folded into one optional dropdown, whose projects it shows. Resolves the saved
 *  board or null. */
export async function editBoard(v, { boards = [], agents = [] } = {}) {
  const c = await load(true)
  const t = v?.tags ?? {}
  // whose projects: clients, brands and agents in one list, each with its logo or portrait
  const shows = [
    ...c.clients.map((x) => ({ value: `clients:${x.id}`, label: x.name, hint: "Client", icon: x.logo ? img(x.logo, 15) : undefined })),
    ...c.brands.map((x) => { const logo = x.icon || x.logo || c.clients.find((k) => k.id === x.client)?.logo; return { value: `brands:${x.id}`, label: brandName(x), hint: "Brand", icon: logo ? img(logo, 15) : undefined } }),
    ...agents.map((a) => ({ value: `agents:${a.id}`, label: a.name, hint: "Agent", icon: headIcon(a.look, 15) })),
  ]
  const picked = ["clients", "brands", "agents"].flatMap((k) => (t[k] ?? []).map((id) => `${k}:${id}`)).filter((x) => shows.some((o) => o.value === x))
  const values = await form({
    title: v ? "Edit board" : "New board",
    fields: [
      { key: "head", type: "custom", make: () => headField(v, { boards, agents }) },
      ...(boards.length ? [{ key: "workflow", label: "Workflow", type: "select", options: [{ value: "", label: "None: New project asks which" }, ...boards.map((b) => ({ value: b.id, label: b.name, icon: boardIcon(b, 15) }))], value: v?.workflow ?? (t.workflows?.length === 1 ? t.workflows[0] : ""), hint: "What New project on this board runs" }] : []),
      ...(shows.length ? [{ key: "shows", label: "Shows projects from", type: "multi", options: shows, value: picked, placeholder: "Every project", hint: "A client, brand or agent. Leave it empty and the board shows every project." }] : []),
    ],
    ok: v ? "Save" : "Make it",
  })
  if (!values) return null
  // a workflow is how a board works, not what it shows: an old workflow tag is cleared
  const tags = { workflows: [], clients: [], brands: [], agents: [] }
  for (const x of values.shows ?? []) { const [k, id] = x.split(":"); tags[k]?.push(id) }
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
