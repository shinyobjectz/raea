import { actionsFor, wrap, bindRows, spaceActions, projectActions } from "/space-actions.js"
import { projectPath } from "./space-model.js"
import { backLink, follow, remember, spacesList } from "/space-navigation.js"
import { fileKey } from "/notes.js"
import { api, state, esc } from "/base.js"
import { panel as appPanel, setDocTitle, wsItems, wsMark, clientMark, signOut, visit, loadWsLogos, brand, welcome, leave } from "/app.js"
import { icon, dropdown, toast, choose } from "/ui.js"
import { load as workflows } from "/boards.js"
import { load as boards } from "/views.js"
import { reviewIn } from "/projects.js"
import { closeReview } from "/review.js"
import { conversation, startForm } from "/space-chat.js"
import { spaceProjects } from "/space-projects.js"
import { matrixPage, projectTest, testOpens } from "/space-matrix.js"
import { threadURL, documentPage } from "/space-document.js"
import { inSpace, projectRef, unreadHere, chatURL } from "/space-model.js"
import { configure, skill, create, updateSpace, spaceClient, startProject, blankDocument } from "/space-settings.js"
import { workspacePage } from "/workspace.js"
import { panel, summary } from "/space-panels.js"

let current
const error = e => toast(e.message)
const byId = (a,id) => a.find(x => x.id===id)
const when = ms => !ms ? "" : new Date(ms).toLocaleDateString([], {month:"short",day:"numeric"})
function avatar(s,size) {
  if (s.client) return `<span class="sp-avatar">${clientMark(s.client,size)}</span>`
  return `<span class="sp-avatar sp-general" style="width:${size}px;height:${size}px"><span class="sp-eyes"></span></span>`
}
const latest = s => Math.max(s.items[0]?.updated_at || 0,s.turn?.at || 0)
function rail(ctx) {
  if (!ctx.alive()) return
  const {root,rooms,space} = ctx
  const query=root.querySelector(".sp-search input").value.trim().toLowerCase()
  const list=root.querySelector(".sp-list")
  const row = s=>{
    const p=s.items[0]
    const info = s.turn && latest(s)===s.turn.at ? s.turn.text : p ? summary(ctx,p) : s.forms.map(w=>w.name).join(" · ") || s.purpose || "Start a conversation"
    const title = esc(s.name)
    const unread = unreadHere(s.items,ctx.waitingEvents)
    return wrap(s,`<a data-room="${esc(s.id)}" aria-label="${title}" href="${threadURL(s)}" ${space===s?'aria-current="page"':""}>
      ${avatar(s,46)}<div><strong>${s.mine.pinned ? icon("pin",12):""}${title}</strong><p>${esc(info)}</p></div><time>${when(latest(s))}</time>${unread?'<i aria-label="Unread"></i>':""}</a>`,"space")
  }
  const visible = rooms.filter(s=>!s.mine.hidden).sort((a,b)=>Number(!!b.mine.pinned)-Number(!!a.mine.pinned)||latest(b)-latest(a))
  const seen = new Set()
  const results = query ? visible.flatMap(s=>s.items.filter(p=>!seen.has(p.id) && seen.add(p.id)).filter(p=>[p.title,p.id,...(p.tags||[])].join(" ").toLowerCase().includes(query))
    .map(p=>wrap(p,`<a href="${threadURL(s,p)}">${icon("folder")}<div><strong>${esc(p.title)}</strong><p>${esc(s.name)}</p></div></a>`,"project"))) : []
  const html = visible.filter(s=>[s.name,s.purpose,...s.flows.map(w=>w.name)].join(" ").toLowerCase().includes(query)).map(row).join("") + results.join("")
  list.innerHTML = (html || '<p class="sp-empty">No spaces found</p>') + (rooms.some(s=>s.mine.hidden)?'<button data-hidden>Hidden spaces</button>':"")
  bindRows(list,visible,s=>spaceActions(ctx,s),"space")
  bindRows(list,ctx.all,p=>projectActions(ctx,p),"project")
  root.querySelector(".sp-count").textContent = ctx.waiting || ""
}

