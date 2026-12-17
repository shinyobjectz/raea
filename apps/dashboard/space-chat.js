import { esc, md, statusWord } from "/base.js"
import { dropdown, icon, toast } from "/ui.js"
import { thread, upload } from "/chats.js"
import { projectOn } from "/newproject.js"
import { eventMedia, inboxEvent } from "/inbox-event.js"
import { timeline, projectRef, suggestedForm } from "/space-model.js"
import { bindMenu, projectActions, spaceActions } from "/space-actions.js"
import { gallery, threadURL, reviewURL } from "/space-document.js"
import { spaceClient } from "/space-settings.js"

const hour = at => new Date(at).toLocaleTimeString([], {hour:"numeric",minute:"2-digit"})
const date = at => new Date(at).toLocaleDateString([], {month:"short",day:"numeric"})
export const replyText = t => (t.output || []).filter(i=>i.type==="message").flatMap(i=>(i.content||[]).map(c=>c.text)).join("\n").trim()
const eyes = '<span class="sp-eyes" aria-hidden="true"></span>'
const link = (ctx,p) => `<a class="sp-mention" data-project="${esc(p.id)}" title="${esc(p.title)}" href="${threadURL(ctx.space,p)}">${icon("folder",13)} ${esc(p.title)}</a>`
function message(ctx,t,at) {
  const body = v => md(v).replace(/(?:@|#\/projects\/)?\bt-[a-z0-9_-]+\b/gi, match=>{
    const p = projectRef(match.slice(match.indexOf("t-")),ctx.space.items)
    return p ? link(ctx,p) : match
  })
  const running = ["queued","in_progress"].includes(t.status)
  const reply = replyText(t), failed = t.status==="failed"
  const status = failed ? t.error?.message || (typeof t.error==="string" ? t.error : "Message failed") : t.status==="cancelled" ? "Stopped" : ""
  return `<section class="sp-sent"><small>You · ${hour(at)}</small><div class="sp-bubble">${body(t.asked || "")}</div></section>
    <section class="sp-reply">${eyes}<div><small>${esc(ctx.space.primary.name)} · ${hour(at)}</small>
      ${reply ? `<div class="sp-bubble">${body(reply)}</div>` : ""}
      ${running ? '<small role="status">Working…</small>' : ""}
      ${status ? `<small role="alert">${esc(status)}</small><button data-retry>Copy to composer</button>` : ""}
    </div></section>`
}

function update(ctx,p,e,at) {
  const event = e ? inboxEvent(e) : {title:statusWord(p.status)}
  const files = e ? eventMedia(e) : []
  const reason = e?.intent === "fyi" ? "For review" : event.title
  const author = p.poster || p.agent_name || ctx.agents.find(a=>a.id===p.agent)?.name || ctx.space.name
  return `<section class="sp-reply" data-project="${esc(p.id)}">${eyes}<div>
    <small>${esc(author)} ${link(ctx,p)} ${hour(at)}</small>
    <div class="sp-bubble">${esc(event.detail || event.title)}</div>
    ${files.length ? `<div class="sp-artifact">
      <small>${icon("layers",14)} ${files.length} ${files.length===1?"file":"files"} <b>${esc(reason)}</b></small>
      <div class="sp-grid">${gallery(files,files.slice(0,2).map((_,i)=>i))}</div>
      <a href="${threadURL(ctx.space,p)}">${icon("board",15)} ${files.length>2 ? "Explore all " + files.length : "View results"}</a>
    </div>` : ""}
    <a class="sp-action" href="${reviewURL(p)}">${esc(event.action || reason)} ${icon("chev",13)}</a>
    ${e?.summary && e.summary !== event.detail ? `<details><summary>Original report</summary>${md(e.summary)}</details>` : ""}
    </div></section>`
}

export async function startForm(ctx,w,prefill="") {
  const s = ctx.space
  const p = await projectOn(w,prefill,{form:true,client:spaceClient(s),tags:s.tags.project_tags})
  if (p && !p.mode && ctx.alive()) await ctx.created(p)
}

