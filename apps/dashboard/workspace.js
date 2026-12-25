import { assistant, spaceColor } from "/assistant/index.js"
import { backLink } from "/space-navigation.js"
import { sections, preferences, pluginPages } from "/workspace-path.js"
import { api, esc, state, statusWord } from "/base.js"
import { clientMark, leave, setDocTitle, visit } from "/app.js"
import { chatURL, projectPath, projectCredit, cleared } from "./space-model.js"
import { wrap, bindMenu, bindRows, projectActions, chatActions } from "/space-actions.js"
import { icon, toast } from "/ui.js"
import { threadURL, preview } from "/space-document.js"
import { eventMedia, inboxEvent } from "/inbox-event.js"
import { skill, createIdentity, createTool, configure } from "/space-settings.js"
import { replyText } from "/space-chat.js"
import { thread } from "/chats.js"
import { mdx } from "/chat-markdown.js"
import * as agents from "/agentpage.js"
import * as workflows from "/wfpage.js"
import settings, { mountSection } from "/settings.js"
import { scopeOf } from "./settings-controls.js"
import { campaigns } from "/campaigns.js"
import { effectsPage, effectsSearch, wireEffects } from "/effects.js"
import { showGraph } from "/swipegraph.js"
import { resourceActions, resourceRemoval } from "/library-actions.js"
import { browse, category } from "/library-home.js"
import { collections } from "/workspace-library.js"
import plugins from "/plugins.js"
import sharing, { shareSomething } from "/publish.js"
import admin from "/admin.js"
import link from "/linkapp.js"

const byId = (items,id) => items.find(x=>x.id===id)
const date = ms => ms ? new Date(ms).toLocaleString([], {month:"short",day:"numeric",hour:"numeric",minute:"2-digit"}) : ""
function row(name,sub,href,mark,tail="",keywords="") {
  const tag=typeof href==="string"?"a":"button"
  const action=tag==="a"?`href="${esc(href)}"`:`data-pick="${href}"`
  return `<${tag} class="sw-row" ${action}${keywords?` data-q="${esc(keywords)}"`:""}>${mark}<span><strong>${esc(name)}</strong>${sub?`<small>${esc(sub)}</small>`:""}</span><small>${esc(tail)}</small>${icon("chev",13)}</${tag}>`
}
const group = (title,body,action="")=>body?`<section class="sw-group"><h2>${esc(title)}${action}</h2>${body}</section>`:""
const empty = (text="Nothing here yet")=>`<p class="sp-empty">${esc(text)}</p>`
const filter = (el,q)=>{
  const term=q.trim().toLowerCase()
  for(const item of el.querySelectorAll(".sw-row,.sw-album,.sw-recent")) item.hidden=!(item.textContent+" "+(item.dataset.q||"")).toLowerCase().includes(term)
  for(const section of el.querySelectorAll(".sw-group")) section.hidden=!section.querySelector(".sw-row:not([hidden]),.sw-album:not([hidden]),.sw-recent:not([hidden])")
  el.querySelector(".sw-none")?.remove()
  if(term && !el.querySelector(".sw-row:not([hidden]),.sw-album:not([hidden]),.sw-recent:not([hidden])")) el.insertAdjacentHTML("beforeend",'<p class="sp-empty sw-none">No matches</p>')
}
function page(host,ctx) {
  host.innerHTML=`<div class="sp-bar sw-header"><h1></h1><div class="sp-flex"></div><button hidden></button></div>
    <div class="sw-scroll"><main><label class="sp-search" hidden>${icon("search")}<input type="search"></label><div class="sw-body"></div></main></div>`
  const el=host.querySelector(".sw-body"),action=host.querySelector(".sp-bar button"),input=host.querySelector("input")
  el.innerHTML='<div role="status" class="sw-pending" aria-label="Loading"></div>'
  const open=()=>host.isConnected && ctx.alive()
  function head(title,parent="",label="",name,run) {
    if (!open()) return
    setDocTitle(title)
    const bar=host.querySelector(".sw-header")
    bar.querySelector("h1").textContent=title
    bar.querySelector(".sw-back")?.remove()
    bar.insertAdjacentHTML("afterbegin",backLink(parent && "#/"+parent,label))
    action.hidden=!run
    if(run) {
      action.innerHTML=icon("plus",17)+esc(name)
      action.onclick=()=>Promise.resolve().then(run).catch(e=>toast(e.message))
    }
  }
  function search(label,fn=q=>filter(el,q)) {
    input.parentElement.hidden=false
    input.placeholder=label
    input.setAttribute("aria-label",label)
    input.oninput=()=>fn(input.value)
  }
  function tool() {
    el.innerHTML='<div class="sp-tool"></div>'
    return el.firstElementChild
  }
  const read=path=>api(path,{ws:ctx.ws})
  function failure(e) {
    if(!open()) return
    el.innerHTML=empty(e.message||"Could not load this page")+'<button class="sp-action">Try again</button>'
    el.querySelector("button").onclick=()=>ctx.reload()
  }
  return {el,head,search,tool,open,read,failure}
}

