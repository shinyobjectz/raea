import { threadQuestion } from "./brief-questions.js"
import { assistant, spaceColor, replyActivity } from "/assistant/index.js"
import { api } from "/app.js"
import { sourceDraft } from "/source-draft.js"
import { setHtml } from "/keyed.js"
import { startInSpace, launches, observeLaunch, forgetLaunch, activity, signal } from "/space-launch.js"
import { ago, esc, md, statusWord } from "/base.js"
import { dropdown, icon, toast } from "/ui.js"
import { thread, upload, replyText } from "/chats.js"
import { mdx } from "/chat-markdown.js"
import { projectOn, voiceFirst } from "/newproject.js"
import { eventMedia, mediaCount, inboxEvent } from "/inbox-event.js"
import { timeline, projectCredit, projectRef, suggestedForm, contextFor } from "/space-model.js"
import { more, bindMenu, projectActions, spaceActions } from "/space-actions.js"
import { mountQuestion, gallery, threadURL, output, cardIndices } from "/space-document.js"
import { spaceClient } from "/space-settings.js"

const hour = at => new Date(at).toLocaleTimeString([], {hour:"numeric",minute:"2-digit"})
const date = at => new Date(at).toLocaleDateString([], {month:"short",day:"numeric"})
export {replyText}
const wordsOnly=text=>(text||"").replace(/\n\n\[Space context\] \{[^\n]+\}$/,"")
const link = (ctx,p) => `<a class="sp-mention" data-project="${esc(p.id)}" title="${esc(p.title)}" href="${threadURL(ctx.space,p)}">${icon("folder",13)} ${esc(p.title)}</a>`
function body(ctx,v,format=mdx) {
  // Resolve project mentions only in prose. Preserve existing links, tag attributes and code.
  return format(v).replace(/<a\b[^>]*>.*?<\/a>|<code>[\s\S]*?<\/code>|<[^>]+>|(?:@|#\/projects\/)?\bt-[a-z0-9_-]+\b/gi, match=>{
    if(match.startsWith("<"))return match
    const p = projectRef(match.slice(match.indexOf("t-")),ctx.space.items)
    return p ? link(ctx,p) : match
  })
}
function sourceForm(forms,text,files=[]) {
  const draft=sourceDraft(text,files)
  return suggestedForm(forms,text,!!(draft.links.length || files.length))
}
function message(ctx,t,at,current) {
  const activity = current && replyActivity(t)
  const given=wordsOnly(t.asked)
  const review=sourceDraft(given).links.length && sourceForm(ctx.space.forms,given)
  const reply = !activity && replyText(t), failed = t.status==="failed"
  const status = failed ? t.error?.message || (typeof t.error==="string" ? t.error : "Message failed") : t.status==="cancelled" ? "Stopped" : ""
  return `<section class="sp-sent"><small>You · ${hour(at)}</small><div class="sp-bubble">${body(ctx,given,md)}</div>${review?`<button data-sources>Review sources in ${esc(review.name)}</button>`:""}</section>
    <section class="sp-reply"${current?" data-current":""}>${assistant(spaceColor(ctx.space),36,activity)}<div><small>${esc(ctx.space.name)} · ${hour(at)}</small>
      ${activity ? '<div class="sp-bubble md" data-stream></div>' : reply ? `<div class="sp-bubble md">${body(ctx,reply)}</div>` : ""}
      ${activity ? '<small class="sp-awaiting" role="status">Working…</small>' : ""}
      ${status ? `<small role="alert">${esc(status)}</small><button data-retry>Copy to composer</button>` : ""}
    </div></section>`
}

