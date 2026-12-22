import { icon, logo } from "/ui.js"
import { api, esc } from "/app.js"
import { connections } from "/sources.js"
import { briefRows, isDocument, sourceKey } from "/source-draft.js"
import { tookEscape, release } from "/sheet.js"

/** the apps whose places open at an address made from their id; the rest (Slack channels, Frame.io) can't be linked */
const OPEN = {
  drive: x => x.kind==="document" ? "https://docs.google.com/document/d/"+encodeURIComponent(x.id)+"/edit"
    : x.kind==="file" ? "https://drive.google.com/file/d/"+encodeURIComponent(x.id)+"/view"
    : "https://drive.google.com/drive/folders/"+encodeURIComponent(x.id),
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
export function linkFacts(url) {
  const k = KNOWN.find(([re]) => re.test(url))
  let host = url
  try { const u = new URL(url); host = u.hostname.replace(/^www\./, "") + (u.pathname.length > 1 ? u.pathname.replace(/\/$/, "").slice(0, 28) + (u.pathname.length > 28 ? "…" : "") : "") } catch {}
  return { app: k?.[1] ?? null, name: k?.[2] ?? host, sub: host }
}
export const typeIcon = (t) => icon({ image: "image", video: "play", audio: "play", link: "link" }[t] ?? "file", 16)
const typeName = (t) => ({ image: "Image", video: "Video", audio: "Audio", link: "Link", doc: "Document", document: "Document", pdf: "PDF" })[t] ?? "File"
const IDLE = "Drop the brief, or search", IDLE_TEXT = "Search briefs, paste or drop a file"
export const SEARCH = "Search all identities or paste a link"

const SYNCS = new Set(["drive", "dropbox", "box"]) // the places a library sync can bring files in from (sync-run.ts)

export function briefSearch({w,bar,q,id,res,fl,txt,keep,items,add,showText}) {
  let rows = [], on = -1, timer = 0, seq = 0
  const open = (v) => { v ? fl.show() : fl.hide(); q.setAttribute("aria-expanded", String(v)) }
  /** empty and not in use: the drop card; otherwise the search bar */
  const idle = () => {
    const on = !items.some(x=>!x.root && !x.saved && !x.footage) && !q.value && document.activeElement !== q
    bar.classList.toggle("idle", on)
    q.placeholder = on ? (txt ? IDLE_TEXT : IDLE) : SEARCH
  }
  // the places it searches, shown on the drop card: the library, then each connected app it can look in
  searchable().then((apps) => { w.querySelector(".brf-srcs").innerHTML = [icon("layers", 14), ...apps.map((a) => logo(a, 14))].map((m) => `<i>${m}</i>`).join("") })
  const pickRow = (r) => {
    if (!r) return
    if (r.fix) { release(); location.hash = "#/settings"; return }
    cancelSearch()
    if (r.write) { showText(); txt.value=q.value; q.value=""; txt.dispatchEvent(new Event("input",{bubbles:true})); txt.focus(); return }
    add({ name: r.name, url: r.url, sub: r.sub, mark: r.mark, state: "ok", ...(r.place ? { place: r.place, sync: true } : {}) })
    q.value = ""
    open(false)
    q.focus()
  }
  /** groups: [{ head, rows: [{ name, sub, mark, url, wait?, fix? }] }] */
  let navigating=false, lead = false // a typed search: its first row is the one Enter takes
  const draw = (groups, said = "") => {
    rows = groups.flatMap((g) => g.rows.filter((r) => !r.wait))
    if (on >= rows.length) on = rows.length - 1
    if (lead && on < 0 && rows.length) on = rows.findIndex(r=>!!r.url)
    let n = 0
    res.innerHTML = (said ? `<p class="brf-say">${esc(said)}</p>` : "") + groups.filter((g) => g.rows.length).map((g) => `${g.head ? `<div class="brf-g">${esc(g.head)}</div>` : ""}${g.rows.map((r) => r.wait
      ? `<div class="brf-row wait"><i class="brf-spin"></i><span class="brf-n"><b>${esc(r.name)}</b></span></div>`
      : `<div class="brf-row${r.fix ? " fix" : ""}" role="option" id="${id}-o${n}" data-i="${n}" aria-selected="${n++ === on}"><span class="brf-ic">${r.mark}</span><span class="brf-n"><b>${esc(r.show ?? r.name)}</b>${r.sub ? `<small>${esc(r.sub)}</small>` : ""}</span>${r.fix ? `<span class="brf-go">${esc(r.fix)}</span>` : `<kbd class="brf-k">↵</kbd>`}</div>`).join("")}`).join("")
    q.setAttribute("aria-activedescendant", on >= 0 ? `${id}-o${on}` : "")
    open(!!res.innerHTML)
    if(!navigating)res.scrollTop=0
  }
  res.addEventListener("pointerdown", (e) => e.preventDefault()) // the search keeps focus
  res.addEventListener("click", (e) => { const r = e.target.closest("[data-i]"); if (r) pickRow(rows[+r.dataset.i]) })
  res.addEventListener("pointermove", (e) => { const r = e.target.closest("[data-i]"); if (r && +r.dataset.i !== on) { on = +r.dataset.i; res.querySelectorAll("[data-i]").forEach((x) => x.setAttribute("aria-selected", String(+x.dataset.i === on))) } })

  const libraries=keep?.catalog ?? []
  const ranked=items=>briefRows(items,keep?.client,keep?.libraries?.map(l=>l.id) ?? [])
  const clients=new Map()
  const labels=api("/v1/clients").then(j=>{for(const c of j.data)clients.set(c.id,c.name)}).catch(()=>null)
  const libRow = i => {
    const app=i.url && linkFacts(i.url).app
    const lib=libraries.find(l=>l.id===i.library)
    const from=[clients.get(i.client ?? lib?.client),lib?.name].filter(Boolean)
    const kind=/\.pdf$/i.test(i.name)?"PDF":/\.docx$/i.test(i.name)?"Word":i.url?.startsWith("https://docs.google.com/document/")?"Google Doc":typeName(i.type)
    const sub=[kind,...new Set(from)].join(" · ")
    return {name:i.name,sub,mark:app?logo(app,16):typeIcon(i.type),url:i.src || i.url,id:i.id}
  }
  async function searchable() {
    const conns = await connections().catch(() => [])
    return [...new Set(conns.filter(a => a.status==="active" && (!a.client || a.client===keep?.client)).map(a=>TOOLKIT[a.toolkit] ?? a.toolkit))].filter(a=>OPEN[a])
  }
  const connectRow = apps => apps.length ? [] : [{ name:"Connect Google Drive or another source", mark:icon("plug",16), fix:"Settings" }]
  const writeRow = () => txt && txt.hidden ? [{name:"Write a brief",mark:icon("edit",16),write:true}] : []
  async function suggest() {
    const my=++seq
    lead=false
    on=-1
    const recent=api("/v1/library?documents=1").then(j=>ranked(j.data).slice(0,6)).catch(()=>[])
    const apps=searchable()
    draw([{rows:writeRow()}])
    const [items,connected]=await Promise.all([recent,apps,labels])
    if(my!==seq || q.value.trim() || document.activeElement!==q)return
    draw([{rows:writeRow()},{head:"Recent documents · All identities",rows:items.map(libRow)},{rows:connectRow(connected)}])
  }
  async function search(v) {
    const my=++seq
    lead=true
    on=-1
    if(linkish(v)) {
      const url=asUrl(v),f=linkFacts(url)
      return draw([{rows:[{name:f.name,show:"Link this "+(f.app?f.name:"page"),sub:f.sub,mark:f.app?logo(f.app,16):icon("link",16),url}]}])
    }
    const pending=name=>[{wait:true,name}]
    const lib={head:"All libraries · All identities",rows:pending("Searching libraries…")}
    const media={head:"Other files",rows:[]}
    const groups=[lib]
    let apps=null
    const errors=new Set()
    const active=()=>my===seq && document.activeElement===q
    const redraw=()=>{
      if(!active())return
      const current=navigating && rows[on]?.url
      const seen=new Set()
      const visible=[...groups,media].map(g=>({...g,rows:g.rows.filter(r=>{
        if(!r.url)return true
        const key=sourceKey(r.url)
        return !seen.has(key) && seen.add(key)
      })}))
      const empty=apps && !visible.some(g=>g.rows.length)
      if(empty)visible.push({rows:[...writeRow(),...(v.length>=2?connectRow(apps):[])]})
      const options=visible.flatMap(g=>g.rows.filter(r=>!r.wait))
      on=current?options.findIndex(r=>r.url===current):-1
      const said=errors.size?"Couldn’t search "+[...errors].join(", ")+". Try again or paste a link.":empty?"No matches. Paste a link or upload a file.":""
      draw(visible,said)
    }
    redraw()
    const term=encodeURIComponent(v)
    // Let library results appear independently of the connection list and Drive.
    const load=async()=>{
      const [named,docs]=await Promise.all(["","&documents=1"].map(s=>api("/v1/library?q="+term+s).then(j=>j.data).catch(()=>{errors.add("libraries");return []})))
      if(!active())return
      let hits=ranked([...docs,...named])
      const show=()=>{
        lib.rows=hits.filter(isDocument).slice(0,20).map(libRow)
        media.rows=hits.filter(i=>!isDocument(i)).slice(0,5).map(libRow)
        redraw()
      }
      show()
      await labels
      if(!active())return
      show()
      if(lib.rows.length>=5 || v.length<2)return
      const result=await api("/v1/search?scope=library&q="+term).catch(()=>null)
      if(!active())return
      const more=(result?.data??[]).filter(h=>h.match && !hits.some(i=>i.id===h.id)).slice(0,8)
      const items=await Promise.all(more.map(h=>api(`/v1/library/${h.id}`).catch(()=>null)))
      hits=ranked([...hits,...items])
      show()
    }
    load()
    apps=v.length>=2?await searchable():[]
    if(!active())return
    for(const app of apps)for(const kind of app==="drive"?["documents","folders"]:[""]){
      const head=NAME[app]+(kind?" · "+kind:"")
      const group={head,rows:pending("Searching "+NAME[app]+"…")}
      groups.push(group)
      const query=new URLSearchParams({app,q:v})
      if(kind)query.set("kind",kind)
      if(keep?.client)query.set("client",keep.client)
      api("/v1/composio/list?"+query).then(j=>{
        group.rows=j.data.map(x=>({x,url:OPEN[app](x)})).filter(r=>r.url).slice(0,20).map(({x,url})=>({
          name:x.name,sub:[NOUN[x.kind],x.hint && !x.hint.startsWith("/")?x.hint:""].filter(Boolean).join(" · "),mark:logo(app,16),url,
          ...(SYNCS.has(app) && (x.kind==="folder" || x.kind==="drive" || !x.kind)?{place:{app,path:x.hint?.startsWith("/")?x.hint:x.name,ref:x.id}}:{})
        }))
      }).catch(()=>{group.rows=[];errors.add(head)}).finally(redraw)
    }
    redraw()
  }
  function cancelSearch() {
    navigating=false
    clearTimeout(timer)
    seq++
    on=-1
    rows=[]
    q.removeAttribute("aria-activedescendant")
    open(false)
  }
  q.addEventListener("input", () => {
    cancelSearch()
    const v=q.value.trim()
    if(!v)return suggest()
    timer=setTimeout(()=>search(v),linkish(v)?0:260)
  })
  q.addEventListener("focus", () => { idle(); q.value.trim()?search(q.value.trim()):suggest() })
  q.addEventListener("blur", () => {cancelSearch();idle()})
  // the drop card is one target: a click anywhere on it starts the search
  bar.addEventListener("mousedown", (e) => { if (bar.classList.contains("idle") && !e.target.closest(".brf-up")) { e.preventDefault(); q.focus() } })
  q.addEventListener("keydown", (e) => {
    const move = { ArrowDown: 1, ArrowUp: -1 }[e.key]
    if (move && fl.on && rows.length) {
      e.preventDefault()
      navigating=true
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
      cancelSearch()
    }
  })
  // a link pasted on its own is attached at once; a brief's text (more than a line, or a long one) goes in its box
  q.addEventListener("paste", (e) => {
    const v = (e.clipboardData?.getData("text") ?? "").trim()
    if (!q.value.trim() && /^https?:\/\/\S+$/i.test(v)) { e.preventDefault(); const f = linkFacts(v); pickRow({ name: f.name, sub: f.sub, mark: f.app ? logo(f.app, 16) : icon("link", 16), url: v }) }
    else if (txt && !q.value.trim() && (v.includes("\n") || v.length > 80)) {
      e.preventDefault()
      cancelSearch()
      showText()
      txt.value = txt.value.trim() ? `${txt.value.trimEnd()}\n\n${v}` : v
      txt.dispatchEvent(new Event("input", { bubbles: true }))
      txt.focus()
      txt.setSelectionRange(txt.value.length, txt.value.length)
    }
  })

  return {idle,cancelSearch}
}