function projectRow(ctx,p) {
  const s=ctx.rooms.find(x=>!x.mine.hidden && byId(x.items,p.id))
  const e=ctx.events.find(x=>x.project===p.id && !x.hidden)
  return wrap(p,row(p.title,[s?.name,statusWord(p.status)].filter(Boolean).join(" · "),projectPath(ctx.rooms,p.id),
    `<i class="sw-thumb">${preview(e && eventMedia(e)[0])}</i>`,date(p.updated_at)))
}

async function activity(page,ctx,key,id,params) {
  const {el,head,search,open,read}=page
  const archive=params.has("archived")
  function historyLink(title) {
    const q=new URLSearchParams(params)
    if(archive) q.delete("archived")
    else q.set("archived","1")
    return `<div class="sw-scope"><a href="#/activity/${key}${q.size?"?"+esc(q.toString()):""}">${icon(archive?"back":"archive",16)} ${archive?title:"Archived"}</a></div>`
  }
  if (key==="projects") {
    const client=params.get("client")
    const name=byId(ctx.clients,client)?.name
    head(archive?"Archived projects":name?name+" projects":"Projects","activity","Activity","New project",()=>ctx.newProject())
    const projects=archive?(await read("/v1/projects")).data.filter(cleared):ctx.all
    if(!open()) return
    el.innerHTML=historyLink("Active projects")+(projects.filter(p=>!client || p.client===client).map(p=>projectRow(ctx,p)).join("") || empty(archive?"No archived projects":"No active projects"))
    bindRows(el,projects,p=>projectActions(ctx,p))
    return search("Search projects")
  }
  if (key==="chats") {
    head(archive?"Archived chats":"Chat history",id?"activity/chats":"activity",id?"History":"Activity")
    const chats=(await read("/v1/chats?limit=200")).data.filter(x=>!x.project)
    if(!open()) return
    const roomFor=x=>ctx.rooms.find(s=>s.mine.session===x.id && s.mine.bot===x.bot)
    const ref=x=>x.bot+"~"+x.id
    if (!id) {
      const rows=chats.filter(x=>!!x.archived===archive).map(x=>{
        const room=roomFor(x)
        const url=room && !room.mine.hidden && !archive ? chatURL(room) : "#/activity/chats/"+encodeURIComponent(ref(x))
        return {id:ref(x),title:x.title||x.last?.asked||"Chat",x,room,url}
      })
      el.innerHTML=historyLink("Chat history")+(rows.map(r=>wrap(r,row(r.title,projectCredit(null,r.room),r.url,icon("chat"),date(r.x.updated_at)))).join("")||empty(archive?"No archived chats":"No chat history"))
      bindRows(el,rows,r=>chatActions(ctx,r.x,r.url,r.room))
      return search("Search chats")
    }
    const chat=chats.find(x=>ref(x)===id)
    if (!chat) return void(el.innerHTML=empty("Chat unavailable"))
    head(chat.title||chat.last?.asked||projectCredit(null,roomFor(chat)),"activity/chats","Chat history")
    const still=assistant(spaceColor(roomFor(chat)),30)
    const session=thread(el,{bot:chat.bot,id:chat.id,render:turns=>{
      el.innerHTML=turns.map(t=>`<article class="sw-turn"><strong>${esc(t.asked)}</strong><div>${still}<div class="md">${mdx(replyText(t))}</div></div></article>`).join("")||empty()
    }})
    ctx.cleanup=()=>session.close()
    return session.load()
  }
  head("Activity")
  const seen=new Set()
  const events=ctx.events.filter(e=>!e.hidden && !seen.has(e.id) && seen.add(e.id))
  const pending=e=>ctx.waitingEvents.includes(e)
  function list(items) {
    return items.map(e=>{
      const item=inboxEvent(e),p=byId(ctx.all,e.project)
      const name=p?.title||e.title
      const link=row(item.title,[name,item.detail].filter(Boolean).join(" · "),e.project?projectPath(ctx.rooms,e.project):"#/activity/projects",
        `<i class="sw-thumb">${preview(eventMedia(e)[0])}</i>`,date(e.at))
      return `<div class="sw-notice${pending(e)&&!e.seen?" unread":""}">${link}<button class="sw-more" data-notice="${events.indexOf(e)}" aria-label="Actions for ${esc(item.title)}">${icon("more")}</button></div>`
    }).join("")
  }
  el.innerHTML=group("Needs you",list(events.filter(pending)))+group("Workspace",
    row("Projects","","#/activity/projects",icon("folder"),ctx.all.length)+row("Chat history","","#/activity/chats",icon("chat"))+row("Shared links","","#/activity/sharing",icon("link")))+group("Recent",list(events.filter(e=>!pending(e))))
  for(const button of el.querySelectorAll("[data-notice]")) {
    const event=events[button.dataset.notice]
    const change=async(kind,undo=false)=>{
      if(!open()) return
      try {
        const body=kind==="seen"?{ids:[[event.id,event.at]]}:{ids:[event.id],undo}
        await api(kind==="seen"?"/v1/inbox/seen":"/v1/inbox/hide",{ws:ctx.ws,method:"POST",body:JSON.stringify(body)})
        if(!open()) return
        await ctx.refresh()
        if(open()) activity(page,ctx)
        if(kind==="hide"&&!undo) toast("Removed from Activity",()=>change("hide",true))
      } catch(e) { if(open()) toast(e.message) }
    }
    const project=byId(ctx.all,event.project)
    bindMenu(button.parentElement,()=>[
      ...(project?[...projectActions(ctx,project),"-"]:[]),
      {label:"Mark as read",icon:"check",hidden:!pending(event)||event.seen,onSelect:()=>change("seen")},
      {label:"Dismiss notification",icon:"close",onSelect:()=>change("hide")},
    ])
  }
  search("Search activity")
}