function update(ctx,p,e,at) {
  const current = activity(p,e)
  const event = e ? inboxEvent(e) : {title:statusWord(p.status)}
  const files = e && eventMedia(e).length ? output(p,ctx.events).files : []
  const cuts = cardIndices(files,e)
  const question=threadQuestion(p,e)
  const reason = question?"Available to watch":e?.intent === "fyi" ? "For review" : event.title
  const author = projectCredit(p,ctx.space)
  return `<section class="sp-reply" data-project="${esc(p.id)}">${assistant(spaceColor(ctx.space))}<div>
    <small>${esc(author)} ${cuts.length?"·":link(ctx,p)} ${hour(at)}</small>
    ${question?`<div class="sp-question" data-question="${esc(p.id)}" data-report="${question.report}"></div>`:
    `<div class="sp-bubble">${current ? signal(current.animate) : ""}${esc(current && (current.queued || !e?.step || current.title!=="Work in progress") ? current.title : event.detail || event.title)}</div>`}
    ${current ? `<a class="sp-progress" href="${threadURL(ctx.space,p)}">${current.at ? "Updated "+ago(current.at)+" · " : ""}View project ${icon("chev",12)}</a>` : ""}
    ${cuts.length ? `<div class="sp-artifact">
      <a class="sp-card-link" href="${threadURL(ctx.space,p)}?results=${encodeURIComponent(e.id)}" title="${esc(p.title)}">
        ${icon("folder",18)}<span><strong>${esc(p.title)}</strong>
        <small>${mediaCount(cuts.map(i=>files[i]))} · ${esc(reason)}</small></span>${icon("chev",15)}
      </a>
      <div class="sp-grid">${gallery(files,cuts.slice(0,2))}</div>
    </div>` : ""}
    </div></section>`
}

const launchKey=(ctx,s)=>JSON.stringify([ctx.ws,ctx.viewer,s.id])
export async function startForm(ctx,w,prefill="",files=[]) {
  const s=ctx.space, key=launchKey(ctx,s)
  const prior=launches(key).find(item=>item.id===w.id)
  if (prior && !prior.error) return toast("This project is already being submitted.")
  await projectOn(w,prefill,{
    form:true, draft:prior ? {answers:prior.draft} : sourceDraft(prefill,files),
    client:spaceClient(s), tags:s.tags.project_tags,
    handoff:(v,send)=>startInSpace(key,w,v,send),
  })
}

function submissionStatus(host,ctx,s) {
  const key=launchKey(ctx,s)
  const paint=()=>{
    const items=launches(key).filter(item=>item.error || !s.items.some(p=>p.from===item.id && p.title===item.title && p.created_at>=item.at))
    const html=items.map(item=>`<div>
      <strong>${esc(item.title)}</strong>
      ${item.error ? `<span role="alert">${esc(item.error)}</span>
        <button type="button" data-edit="${esc(item.id)}">Edit submission</button>
        <button type="button" data-forget="${esc(item.id)}">Discard draft</button>`
        : `<span>${signal(true)}Submitting project…</span>`}
    </div>`).join("")
    setHtml(host,html)
  }
  host.onclick=e=>{
    const {edit,forget}=e.target.dataset
    if(forget)forgetLaunch(key,forget)
    if(edit){
      const w=s.forms.find(w=>w.id===edit)
      if(w)startForm(ctx,w).catch(e=>toast(e.message))
      else toast("This workflow is no longer available.")
    }
  }
  const stop=observeLaunch(key,project=>{
    if (project)ctx.refresh().then(paint)
    else paint()
  })
  return {paint,stop}
}

