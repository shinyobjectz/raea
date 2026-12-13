// Data sources: where a dropdown or a form question takes its options from when they aren't typed in by hand.
//   { kind: "composio", app: "trello" }    a connected app's own list: its first kind (Trello's boards)
//   { kind: "composio", app: "trello", list: "lists", parent: "<board id>" }   another of its lists, inside a parent
//   { kind: "raea", list: "agents" }       raea's own lists: agents, boards, libraries, items, clients, people
//   { kind: "url", url: "https://…" }      a URL that returns JSON (a list, or { data | items | results: [...] })
// A connected app's lists come live from the API (GET /v1/composio/list, composio-list.ts): Drive folders and shared
// drives, Slack channels, Notion databases, Airtable bases and a base's tables, Dropbox and Box folders, Trello boards
// and a board's lists, Frame.io projects. The apps a board trigger's picker lists (Asana projects, Linear teams, Jira
// projects, Monday boards, ClickUp workspaces, GitHub repositories) come from GET /v1/composio/options/:app.
// A fetched list is kept in this browser (localStorage, by workspace and source) with when it was fetched; it's shown
// from there at once, fetched again when it's over half an hour old, and Refresh fetches it now. A connection that's
// missing or expired is said as such, with where to fix it, instead of an empty list.
// A library sync's place can be made from its list too (placeMaker, POST /v1/composio/list): a Drive folder or shared
// drive, a Dropbox or Box folder, a Slack channel, each named in the tool's own words. What's made joins the kept list.
import { logo, icon, APP_NAMES } from "/ui.js"
import { pick, since } from "/select.js"
import { api, state } from "/app.js"
import { head } from "/heads.js"
import { face } from "/faces.js"
import { composioHere, fetchUrl } from "/base.js"

const FRESH = 30 * 60_000
/** what each app lists through GET /v1/composio/list, the first kind its default. within: the kind a list sits inside
 *  (a board's lists), picked first; into: its places hold more of the same (a folder's folders), so a dropdown can go in */
export const LISTS = {
  drive: { folders: { what: "Folders", into: true }, drives: { what: "Shared drives", into: true } },
  slack: { channels: { what: "Channels" } },
  notion: { databases: { what: "Databases" } },
  airtable: { bases: { what: "Bases" }, tables: { what: "Tables", within: "bases" } },
  dropbox: { folders: { what: "Folders", into: true } },
  trello: { boards: { what: "Boards" }, lists: { what: "Lists", within: "boards" } },
  box: { folders: { what: "Folders", into: true } },
  frameio: { projects: { what: "Projects" } },
}
/** what the apps a board trigger's picker knows list, through GET /v1/composio/options/:app (item-reply.ts PICKERS) */
export const OPTIONS = { asana: "Projects", linear: "Teams", jira: "Projects", monday: "Boards", clickup: "Workspaces", github: "Repositories" }
/** a library sync's place in each tool, as a list (libraries.js): Air and S3 have none, so theirs is typed */
export const PLACES = { drive: "folders", dropbox: "folders", box: "folders", frameio: "projects", slack: "channels" }
/** Composio's toolkit for an app, where its name differs from ours */
const TOOLKIT = { drive: "googledrive", frameio: "frame_io_v4" }
const NAMES = { ...APP_NAMES, monday: "Monday", clickup: "ClickUp", github: "GitHub" }
export const nameOf = (app) => NAMES[app] ?? app
/** raea's own lists */
export const OWN = {
  agents: { name: "Agents", icon: "bot", hint: "Everyone who works boards here" },
  boards: { name: "Boards", icon: "board", hint: "This workspace's boards" },
  libraries: { name: "Libraries", icon: "layers", hint: "Where files are kept" },
  items: { name: "Library items", icon: "image", hint: "Files and links in the libraries" },
  clients: { name: "Clients", icon: "briefcase", hint: "Who the work is for" },
  brands: { name: "Brands", icon: "fingerprint", hint: "The workflow's client's brands, with their logos" },
  products: { name: "Products and games", icon: "star", hint: "What sits under a brand: a publisher's games, with their icons" },
  people: { name: "People", icon: "users", hint: "The team in this workspace" },
}
const firstKind = (app) => Object.keys(LISTS[app] ?? {})[0]
/** a source's kind of list, said out: its own, or the app's first */
const kindOf = (s) => s.list || firstKind(s.app) || ""
/** what a composio source lists, in words ("Folders") */
const whatOf = (s) => LISTS[s.app]?.[kindOf(s)]?.what ?? OPTIONS[s.app] ?? "items"

