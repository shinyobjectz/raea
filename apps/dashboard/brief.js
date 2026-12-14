// The brief, attached any of three ways (Shane, 11-23: "uploading a brief or linking to one allow for inline search
// across connections or libraries"): dropped or uploaded (into the workspace's Main library, POST /v1/library/upload,
// then its signed link, as a public form files one), a link pasted, or found as it's typed: the library's files by name
// (GET /v1/library?q=) and by meaning (/v1/search?scope=library), and the places raea can list in each connected app
// (GET /v1/composio/list?q=: Drive folders and shared drives, Notion databases, Trello boards, Airtable bases, Box and
// Dropbox folders). Composio's lists are of places, not files, so a single Drive doc or Notion page is pasted as a link.
// Empty, it's a drop card (drop it here, or search, and the places it searches); focused or typed in, it's the search.
// The results float over the form below rather than pushing it down (sheet.js floating).
//   briefField({ label, required, hint, write, value }) -> a sheet field (sheet.js field) whose value is
//     { text, links: [{ name, url }] }, plus draft() and dispose() (an upload still going is stopped when its step goes)
//   write: a box for the brief as text too ("Paste or write it"), and text pasted into the search goes there: a brief
//     copied from an email or a doc is pasted, not searched for (11-29, Shane: "Option to c/p the brief at this stage")
//   keep: { libraries, library } where an upload is kept (11-23, Shane: "if we upload files it goes to a library so they
//     don't get lost"): picked under the list, the workflow's client's library by default; the API files each upload
//     with its project and client once the project is made (account.ts fileUploads)
//   A Drive, Dropbox or Box folder found in the search can be synced too ("syncing from a connected source directly"):
//     on by default, its row says so; value.syncs: [{ app, path, ref }] for the caller to add to the library and run
import { icon, logo } from "/ui.js"
import { pick } from "/select.js"
import { tookEscape, release, floating } from "/sheet.js"
import { api, state, BASE, LOCAL, authHeader } from "/app.js"
import { connections } from "/sources.js"

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c])
const MAX = 100 * 1024 * 1024 // the Worker's upload limit (index.ts MAX_UPLOAD)

