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
import { style } from "/brief-style.js"
import { sourceConnections, stageFiles } from "/source-connections.js"
import { sourceDraft, sourceKey, folderLink, briefLinks } from "/source-draft.js"
import { sourceReview } from "/source-review.js"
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

export function briefField({ label = "Brief", required = false, hint = "", write = false, value = null, keep = null, canConnect = null } = {}) {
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
  const review=sourceReview(ft,keep,api,()=>changed(),canConnect)
  const scoped = i=>!keep?.client || (keep.libraries.some(l=>l.id===i.library) && (!i.client || i.client===keep.client))
  let places = [] // { library, folder, name, by: "default" | "brief" | "link" | "you", why? }
  const dismissed = new Set() // places taken off by hand: a later reading doesn't put them back
  const pkey = (p) => `${p.library}/${p.folder ?? ""}`
  let opts = null
  const loadOpts = async () => (opts ??= await api("/v1/libraries/footage"+(keep.client?"?client="+encodeURIComponent(keep.client):"")).then((j) => j.data ?? [], () => []))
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
    add.querySelector("span").textContent = places.length ? "Add" : "Choose sources"
  }
  // uploads go in the first place's library (the library's top: each is filed with the project once it's made)
  const placed = () => { library = places[0]?.library ?? keep?.library ?? keep?.libraries?.[0]?.id ?? null; drawPlaces(); review.load(places); changed() }
  const sayFt = (m) => { const e = ft?.querySelector(".brf-ft-s"); if (e) e.textContent = m || "" }
  if (ft) {
    const start = value?.footage ?? (library && !keep.client ? [{ library, folder: null, name: keep.libraries.find((l) => l.id === library)?.name ?? "Library", by: "default" }] : [])
    places = start.map((p) => ({ ...p }))
    drawPlaces()
    review.load(places,false,places.some(p=>p.picks)?places:null)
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
    const n=++reading
    readTimer = setTimeout(async () => {
      const g = get()
      const sig = JSON.stringify([g.text.slice(0, 4000), g.links.map((l) => l.url)])
      if(!g.text && !g.links.length){readSig="";return}
      if (sig === readSig)return
      readSig = sig
      const roots=g.links.filter(l=>folderLink(l.url))
      sayFt("Reading the brief…")
      try {
        const r = await api("/v1/libraries/footage", { method: "POST", body: JSON.stringify({ text: g.text, links: g.links, client:keep.client, inspect:!!roots.length && !!keep.client }) })
        if (n !== reading){readSig="";return}
        // a link a library already holds: said on its row, and not synced again
        for (const k of r.known ?? []) {
          const x = items.find((y) => y.url === k.url)
          if (!x) continue
          x.sub = k.says
          x.resolved = k
          if (x.place) { delete x.place; delete x.sync }
          x.draw()
        }
        const connected=(r.known??[]).filter(k=>k.kind==="sync" && k.folder).map(k=>({...k,by:"link"}))
        const suggestions=roots.length ? connected : places.some(p=>p.only) ? [] : (r.suggested??[]).filter(o=>o.by!=="link" || !keep.client)
        const fresh=suggestions.filter((o,i)=>suggestions.findIndex(v=>pkey(v)===pkey(o))===i && !dismissed.has(pkey(o)) && !places.some(p=>pkey(p)===pkey(o)))
        if(roots.length)places=places.filter(p=>p.by!=="brief" && p.by!=="default")
        if(fresh.length)places=[...places.filter(p=>p.by!=="default"),...fresh]
        for(const x of items)if(x.root && !x.resolved){x.checked=true;x.draw()}
        // a folder picked from the brief stands for its library: the whole library isn't listed beside it
        places = places.filter((p) => p.folder || p.only || p.by === "you" || !places.some((q) => q !== p && q.library === p.library && q.folder))
        placed()
        sayFt(fresh.length ? (fresh.some((s) => s.by === "brief") ? "Picked from the brief" : "Picked from the link") : "")
      } catch {
        if (n === reading) {readSig="";sayFt("Check source access and try again.")}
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
    if (x.url && items.some(y=>y.url && sourceKey(y.url)===sourceKey(x.url)))return
    x.root=keep?.client && x.url && folderLink(x.url)
    if(x.root){delete x.place;delete x.sync}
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
      if(x.root && !x.resolved && x.checked && canConnect){
        for(const once of [true,false]){
          const action=document.createElement("button")
          action.type="button"
          action.className="brf-sync"
          action.textContent=once?"Use once":"Keep in sync"
          action.disabled=!!x.busy
          action.onclick=()=>connect(x,once)
          li.querySelector(".brf-x").before(action)
        }
      }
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
      li.querySelector(".brf-x").onclick = () => { x.abort?.(); items.splice(items.indexOf(x), 1)
        if(x.resolved)places=places.filter(p=>p.by!=="link" || pkey(p)!==pkey(x.resolved))
        if(x.saved)places=places.map(p=>p.only?{...p,only:p.only.filter(id=>id!==x.saved)}:p).filter(p=>!p.only||p.only.length)
        drawList(); placed(); q.focus() }
    }
    x.draw()
    items.push(x)
    drawList()
    changed()
    say(null)
    return x
  }

  const {destination,connect}=sourceConnections(keep,canConnect,{
    current:()=>library, setLibrary:id=>{library=id}, active:x=>items.includes(x),
    reload:()=>{opts=null;readSig="";readBrief()}, say,
  })

  /* ---------- uploads: picked, or dropped anywhere on the step ---------- */
  const uploadAll = (files) => { for (const f of files) upload(f) }
  async function upload(file) {
    const x = add({ name: file.name, sub: size(file.size), mark: icon("file", 16), state: "up", p: 0 })
    if (file.size > MAX) { Object.assign(x, { state: "bad", error: "Over 100 MB: link it instead" }); return x.draw() }
    if(keep?.client && !library){
      try{await destination()}catch(e){Object.assign(x,{state:"bad",error:e.message});x.draw();return}
      if(!items.includes(x))return
    }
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
      else Object.assign(x, { state: "ok", url: j.src, name: j.name ?? file.name, sub: keep?.client ? `Added to this Space · ${size(file.size)}` : `In ${keep?.libraries?.find((l) => l.id === library)?.name ?? "the library"} · ${size(file.size)}`, mark: typeIcon(j.type) })
      if(x.state==="ok" && j.id && j.type==="video" && keep?.client){
        x.saved=j.id
        const dest=j.library || library
        const p=places.find(p=>p.library===dest && !p.folder)
        if(p?.only)p.only.push(j.id)
        if(!p)places.push({library:dest,folder:null,name:"Uploaded footage",only:[j.id],by:"upload"})
        placed()
      }
      x.draw()
      changed()
    }
    r.onerror = () => { Object.assign(x, { state: "bad", error: "Couldn't upload it: the connection dropped" }); x.draw() }
    const fd = new FormData()
    fd.append("file", file)
    if (library) fd.append("library", library)
    if (keep?.client) fd.append("client",keep.client)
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
    if (!recent) recent = await api("/v1/library").then((j) => (j.data ?? []).filter(scoped).sort((a, b) => b.created_at - a.created_at).slice(0, 4)).catch(() => [])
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
    lib.rows = named.filter(scoped).slice(0, 5).map(libRow)
    redraw()
    api(`/v1/search?scope=library&q=${encodeURIComponent(v)}`).then(async (j) => {
      const hits = (j.data ?? []).filter((h) => h.match && !lib.rows.some((r) => r.id === h.id)).slice(0, Math.max(0, 5 - lib.rows.length))
      const more = (await Promise.all(hits.map((h) => api(`/v1/library/${h.id}`).catch(() => null)))).filter(i=>i && scoped(i))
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
  for (const l of value?.links ?? []) { const f = linkFacts(l.url); const sy = value?.syncs?.find((y) => y.url === l.url); add({ name: l.name, url: l.url, saved:l.saved, sub: l.sub ?? f.sub, mark: f.app ? logo(f.app, 16) : icon(/\/f\//.test(l.url) ? "file" : "link", 16), state: "ok", ...(sy ? { place: sy.place, sync: sy.on } : {}) }) }
  const staged=stageFiles(value?.files,list,size,upload,changed)
  txt?.addEventListener("input",()=>{
    for(const l of sourceDraft(txt.value).links)add({...l,sub:linkFacts(l.url).sub,mark:icon("link",16),state:"ok"})
  })
  requestAnimationFrame(idle)

  const get = () => ({
    text: txt?.value.trim() ?? "",
    links: items.filter((x) => x.state === "ok" && x.url).map(({ name, url, saved }) => ({ name, url, ...(saved?{saved}:{}) })),
    library,
    syncs: items.filter((x) => x.place && x.sync).map((x) => x.place),
    footage: review.selection(places),
  })
  // a draft keeps each place's switch, on or off
  const draft = () => ({ ...get(), files:staged.slice(), syncs: items.filter((x) => x.place).map((x) => ({ url: x.url, place: x.place, on: x.sync })), footage: places.map((p,n) => ({ ...p,...review.selection(places)[n] })) })
  return {
    el: w,
    target: () => q,
    focus: () => q.focus(),
    get,
    draft,
    dispose: () => { review.dispose();reading++;for (const x of items) x.abort?.(); clearTimeout(readTimer); fl.remove() },
    set: () => {},
    check: () => say(staged.length ? "Upload or remove the attached files." :
      items.some(x=>x.state==="bad")?"Remove or retry the failed upload." :
      items.some(x=>x.root && (!x.resolved || !places.some(p=>pkey(p)===pkey(x.resolved))))?"Verify the folder and select its sources, or remove the link." :
      review.check() || (items.some((x) => x.state === "up") ? "Wait for the upload to finish" : required && !briefLinks(get().links).length && !txt?.value.trim() ? (write ? "Attach the brief, link it or write it" : "Attach the brief, or link it") : null)),
  }
}
