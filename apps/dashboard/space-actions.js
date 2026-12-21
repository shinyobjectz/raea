import { api, esc } from "/base.js"
import { visit } from "/app.js"
import { ask, dropdown, icon, toast } from "/ui.js"
import { configure } from "/space-settings.js"
import { clearSpaceChat, cleared, deletionReason, projectPath, threadURL } from "./space-model.js"
import * as views from "/views.js"

// Keep links native. The adjacent button and the entire row resolve to one menu.
const menus = new WeakMap()
export function actionsFor(target) {
  for(let el=target;el;el=el.parentElement) {
    const items=menus.get(el)
    if(items) return items()
  }
  return null
}
export function bindMenu(el,items) {
  menus.set(el,items)
  const button=el.querySelector(":scope > .sw-more")
  if(button) dropdown(button,()=>actionsFor(button),{align:"end"})
}
export const more = name=>`<button type="button" class="sw-more" aria-label="Actions for ${esc(name)}" title="More actions">${icon("more",18)}</button>`
export const wrap = (x,body,kind="row")=>`<div class="sw-actions" data-actions="${kind}" data-key="${esc(x.id)}">${body}${more(x.name||x.title||"chat")}</div>`
export function bindRows(el,items,menu,kind="row") {
  const byId=new Map(items.map(x=>[x.id,x]))
  for(const row of el.querySelectorAll(`[data-actions="${kind}"]`)) {
    const x=byId.get(row.dataset.key)
    if(x) bindMenu(row,()=>menu(x,row))
  }
}

export const action=(label,icon,fn,options={})=>({label,icon,...options,onSelect:()=>Promise.resolve().then(fn).catch(e=>toast(e.message))})
export const go=(label,icon,href)=>action(label,icon,()=>visit(href))
export function change(ctx,path,body,method="PATCH") {
  if(!ctx.alive()) throw Error("Reopen the workspace to continue.")
  return api(path,{ws:ctx.ws,method,body:JSON.stringify(body)})
}
export function removeAction(ctx,kind,x,label,body,path,after) {
  const reason=deletionReason(ctx,kind,x)
  return action(label+"…","trash",async()=>{
    if(reason || !await ask({title:`${label}?\n“${x.name||x.title}”`,body,ok:"Delete",danger:true})) return
    await change(ctx,path,undefined,"DELETE")
    if(ctx.alive()) await after()
  },{danger:!reason,disabled:!!reason,kbd:reason})
}

function clearAction(ctx,room) {
  const busy=ctx.space===room && ctx.chat?.busy()
  return action("Clear chat…","chat",()=>clearSpaceChat(ctx,room,()=>ask({
    title:"Clear chat in “"+room.name+"”?",
    body:"Start a fresh conversation for yourself. The previous messages stay in Chat history. Projects and files stay in this Space.",
    ok:"Clear chat",
  })),{disabled:!!busy,kbd:busy?"Wait for the reply":""})
}

export function spaceActions(ctx,s) {
  const toggle=async key=>{
    if(!ctx.alive()) return
    await ctx.toggle(s,key)
    if(ctx.alive() && key==="hidden" && s.mine.hidden)
      toast("Hidden for you. Restore from Hidden spaces.",()=>{if(ctx.alive() && s.mine.hidden) ctx.toggle(s,key).catch(()=>{})})
  }
  return [
    go("Open space","chat",threadURL(s)),
    ...(s.mine.session?[clearAction(ctx,s)]:[]),
    action(s.mine.pinned?"Unpin":"Pin",s.mine.pinned?"pinoff":"pin",()=>toggle("pinned")),
    action(s.mine.hidden?"Restore space":"Hide for me","archive",()=>toggle("hidden")),
    "-",
    action("Edit space…","edit",()=>configure(ctx,s),{disabled:!ctx.admin,kbd:ctx.admin?"":"Admins only"}),
    action("New space…","plus",()=>configure(ctx),{hidden:!ctx.admin}),
    removeAction(ctx,"spaces",s,"Delete space for everyone",
      "Everyone loses this shared view. Projects, chat history, workflows and files stay in the workspace. To remove it only from your list, choose Hide for me.",
      `/v1/boards/${s.id}`,()=>{views.forget();ctx.removeRoom(s)}),
  ]
}

export function projectActions(ctx,p,where="") {
  const path=`/v1/projects/${encodeURIComponent(p.id)}`
  const archived=cleared(p), busy=["working","queued"].includes(p.status)
  const update=async body=>{
    await change(ctx,path,body)
    await ctx.changed(p,!!body.cleared)
  }
  const archive=async()=>{
    if (!archived && !await ask({title:`Archive “${p.title}”?`,body:"This removes it from active projects for everyone. Files and feedback stay. Restore it from Projects → Archived, or it returns when its status changes.",ok:"Archive"})) return
    await update({cleared:!archived})
  }
  return [
    {...go("Open project","folder",projectPath(ctx.rooms,p.id)),hidden:where==="document"},
    {...go("Open review","layers","#/review/"+p.id),hidden:where==="review"||p.status==="draft"},
    "-",
    action("New project…","plus",()=>ctx.newProject(),{hidden:!!where}),
    action("Rename project…","rename",async()=>{
      const title=(await ask({title:"Rename project",input:"line",value:p.title,ok:"Rename"})||"").trim()
      if(title && title!==p.title) await update({title})
    }),
    action("Edit tags…","edit",async()=>{if(await views.editTags(p)) await ctx.changed(p)},{key:"tags"}),
    "-",
    action(archived?"Restore project":"Archive project…",archived?"undo":"archive",archive,{disabled:busy,kbd:busy?"Run in progress":""}),
    removeAction(ctx,"projects",p,"Delete project","This permanently removes its files, feedback and review link for everyone. This cannot be undone.",path,()=>ctx.changed(p,true)),
  ]
}

export function chatActions(ctx,x,url,room) {
  const patch=async body=>{
    await change(ctx,`/v1/chats/${encodeURIComponent(x.bot)}/${encodeURIComponent(x.id)}`,body)
    ctx.redraw()
  }
  return [
    go("Open conversation","chat",url),
    action("Rename chat…","rename",async()=>{
      const title=await ask({title:"Rename chat",input:"line",value:x.title,ok:"Rename"})
      if(title && title!==x.title) await patch({title})
    }),
    room && !x.archived ? clearAction(ctx,room) : action(x.archived?"Restore chat":"Archive chat",x.archived?"undo":"archive",()=>patch({archived:!x.archived})),
  ]
}
