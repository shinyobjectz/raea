// The report revision, its saved plan and its brief rows travel together. Export links can include several sizes.
import { kindByName } from "./deliver.js"

export function briefQuestion(p) {
  const state=p?.waiting?.delivery_state
  if(p?.status!=="needs_you" || p.private_review || !["scope","questions"].includes(state))return null
  const report=p.reports?.at(-1)
  if(!report || report.answer)return null
  let plan
  try { plan=JSON.parse(report.delivery.scope) } catch { return null }
  const count=Array.isArray(plan?.cuts)?plan.cuts.length:0
  const asks=plan?.asks
  const short=state==="scope"
  if(short && !(count>0 && Number.isSafeInteger(asks) && asks>count))return null
  const fields=(report.brief?.rows||[]).filter(r=>r.group==="Questions"&&r.state==="open"&&r.text&&!(short && r.options?.some(o=>o.label==="Accept "+count+" cuts"))).slice(0,20)
  if(!short && !fields.length)return null
  const ready=!!report.delivery.files?.length
  return {
    fields,short,count,asks,ready,report:p.reports.length-1,
    title:short?`Continue with ${count} of ${asks} cuts?`:fields.length===1?"A question about the brief":"Questions about the brief",
    next:short?(ready?"The files will come back for final review.":"Editing will start with this selection. You’ll review the videos later."):
      "Your answers will guide the edit.",
  }
}
export function replyToBrief(q,approve,note,given) {
  const answers={}
  for(const field of q.fields){
    const value=given[field.key]?.trim()
    if(value)answers["brief:"+field.key]=value.slice(0,600)
  }
  if(!q.short && !Object.keys(answers).length && !note.trim())throw Error("Add an answer or clarify the brief first.")
  return {report:q.report,approve,note:note.trim()||(!approve?`Keep all ${q.asks} requested cuts. Ask me for any missing inputs before editing.`:""),answers}
}
export function reviewAction(files) {
  const n=files.filter(f=>f.type==="video" || kindByName(f.name||"")==="video").length
  return n>1?`Review all ${n} videos`:n?"Review video":""
}

// Kept outside the editable document. Polling a still-open question must not replace the person's answers.
export function showBriefQuestion(host,p,{esc,send,viewer,admin}) {
  const q=briefQuestion(p)
  if(!q){host.replaceChildren();delete host.dataset.round;return false}
  if(host.dataset.round===String(q.report))return true
  host.dataset.round=String(q.report)
  const who=p.waiting.on??p.assignee
  const canAnswer=admin || (who?.via==="email" && String(who.id).toLowerCase()===viewer?.toLowerCase())
  const options=(r,i)=>(r.options||[]).map(o=>`<button type="button" data-answer="${i}" aria-pressed="false" title="${esc(o.detail||"")}">${esc(o.label)}</button>`).join("")
  const fields=q.fields.map((r,i)=>`<label>${esc(r.text)}<span class="pd-choices">${options(r,i)}</span><input name="answer${i}" maxlength="600" placeholder="Your answer"></label>`).join("")
  host.innerHTML=`<form class="pd-brief-form" aria-label="Brief questions">
    <small>${canAnswer?"Your input":"Awaiting an answer"}</small><h3>${esc(q.title)}</h3>
    <p>${esc(q.next)}</p>
    ${canAnswer?`${fields && q.short?`<details><summary>${q.fields.length===1?"1 related question":q.fields.length+" related questions"}</summary>${fields}</details>`:fields}
    <textarea name="note" rows="2" maxlength="4000" aria-label="Clarify the brief" placeholder="Add context or paste a correction…"></textarea>
    <div>${q.short?`<button type="submit" value="yes">Yes, continue with ${q.count}</button>
      <button type="submit" value="no">No, revise the plan</button>`:'<button type="submit">Send answers</button>'}</div>
    <p role="status"></p>`:""}
  </form>`
  const form=host.querySelector("form")
  if(!canAnswer)return true
  for(const button of form.querySelectorAll("[data-answer]")){
    const input=form.elements.namedItem("answer"+button.dataset.answer)
    input.addEventListener("input",()=>button.setAttribute("aria-pressed",String(button.textContent===input.value)))
    button.onclick=e=>{
      e.preventDefault()
      input.value=button.textContent
      input.dispatchEvent(new Event("input"))
    }
  }
  form.onsubmit=async e=>{
    e.preventDefault()
    if(form.ariaBusy==="true")return
    const msg=form.querySelector("[role=status]")
    const inputs=form.elements
    const controls=Array.from(inputs)
    try{
      const values=Object.fromEntries(q.fields.map((r,i)=>[r.key,inputs.namedItem("answer"+i).value]))
      const body=replyToBrief(q,e.submitter?.value!=="no",inputs.namedItem("note").value,values)
      form.ariaBusy="true"
      controls.forEach(el=>el.disabled=true)
      msg.textContent="Sending…"
      await send(p,body)
      msg.textContent="Answer sent"
    }catch(error){
      form.ariaBusy="false"
      controls.forEach(el=>el.disabled=false)
      msg.textContent=error.message || "Couldn’t send your answer. Try again."
    }
  }
  return true
}

export function questionLink(project){
  const link=document.createElement("a")
  link.href="#/activity/projects/"+encodeURIComponent(project.id)
  link.className="linkish"
  link.textContent="Go to project"
  return link
}