function frame(ctx) {
  const {root,ws} = ctx
  const name=byId(state.workspaces,ws)?.name || ws
  root.innerHTML = `<div class="sp-layout">
    <nav class="sp-nav" aria-label="Spaces"><div class="sp-bar">
      <button data-ws>${wsMark(name,ws,31)}<strong>${esc(name)}</strong>${icon("chev",12)}</button>
      <button title="New" aria-label="New" data-create>${icon("plus",19)}</button></div>
    <label class="sp-search">${icon("search",16)}<input type="search" placeholder="Search all spaces" aria-label="Search spaces and projects"></label>
    <div class="sp-list"></div>
    <div class="sp-bottom"><a data-library href="#/library">${icon("layers",18)} Library</a>
      <a href="#/activity">${icon("inbox")} Activity <b class="sp-count"></b></a>
      <a href="#/settings" aria-label="Settings">${icon("gear",20)}</a></div></nav>
    <div class="sp-main"></div><div role="complementary" class="sp-side" hidden></div></div>`
  const q = selector=>root.querySelector(selector)
  loadWsLogos([ws]).then(()=>{
    if (!ctx.alive()||!q("[data-ws]")?.firstElementChild) return
    q("[data-ws]").firstElementChild.outerHTML=wsMark(name,ws,31)
    brand()
    loadWsLogos(state.workspaces.map(w=>w.id))
  })
  dropdown(q("[data-ws]"),()=>[...wsItems(),"-",
    {label:"All projects",icon:"board",onSelect:()=>visit("#/activity/projects")},
    {label:"Chat history",icon:"chat",onSelect:()=>visit("#/activity/chats")},
    {label:"Settings",icon:"gear",onSelect:()=>visit("#/settings")},
    {label:"Sign out",icon:"logout",onSelect:signOut}])
  q(".sp-search input").oninput = ()=>rail(ctx)
  root.onclick = e=>{ if (!follow(e)) act(ctx,e.target).catch(error) }
  root.onkeydown = e=>{
    if (e.key==="Escape" && !e.defaultPrevented && ctx.side && !ctx.reviewHost && !document.querySelector('[role="menu"],dialog[open]')) panel(ctx,null)
  }
  rail(ctx)
}
async function act(ctx,target) {
  const s=ctx.space
  const b=target.closest("button")
  if (!b || b.closest(".sp-review,.sp-work")) return
  const d=b.dataset
  if ("create" in d) return create(ctx)
  if ("refresh" in d) return ctx.reload()
  if ("hidden" in d) {
    const id = await choose({title:"Restore a space",options:ctx.rooms.filter(x=>x.mine.hidden).map(x=>({value:x.id,label:x.name}))})
    if (id && ctx.alive()) await toggle(ctx,byId(ctx.rooms,id),"hidden")
    return
  }
  if ("cut" in d && ctx.project) return ctx.review(ctx.project,ctx.files[d.cut].url)
  if (!s) return
  if ("list" in d) return spacesList()
  if ("close" in d) return panel(ctx,null)
  if ("info" in d) return panel(ctx,ctx.side ? null : "info")
  if ("pin" in d) return toggle(ctx,s,"pinned")
  if ("edit" in d) return configure(ctx,s)
  if ("reset" in d) {await ctx.preference(s,{bot:null,session:null});return ctx.reload(chatURL(s).slice(2))}
  if ("skill" in d) return skill(ctx,byId(ctx.skills,d.skill))
  if ("start" in d) return startProject(ctx,s)
  if (d.flow) return startForm(ctx,byId(s.forms,d.flow))
}

async function toggle(ctx,s,key) {
  await ctx.preference(s,{[key]:!s.mine[key]})
  if (!ctx.alive()) return
  rail(ctx)
  if (key==="hidden" && s.mine.hidden && s===ctx.space) leave("#/spaces",false)
  else if (key==="hidden" && !s.mine.hidden && !ctx.space && ctx.arg.startsWith("spaces")) visit(threadURL(s))
  else if (ctx.side==="info") panel(ctx,"info")
}
function close(ctx) {
  appPanel.close()
  for (const view of ["chat","list","matrix"]) { ctx[view]?.close(); ctx[view] = null }
  ctx.cleanup?.()
  ctx.cleanup = null
  if (ctx.reviewHost) {
    const host=ctx.reviewHost
    ctx.reviewHost=null
    closeReview({quiet:true})
    host.remove()
  }
}