/** a source as one string: the cache's key, and how a question names its source (brief.ts SOURCE) */
export const keyOf = (s) => {
  if (!s) return ""
  if (s.kind === "raea") return `raea:${s.list}`
  if (s.kind === "url") return `url:${s.url}`
  const own = s.list && s.list !== firstKind(s.app) ? `/${s.list}` : ""
  return `composio:${s.app}${own}${s.parent ? `@${s.parent}` : ""}`
}
export const fromKey = (k) => {
  const [kind, ...rest] = String(k ?? "").split(":")
  const v = rest.join(":")
  if (kind === "composio") {
    const m = /^([a-z0-9_]+)(?:\/([a-z]+))?(?:@(.+))?$/.exec(v)
    return m ? { kind, app: m[1], ...(m[2] ? { list: m[2] } : {}), ...(m[3] ? { parent: m[3] } : {}) } : null
  }
  return kind === "raea" ? { kind, list: v } : kind === "url" ? { kind, url: v } : null
}

/** the name of a source's parent (the board a list is on), from the parent list this browser has */
function parentName(s) {
  const within = LISTS[s.app]?.[kindOf(s)]?.within
  if (!s.parent || !within) return ""
  return cached({ kind: "composio", app: s.app, list: within })?.items.find((x) => x.id === s.parent)?.name ?? ""
}
/** a source in words: "Trello boards", "Trello lists on Content", its icon, and a short note */
export function describe(s) {
  if (!s) return { label: "Typed in", icon: icon("edit", 15), note: "" }
  if (s.kind === "composio") {
    const on = s.parent ? ` on ${parentName(s) || `a ${(LISTS[s.app]?.[kindOf(s)]?.within ?? "parent").replace(/s$/, "")}`}` : ""
    return { label: `${nameOf(s.app)} ${whatOf(s).toLowerCase()}${on}`, icon: logo(s.app, 15), note: `From ${nameOf(s.app)}` }
  }
  if (s.kind === "raea") return { label: OWN[s.list]?.name ?? s.list, icon: icon(OWN[s.list]?.icon ?? "dot", 15), note: "From raea" }
  let host = s.url
  try { host = new URL(s.url).host } catch {}
  return { label: host, icon: icon("link", 15), note: `From ${host}` }
}

/* ---------- the cache ---------- */

const cacheKey = (s) => `raea-src:${state.ws}:${keyOf(s)}`
/** what this browser has of a source's list: { items, at }, or null */
export function cached(s) {
  try { const v = JSON.parse(localStorage.getItem(cacheKey(s)) ?? "null"); return v?.items ? { items: v.items.map((x) => dress(s, x)), at: v.at } : null } catch { return null }
}
function keep(s, items) {
  // icons aren't kept (a head is a long data URL): dress() puts them back from what's kept
  try { localStorage.setItem(cacheKey(s), JSON.stringify({ at: Date.now(), items: items.map(({ icon: _i, ...x }) => x) })) } catch {}
}
/** an item with its icon, from the source it came from */
function dress(s, x) {
  if (s.kind === "composio") return { ...x, icon: logo(s.app, 15) }
  if (s.kind === "raea" && s.list === "agents") return { ...x, icon: face(x.look, 15) ?? `<i class="head" style="display:inline-block;width:14px;height:17px;background-size:contain;background-repeat:no-repeat;background-image:${head(x.look)}"></i>` }
  if (s.kind === "raea" && s.list === "boards" && x.app) return { ...x, icon: logo(x.app, 15) }
  if (s.kind === "raea" && x.logo) return { ...x, icon: `<img src="${String(x.logo).replace(/"/g, "&quot;")}" alt="" style="width:16px;height:16px;border-radius:4px;object-fit:cover;display:block">` }
  if (s.kind === "raea") return { ...x, icon: icon(OWN[s.list]?.icon ?? "dot", 15) }
  return x
}

/* ---------- connections ---------- */

