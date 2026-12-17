import { esc, statusWord } from "/base.js"
import { icon } from "/ui.js"
import { projectGroups,groupLabel } from "/project-groups.js"
import { inboxEvent } from "/inbox-event.js"
import { preview,output,threadURL } from "/space-document.js"
import { wrap, bindRows, bindMenu, more, projectActions, spaceActions } from "/space-actions.js"
import { usedSkills } from "/space-settings.js"

const row = (attr,ic,label,value="") => `<button ${attr}>${icon(ic,17)}<span>${esc(label)}</span><small>${esc(value)}</small>${icon("chev",13)}</button>`
const go = (path,ic,label,value="") => `<a href="#/${esc(path)}">${icon(ic,17)}<span>${esc(label)}</span><small>${esc(value)}</small>${icon("chev",13)}</a>`
function info(ctx) {
  const s=ctx.space, a=s.primary
  const profiles = ctx.profiles.filter(p=>p.client===s.client?.id)
  return `<div class="sp-tools"><div class="sp-contact">${ctx.avatar(s,53)}<strong>${esc(s.name)}</strong>
    <button data-pin title="${s.mine.pinned?"Unpin":"Pin"}">${icon(s.mine.pinned?"pinoff":"pin")}</button>${more(s.name)}</div>
    ${ctx.admin ? row("data-edit","edit","Edit space") : ""}
    ${row("data-projects","folder","Projects",s.items.length)}
    ${s.purpose?`<p>${esc(s.purpose)}</p>`:""}
    ${s.tags.clients.length?`<h4>Identities</h4>${ctx.clients.filter(c=>s.tags.clients.includes(c.id)).map(c=>go("library/clients/"+c.id,"palette",c.name)).join("")}`:""}
    ${s.mine.session ? go("chats/"+s.mine.bot+"~"+s.mine.session,"chat","Open full conversation")+row("data-reset","plus","Start a new conversation") : ""}
    <h4>Skills</h4>${usedSkills(ctx,s).map(k=>row('data-skill="'+esc(k.id)+'"',"layers",k.name,a.skills.includes(k.id)?"":"Workflow")).join("") || "<p>No skills attached</p>"}
    <h4>Workflows</h4>${s.flows.map(w=>go("workflows/"+w.id,"workflow",w.name,w.paused?"Paused":"")).join("") || "<p>No workflows attached</p>"}
    ${profiles.length ? `<h4>App kits</h4>${profiles.map(p=>go("workflows/campaigns?profile="+encodeURIComponent(p.id),"layers",p.name,p.count+" items")).join("")}` : ""}
    </div>`
}

export function summary(ctx,p) {
  const event = ctx.events.find(e=>!e.hidden && e.project===p.id)
  if (!event) return statusWord(p.status)
  const change = inboxEvent(event)
  return change.detail || change.title
}

function projects(ctx,query,expanded) {
  const list = ctx.space.items.filter(p=>[p.title,p.id,p.status,...(p.tags || [])].join(" ").toLowerCase().includes(query))
  const {visible,folds} = projectGroups(list,expanded,!!query)
  return visible.map(p=>{
    const group = folds.get(p.id)
    const {files,report} = output(p,ctx.events)
    const status = report?.intent==="fyi" ? "For review" : statusWord(p.status)
    return wrap(p,`<a class="sp-project" href="${threadURL(ctx.space,p)}">
      <span>${preview(files[0])}</span>
      <div><small>${esc(status)}</small><strong>${esc(p.title)}</strong><p>${esc(summary(ctx,p))}</p></div>
      </a>`,"project")+`${group?`<button data-expand="${esc(p.id)}">${esc(groupLabel(group))}</button>`:""}`
  }).join("") || `<p class="sp-empty">${query?"No matching projects":"No open projects"}</p>`
}

export function panel(ctx,kind) {
  const el = ctx.root.querySelector(".sp-side")
  el.hidden = !kind
  ctx.side = kind
  const head = ctx.root.querySelector(".sp-top")
  for (const b of head?.querySelectorAll("[data-info],[data-projects]") || []) b.setAttribute("aria-expanded",String(kind==="info" && b.hasAttribute("data-info") || kind==="projects" && b.hasAttribute("data-projects")))
  if (!kind) return el.replaceChildren()
  const list = kind==="projects"
  const pending = !list && (!ctx.skills || !ctx.profiles)
  el.innerHTML = `<div class="sp-bar"><strong class="sp-flex">${list?"Projects":"Space info"}</strong>
    ${list?'<button data-start title="New project">'+icon("plus",18)+'</button>':""}
    <button data-close aria-label="Close panel">${icon("close",18)}</button></div>
    ${list?'<input type="search" aria-label="Find a project" placeholder="Find a project"><div class="sp-found"></div>':pending?'<p class="sp-empty">Loading…</p>':info(ctx)}`
  if (pending) {
    const message = el.querySelector(".sp-empty")
    return Promise.all([ctx.loadSkills(),ctx.loadKits()]).then(()=>{
      if (ctx.alive() && message.isConnected) panel(ctx,kind)
    }).catch(e=>{message.textContent=e.message})
  }
  if (!list) {
    const room=ctx.space
    bindMenu(el.querySelector(".sp-contact"),()=>spaceActions(ctx,room))
    return
  }
  const input = el.querySelector("input"), found = el.querySelector(".sp-found"), expanded = new Set()
  const draw = ()=>{
    found.innerHTML=projects(ctx,input.value.trim().toLowerCase(),expanded)
    bindRows(found,ctx.space.items,p=>projectActions(ctx,p),"project")
  }
  input.oninput = draw
  found.onclick = e=>{
    const id=e.target.closest("[data-expand]")?.dataset.expand
    if (id) { if(expanded.has(id)) expanded.delete(id);else expanded.add(id);draw() }
  }
  draw()
}