async function show(ctx,arg) {
  if (!ctx.alive()) return
  ctx.arg = arg
  if (!ctx.loaded) return
  if (arg.startsWith("spaces?")) {
    const params=new URLSearchParams(arg.slice(7))
    const agent=params.get("agent")
    const available=ctx.rooms.filter(s=>!s.mine.hidden)
    const room=agent ? available.find(s=>s.agent===agent) : ctx.space || available.find(s=>s.primary.primary) || available[0]
    if (params.has("compose") || agent) {
      if (room) {
        arg=ctx.arg=chatURL(room).slice(2)
        ctx.prefill=params.get("ask")
      } else {
        arg=ctx.arg="spaces"
        toast("No available space for this conversation.")
      }
      history.replaceState(history.state,"","#/"+arg)
    }
  }
  const restore=remember(ctx,arg,panel)
  try { await paint(ctx,arg,!!restore) } finally { restore?.() }
}
async function paint(ctx,arg,restoring) {
  const {rooms,root} = ctx
  close(ctx)
  const [path,query] = arg.split(/\?(.*)/)
  const [section,address] = path.split("/")
  const [id,pid] = (address || "").split("~")
  const available = rooms.filter(x=>!x.mine.hidden)
  const space = id ? byId(available,id) : available.find(s=>s.mine.pinned) || available.sort((a,b)=>latest(b)-latest(a) || Number(!!b.primary.primary)-Number(!!a.primary.primary))[0]
  ctx.space=section==="spaces" ? space : null
  ctx.project=null
  const params=new URLSearchParams(query)
  rail(ctx)
  const main = root.querySelector(".sp-main")
  const host=document.createElement("div")
  host.className="sp-host"
  main.replaceChildren(host)
  root.querySelector(".sp-layout").classList.toggle("sp-back",section==="spaces" && (!id || !space))
  for (const a of root.querySelectorAll(".sp-bottom a")) {
    if (a.hash==="#/"+section) a.setAttribute("aria-current","page")
    else a.removeAttribute("aria-current")
  }
  panel(ctx,null)
  const standalone=section==="activity" && address==="projects" && path.split("/")[2]
  if (!standalone && section!=="spaces") {
    host.classList.add("sp-work")
    return workspacePage(host,ctx,arg)
  }
  setDocTitle(space?.name||"Spaces")
  if (!space && !standalone) {
    host.innerHTML = `<div class="sp-welcome"><h2>${id?"Space unavailable":"Spaces"}</h2><button data-create>${icon("plus")} New</button><a href="#/activity">Activity</a></div>`
    return
  }
  if (pid || standalone) {
    host.innerHTML=`<div class="sp-bar">${standalone?backLink("#/activity/projects","Projects"):backLink(threadURL(space),space.name)}<strong>Project</strong></div><div class="sw-pending" role="status" aria-label="Opening project"></div>`
    const back=host.firstElementChild
    try {
      const p=standalone ? projectRef(standalone,ctx.all) || (/^t-[\w-]+$/.test(standalone) && await api(`/v1/projects/${standalone}`,{ws:ctx.ws})) : projectRef(pid,space.items)
      if (!host.isConnected) return
      if (!p || p.mode) throw Error(standalone?"Project unavailable":"This project is outside the space.")
      ctx.project=p
      setDocTitle(p.title)
      if (space && !params.has("document") && testOpens(p) && projectTest(ctx,p)) {
        ctx.matrix=matrixPage(host,ctx,p,Number(params.get("cut")))
        return
      }
      const dispose=await documentPage(host,ctx,p,restoring?null:params.get("results"))
      if (host.isConnected) ctx.cleanup=dispose
      else dispose?.()
    } catch(e) {
      if(!host.isConnected)return
      host.classList.remove("pd")
      host.replaceChildren(back)
      host.insertAdjacentHTML("beforeend",`<p class="sp-empty" role="alert">${esc(e.message)} <button data-refresh>Try again</button></p>`)
      host.querySelector("[data-refresh]").onclick=()=>ctx.reload()
    }
  } else if (params.has("chat")) {
    ctx.chat = conversation(host,ctx,ctx.prefill)
    ctx.prefill=null
  } else ctx.list = spaceProjects(host,ctx)
}
async function read(ctx,full) {
  const {ws}=ctx
  const [projects,home] = await Promise.all([api("/v1/projects?active=1",{ws}),api("/v1/inbox?for=me",{ws})])
  if (!ctx.alive()) return
  ctx.all = projects.data.sort((a,b)=>b.updated_at-a.updated_at)
  ctx.events = [...home.waiting,...home.working,...home.feed]
  ctx.waitingEvents=home.waiting
  ctx.waiting=home.counts?.waiting ?? home.waiting.length
  for (const s of ctx.rooms) s.items=inSpace(s,ctx.all)
  if (!full && ctx.loaded) {
    rail(ctx)
    ctx.chat?.draw()
    ctx.list?.draw()
    if (ctx.matrix && !ctx.reviewHost) ctx.matrix.update(byId(ctx.all,ctx.project.id))
    if (ctx.project) ctx.onProduction?.(byId(ctx.all,ctx.project.id))
  }
}
async function load(ctx,initial) {
  const {ws}=ctx
  const [config,views,flows,settings] = await Promise.all([
    initial ?? api("/v1/boards/spaces",{ws}),boards(true),workflows(true),
    api("/v1/settings",{ws}),read(ctx,true),
  ])
  if (!ctx.alive()) return
  const viewer = state.me?.email || settings.you?.email || "key"
  Object.assign(ctx,flows,{viewer,clients:views.clients,admin:["owner","admin"].includes(settings.you?.role)})
  Object.assign(state,{settings,clients:views.clients})
  ctx.rooms = config.spaces.flatMap(binding=>{
    const board = byId(views.views,binding.id),primary=byId(ctx.agents,binding.agent)
    if (!board || !primary) return []
    const s={...board,...binding,primary,client:byId(ctx.clients,spaceClient(board))}
    s.flows=ctx.boards.filter(w=>s.workflows.includes(w.id))
    s.forms=s.flows.filter(w=>w.kind==="form" && !w.paused)
    s.items=inSpace(s,ctx.all)
    return [s]
  })
  ctx.loaded=true
  frame(ctx)
  welcome()
  await show(ctx,ctx.arg)
}
function mount(root,arg,initial) {
  document.body.classList.add("space-home")
  const ws=state.ws
  // These lists belong to Space info and Library. Share a pending read within this mount only.
  let skills,profiles
  const ctx=current={root,arg,rooms:[],ws,avatar,
    loadSkills() {
      return skills ??= api("/v1/skills",{ws}).then(j=>ctx.skills=j.data).catch(e=>{skills=null;throw e})
    },
    loadCampaigns() {
      return profiles ??= api("/v1/apps/campaigns",{ws}).then(j=>ctx.profiles=j.profiles || []).catch(()=>{profiles=null;ctx.profiles=[]})
    },
    alive:()=>current===ctx && state.ws===ws && root.isConnected,
    reload(to=ctx.arg){
      if (!ctx.alive()) return
      if (ctx.arg!==to) history.replaceState(history.state,"","#/"+to)
      close(ctx)
      mount(root,to)
    },
    async refresh() {
      if (ctx.alive() && ctx.loaded) await read(ctx,false).catch(error)
    },
    newProject:()=>create(ctx,"project"),
    draft:()=>blankDocument(ctx,ctx.space),
    toggle:(s,key)=>toggle(ctx,s,key),
    removeRoom(s) {
      ctx.rooms=ctx.rooms.filter(x=>x!==s)
      rail(ctx)
      if (s===ctx.space) leave("#/spaces",false)
    },
    redraw:()=>show(ctx,ctx.arg),
    async changed(p,removed=false) {
      await ctx.refresh()
      if (!ctx.alive()) return
      if (ctx.project?.id===p.id || ctx.reviewHost) {
        if (removed) return leave("#/activity/projects",false)
        if(ctx.space && !byId(ctx.space.items,p.id)) return leave(projectPath(ctx.rooms,p.id),false)
      }
      if (!ctx.chat && !ctx.list && !ctx.matrix) await ctx.redraw()
    },
    async created(p){
      if (!ctx.alive()) return
      await ctx.refresh()
      const match=[ctx.space,...ctx.rooms].find(s=>s && !s.mine.hidden && byId(s.items,p.id))
      visit(match?threadURL(match):projectPath(ctx.rooms,p.id))
    },
    preference(s,patch) {
      const commit=async()=>{
        s.mine=await updateSpace(ws,{id:s.id,version:s.mine.version,mine:{...s.mine,...patch}})
      }
      const request=(s.pending||Promise.resolve()).then(commit)
      s.pending=request.catch(error)
      return request
    },
    preview(s,text,at) {
      if (s.turn?.at===at) return
      s.turn={text,at}
      rail(ctx)
    },
    async review(p,url,after){
      if (!ctx.alive() || ctx.reviewHost) return
      if (!after) return visit("#/review/"+p.id+(url?"?open="+encodeURIComponent(fileKey(url)):""))
      const h=ctx.reviewHost=document.createElement("div")
      h.className="sp-review"
      root.querySelector(".sp-main").append(h)
      const onClose=()=>{
        if (ctx.reviewHost!==h) return
        h.remove()
        ctx.reviewHost=null
        ctx.refresh()
        after?.()
      }
      if (!await reviewIn(h,p.id,{open:url,onClose,workspaceReview:true,workspaceItems:p=>projectActions(ctx,p,"review")}).catch(()=>false) && ctx.reviewHost===h) {
        ctx.reviewHost=null
        h.remove()
        throw Error("Could not open the review.")
      }
    },
  }
  root.onclick=root.onkeydown=null
  root.replaceChildren()
  load(ctx,initial).catch(e=>{
    if (!ctx.alive()) return
    root.innerHTML=`<div class="opening" role="alert">${esc(e.message)} <button data-refresh>Try again</button></div>`
    root.querySelector("[data-refresh]").onclick=()=>ctx.reload()
  })
}
export default {
  activeSpace:()=>current?.space,
  title:"Spaces",head:false,mount,menu:actionsFor,
  open:arg=>show(current,arg).catch(error),
  busy:()=>current?.all?.some(p=>["working","queued"].includes(p.status)),
  refresh:()=>current?.refresh(),
  unmount(){if(current)close(current);current=null;document.body.classList.remove("space-home")},
}
