import { esc, statusWord } from "/base.js"
import { icon } from "/ui.js"
import { inboxEvent } from "/inbox-event.js"
import { bindMenu, more, spaceActions } from "/space-actions.js"
import { usedSkills } from "/space-settings.js"

const row = (attr,ic,label,value="") => `<button ${attr}>${icon(ic,17)}<span>${esc(label)}</span><small>${esc(value)}</small>${icon("chev",13)}</button>`
const go = (path,ic,label,value="") => `<a href="#/${esc(path)}">${icon(ic,17)}<span>${esc(label)}</span><small>${esc(value)}</small>${icon("chev",13)}</a>`
function info(ctx) {
  const s=ctx.space, a=s.primary
  return `<div class="sp-tools"><div class="sp-contact">${ctx.avatar(s,53)}<strong>${esc(s.name)}</strong>
    <button data-pin title="${s.mine.pinned?"Unpin":"Pin"}">${icon(s.mine.pinned?"pinoff":"pin")}</button>${more(s.name)}</div>
    ${ctx.admin ? row("data-edit","edit","Edit space") : ""}
    ${s.purpose?`<p>${esc(s.purpose)}</p>`:""}
    ${s.tags.clients.length?`<h4>Identities</h4>${ctx.clients.filter(c=>s.tags.clients.includes(c.id)).map(c=>go("library/clients/"+c.id,"palette",c.name)).join("")}`:""}
    ${s.mine.session ? go("chats/"+s.mine.bot+"~"+s.mine.session,"chat","Open full conversation")+row("data-reset","plus","Start a new conversation") : ""}
    <h4>Skills</h4>${usedSkills(ctx,s).map(k=>row('data-skill="'+esc(k.id)+'"',"layers",k.name,a.skills.includes(k.id)?"":"Workflow")).join("") || "<p>No skills attached</p>"}
    <h4>Workflows</h4>${s.flows.map(w=>go("workflows/"+w.id,"workflow",w.name,w.paused?"Paused":"")).join("") || "<p>No workflows attached</p>"}
    </div>`
}

export function summary(ctx,p) {
  const event = ctx.events.find(e=>!e.hidden && e.project===p.id)
  if (!event) return statusWord(p.status)
  const change = inboxEvent(event)
  return change.detail || change.title
}

export function panel(ctx,kind) {
  const el = ctx.root.querySelector(".sp-side")
  el.hidden = !kind
  ctx.side = kind
  const head = ctx.root.querySelector(".sp-top")
  head?.querySelector("[data-info]")?.setAttribute("aria-expanded",String(!!kind))
  if (!kind) return el.replaceChildren()
  const pending = !ctx.skills
  el.innerHTML = `<div class="sp-bar"><strong class="sp-flex">Space info</strong>
    <button data-close aria-label="Close panel">${icon("close",18)}</button></div>${pending?'<p class="sp-empty">Loading…</p>':info(ctx)}`
  if (pending) {
    const message = el.querySelector(".sp-empty")
    return ctx.loadSkills().then(()=>{
      if (ctx.alive() && message.isConnected) panel(ctx,kind)
    }).catch(e=>{message.textContent=e.message})
  }
  const room=ctx.space
  bindMenu(el.querySelector(".sp-contact"),()=>spaceActions(ctx,room))
}