export function conversation(host,ctx,prefill) {
  const s = ctx.space
  host.innerHTML = `<header class="sp-top">
    <button class="sp-mobile" data-list aria-label="Spaces">${icon("back",20)}</button>
    <button data-info title="Space info">${ctx.avatar(s,46)}<span>${esc(s.name)} ${icon("chev",12)}</span></button>
    <div class="sp-chat-tools"><div class="sp-project-buttons" role="group" aria-label="Projects">
      <a data-projects href="${threadURL(s)}" title="Projects" aria-label="Projects">${icon("folder",17)}<span>Projects</span></a>
      <button data-start title="New project" aria-label="New project">${icon("plus",17)}</button>
    </div>${more(s.name)}</div>
    </header>
    <div class="sp-stream" role="log" aria-label="Conversation"></div>
    <div class="sp-submissions" role="status"></div>
    <div class="sp-foot">
    <div class="sp-files"></div><div class="sp-source" role="status" hidden></div><button type="button" class="sp-suggest" hidden></button>
    <form class="sp-write">
      <button type="button" title="Attach or start a workflow" aria-label="Attach or start a workflow">${icon("plus",20)}</button>
      <div><textarea aria-label="Message" rows="1" placeholder="Message ${esc(s.name)}"></textarea>
      <button type="submit" title="Send message" aria-label="Send message">${icon("arrow-up",18)}</button></div>
      <input type="file" multiple hidden>
    </form></div>`
  bindMenu(host.querySelector(".sp-top"),()=>spaceActions(ctx,s))
  bindMenu(host.querySelector(".sp-chat-tools"),()=>spaceActions(ctx,s))
  const log = host.querySelector(".sp-stream"), form = host.querySelector("form")
  const area = form.querySelector("textarea"), send = form.querySelector('[type="submit"]'), input = form.querySelector("input")
  const files = host.querySelector(".sp-files")
  const key = JSON.stringify(["compose",ctx.ws,ctx.viewer,s.id])
  let selected = s.attachments || [], uploading = false, loading = !!s.mine.session, turns = [], watching = false, last = null
  try { area.value = sessionStorage.getItem(key) || "" } catch { area.value = "" }
  if (prefill && !area.value) area.value=prefill
  else if (prefill) toast("Your unsent draft is still in the composer.")
  const suggest = host.querySelector(".sp-suggest")
  const status=host.querySelector(".sp-source"),client=spaceClient(s)
  let old="",check
  const inspect=links=>{
    if(!client)return
    const sig=JSON.stringify(links.map(a=>a.url))
    if(old===sig)return
    old=sig
    clearTimeout(check)
    status.hidden=!links.length
    if(!links.length)return
    status.textContent="Checking connected sources…"
    check=setTimeout(async()=>{
      if(!host.isConnected)return
      try{
        const result=await api("/v1/libraries/footage",{method:"POST",body:JSON.stringify({inspect:true,client,links})})
        if(sig!==old || !host.isConnected)return
        const known=new Map((result.known??[]).map(k=>[k.url,k.says]))
        status.textContent=links.map(l=>known.get(l.url)??"Review this folder in the form before connecting it.").join(" · ")
      }catch(e){if(sig===old)status.textContent="Couldn’t verify the folder. Check access before starting."}
    },350)
  }
  const ready = () => {
    const draft=sourceDraft(area.value,selected)
    inspect(draft.links)
    const named=sourceForm(s.forms,area.value,selected)
    suggest.hidden = !named
    if (named) {
      suggest.innerHTML = `${icon("workflow",15)} Open ${esc(named.name)} form with this draft`
      suggest.onclick = ()=>startForm(ctx,named,area.value,selected).catch(e=>toast(e.message))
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
  const pending=submissionStatus(host.querySelector(".sp-submissions"),ctx,s)
  const draw = () => {
    if (!host.isConnected) return
    pending.paint()
    const bottom = log.scrollHeight - log.clientHeight - log.scrollTop < 80
    let prev = ""
    const rows = timeline(s.items,ctx.events,turns)
    const html = rows.map(({at,project,event,turn},i)=>{
      const day = date(at), separator = day===prev ? "" : `<time>${day}</time>`
      prev = day
      return separator + `<div data-row="${i}">${turn ? message(ctx,turn,at,turn===turns.at(-1)) : update(ctx,project,event,at)}</div>`
    }).join("") || `<div class="sp-welcome">${ctx.avatar(s,66)}<h2>${esc(s.name)}</h2>
      <p>${loading ? "Loading conversation…" : esc(s.purpose||"What would you like to work on here?")}</p>
      ${s.forms.map(w=>`<button data-flow="${esc(w.id)}">${icon("workflow",18)} ${esc(w.name)}</button>`).join("")}</div>`
    const changed = html !== last
    if (changed) {
      last = html
      // Chat updates redraw the transcript. Keep open forms and in-flight submissions attached to their report.
      const forms = new Map([...log.querySelectorAll(".sp-question")].map(el=>[el.dataset.question,el]))
      const focus = document.activeElement
      log.innerHTML = html
      for(const placeholder of log.querySelectorAll(".sp-question")) {
        const id=placeholder.dataset.question, p=s.items.find(item=>item.id===id)
        const form=forms.get(id) || placeholder
        if(form!==placeholder)placeholder.replaceWith(form)
        mountQuestion(form,p,ctx)
      }
      if(focus?.isConnected && log.contains(focus))focus.focus({preventScroll:true})
    }
    // Keep the live avatar and earlier messages mounted as more words arrive.
    const stream = log.querySelector("[data-stream]")
    const wrote = stream && setHtml(stream,body(ctx,replyText(turns.at(-1))))
    if (changed || wrote) {
      for(const row of (changed ? log : stream).querySelectorAll("[data-project]")) {
        const p=s.items.find(x=>x.id===row.dataset.project)
        if (p) bindMenu(row,()=>projectActions(ctx,p))
      }
      if (bottom) log.scrollTop = log.scrollHeight
      log.onclick = e=>{
        const row = rows[e.target.closest("[data-row]")?.dataset.row]
        if(e.target.closest("[data-sources]") && row?.turn){
          const value=wordsOnly(row.turn.asked), flow=sourceForm(s.forms,value)
          if(flow)startForm(ctx,flow,value).catch(e=>toast(e.message))
          return
        }
        if (e.target.closest("[data-retry]") && row) {area.value = wordsOnly(row.turn.asked); ready(); area.focus()}
        const cut = e.target.closest("[data-cut]")
        if (cut && row?.event) {
          const file=output(row.project,ctx.events).files[cut.dataset.cut]
          if(file)ctx.review(row.project,file.url||file.src)
        }
      }
    }
    const ref = chat.ref()
    if (ref?.bot && !watching && !s.mine.session) {
      watching = true
      ctx.preference(s,{bot:ref.bot,session:ref.id}).catch(()=> { watching=false })
    }
    const t = turns.at(-1)
    if (t) ctx.preview(s,wordsOnly(t.asked),t.at)
    ready()
  }
  const chat = thread(log,{surface:"space",answer:()=>log.querySelector("[data-current] .sp-bubble"),agent:s.agent,bot:s.mine.bot,id:s.mine.session,render:items=>{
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
  form.ondragover=e=>{if(e.dataTransfer?.types.includes("Files"))e.preventDefault()}
  form.ondrop=e=>{
    if(!e.dataTransfer?.files.length)return
    e.preventDefault()
    selected=[...selected,...e.dataTransfer.files].slice(0,10)
    attach()
  }
  files.onclick = e=>{const b=e.target.closest("button");if(b){selected.splice(+b.dataset.remove,1);attach()}}
  dropdown(form.firstElementChild,()=>[
    {label:"Attach files",icon:"upload",onSelect:()=>input.click()},
    {label:"Blank document",icon:"file",onSelect:ctx.draft},
    s.items.length && {label:"Mention a project",icon:"folder",items:s.items.map(p=>({label:p.title,hint:p.id,onSelect:()=>{
      area.setRangeText("@"+p.id+" ",area.selectionStart,area.selectionEnd,"end"); ready();area.focus()
    }}))},
    ...s.forms.filter(w=>w.voice && client).map(w=>({label:"Talk through "+w.name,icon:"mic",onSelect:()=>
      voiceFirst(w,area.value,s.tags.project_tags,{client,draft:sourceDraft(area.value,selected)}).catch(e=>toast(e.message))})),
    ...s.forms.map(w=>({label:w.name,icon:"workflow",hint:"Open form",onSelect:()=>startForm(ctx,w,area.value,selected)})),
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
      chat.ask(value+"\n\n[Space context] "+contextFor(s,ctx.clients),uploads).then(()=>ctx.refresh())
    } catch(e) { toast(e.message) } finally { area.readOnly = false; uploading = false; ready() }
  }
  draw()
  if (selected.length) attach()
  if (prefill) area.focus()
  chat.load().then(()=>{loading=false;draw()}).catch(e=>{
    if (!host.isConnected) return
    log.insertAdjacentHTML("beforeend",`<p role="alert">${esc(e.message)} <button data-refresh>Try again</button></p>`)
  })
  return {draw,busy:()=>uploading || chat.running(),close:()=>{pending.stop();chat.close()}}
}
