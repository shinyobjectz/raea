// A brief can come from a file, text, a link, any accessible library or a connected app.
// Shared footage can be selected explicitly. Upload destinations stay with the current identity.
import { projectNotes } from "/project-notes.js"
import { icon, logo } from "/ui.js"
import { style } from "/brief-style.js"
import { sourceConnections, stageFiles } from "/source-connections.js"
import { sourceDraft, sourceKey, folderLink, briefLinks, footageDestination, pickedSource } from "/source-draft.js"
import { sourceReview } from "/source-review.js"
import { attachmentBar, placeKey as pkey, sourcePicker } from "/source-picker.js"
import { floating } from "/sheet.js"
import { api, state, BASE, LOCAL, authHeader } from "/app.js"
import { briefSearch, linkFacts, typeIcon, SEARCH } from "/brief-search.js"

const MAX = 100 * 1024 * 1024 // the Worker's upload limit (index.ts MAX_UPLOAD)

const size = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(n > 10485760 ? 0 : 1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)

export function briefField({ label = "Brief", required = false, hint = "", write = false, value = null, keep = null, touch, canConnect = null } = {}) {
  const text = value?.text ?? ""
  style()
  const w = document.createElement("div")
  w.className = "sh-f brf"
  const id = `brf${Math.random().toString(36).slice(2, 8)}`
  const notes=projectNotes(id+"-notes",value?.notes,touch)
  w.innerHTML = `<label class="sh-l" for="${id}"><span></span>${required ? "" : "<em>Optional</em>"}</label>
    ${attachmentBar(id, SEARCH)}
    <ul class="brf-list" hidden></ul>
    ${write ? `<textarea aria-label="Written brief" class="sh-in brf-text" rows="3" placeholder="Paste or write the brief" hidden></textarea>` : ""}
    ${keep?.libraries ? `<div class="brf-ft">
      <label class="sh-l" for="${id}-sources"><span>Sources</span><small class="brf-ft-s" aria-live="polite"></small></label>
      ${attachmentBar(id+"-sources", "Search or paste a folder link", true)}
      <ul class="brf-list brf-ft-linked" hidden></ul><ul class="brf-list brf-ft-l" hidden></ul></div>` : ""}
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
  const showText = () => { txt.hidden = false }
  if (txt) {
    txt.value = text
    if (text) showText()
    txt.addEventListener("input", () => { txt.style.height = "auto"; txt.style.height = `${Math.min(txt.scrollHeight + 2, 260)}px` })
  }

  let library = footageDestination(keep, value?.library)
  const ft = w.querySelector(".brf-ft")
  const review=sourceReview(ft,keep,api,()=>changed(),canConnect)
  let places = [] // { library, folder, name, by: "default" | "brief" | "link" | "you", why? }
  const dismissed = new Set() // places taken off by hand: a later reading doesn't put them back
  const placed = () => {
    library = footageDestination(keep, places[0]?.library)
    picker?.draw()
    review.load(places)
    changed()
  }
  const sayFt = (m) => { const e = ft?.querySelector(".brf-ft-s"); if (e) e.textContent = m || "" }
  const picker = ft && sourcePicker(ft,keep,{
    api, review, current:()=>places,
    paste:(url,folder)=>add({name:folder.app==="drive"?"Google Drive folder":"Air board",url,sub:"Checking folder…",mark:logo(folder.app,16),state:"ok"}),
    remove:p=>apply([pkey(p)],[]),
    apply,
  })
  function apply(removed, added) {
    for (const key of removed) dismissed.add(key)
    for (const x of items.slice()) {
      if ((x.root && x.resolved && removed.includes(pkey(x.resolved))) ||
          (x.saved && places.some(p=>removed.includes(pkey(p)) && p.only?.includes(x.saved)))) items.splice(items.indexOf(x),1)
    }
    places = places.filter(p=>!removed.includes(pkey(p)))
    for (const o of added) {
      dismissed.delete(pkey(o))
      if (!places.some(p=>pkey(p)===pkey(o))) places.push(pickedSource(o))
    }
    sayFt("")
    drawList()
    placed()
  }
  if (ft) {
    const start = value?.footage ?? (library && !keep.client ? [{ library, folder: null, name: keep.libraries.find((l) => l.id === library)?.name ?? "Library", by: "default" }] : [])
    places = start.map((p) => ({ ...p }))
    picker.draw()
    review.load(places,false,places.some(p=>p.picks)?places:null)
  }
  // the brief read for where its footage is: after it changes and settles, once per change
  const signature = g => JSON.stringify([g.text.slice(0, 4000), g.links.map(l=>l.url)])
  let readSig = "", readTimer = 0, reading = 0
  const readBrief = () => {
    if (!ft) return
    clearTimeout(readTimer)
    readTimer = setTimeout(async () => {
      const g = get()
      const sig = signature(g)
      if (!g.text && !g.links.length) { reading++; readSig=""; sayFt(""); return }
      if (sig === readSig) return
      const n=++reading
      readSig = sig
      const roots=g.links.filter(l=>folderLink(l.url))
      sayFt(roots.length ? "Checking folders…" : "Reading the brief…")
      try {
        const r = await api("/v1/libraries/footage", { method: "POST", body: JSON.stringify({ text: g.text, links: g.links, client:keep.client, inspect:!!roots.length && !!keep.client }) })
        if (n !== reading) return
        if (sig !== signature(get())) { readSig=""; return }
        // a link a library already holds: said on its row, and not synced again
        for (const k of r.known ?? []) {
          const x = items.find((y) => y.url === k.url)
          if (!x || (x.root && (k.kind!=="sync" || !k.folder))) continue
          x.sub = k.says
          x.resolved = k
          if (x.root) dismissed.delete(pkey(k))
          if (x.place) { delete x.place; delete x.sync }
          x.draw()
        }
        const connected=(r.known??[]).filter(k=>k.kind==="sync" && k.folder).map(k=>({...k,by:"link"}))
        const suggestions=roots.length ? connected : places.some(p=>p.only || p.by==="you") ? [] : (r.suggested??[]).filter(o=>o.by!=="link" || !keep.client)
        if(roots.length)places=places.filter(p=>p.by!=="brief" && p.by!=="default")
        const fresh=suggestions.filter((o,i)=>suggestions.findIndex(v=>pkey(v)===pkey(o))===i && !dismissed.has(pkey(o)) && !places.some(p=>pkey(p)===pkey(o)))
        if(fresh.length)places=[...places.filter(p=>p.by!=="default"),...fresh]
        for(const x of items)if(x.root && !x.resolved){x.checked=true;x.sub="Choose how to connect this folder";x.draw()}
        drawList()
        // a folder picked from the brief stands for its library: the whole library isn't listed beside it
        places = places.filter((p) => p.folder || p.only || p.by === "you" || !places.some((q) => q !== p && q.library === p.library && q.folder))
        placed()
        sayFt(fresh.length ? (fresh.some((s) => s.by === "brief") ? "Picked from the brief" : "Picked from the link") : "")
      } catch {
        if (n === reading) {readSig="";sayFt("Check source access and try again.")}
      }
    }, 700)
  }
  w.addEventListener("input", e => { if (e.target===w || e.target===txt) readBrief() })

  /* ---------- what's attached ---------- */
  const items = [] // { name, url, sub, mark, state: "up" | "ok" | "bad", p, el }
  // an attachment added or taken away is work the sheet keeps (it asks before it's discarded)
  const changed = () => w.dispatchEvent(new Event("input", { bubbles: true }))
  const drawList = () => {
    const source = x => ft && (x.root || x.saved || x.footage)
    const docs = items.filter(x=>!source(x))
    list.hidden = !docs.length
    list.replaceChildren(...docs.map(x=>x.el))
    if (ft) {
      const links = ft.querySelector(".brf-ft-linked")
      links.replaceChildren(...items.filter(x=>source(x) && !(x.root && x.resolved)).map(x=>x.el))
      links.hidden = !links.childElementCount
      picker.idle()
    }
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
      if (x.url) {
        n.href = x.url
        n.title = "Open "+x.name+" in a new tab"
        n.insertAdjacentHTML("afterend", `<a class="brf-open" target="_blank" rel="noopener" aria-label="Open in new tab">${icon("external",14)}</a>`)
        n.nextElementSibling.href=n.href
        n.nextElementSibling.setAttribute("aria-label",n.title)
      }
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
        drawList(); placed(); if(!x.root && !x.footage)q.focus() }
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
    reload:()=>{readSig="";readBrief()}, say,
  })

  /* ---------- uploads: picked, or dropped anywhere on the step ---------- */
  const uploadAll = (files) => { for (const f of files) upload(f) }
  async function upload(file) {
    const x = add({ footage:!!ft && file.type.startsWith("video/"), name: file.name, sub: size(file.size), mark: icon("file", 16), state: "up", p: 0 })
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
      if(x.state==="ok" && j.id && j.type==="video" && ft)x.saved=j.id
      if(x.saved && keep?.client){
        const dest=j.library || library
        const p=places.find(p=>p.library===dest && !p.folder)
        if(p?.only)p.only.push(j.id)
        if(!p)places.push({library:dest,folder:null,name:"Uploaded footage",only:[j.id],by:"upload"})
        placed()
      }
      x.footage = !!x.saved
      x.draw()
      drawList()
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
  if (ft) {
    const video = ft.querySelector("input[type=file]")
    ft.querySelector(".brf-up").onclick = () => video.click()
    video.onchange = () => { uploadAll([...video.files]); video.value = "" }
  }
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

  const { idle, cancelSearch } = briefSearch({w,bar,q,id,res,fl,txt,keep,items,add,showText})
  // what it was given back (Back and forth on the sheet, or a draft): its links, drawn as attached
  for (const l of value?.links ?? []) { const f = linkFacts(l.url); const sy = value?.syncs?.find((y) => y.url === l.url); add({ name: l.name, url: l.url, saved:l.saved, sub: l.sub ?? f.sub, mark: f.app ? logo(f.app, 16) : icon(/\/f\//.test(l.url) ? "file" : "link", 16), state: "ok", ...(sy ? { place: sy.place, sync: sy.on } : {}) }) }
  const staged=stageFiles(value?.files,list,size,upload,changed)
  txt?.addEventListener("input",()=>{
    for(const l of sourceDraft(txt.value).links)add({...l,sub:linkFacts(l.url).sub,mark:icon("link",16),state:"ok"})
  })
  requestAnimationFrame(idle)

  const get = () => ({
    notes: notes.get(),
    text: txt?.value.trim() ?? "",
    links: items.filter((x) => x.state === "ok" && x.url).map(({ name, url, saved }) => ({ name, url, ...(saved?{saved}:{}) })),
    library,
    syncs: items.filter((x) => x.place && x.sync).map((x) => x.place),
    footage: review.selection(places),
  })
  // a draft keeps each place's switch, on or off
  const draft = () => ({ ...get(), files:staged.slice(), syncs: items.filter((x) => x.place).map((x) => ({ url: x.url, place: x.place, on: x.sync })), footage: places.map((p,n) => ({ ...p,...review.selection(places)[n] })) })
  return {
    footer: notes.button,
    el: w,
    target: () => q,
    focus: () => q.focus(),
    get,
    draft,
    dispose: () => { cancelSearch();picker?.dispose();notes.dispose();review.dispose();reading++;for (const x of items) x.abort?.(); clearTimeout(readTimer); fl.remove() },
    set: () => {},
    check: () => say(staged.length ? "Upload or remove the attached files." :
      items.some(x=>x.state==="bad")?"Remove or retry the failed upload." :
      items.some(x=>x.root && (!x.resolved || !places.some(p=>pkey(p)===pkey(x.resolved))))?"Verify the folder and select its sources, or remove the link." :
      review.check() || (items.some((x) => x.state === "up") ? "Wait for the upload to finish" : required && !briefLinks(get().links).length && !txt?.value.trim() ? (write ? "Attach the brief, link it or write it" : "Attach the brief, or link it") : null)),
  }
}