let accounts = null // { at, ws, data }
/** what's connected through Composio: fetched at most once a minute */
export async function connections(force = false) {
  if (!composioHere()) return []
  if (!force && accounts && accounts.ws === state.ws && Date.now() - accounts.at < 60_000) return accounts.data
  const data = (await api("/v1/composio/accounts")).data ?? []
  accounts = { at: Date.now(), ws: state.ws, data }
  return data
}
/** an app's connection: "active", "expired" (only expired or failed ones), "waiting", or "missing" */
export async function statusOf(app, force = false) {
  return statusIn(await connections(force), app)
}
export function statusIn(conns, app) {
  const mine = conns.filter((a) => a.toolkit === (TOOLKIT[app] ?? app))
  return mine.some((a) => a.status === "active") ? "active" : mine.some((a) => a.status === "expired" || a.status === "failed") ? "expired" : mine.some((a) => a.status === "initiated") ? "waiting" : "missing"
}
/** an app's connection in a few words, for a hint under it */
export const statusWords = { active: "Connected", expired: "Expired: reconnect it", waiting: "Still connecting", missing: "Not connected" }
const FIX = { href: "#/settings", label: "Open Settings › Connected apps" }
/** what a dropdown says when an app's list can't come: missing, expired, or still connecting */
function connectionSay(app, st) {
  const n = nameOf(app)
  if (st === "missing") return { error: `${n} isn't connected`, fix: { ...FIX, text: `Connect ${n} in Settings, then refresh.` } }
  if (st === "expired") return { error: `The ${n} connection has expired`, fix: { ...FIX, label: "Reconnect it", text: `Its sign-in ran out. Reconnect ${n} in Settings, then refresh.` } }
  return { error: `${n} is still connecting`, fix: { text: "Finish signing in on its page, then refresh." } }
}

/* ---------- fetching ---------- */

/** an answer's items from JSON: a list of strings or of objects with a name (name, label, title) and an id */
function itemsIn(j) {
  const arr = Array.isArray(j) ? j : Array.isArray(j?.data) ? j.data : Array.isArray(j?.items) ? j.items : Array.isArray(j?.results) ? j.results : null
  if (!arr) throw new Error("That address didn't send back a list")
  return arr.flatMap((x) => {
    if (typeof x === "string" || typeof x === "number") return [{ id: String(x), name: String(x) }]
    const name = x?.name ?? x?.label ?? x?.title
    return typeof name === "string" && name.trim() ? [{ id: String(x.id ?? x.value ?? x.key ?? name), name: name.trim(), hint: typeof x.hint === "string" ? x.hint : undefined }] : []
  }).slice(0, 500)
}

/** a connected app's list from the API: its rows, grouped when it mixes kinds (Drive's shared drives and folders) */
async function fetchComposio(s, force) {
  const kind = kindOf(s)
  if (LISTS[s.app]?.[kind]) {
    const p = new URLSearchParams({ app: s.app, kind })
    if (s.parent) p.set("parent", s.parent)
    if (force) p.set("fresh", "1")
    let r
    try {
      r = await api(`/v1/composio/list?${p}`)
    } catch (e) {
      if (e.code === "connection_expired") return { items: [], ...connectionSay(s.app, "expired") }
      // connected without the permission the list needs (12-01: Drive's 403 shown as raw JSON)
      if (e.code === "connection_scopes") return { items: [], error: `${nameOf(s.app)} needs another permission`, fix: { ...FIX, label: "Reconnect it", text: `It's connected, but raea wasn't allowed to see what's in it. Reconnect ${nameOf(s.app)} and allow everything it asks for.` } }
      if (e.code === "not_connected") return { items: [], ...connectionSay(s.app, /still being connected/.test(e.message) ? "waiting" : "missing") }
      // an API from before the live lists: the boards a trigger's picker lists still come
      if (e.status === 404 && s.app === "trello" && kind === "boards") return fetchComposio({ ...s, list: "options" }, force)
      throw e
    }
    const kinds = new Set((r.data ?? []).map((x) => x.kind))
    const GROUP = { drive: "Shared drives", folder: "Folders" }
    return { items: (r.data ?? []).map((x) => ({ id: x.id, name: x.name, hint: x.hint, kind: x.kind, ...(kinds.size > 1 && GROUP[x.kind] ? { group: GROUP[x.kind] } : {}) })), at: r.fetched_at }
  }
  // the apps a trigger's picker lists, and Trello's boards on an API from before the live lists
  const st = await statusOf(s.app, true)
  if (st !== "active") return { items: [], ...connectionSay(s.app, st) }
  const r = await api(`/v1/composio/options/${TOOLKIT[s.app] ?? s.app}`)
  return { items: (r.data ?? []).map((x) => ({ id: x.id, name: x.name })) }
}