/** the apps whose places open at an address made from their id; the rest (Slack channels, Frame.io) can't be linked */
const OPEN = {
  drive: (x) => `https://drive.google.com/drive/folders/${encodeURIComponent(x.id)}`,
  notion: (x) => `https://www.notion.so/${x.id.replace(/-/g, "")}`,
  trello: (x) => `https://trello.com/b/${encodeURIComponent(x.id)}`,
  airtable: (x) => `https://airtable.com/${encodeURIComponent(x.id)}`,
  box: (x) => `https://app.box.com/folder/${encodeURIComponent(x.id)}`,
  dropbox: (x) => (x.hint?.startsWith("/") ? `https://www.dropbox.com/home${x.hint.split("/").map(encodeURIComponent).join("/")}` : null),
}
const NAME = { drive: "Google Drive", notion: "Notion", trello: "Trello", airtable: "Airtable", box: "Box", dropbox: "Dropbox" }
const TOOLKIT = { googledrive: "drive" }
const NOUN = { folder: "Folder", drive: "Shared drive", database: "Database", board: "Board", base: "Base" }
/** a pasted link's tool and a name for it, by its address */
const KNOWN = [
  [/docs\.google\.com\/document/, "drive", "Google Doc"], [/docs\.google\.com\/presentation/, "drive", "Google Slides"],
  [/docs\.google\.com\/spreadsheets/, "drive", "Google Sheet"], [/drive\.google\.com/, "drive", "Drive file"],
  [/notion\.(so|site)/, "notion", "Notion page"], [/dropbox\.com/, "dropbox", "Dropbox file"], [/box\.com/, "box", "Box file"],
  [/frame\.io/, "frameio", "Frame.io"], [/trello\.com/, "trello", "Trello"], [/airtable\.com/, "airtable", "Airtable"],
  [/slack\.com/, "slack", "Slack"], [/github\.com/, "github", "GitHub"],
]
const linkish = (v) => /^https?:\/\/\S+$/i.test(v) || /^[a-z0-9-]+(\.[a-z0-9-]+)+\/\S*$/i.test(v)
const asUrl = (v) => (/^https?:\/\//i.test(v) ? v : `https://${v}`)
function linkFacts(url) {
  const k = KNOWN.find(([re]) => re.test(url))
  let host = url
  try { const u = new URL(url); host = u.hostname.replace(/^www\./, "") + (u.pathname.length > 1 ? u.pathname.replace(/\/$/, "").slice(0, 28) + (u.pathname.length > 28 ? "…" : "") : "") } catch {}
  return { app: k?.[1] ?? null, name: k?.[2] ?? host, sub: host }
}
const typeIcon = (t) => icon({ image: "image", video: "play", audio: "play", link: "link" }[t] ?? "file", 16)
const typeName = (t) => ({ image: "Image", video: "Video", audio: "Audio", link: "Link", doc: "Document", document: "Document", pdf: "PDF" })[t] ?? "File"
const size = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(n > 10485760 ? 0 : 1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)

const IDLE = "Drop the brief, or search", IDLE_TEXT = "Drop the brief, paste it, or search", SEARCH = "Search or paste a link"

const SYNCS = new Set(["drive", "dropbox", "box"]) // the places a library sync can bring files in from (sync-run.ts)

export function briefField({ label = "Brief", required = false, hint = "", write = false, value = null, keep = null } = {}) {
  const text = value?.text ?? ""
  style()
  const w = document.createElement("div")
  w.className = "sh-f brf"
  const id = `brf${Math.random().toString(36).slice(2, 8)}`
  w.innerHTML = `<label class="sh-l" for="${id}"><span></span>${required ? "" : "<em>Optional</em>"}</label>
    <div class="brf-bar"><span class="brf-s"><i class="brf-s1">${icon("search", 15)}</i><i class="brf-s2">${icon("file", 16)}</i></span>
      <input id="${id}" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="${id}-r" autocomplete="off" spellcheck="false" placeholder="${SEARCH}">
      <span class="brf-srcs" aria-hidden="true"></span>
      <button type="button" class="brf-up" title="Upload a file" aria-label="Upload">${icon("upload", 15)}<span>Upload</span></button><input type="file" multiple hidden></div>
    <ul class="brf-list" hidden></ul>
    ${keep?.libraries ? `<div class="brf-ft"><div class="brf-ft-h"><span>Footage and assets from</span><small class="brf-ft-s" aria-live="polite"></small></div><div class="brf-ft-l"><button type="button" class="brf-ft-add">${icon("plus", 13)}<span>Add a library or folder</span></button></div></div>` : ""}
    ${write ? `<button type="button" class="brf-write">Paste or write it</button><textarea class="sh-in brf-text" rows="3" placeholder="Paste or write the brief" hidden></textarea>` : ""}
    <small class="sh-h"></small>`
  w.querySelector(".sh-l span").textContent = label
  const bar = w.querySelector(".brf-bar"), q = w.querySelector(`#${id}`), list = w.querySelector(".brf-list")
  const res = document.createElement("div")
  res.className = "brf-res"
  res.id = `${id}-r`
  res.setAttribute("role", "listbox")
  const fl = floating(bar, res, { match: true })
  const fileIn = w.querySelector("input[type=file]"), hintEl = w.querySelector(".sh-h"), txt = w.querySelector(".brf-text")
  const say = (m) => { w.classList.toggle("bad", !!m); hintEl.textContent = m || hint; hintEl.hidden = !hintEl.textContent; return m || null }
  say(null)
  const showText = () => { txt.hidden = false; w.querySelector(".brf-write").hidden = true }
  if (txt) {
    txt.value = text
    const wb = w.querySelector(".brf-write")
    wb.onclick = () => { showText(); txt.focus() }
    if (text) showText()
    txt.addEventListener("input", () => { txt.style.height = "auto"; txt.style.height = `${Math.min(txt.scrollHeight + 2, 260)}px` })
  }

  let library = value?.library ?? keep?.library ?? keep?.libraries?.[0]?.id ?? null
  /* ---------- where its footage is (12-02) ----------
     The places the project's footage and assets come from (footage.ts): a library, or a folder in one (a sync's folder
     too). Its client's library to start; the brief, once it's attached or written, is read for the places it points
     to (POST /v1/libraries/footage), which take the starting one's place; a link pasted that a library already holds
     says so and isn't synced again. Picked by hand from Add: every library and every folder with files in it. */
  const ft = w.querySelector(".brf-ft")
  let places = [] // { library, folder, name, by: "default" | "brief" | "link" | "you", why? }
  const dismissed = new Set() // places taken off by hand: a later reading doesn't put them back
  const pkey = (p) => `${p.library}/${p.folder ?? ""}`
  let opts = null
  const loadOpts = async () => (opts ??= await api("/v1/libraries/footage").then((j) => j.data ?? [], () => []))
  // a deep folder is its library and its last two folders ("The Sudsmarrow › … › Finished videos › Angle 2"); two that
  // read the same that way (two rounds of a shoot) are said in full
  const shortOf = (p) => { const segs = (p.name ?? "").split(" › "); return segs.length > 3 ? [segs[0], "…", ...segs.slice(-2)].join(" › ") : p.name }
  const drawPlaces = () => {
    if (!ft) return
    const l = ft.querySelector(".brf-ft-l"), add = l.querySelector(".brf-ft-add")
    l.querySelectorAll(".brf-chip").forEach((c) => c.remove())
    for (const p of places) {
      const c = document.createElement("span")
      c.className = `brf-chip${p.by === "brief" || p.by === "link" ? " sug" : ""}`
      c.title = p.why ? `${p.name}\n${p.why}` : p.name
      c.innerHTML = `<i>${p.by === "brief" ? icon("sparkles", 13) : icon(p.folder ? "folder" : "layers", 13)}</i><b></b>${p.files != null ? `<small>${p.files}</small>` : ""}<button type="button" aria-label="Remove">${icon("close", 11)}</button>`
      c.querySelector("b").textContent = shortOf(p) === shortOf(places.find((q) => q !== p && shortOf(q) === shortOf(p)) ?? {}) ? p.name : shortOf(p)
      c.querySelector("button").onclick = () => { places = places.filter((x) => x !== p); dismissed.add(pkey(p)); placed() }
      add.before(c)
    }
    add.querySelector("span").textContent = places.length ? "Add" : "Add a library or folder"
  }
  // uploads go in the first place's library (the library's top: each is filed with the project once it's made)
  const placed = () => { library = places[0]?.library ?? keep?.library ?? keep?.libraries?.[0]?.id ?? null; drawPlaces(); changed() }
  const sayFt = (m) => { const e = ft?.querySelector(".brf-ft-s"); if (e) e.textContent = m || "" }
  if (ft) {
    const start = value?.footage ?? (library ? [{ library, folder: null, name: keep.libraries.find((l) => l.id === library)?.name ?? "Library", by: "default" }] : [])
    places = start.map((p) => ({ ...p }))
    drawPlaces()
    ft.querySelector(".brf-ft-add").onclick = async (e) => {
      const btn = e.currentTarget
      const all = await loadOpts()
      const libName = (id) => all.find((o) => o.library === id && !o.folder)?.name ?? ""
      const v = await pick(btn, {
        title: "Where's the footage?", multi: true, value: places.map(pkey),
        note: "Pick a whole library, or the folders in it",
        options: all.map((o) => ({ value: pkey(o), label: o.folder ? o.name.split(" › ").slice(1).join(" › ") : `All of ${o.name}`, group: libName(o.library), icon: o.synced ? logo(o.synced, 15) : icon(o.folder ? "folder" : "layers", 15), hint: `${o.files} file${o.files === 1 ? "" : "s"}${o.indexed ? `, ${o.indexed} indexed` : ""}` })),
      })
      if (!v) return
      const keepIt = places.filter((p) => v.includes(pkey(p)))
      for (const p of places) if (!v.includes(pkey(p))) dismissed.add(pkey(p))
      for (const k of v) if (!keepIt.some((p) => pkey(p) === k)) { const o = all.find((x) => pkey(x) === k); if (o) keepIt.push({ library: o.library, folder: o.folder, name: o.name, files: o.files, by: "you" }) }
      places = keepIt
      placed()
    }
  }
  // the brief read for where its footage is: after it changes and settles, once per change
  let readSig = "", readTimer = 0, reading = 0
  const readBrief = () => {
    if (!ft) return
    clearTimeout(readTimer)
    readTimer = setTimeout(async () => {
      const g = get()
      const sig = JSON.stringify([g.text.slice(0, 4000), g.links.map((l) => l.url)])
      if (sig === readSig || (!g.text && !g.links.length)) return
      readSig = sig
      const n = ++reading
      sayFt("Reading the brief…")
      try {
        const r = await api("/v1/libraries/footage", { method: "POST", body: JSON.stringify({ text: g.text, links: g.links }) })
        if (n !== reading) return
        // a link a library already holds: said on its row, and not synced again
        for (const k of r.known ?? []) {
          const x = items.find((y) => y.url === k.url)
          if (!x) continue
          x.sub = k.says
          if (x.place) { delete x.place; delete x.sync }
          x.draw()
        }
        const fresh = (r.suggested ?? []).filter((s) => !dismissed.has(pkey(s)) && !places.some((p) => pkey(p) === pkey(s)))
        if (fresh.length) places = [...places.filter((p) => p.by !== "default"), ...fresh]
        // a folder picked from the brief stands for its library: the whole library isn't listed beside it
        places = places.filter((p) => p.folder || p.by === "you" || !places.some((q) => q !== p && q.library === p.library && q.folder))
        placed()
        sayFt(fresh.length ? (fresh.some((s) => s.by === "brief") ? "Picked from the brief" : "Picked from the link") : "")
      } catch {
        if (n === reading) sayFt("")
      }
    }, 700)
  }
  w.addEventListener("input", readBrief)

  /* ---------- what's attached ---------- */
  const items = [] // { name, url, sub, mark, state: "up" | "ok" | "bad", p, el }
  // an attachment added or taken away is work the sheet keeps (it asks before it's discarded)
  const changed = () => w.dispatchEvent(new Event("input", { bubbles: true }))
  const drawList = () => {
    list.hidden = !items.length
    list.replaceChildren(...items.map((x) => x.el))
    idle()
  }
  const add = (x) => {
    if (x.url && items.some((y) => y.url === x.url)) return
    const li = document.createElement("li")
    li.className = "brf-item"
    x.el = li
    x.draw = () => {
      li.className = `brf-item ${x.state}`
      li.innerHTML = `<span class="brf-ic">${x.mark}</span><span class="brf-n">${x.url ? `<a target="_blank" rel="noopener"></a>` : `<b></b>`}<small></small>${x.state === "up" ? `<i class="brf-p" style="--p:${Math.round((x.p ?? 0) * 100)}%"></i>` : ""}</span><button type="button" class="brf-x" aria-label="Remove">${icon("close", 13)}</button>`
      const n = li.querySelector("a, b")
      n.textContent = x.name
      if (x.url) n.href = x.url
      li.querySelector("small").textContent = x.state === "up" ? `Uploading · ${Math.round((x.p ?? 0) * 100)}%` : x.state === "bad" ? x.error : x.sub
      if (x.sync !== undefined) {
        const t = document.createElement("button")
        t.type = "button"
        t.className = "brf-sync"
        t.setAttribute("aria-pressed", String(x.sync))
        t.title = x.sync ? "Its files are copied into the library, and kept in step" : "Only linked: its files stay where they are"
        t.innerHTML = `${icon("refresh", 13)}<span>${x.sync ? "Syncing its files" : "Sync its files"}</span>`
        t.onclick = () => { x.sync = !x.sync; x.draw(); changed() }
        li.querySelector(".brf-x").before(t)
      }
      li.querySelector(".brf-x").onclick = () => { x.abort?.(); items.splice(items.indexOf(x), 1); drawList(); changed(); q.focus() }
    }
    x.draw()
    items.push(x)
    drawList()
    changed()
    say(null)
    return x
  }

  /* ---------- uploads: picked, or dropped anywhere on the step ---------- */
  const uploadAll = (files) => { for (const f of files) upload(f) }
  function upload(file) {
    const x = add({ name: file.name, sub: size(file.size), mark: icon("file", 16), state: "up", p: 0 })
    if (file.size > MAX) { Object.assign(x, { state: "bad", error: "Over 100 MB: link it instead" }); return x.draw() }
    const r = new XMLHttpRequest()
    x.abort = () => r.abort()
    r.open("POST", `${BASE}/v1/library/upload`)
    r.withCredentials = !LOCAL
    if (state.ws) r.setRequestHeader("x-raea-workspace", state.ws)
    if (!LOCAL) r.setRequestHeader("x-requested-with", "raea-studio")
    if (authHeader()) r.setRequestHeader("authorization", authHeader())
    let last = 0
    r.upload.onprogress = (e) => { if (!e.lengthComputable) return; x.p = e.loaded / e.total; if (performance.now() - last > 80) { last = performance.now(); x.draw() } }
    r.onload = () => {
      x.abort = null
      let j = {}
      try { j = JSON.parse(r.responseText) } catch {}
      if (r.status >= 300 || !j.src) Object.assign(x, { state: "bad", error: `Couldn't upload it: ${j?.error?.message ?? r.status}` })
      else Object.assign(x, { state: "ok", url: j.src, name: j.name ?? file.name, sub: `In ${keep?.libraries?.find((l) => l.id === library)?.name ?? "the library"} · ${size(file.size)}`, mark: typeIcon(j.type) })
      x.draw()
    }
    r.onerror = () => { Object.assign(x, { state: "bad", error: "Couldn't upload it: the connection dropped" }); x.draw() }
    const fd = new FormData()
    fd.append("file", file)
    if (library) fd.append("library", library)
    r.send(fd)
  }
  w.querySelector(".brf-up").onclick = () => fileIn.click()
  fileIn.onchange = () => { uploadAll([...fileIn.files]); fileIn.value = "" }
  // the whole step takes a drop, once the field is on it
  requestAnimationFrame(() => {
    const host = w.closest(".sh-step") ?? w
    let depth = 0
    const files = (e) => [...(e.dataTransfer?.types ?? [])].includes("Files")
    host.addEventListener("dragenter", (e) => { if (!files(e)) return; e.preventDefault(); depth++; w.classList.add("drop") })
    host.addEventListener("dragover", (e) => { if (!files(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = "copy" })
    host.addEventListener("dragleave", () => { if (--depth <= 0) { depth = 0; w.classList.remove("drop") } })
    host.addEventListener("drop", (e) => { if (!files(e)) return; e.preventDefault(); depth = 0; w.classList.remove("drop"); uploadAll([...e.dataTransfer.files]) })
  })

  /* ---------- the search ---------- */
  let rows = [], on = -1, timer = 0, seq = 0, libs = null, recent = null
  const open = (v) => { v ? fl.show() : fl.hide(); q.setAttribute("aria-expanded", String(v)) }
  /** empty and not in use: the drop card; otherwise the search bar */
  const idle = () => {
    const on = !items.length && !q.value && document.activeElement !== q
    w.classList.toggle("idle", on)
    q.placeholder = on ? (txt ? IDLE_TEXT : IDLE) : SEARCH
  }
  // the places it searches, shown on the drop card: the library, then each connected app it can look in
  searchable().then((apps) => { w.querySelector(".brf-srcs").innerHTML = [icon("layers", 14), ...apps.map((a) => logo(a, 14))].map((m) => `<i>${m}</i>`).join("") })
  const pickRow = (r) => {
    if (!r) return
    if (r.fix) { release(); location.hash = "#/settings"; return }
    if (r.later) return
    add({ name: r.name, url: r.url, sub: r.sub, mark: r.mark, state: "ok", ...(r.place ? { place: r.place, sync: true } : {}) })
    q.value = ""
    open(false)
    q.focus()
  }
  /** groups: [{ head, rows: [{ name, sub, mark, url, wait?, fix? }] }] */
  let lead = false // a typed search: its first row is the one Enter takes
  const draw = (groups, said = "") => {
    rows = groups.flatMap((g) => g.rows.filter((r) => !r.wait))
    if (on >= rows.length) on = rows.length - 1
    if (lead && on < 0 && rows.length) on = rows.findIndex((r) => !r.fix)
    let n = 0
    res.innerHTML = (said ? `<p class="brf-say">${esc(said)}</p>` : "") + groups.filter((g) => g.rows.length).map((g) => `${g.head ? `<div class="brf-g">${esc(g.head)}</div>` : ""}${g.rows.map((r) => r.wait
      ? `<div class="brf-row wait"><i class="brf-spin"></i><span class="brf-n"><b>${esc(r.name)}</b></span></div>`
      : `<div class="brf-row${r.fix ? " fix" : ""}" role="option" id="${id}-o${n}" data-i="${n}" aria-selected="${n++ === on}"><span class="brf-ic">${r.mark}</span><span class="brf-n"><b>${esc(r.show ?? r.name)}</b>${r.sub ? `<small>${esc(r.sub)}</small>` : ""}</span>${r.fix ? `<span class="brf-go">${esc(r.fix)}</span>` : `<kbd class="brf-k">↵</kbd>`}</div>`).join("")}`).join("")
    q.setAttribute("aria-activedescendant", on >= 0 ? `${id}-o${on}` : "")
    open(!!res.innerHTML)
  }
  res.addEventListener("pointerdown", (e) => e.preventDefault()) // the search keeps focus
  res.addEventListener("click", (e) => { const r = e.target.closest("[data-i]"); if (r) pickRow(rows[+r.dataset.i]) })
  res.addEventListener("pointermove", (e) => { const r = e.target.closest("[data-i]"); if (r && +r.dataset.i !== on) { on = +r.dataset.i; res.querySelectorAll("[data-i]").forEach((x) => x.setAttribute("aria-selected", String(+x.dataset.i === on))) } })

  const libName = (lid) => libs?.find((l) => l.id === lid)?.name ?? ""
  // a linked item wears its tool's logo (a Google Doc, a Notion page); a file its kind's icon
const libRow = (i) => { const app = i.url ? linkFacts(i.url).app : null; return { name: i.name, sub: [typeName(i.type), libName(i.library)].filter(Boolean).join(" · "), mark: app ? logo(app, 16) : typeIcon(i.type), url: i.src ?? i.url, id: i.id } }
  async function searchable() {
    const conns = await connections().catch(() => [])
    return [...new Set(conns.filter((a) => a.status === "active").map((a) => TOOLKIT[a.toolkit] ?? a.toolkit))].filter((a) => OPEN[a])
  }
  // each app's places for a query, asked once per sheet (each ask can be three upstream pages)
  const placesSeen = new Map()
  const placesOf = (app, v) => {
    const k = `${app}|${v.toLowerCase()}`
    if (!placesSeen.has(k)) placesSeen.set(k, api(`/v1/composio/list?app=${app}&q=${encodeURIComponent(v)}`).then((j) => j.data ?? []).catch((e) => { placesSeen.delete(k); throw e }))
    return placesSeen.get(k)
  }
  const connectRow = (apps) => (apps.length ? [] : [{ name: "Search Drive, Notion and Dropbox here too", sub: "Connect them in Settings", mark: `<span class="brf-logos">${["drive", "notion", "dropbox"].map((a) => logo(a, 14)).join("")}</span>`, fix: "Connect" }])

  async function suggest() {
    // nothing typed yet: the library's latest files, and the apps that can be searched
    const my = ++seq
    if (!libs) libs = await api("/v1/libraries").then((j) => j.data ?? []).catch(() => [])
    if (!recent) recent = await api("/v1/library").then((j) => (j.data ?? []).sort((a, b) => b.created_at - a.created_at).slice(0, 4)).catch(() => [])
    const apps = await searchable()
    if (my !== seq || q.value.trim() || document.activeElement !== q) return
    on = -1
    lead = false
    draw([{ head: recent.length ? "Recent in the library" : "", rows: recent.map(libRow) }, { head: "", rows: connectRow(apps) }])
  }
  async function search(v) {
    const my = ++seq
    lead = true
    const groups = []
    if (linkish(v)) { const url = asUrl(v); const f = linkFacts(url); groups.push({ head: "", rows: [{ name: f.name, show: `Link this ${f.app ? f.name : "page"}`, sub: f.sub, mark: f.app ? logo(f.app, 16) : icon("link", 16), url }] }) }
    if (linkish(v)) { on = 0; return draw(groups) }
    const lib = { head: "Library", rows: [{ wait: true, name: "Looking in the library…" }] }
    groups.push(lib)
    // the apps are asked from two letters on: one letter matches too much to be worth their round trips
    const apps = v.length >= 2 ? await searchable() : []
    const per = apps.map((a) => ({ app: a, g: { head: NAME[a], rows: [{ wait: true, name: `Looking in ${NAME[a]}…` }] } }))
    groups.push(...per.map((p) => p.g))
    on = 0
    draw(groups)
    const redraw = () => {
      if (my !== seq) return
      const any = groups.some((g) => g.rows.some((r) => !r.wait))
      const waiting = groups.some((g) => g.rows.some((r) => r.wait))
      draw(any || waiting ? groups : [{ head: "", rows: v.length >= 2 ? connectRow(apps) : [] }], any || waiting ? "" : `Nothing called “${v}”. Paste a link, or upload it.`)
    }
    // the library: by name first, then by meaning for what the name misses
    if (!libs) libs = await api("/v1/libraries").then((j) => j.data ?? []).catch(() => [])
    const named = await api(`/v1/library?q=${encodeURIComponent(v)}`).then((j) => j.data ?? []).catch(() => [])
    lib.rows = named.slice(0, 5).map(libRow)
    redraw()
    api(`/v1/search?scope=library&q=${encodeURIComponent(v)}`).then(async (j) => {
      const hits = (j.data ?? []).filter((h) => h.match && !lib.rows.some((r) => r.id === h.id)).slice(0, Math.max(0, 5 - lib.rows.length))
      const more = (await Promise.all(hits.map((h) => api(`/v1/library/${h.id}`).catch(() => null)))).filter(Boolean)
      if (my !== seq || !more.length) return
      lib.rows = [...lib.rows, ...more.map(libRow)]
      redraw()
    }).catch(() => {})
    // each connected app's places, as they come
    for (const p of per) placesOf(p.app, v).then((data) => {
      p.g.rows = data.map((x) => ({ x, url: OPEN[p.app](x) })).filter((r) => r.url).slice(0, 5).map(({ x, url }) => ({ name: x.name, sub: [NOUN[x.kind] ?? "", x.hint && !x.hint.startsWith("/") ? x.hint : ""].filter(Boolean).join(" · "), mark: logo(p.app, 16), url, ...(SYNCS.has(p.app) && (x.kind === "folder" || x.kind === "drive" || !x.kind) ? { place: { app: p.app, path: x.hint?.startsWith("/") ? x.hint : x.name, ref: x.id } } : {}) }))
    }).catch(() => { p.g.rows = [] }).finally(redraw)
  }
  q.addEventListener("input", () => {
    clearTimeout(timer)
    const v = q.value.trim()
    if (!v) { seq++; return suggest() }
    timer = setTimeout(() => search(v), linkish(v) ? 0 : 320)
  })
  q.addEventListener("focus", () => { idle(); if (!q.value.trim()) suggest() })
  q.addEventListener("blur", () => setTimeout(() => { if (document.activeElement !== q) { open(false); idle() } }, 120))
  // the drop card is one target: a click anywhere on it starts the search
  bar.addEventListener("mousedown", (e) => { if (w.classList.contains("idle") && !e.target.closest(".brf-up")) { e.preventDefault(); q.focus() } })
  q.addEventListener("keydown", (e) => {
    const move = { ArrowDown: 1, ArrowUp: -1 }[e.key]
    if (move && fl.on && rows.length) {
      e.preventDefault()
      on = (on + move + rows.length) % rows.length
      res.querySelectorAll("[data-i]").forEach((x) => x.setAttribute("aria-selected", String(+x.dataset.i === on)))
      res.querySelector(`[data-i="${on}"]`)?.scrollIntoView({ block: "nearest" })
      q.setAttribute("aria-activedescendant", `${id}-o${on}`)
    } else if (e.key === "Enter") {
      const v = q.value.trim()
      if (fl.on && rows[on]) { e.preventDefault(); pickRow(rows[on]) }
      else if (linkish(v)) { e.preventDefault(); pickRow({ ...linkFacts(asUrl(v)), url: asUrl(v), mark: icon("link", 16) }) }
      else if (v) e.preventDefault()
    } else if (e.key === "Escape" && (fl.on || q.value)) {
      e.preventDefault()
      tookEscape()
      if (!fl.on) q.value = ""
      open(false)
    }
  })
  // a link pasted on its own is attached at once; a brief's text (more than a line, or a long one) goes in its box
  q.addEventListener("paste", (e) => {
    const v = (e.clipboardData?.getData("text") ?? "").trim()
    if (!q.value.trim() && /^https?:\/\/\S+$/i.test(v)) { e.preventDefault(); const f = linkFacts(v); pickRow({ name: f.name, sub: f.sub, mark: f.app ? logo(f.app, 16) : icon("link", 16), url: v }) }
    else if (txt && !q.value.trim() && (v.includes("\n") || v.length > 80)) {
      e.preventDefault()
      open(false)
      showText()
      txt.value = txt.value.trim() ? `${txt.value.trimEnd()}\n\n${v}` : v
      txt.dispatchEvent(new Event("input", { bubbles: true }))
      txt.focus()
      txt.setSelectionRange(txt.value.length, txt.value.length)
    }
  })

  // what it was given back (Back and forth on the sheet, or a draft): its links, drawn as attached
  for (const l of value?.links ?? []) { const f = linkFacts(l.url); const sy = value?.syncs?.find((y) => y.url === l.url); add({ name: l.name, url: l.url, sub: l.sub ?? f.sub, mark: f.app ? logo(f.app, 16) : icon(/\/f\//.test(l.url) ? "file" : "link", 16), state: "ok", ...(sy ? { place: sy.place, sync: sy.on } : {}) }) }
  requestAnimationFrame(idle)

  const get = () => ({
    text: txt?.value.trim() ?? "",
    links: items.filter((x) => x.state === "ok" && x.url).map(({ name, url }) => ({ name, url })),
    library,
    syncs: items.filter((x) => x.place && x.sync).map((x) => x.place),
    footage: places.map(({ library, folder }) => ({ library, folder: folder ?? null })),
  })
  // a draft keeps each place's switch, on or off
  const draft = () => ({ ...get(), syncs: items.filter((x) => x.place).map((x) => ({ url: x.url, place: x.place, on: x.sync })), footage: places.map((p) => ({ ...p })) })
  return {
    el: w,
    target: () => q,
    focus: () => q.focus(),
    get,
    draft,
    dispose: () => { for (const x of items) x.abort?.(); clearTimeout(readTimer); fl.remove() },
    set: () => {},
    check: () => say(items.some((x) => x.state === "up") ? "Wait for the upload to finish" : required && !items.some((x) => x.state === "ok") && !txt?.value.trim() ? (write ? "Attach the brief, link it or write it" : "Attach the brief, or link it") : null),
  }
}

let styled = false
function style() {
  if (styled) return
  styled = true
  document.head.insertAdjacentHTML("beforeend", `<style id="brf-css">
.brf-bar { position: relative; display: flex; align-items: center; gap: 8px; height: 42px; padding: 0 5px 0 12px; border: 1px solid var(--line, #e6e5e1); border-radius: 11px; background: var(--card); transition: height .22s var(--ease, ease), border-color .15s, box-shadow .15s, background .15s; }
.brf-bar:hover { border-color: #d3d1ca; }
.brf-bar:focus-within { border-color: var(--brand); box-shadow: 0 0 0 3px var(--brand-ring); }
.brf.bad .brf-bar { border-color: var(--bad, #b42318); }
.brf-s { flex: none; position: relative; display: grid; place-items: center; width: 16px; height: 16px; color: var(--ink-3, #75747b); transition: width .22s var(--ease, ease), height .22s var(--ease, ease), background .2s, border-radius .2s; }
.brf-s i { position: absolute; inset: 0; display: grid; place-items: center; transition: opacity .18s, transform .22s var(--ease, ease); }
.brf-s2 { opacity: 0; transform: translateY(3px); }
.brf-bar input { flex: 1; min-width: 0; height: 100%; border: 0; outline: none; background: none; font: 400 14px var(--sans); color: var(--ink); }
.brf-bar input::placeholder { color: #a9a8ae; transition: color .2s; }
.brf-srcs { display: none; flex: none; align-items: center; gap: 4px; }
.brf-srcs i { width: 24px; height: 24px; border-radius: 7px; background: var(--card); box-shadow: 0 0 0 1px var(--line, #e6e5e1); display: grid; place-items: center; color: var(--ink-3, #75747b); }
.brf-srcs img.ui-logo { width: 14px; height: 14px; }
.brf-up { flex: none; display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 11px; border: 0; border-radius: 8px; background: var(--col); font: 500 13px var(--sans); color: var(--ink-2, #44434a); cursor: pointer; transition: background .15s, color .15s; }
.brf-up:hover { background: var(--line); color: var(--ink); }
.brf-up:focus-visible { outline: 2px solid var(--brand); outline-offset: 1px; }
/* empty and not in use: a drop card (drop it, or search) with the places it searches */
.brf.idle .brf-bar { height: 64px; padding: 0 12px 0 14px; gap: 12px; border-style: dashed; border-color: #d3d1ca; cursor: text; }
.brf.idle .brf-bar:hover { border-color: var(--ink-3); }
.brf.idle .brf-s { width: 36px; height: 36px; border-radius: 10px; background: var(--card); box-shadow: 0 0 0 1px var(--line, #e6e5e1); color: var(--ink-2, #44434a); }
.brf.idle .brf-s1 { opacity: 0; transform: translateY(-3px); } .brf.idle .brf-s2 { opacity: 1; transform: none; }
.brf.idle .brf-bar input { font-weight: 500; cursor: text; }
.brf.idle .brf-bar input::placeholder { color: var(--ink-2, #44434a); }
.brf.idle .brf-srcs { display: inline-flex; }
.brf.idle .brf-up { background: var(--card); box-shadow: 0 0 0 1px var(--line, #e6e5e1); }
.brf.drop .brf-bar { border-style: dashed; border-color: var(--brand); background: var(--brand-soft); box-shadow: 0 0 0 3px var(--brand-ring); }
.brf.drop .brf-bar input::placeholder { color: var(--brand-ink); }
.brf.drop .brf-s { color: var(--brand-ink); }
.brf-res { max-height: 320px; overflow-y: auto; overscroll-behavior: contain; padding: 4px; }
.brf-g { padding: 8px 10px 4px; font: 600 11px/1.2 var(--sans); letter-spacing: .05em; text-transform: uppercase; color: var(--ink-3, #75747b); }
.brf-row { display: flex; align-items: center; gap: 10px; min-height: 40px; padding: 6px 10px; border-radius: 8px; cursor: pointer; }
.brf-row[aria-selected="true"] { background: var(--col); }
.brf-row.wait { cursor: default; color: var(--ink-3, #75747b); }
.brf-row.wait b { font-weight: 400; }
.brf-ic { flex: none; width: 28px; height: 28px; border-radius: 8px; background: var(--col); color: var(--ink-2, #44434a); display: grid; place-items: center; }
.brf-ic img.ui-logo { width: 16px; height: 16px; }
.brf-logos { display: inline-flex; gap: 1px; } .brf-logos img.ui-logo { width: 11px; height: 11px; }
.brf-n { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; position: relative; }
.brf-n b, .brf-n a { font-weight: 500; font-size: 13.5px; color: var(--ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-decoration: none; }
.brf-n a:hover { text-decoration: underline; text-underline-offset: 3px; text-decoration-color: var(--line); }
.brf-n small { font-size: 12px; color: var(--ink-3, #75747b); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.brf-k { flex: none; font: 500 11px/1 var(--sans); color: var(--ink-3, #75747b); padding: 3px 5px; border: 1px solid var(--line, #e6e5e1); border-radius: 5px; opacity: 0; }
.brf-row[aria-selected="true"] .brf-k { opacity: 1; }
.brf-go { flex: none; font: 550 12.5px var(--sans); color: var(--ink); padding: 5px 10px; border-radius: 7px; border: 1px solid var(--line, #e6e5e1); }
.brf-say { margin: 0; padding: 10px 10px 6px; font-size: 13px; color: var(--ink-3, #75747b); }
.brf-spin { flex: none; width: 28px; height: 28px; display: grid; place-items: center; }
.brf-spin::after { content: ""; width: 12px; height: 12px; border-radius: 50%; border: 2px solid var(--line, #e6e5e1); border-top-color: var(--ink-3, #75747b); animation: brf-turn .7s linear infinite; }
@keyframes brf-turn { to { transform: rotate(360deg); } }
.brf-list { list-style: none; margin: 2px 0 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.brf-item { display: flex; align-items: center; gap: 10px; padding: 7px 6px 7px 7px; border: 1px solid var(--line, #e6e5e1); border-radius: 11px; background: var(--card); animation: brf-in .22s var(--ease, ease); }
@keyframes brf-in { from { opacity: 0; transform: translateY(-4px) scale(.99); } }
.brf-item.ok .brf-ic { background: var(--brand-soft); color: var(--brand-ink); }
.brf-item.bad { border-color: color-mix(in srgb, var(--bad, #b42318) 30%, var(--card)); } .brf-item.bad small { color: var(--bad, #b42318); }
.brf-p { position: absolute; left: 0; right: 0; bottom: -4px; height: 2px; border-radius: 2px; background: var(--line); overflow: hidden; }
.brf-p::after { content: ""; position: absolute; inset: 0 auto 0 0; width: var(--p); background: var(--brand); transition: width .2s; }
.brf-item.up small { font-variant-numeric: tabular-nums; }
.brf-x { flex: none; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 8px; background: none; color: var(--ink-3, #75747b); display: grid; place-items: center; cursor: pointer; }
.brf-x:hover { background: rgba(20,20,22,.05); color: var(--ink); }
.brf-sync { flex: none; display: inline-flex; align-items: center; gap: 5px; height: 26px; padding: 0 9px; border: 1px solid var(--line, #e6e5e1); border-radius: 999px; background: var(--card); font: 500 12px var(--sans); color: var(--ink-3, #75747b); cursor: pointer; }
.brf-sync:hover { color: var(--ink); border-color: #d3d1ca; }
.brf-sync[aria-pressed="true"] { background: var(--brand-soft); border-color: transparent; color: var(--brand-ink); }
.brf-ft { display: flex; flex-direction: column; gap: 6px; }
.brf-ft-h { display: flex; align-items: baseline; gap: 8px; font-size: 12.5px; color: var(--ink-3, #75747b); }
.brf-ft-s { font-size: 12px; color: var(--ink-4, #a9a8ae); }
.brf-ft-l { display: flex; flex-wrap: wrap; gap: 6px; }
.brf-chip, .brf-ft-add { display: inline-flex; align-items: center; gap: 6px; height: 28px; max-width: 100%; padding: 0 4px 0 9px; border: 1px solid var(--line, #e6e5e1); border-radius: 999px; background: var(--card); font: 500 12.5px var(--sans); color: var(--ink); }
.brf-chip i { display: grid; place-items: center; color: var(--ink-3, #75747b); }
.brf-chip.sug { background: var(--brand-soft); border-color: transparent; color: var(--brand-ink); } .brf-chip.sug i { color: inherit; }
.brf-chip b { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.brf-chip small { font-size: 11.5px; opacity: .65; font-variant-numeric: tabular-nums; }
.brf-chip button { width: 20px; height: 20px; padding: 0; border: 0; border-radius: 50%; background: none; color: inherit; opacity: .6; display: grid; place-items: center; cursor: pointer; }
.brf-chip button:hover { opacity: 1; background: rgba(127,127,127,.15); }
.brf-ft-add { padding: 0 11px 0 9px; color: var(--ink-3, #75747b); border-style: dashed; cursor: pointer; }
.brf-ft-add:hover { color: var(--ink); border-color: #d3d1ca; }
.brf-write { align-self: flex-start; border: 0; background: none; padding: 2px 0; font: 500 12.5px var(--sans); color: var(--ink-3, #75747b); cursor: pointer; text-decoration: underline; text-decoration-color: var(--line, #e6e5e1); text-underline-offset: 3px; }
.brf-write:hover { color: var(--ink); }
/* a narrow screen: Upload is its icon, and the drop card shows no logos */
@media (max-width: 560px) { .brf-up span { display: none; } .brf-up { padding: 0 9px; } .brf.idle .brf-srcs { display: none; } }
@media (prefers-reduced-motion: reduce) { .brf-item, .brf-spin::after { animation: none; } .brf-bar, .brf-s, .brf-s i { transition: none; } }
</style>`)
}