async function library(page,ctx,key,id,params) {
  const {el,head,search,tool,open,read}=page
  if (!key) head("Library")
  if (key==="assets") head("Collection","library","Library")
  if (key==="skills") {
    head(sections.skills[0],"library","Library")
    await ctx.loadSkills()
  }
  if (!key || key==="assets") await ctx.loadCampaigns()
  if (!open()) return
  const lists={clients:ctx.clients,agents:ctx.agents,workflows:ctx.boards,skills:ctx.skills}
  if(!key || key==="assets") {
    return collections(page,ctx,id,params,graphs=>browse(row,{...lists,research:graphs,projects:ctx.all}))
  }
  const [title]=key==="campaigns"?["Campaigns"]:Object.hasOwn(sections,key)?sections[key]:["Library","layers"]
  const base="library/"+key
  const editor={agents,workflows}[key]
  if(id && (editor?.mountPage || key==="clients")) {
    const item=byId(lists[key],id)
    const removal=item && resourceRemoval(ctx,key,item,"#/"+base)
    head(item?.name || title,base,title)
    if(key==="clients") {
      ctx.cleanup=()=>settings.unmount()
      return mountSection(tool(),"client-"+id,removal)
    }
    ctx.cleanup=editor.unmountPage
    return editor.mountPage(tool(),id,{removal,edit:params.has("edit"),back:backLink("#/"+base,title)})
  }
  const add=async()=>{
    if (key!=="clients") return createTool(ctx,key)
    const client=await createIdentity(ctx)
    if (open() && client) {
      ctx.clients.push(client)
      visit("#/library/clients/"+encodeURIComponent(client.id))
    }
  }
  const action={clients:"New identity",workflows:"New workflow",skills:"New skill"}[key]
  head(title,"library","Library",action,ctx.admin && action && add)
  if(key==="campaigns") {
    const body=tool()
    body.classList.add("wfl-campaigns")
    return campaigns(body,ctx.boards)
  }
  if(key==="effects") {
    const body=tool()
    const draw=q=>{effectsSearch(q);body.innerHTML=effectsPage();wireEffects(body,()=>draw(el.parentElement.querySelector("input").value))}
    draw("")
    return search("Search effects",draw)
  }
  if(key==="research") {
    if(id) {
      head("Swipe graph",base,title)
      const graph=await showGraph(tool(),id,(path,init)=>api(path,{...init,ws:ctx.ws}))
      if (graph?.title) head(graph.title,base,title)
      return
    }
    lists.research=(await read("/v1/swipe")).data
  }
  if(!open()) return
  const items=lists[key]
  if(!Array.isArray(items)) return void(el.innerHTML=empty("Section unavailable"))
  el.innerHTML=items.map((x,n)=>wrap(x,row(x.name||x.title||x.id,x.description||x.about||x.kind,
    key==="skills"?n:"#/"+base+"/"+encodeURIComponent(x.id),key==="clients"?clientMark(x,32):category(key),key==="skills"?scopeOf(ctx,x):x.paused?"Paused":""))).join("")||empty()
  bindRows(el,items,(x,r)=>resourceActions(ctx,key,x,r.querySelector("a")?.hash,action && ctx.admin && add))
  if(key==="skills") el.onclick=e=>{
    const pick=e.target.closest("[data-pick]")
    if(pick) skill(ctx,items[Number(pick.dataset.pick)]).catch(err=>toast(err.message))
  }
  search("Search "+title.toLowerCase())
}