async function fetchRaw(s, force) {
  if (s.kind === "composio") return fetchComposio(s, force)
  if (s.kind === "url") {
    let res
    try { res = await fetchUrl(s.url, { headers: { accept: "application/json" } }) } catch { return { items: [], error: "Couldn't reach that address", fix: { text: "It may not allow other sites to read it (CORS), or it's offline." } } }
    if (!res.ok) return { items: [], error: `That address answered ${res.status}` }
    return { items: itemsIn(await res.json()) }
  }
  switch (s.list) {
    case "agents": return { items: ((await api("/v1/agents")).data ?? []).map((a) => ({ id: a.id, name: a.name, hint: a.primary ? "The workspace's agent" : (a.job ?? "").slice(0, 60) || undefined, look: a.look })) }
    case "boards": return { items: ((await api("/v1/triggers")).data ?? []).filter((t) => t.kind === "form" || t.kind === "board").map((t) => ({ id: t.id, name: t.name, app: t.kind === "board" ? t.watch?.app : undefined, hint: t.kind === "form" ? "Web form" : `From ${NAMES[t.watch?.app] ?? "a tool"}` })) }
    case "libraries": return { items: ((await api("/v1/libraries")).data ?? []).map((l) => ({ id: l.id, name: l.name, hint: `${l.items ?? 0} item${l.items === 1 ? "" : "s"}` })) }
    case "items": {
      const libs = Object.fromEntries((((await api("/v1/libraries")).data) ?? []).map((l) => [l.id, l.name]))
      return { items: ((await api("/v1/library?limit=500")).data ?? []).map((x) => ({ id: x.id, name: x.name && x.name !== "view" ? x.name : (x.url ?? x.id), hint: [libs[x.library], x.kind].filter(Boolean).join(" · "), group: libs[x.library] })) }
    }
    case "clients": return { items: ((await api("/v1/clients")).data ?? []).map((c) => ({ id: c.id, name: c.name, logo: c.logo || undefined })) }
    case "brands":
    case "products": {
      const all = ((await api("/v1/references/boards")).data ?? []).filter((b) => b.kind === "brand")
      const clients = Object.fromEntries((((await api("/v1/clients")).data) ?? []).map((c) => [c.id, c.name]))
      const under = (b) => b.parent && all.some((x) => x.id === b.parent)
      return { items: all.filter((b) => (s.list === "products" ? under(b) : !under(b))).map((b) => ({ id: b.id, name: b.name, logo: b.brand?.icon || b.brand?.logo || undefined, hint: clients[b.client] ?? undefined, group: clients[b.client] ?? undefined })) }
    }
    case "people": return { items: ((await api("/v1/settings/people")).data ?? []).map((p) => ({ id: p.email, name: p.name || p.email, hint: p.name ? p.email : p.role })) }
  }
  return { items: [], error: "Unknown list" }
}

/** a source's list as dropdown options ({ value, label, icon, hint }): value is the name (what an answer holds) unless
 *  by is "id". Kept for half an hour; force fetches it now. A failed fetch keeps the last list and says why. */
export async function list(s, { force = false, by = "label" } = {}) {
  const was = cached(s)
  const asOptions = (items) => items.map((x) => ({ ...x, value: by === "id" ? x.id : x.name, label: x.name }))
  if (!force && was && Date.now() - was.at < FRESH) return { items: asOptions(was.items), at: was.at }
  try {
    const r = await fetchRaw(s, force)
    if (r.error) return { items: was ? asOptions(was.items) : [], at: was?.at ?? Date.now(), error: r.error, fix: r.fix }
    const items = r.items.map((x) => dress(s, x))
    keep(s, items)
    return { items: asOptions(items), at: Date.now() }
  } catch (e) {
    const expired = /expired|unauthori[sz]ed|401|invalid.*token/i.test(e.message)
    return { items: was ? asOptions(was.items) : [], at: was?.at ?? Date.now(), error: expired ? "The connection has expired" : `Couldn't fetch the list: ${e.message}`, fix: expired ? { ...FIX, label: "Reconnect it" } : undefined }
  }
}
/** a loader for select.js's `load` */
export const loader = (s, by = "label") => (force) => list(s, { force, by })