export function conversation(host,ctx,prefill) {
  const s = ctx.space
  host.innerHTML = `<header class="sp-top">
    <button class="sp-mobile" data-list aria-label="Spaces">${icon("back",20)}</button>
    <button data-info title="Space info">${ctx.avatar(s,46)}<span>${esc(s.name)} ${icon("chev",12)}</span></button>
    <button data-projects title="Projects" aria-label="Projects">${icon("folder",19)}<span>Projects</span></button>
    </header>
    <div class="sp-stream" role="log" aria-label="Conversation"></div>
    <div class="sp-foot">
    <div class="sp-files"></div><button type="button" class="sp-suggest" hidden></button>
    <form class="sp-write">
      <button type="button" title="Attach or start a workflow" aria-label="Attach or start a workflow">${icon("plus",20)}</button>
      <div><textarea aria-label="Message" rows="1" placeholder="Message ${esc(s.name)}"></textarea>
      <button type="submit" title="Send message" aria-label="Send message">${icon("arrow-up",18)}</button></div>
      <input type="file" multiple hidden>
    </form></div>`
  bindMenu(host.querySelector(".sp-top"),()=>spaceActions(ctx,s))
  const log = host.querySelector(".sp-stream"), form = host.querySelector("form")
  const area = form.querySelector("textarea"), send = form.querySelector('[type="submit"]'), input = form.querySelector("input")
  const files = host.querySelector(".sp-files")
  const key = JSON.stringify(["compose",ctx.ws,ctx.viewer,s.id])
  let selected = s.attachments || [], uploading = false, loading = !!s.mine.session, turns = [], watching = false, last = null
  try { area.value = sessionStorage.getItem(key) || "" } catch { area.value = "" }
  if (prefill && !area.value) area.value=prefill
  else if (prefill) toast("Your unsent draft is still in the composer.")
  const suggest = host.querySelector(".sp-suggest")
  const ready = () => {
    const named = suggestedForm(s.forms,area.value)
    suggest.hidden = !named
    if (named) {
      suggest.innerHTML = `${icon("workflow",15)} Open ${esc(named.name)} form with this draft`
      suggest.onclick = ()=>startForm(ctx,named,area.value).catch(e=>toast(e.message))
    }
    const busy = chat.running()
    send.innerHTML = icon(busy ? "stop" : "arrow-up",18)
    send.title = busy ? "Stop" : "Send message"
    send.setAttribute("aria-label",send.title)
    send.disabled = uploading || loading || !busy && !area.value.trim() && !selected.length
    area.style.height = "auto"
    area.style.height = Math.min(150,area.scrollHeight)+"px"
    try { sessionStorage.setItem(key,area.value) } catch { area.title = "Draft storage unavailable" }
  }
  const draw = () => {
    if (!host.isConnected) return
    const bottom = log.scrollHeight - log.clientHeight - log.scrollTop < 80
    const opened = new Set([...log.querySelectorAll("details[open]")].map(x=>x.closest("section").dataset.project))
    let prev = ""
    const rows = timeline(s.items,ctx.events,turns)
    const html = rows.map(({at,project,event,turn},i)=>{
      const day = date(at), separator = day===prev ? "" : `<time>${day}</time>`
      prev = day
      return separator + `<div data-row="${i}">${turn ? message(ctx,turn,at) : update(ctx,project,event,at)}</div>`
    }).join("") || `<div class="sp-welcome">${ctx.avatar(s,66)}<h2>${esc(s.name)}</h2>
      <p>${loading ? "Loading conversation…" : "Ask "+esc(s.primary.name)+" a question or start with a brief."}</p>
      ${s.forms.map(w=>`<button data-flow="${esc(w.id)}">${icon("workflow",18)} ${esc(w.name)}</button>`).join("")}</div>`
    if (html !== last) {
      last = html
      log.innerHTML = html
      for(const row of log.querySelectorAll("[data-project]")) {
        const p=s.items.find(x=>x.id===row.dataset.project)
        if (p) bindMenu(row,()=>projectActions(ctx,p))
      }
      for (const d of log.querySelectorAll("details")) d.open = opened.has(d.closest("section").dataset.project)
      if (bottom) log.scrollTop = log.scrollHeight
      log.onclick = e=>{
        const row = rows[e.target.closest("[data-row]")?.dataset.row]
        if (e.target.closest("[data-retry]") && row) {area.value = row.turn.asked; ready(); area.focus()}
        const cut = e.target.closest("[data-cut]")
        if (cut && row?.event) ctx.review(row.project,eventMedia(row.event)[cut.dataset.cut]?.url)
      }
    }
    const ref = chat.ref()
    if (ref?.bot && !watching && !s.mine.session) {
      watching = true
      ctx.preference(s,{bot:ref.bot,session:ref.id}).catch(()=> { watching=false })
    }
    const t = turns.at(-1)
    if (t) ctx.preview(s,t.asked,t.at)
    ready()
  }
  const chat = thread(log,{agent:s.agent,bot:s.mine.bot,id:s.mine.session,render:items=>{
    turns = items
    for (const t of turns) t.at ??= t.created_at ? t.created_at * 1000 : Date.now()
    draw()
  }})
  const attach = () => {
    s.attachments=selected
    files.innerHTML = selected.map((f,i)=>`<button data-remove="${i}">${esc(f.name)} ${icon("close",12)}</button>`).join("")
    ready()
  }
  input.onchange = () => {selected=[...selected,...input.files].slice(0,10); input.value="";attach()}
  files.onclick = e=>{const b=e.target.closest("button");if(b){selected.splice(+b.dataset.remove,1);attach()}}
  dropdown(form.firstElementChild,()=>[
    {label:"Attach files",icon:"upload",onSelect:()=>input.click()},
    s.items.length && {label:"Mention a project",icon:"folder",items:s.items.map(p=>({label:p.title,hint:p.id,onSelect:()=>{
      area.setRangeText("@"+p.id+" ",area.selectionStart,area.selectionEnd,"end"); ready();area.focus()
    }}))},
    ...s.forms.map(w=>({label:w.name,icon:"workflow",hint:"Open form",onSelect:()=>startForm(ctx,w,area.value)})),
  ].filter(Boolean))
  area.oninput = ready
  area.onkeydown = e=>{
    if (e.key==="Enter" && !e.shiftKey && !e.isComposing && !matchMedia("(pointer:coarse)").matches) {
      e.preventDefault()
      if (!send.disabled && !chat.running()) form.requestSubmit()
    }
  }
  form.onsubmit = async e=>{
    e.preventDefault()
    if (send.disabled) return
    if (chat.running()) return chat.stop()
    const value = area.value.trim()
    uploading = true
    area.readOnly = true
    ready()
    try {
      const uploads = selected.length ? await upload(selected,chat.ref() ? {bot:chat.ref().bot} : {agent:s.agent}) : []
      if (!host.isConnected) return
      area.value = ""
      selected = []
      attach()
      chat.ask(value,uploads).then(()=>ctx.refresh())
    } catch(e) { toast(e.message) } finally { area.readOnly = false; uploading = false; ready() }
  }
  draw()
  if (selected.length) attach()
  if (prefill) area.focus()
  chat.load().then(()=>{loading=false;draw()}).catch(e=>{
    if (!host.isConnected) return
    log.insertAdjacentHTML("beforeend",`<p role="alert">${esc(e.message)} <button data-refresh>Try again</button></p>`)
  })
  return {draw,close:()=>chat.close()}
}