function spaceSettings({el,head,search},ctx) {
  head("Spaces","settings","Settings","New space",ctx.admin && (()=>configure(ctx)))
  const rooms=ctx.rooms.filter(s=>!s.mine.hidden)
  el.innerHTML=rooms.map((s,i)=>{
    const identities=s.tags.clients.map(id=>byId(ctx.clients,id)?.name).filter(Boolean)
    const sub=[...identities,...s.flows.map(w=>w.name)].join(" · ") || s.purpose || "No identities or workflows selected"
    return row(s.name,sub,ctx.admin?i:threadURL(s),ctx.avatar(s,32),ctx.admin?"Edit":"Open")
  }).join("") || empty("No visible spaces")
  el.onclick=e=>{
    const pick=e.target.closest("[data-pick]")
    if(ctx.admin && pick) configure(ctx,rooms[Number(pick.dataset.pick)]).catch(err=>toast(err.message))
  }
  search("Search spaces, identities and workflows")
}

function pluginPage({el,head,search,tool},ctx,key) {
  head("Plugins","settings","Settings")
  const [name,provider]=pluginPages[key]
  const nav=Object.entries(pluginPages).map(([slug,[label]])=>
    `<a href="#/settings/${slug}"${slug===key?' aria-current="page"':""}>${esc(label)}</a>`).join("")
  el.parentElement.insertAdjacentHTML("afterbegin",`<nav class="sw-plugins" aria-label="Plugins">${nav}</nav>`)
  if(provider) {
    ctx.cleanup=()=>plugins.unmount()
    search(provider==="all"?plugins.placeholder:"Search "+name.toLowerCase(),q=>plugins.search(q,()=>{}))
    return plugins.mount(tool(),key)
  }
  if(key==="agents") {
    el.innerHTML=group("Access, skills and spending limits",ctx.agents.map(a=>{
      const rooms=ctx.rooms.filter(s=>s.agent===a.id && !s.mine.hidden).map(s=>s.name)
      return row(a.name,[scopeOf(ctx,a),...rooms].join(" · "),"#/library/agents/"+encodeURIComponent(a.id),icon("bot",19))
    }).join("") || empty("No agents in this workspace"))
    return search("Search agents, identities and spaces")
  }
  ctx.cleanup=()=>settings.unmount()
  return mountSection(tool(),key)
}

async function workspace(page,ctx,arg) {
  const {el,head,tool,search}=page
  const [path,query]=arg.split(/\?(.*)/),params=new URLSearchParams(query)
  const [section,key,id]=path.split("/").map(decodeURIComponent)
  if(section==="review") {
    const parent=params.get("from")==="inbox"?"activity":"activity/projects"
    head("Review",parent)
    if(!/^t-[\w-]+$/.test(key)) throw Error("Invalid project")
    await ctx.review({id:key},params.get("open")||undefined,()=>{if(page.open()) leave("#/"+parent)})
    return el.replaceChildren()
  }
  if(section==="library") return library(page,ctx,key,id,params)
  if(section==="activity" && key!=="sharing") return activity(page,ctx,key,id,params)
  if(key==="spaces") return spaceSettings(page,ctx)
  if(Object.hasOwn(pluginPages,key)) return pluginPage(page,ctx,key)
  const options={...preferences,...(state.staff?{admin:["Administration","key","Manage workspaces"]}:{})}
  const special={link,sharing,admin}[key]
  if(special?.mount && (key!=="admin"||state.staff) && (key==="sharing") === (section==="activity")) {
    head(key==="sharing"?"Shared links":options[key]?.[0]||special.title,section,section==="activity"?"Activity":"Settings","Share",key==="sharing" && shareSomething)
    if(special.search) search(special.placeholder||"Search",q=>special.search(q,()=>{}))
    ctx.cleanup=()=>special.unmount?.()
    return special.mount(tool(),key==="link"?query:id)
  }
  if(Object.hasOwn(preferences,key)||key==="invite") {
    head(preferences[key]?.[0]||"People","settings","Settings")
    ctx.cleanup=()=>settings.unmount()
    return mountSection(tool(),key)
  }
  head("Settings")
  const item=([k,[name,mark,hint]])=>row(name,hint,"#/settings/"+k,icon(mark,19),"",k==="connections"?
    "connected apps composio zernio paid tools paid media "+Object.values(pluginPages).map(([title])=>title).join(" "):"")
  const {account,...shared}=options
  el.innerHTML=group("Personal",item(["account",account]))+
    group(state.settings?.workspace?.name || ctx.ws,Object.entries(shared).map(item).join(""))
  search("Search settings")
}
export function workspacePage(host,ctx,arg) {
  const view=page(host,ctx)
  return workspace(view,ctx,arg).catch(view.failure)
}