/** a loader for a tool's places (a library sync's folder or channel), picked by id: each option carries its path in
 *  the tool's words ("Inkwhorl UA › 02 Games", "#general"), and a folder can be gone into (select.js drill) */
export function placeLoader(app) {
  const kind = PLACES[app]
  if (!kind) return null
  return async (force, at) => {
    const s = { kind: "composio", app, list: kind === firstKind(app) ? undefined : kind, ...(at ? { parent: at.id } : {}) }
    const r = await list(s, { force, by: "id" })
    const into = !!LISTS[app]?.[kind]?.into
    return { ...r, items: r.items.map((x) => ({ ...x, into, path: pathOf(app, x, at) })) }
  }
}
/** what can be made in a tool's place list, in its own words: where: it goes in the place gone into (else at the top,
 *  called top); topOnly: only at the top (a shared drive isn't inside anything). Frame.io projects aren't made here:
 *  making one needs a Frame.io workspace, which nothing lists yet. */
const MAKES = {
  drive: [
    { kind: "folders", noun: "folder", where: true, top: "My Drive", placeholder: "Folder name" },
    { kind: "drives", noun: "shared drive", topOnly: true, placeholder: "Shared drive name", say: "Your Google Workspace has to let you make shared drives." },
  ],
  dropbox: [{ kind: "folders", noun: "folder", where: true, placeholder: "Folder name" }],
  box: [{ kind: "folders", noun: "folder", where: true, top: "All Files", placeholder: "Folder name" }],
  slack: [{ kind: "channels", noun: "channel", placeholder: "channel-name", say: "A public channel. Slack names are lower case, with dashes for spaces." }],
}
/** what select.js's `create` lists for a tool's places (null: nothing can be made there): each made one is picked as
 *  if it had been chosen from the list */
export function placeMaker(app) {
  const m = MAKES[app]
  if (!m) return null
  return (at) => m.filter((x) => !(x.topOnly && at)).map((x) => ({
    key: x.kind,
    label: x.where ? `New ${x.noun} in ${at ? at.label : (x.top ?? nameOf(app))}` : `New ${x.noun}`,
    say: x.say ?? (x.where ? `It goes in ${at ? at.label : (x.top ?? `your ${nameOf(app)}`)}.` : undefined),
    placeholder: x.placeholder,
    make: (name) => makePlace(app, x.kind, name, at),
  }))
}
/** a new place made in the tool (POST /v1/composio/list), as placeLoader's options are; it joins the kept list */
export async function makePlace(app, kind, name, at = null) {
  const body = { app, kind, name, ...(at ? { parent: at.id, parent_name: at.label } : {}), ...(app === "dropbox" && at?.hint?.startsWith("/") ? { parent_path: at.hint } : {}) }
  let r
  try {
    r = await api("/v1/composio/list", { method: "POST", body: JSON.stringify(body) })
  } catch (e) {
    if (e.code === "connection_expired") throw new Error(`The ${nameOf(app)} connection has expired. Reconnect it in Settings, then try again.`)
    if (e.status === 404) throw new Error(`raea can't make ${nameOf(app)} places yet. Make it in ${nameOf(app)}, then refresh the list.`)
    throw e
  }
  const x = r.data
  if (!x?.id) throw new Error(`${nameOf(app)} didn't say what it made. Refresh the list to find it.`)
  // the kept list it was made in has it from now on, where the list puts its kind (Drive's shared drives lead)
  const s = { kind: "composio", app, list: PLACES[app] === firstKind(app) ? undefined : PLACES[app], ...(at ? { parent: at.id } : {}) }
  const was = cached(s)
  if (was) {
    const GROUP = { drive: "Shared drives", folder: "Folders" }
    const grouped = was.items.some((y) => y.group)
    const row = { id: x.id, name: x.name, hint: x.hint, kind: x.kind, ...(grouped && GROUP[x.kind] ? { group: GROUP[x.kind] } : {}) }
    const rest = was.items.filter((y) => y.id !== x.id)
    const i = rest.findIndex((y) => y.kind === x.kind)
    rest.splice(i < 0 ? (x.kind === "drive" ? 0 : rest.length) : i, 0, row)
    try { localStorage.setItem(cacheKey(s), JSON.stringify({ at: was.at, items: rest.map(({ icon: _i, ...y }) => y) })) } catch {}
  }
  const into = !!LISTS[app]?.[PLACES[app]]?.into
  return { id: x.id, name: x.name, hint: x.hint, kind: x.kind, value: x.id, label: x.name, icon: logo(app, 15), into, path: pathOf(app, x, at) }
}
/** a place's path: inside a place gone into, that place's path and its name; a Dropbox folder's own path; a Drive
 *  folder under the folder its hint names ("In Inkwhorl UA") */
