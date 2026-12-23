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

// Only the open check that owns the latest report can carry an answer form.
export function threadQuestion(p,event) {
  if(event && (event.project!==p.id || event.kind!=="check" || event.open===false || event.at!==p.reports?.at(-1)?.at))return null
  return briefQuestion(p)
}

function choices(row) {
  if(row.options?.length)return row.options
  return /^(?:can|could|do|does|did|is|are|should|will|would|has|have)\b/i.test(row.text.trim()) && !/\bor\b/i.test(row.text)
    ? [{label:"Yes"},{label:"No"}] : []
}

export function questionForm(q,esc,canAnswer) {
  const options=(name,items)=>`<div class="pd-choices">${items.map(o=>`<label title="${esc(o.detail||"")}">
    <input type="radio" name="${name}" value="${esc(o.value??o.label)}" ${o.write?"data-write":""}>${esc(o.label)}</label>`).join("")}</div>`
  const plan=q.short?`<fieldset><legend>${esc(q.title)}</legend>
    ${canAnswer?options("plan",[{label:"Yes, continue",value:"yes"},{label:"No, revise",value:"no"}]):""}</fieldset>`:""
  const fields=q.fields.map((row,i)=>{
    const items=choices(row)
    return `<fieldset><legend>${esc(row.text)}</legend>${canAnswer?`
      ${items.length?options("pick"+i,[...items,{label:"Other…",write:true}]):""}
      <input name="answer${i}" aria-label="${esc(row.text)}" placeholder="Your answer" maxlength="600" ${items.length?"hidden":""}>`:""}</fieldset>`
  }).join("")
  const count=q.fields.length+Number(q.short)
  return `<form class="pd-brief-form" aria-label="Brief questions" autocomplete="off">
    ${plan}${fields}
    ${canAnswer?`<div class="pd-respond"><details><summary>Add a note</summary>
        <textarea name="note" rows="2" maxlength="4000" aria-label="Add a note" placeholder="Add a note"></textarea></details>
      <button type="submit">Send ${count===1?"answer":"answers"}</button></div>
      <p role="status"></p>`:"<small>Awaiting an answer</small>"}
  </form>`
}

// Keep the same draft for the same question, including during a refresh of the Space.
export function showBriefQuestion(host,p,{esc,send,viewer,admin}) {
  const q=briefQuestion(p)
  if(!q){host.replaceChildren();delete host.dataset.round;return false}
  const who=p.waiting.on??p.assignee
  const canAnswer=admin || (who?.via==="email" && !!viewer && who.id.toLowerCase()===viewer.toLowerCase())
  const key=JSON.stringify([p.id,q.report,p.reports.at(-1).at,!!canAnswer])
  if(host.dataset.round===key)return true
  host.dataset.round=key
  host.innerHTML=questionForm(q,esc,canAnswer)
  if(!canAnswer)return true
  const form=host.querySelector("form")
  const inputs=form.elements, msg=form.querySelector("[role=status]")
  const selection=name=>form.querySelector(`input[name="${name}"]:checked`)
  form.onchange=e=>{
    const radio=e.target
    if(radio.type!=="radio")return
    const answer=radio.closest("fieldset").querySelector("input:not([type=radio])")
    if(answer){
      answer.hidden=!radio.hasAttribute("data-write")
      if(!answer.hidden)answer.focus()
    }
    msg.textContent=""
  }
  form.onsubmit=async e=>{
    e.preventDefault()
    if(form.ariaBusy==="true")return
    const controls=Array.from(inputs)
    try{
      const plan=selection("plan")
      if(q.short&&!plan)throw Error("Choose whether to continue or revise the plan.")
      const values={}
      q.fields.forEach((r,i)=>{
        const answer=inputs.namedItem("answer"+i)
        if(selection("pick"+i)&&!answer.hidden&&!answer.value.trim())throw Error("Write your answer or select an option.")
        values[r.key]=answer.hidden?selection("pick"+i)?.value:answer.value
      })
      const body=replyToBrief(q,!q.short||plan.value==="yes",inputs.namedItem("note").value,values)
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