function pathOf(app, x, at) {
  if (at) return `${at.path ?? at.label} › ${x.name}`
  if (app === "dropbox" && x.hint?.startsWith("/")) return x.hint.slice(1).split("/").join(" › ")
  if (app === "drive" && /^In /.test(x.hint ?? "")) return `${x.hint.slice(3)} › ${x.name}`
  return x.name
}

/* ---------- choosing a source ---------- */

/** the list of sources, as a dropdown under an element: resolves a source, "typed" (back to typing them in), or null */
export async function pickSource(anchor, current = null) {
  const conns = await connections().catch(() => [])
  const hint = (app) => statusWords[statusIn(conns, app)]
  const lists = Object.entries(LISTS).flatMap(([app, kinds]) => Object.entries(kinds).map(([kind, k]) => ({ app, kind, ...k })))
  const options = [
    { value: "typed", label: "Typed in", icon: icon("edit", 15), hint: "The options you write here", group: "Options" },
    ...lists.map((l) => ({ value: `composio:${l.app}${l.kind === firstKind(l.app) ? "" : `/${l.kind}`}`, label: `${nameOf(l.app)} ${l.what.toLowerCase()}${l.within ? ` on a ${l.within.replace(/s$/, "")}…` : ""}`, icon: logo(l.app, 15), hint: hint(l.app), group: "From a connection" })),
    ...Object.entries(OPTIONS).map(([app, what]) => ({ value: `composio:${app}`, label: `${nameOf(app)} ${what.toLowerCase()}`, icon: logo(app, 15), hint: hint(app), group: "From a connection" })),
    ...Object.entries(OWN).map(([k, x]) => ({ value: `raea:${k}`, label: x.name, icon: icon(x.icon, 15), hint: x.hint, group: "From raea" })),
    { value: "url", label: "A URL that returns JSON…", icon: icon("link", 15), hint: "A list, or { data: [...] }, with names", group: "Anything else" },
  ]
  const now = current?.kind === "composio" ? keyOf({ ...current, parent: undefined }) : current ? keyOf(current) : "typed"
  const v = await pick(anchor, { options, value: now, search: true, label: "Where its options come from" })
  if (!v) return null
  if (v === "typed") return "typed"
  if (v === "url") {
    const { ask } = await import("/ui.js")
    const url = await ask({ title: "Options from a URL", body: "An address that returns JSON: a list of names, or objects with a name (and an id), or { data: [...] }. It's read from this browser, so it must allow that (CORS).", input: "line", value: current?.kind === "url" ? current.url : "", placeholder: "https://example.com/games.json", ok: "Use it" })
    if (!url) return null
    if (!/^https?:\/\/\S+$/.test(url)) return null
    return { kind: "url", url }
  }
  const s = fromKey(v)
  // a list inside something (a board's lists, a base's tables): which one, picked from its own live list
  const within = s?.kind === "composio" ? LISTS[s.app]?.[kindOf(s)]?.within : null
  if (!within) return s
  const parents = { kind: "composio", app: s.app, ...(within === firstKind(s.app) ? {} : { list: within }) }
  const parent = await pick(anchor, { load: (force) => list(parents, { force, by: "id" }), value: current?.parent ?? null, label: `Which ${within.replace(/s$/, "")}`, title: `Which ${within.replace(/s$/, "")}? Its ${kindOf(s)} are listed next`, note: describe(parents).label, empty: `No ${within} found` })
  return parent ? { ...s, parent } : null
}

/** a line under a synced list: "Trello boards · 18 · fetched 3 min ago" */
export function syncedLine(s, r) {
  const d = describe(s)
  return [d.label, r?.items ? `${r.items.length} item${r.items.length === 1 ? "" : "s"}` : "", r?.at ? `fetched ${since(r.at)}` : ""].filter(Boolean).join(" · ")
}
