export function briefDetails({brief,esc,markdown}){
  if(!brief.rows.length)return ""
  const groups=new Map()
  for(const {label,text} of brief.rows){
    if(!groups.has(label))groups.set(label,new Map())
    const rows=groups.get(label)
    rows.set(text,(rows.get(text)||0)+1)
  }
  const sections=Array.from(groups,([label,rows])=>{
    const items=Array.from(rows,([text,n])=>`<li><div class="pd-prose">${markdown(text)}</div>${n>1?`<small>×${n}</small>`:""}</li>`)
    return `<h4>${esc(label)}</h4><ul>${items.join("")}</ul>`
  })
  const title=brief.source==="Brief"?"Brief requirements":brief.source
  return `<section><details class="pd-requirements"><summary>${esc(title)}</summary>${sections.join("")}</details></section>`
}

const lists={identities:"Identities",workflows:"Workflows"}
const origin=(s,k)=>k==="identities"?s.project.client:s.project.from
const selected=(s,k)=>new Set([origin(s,k),...s.book.connections?.[k]||[]])
export function connections(s){
  const {btn,esc,icon,project}=s
  const shelf=s.host.querySelector(".pd-shelf")
  const options=k=>s.directory[k].filter(item=>selected(s,k).has(item.id))
  s.context=()=>Object.entries(lists).flatMap(([k,label])=>{
    const names=options(k).map(item=>item.name)
    return names.length?[label+" referenced by this project: "+names.join(", ")]:[]
  }).join("\n")
  const actions=s.projectMenu.filter(a=>a.onSelect&&!a.hidden)
  const action=a=>btn("projectAction:"+actions.indexOf(a),icon(a.icon)+esc(a.label),"pd-link")
  const section=([k,label])=>{
    const rows=options(k).map(item=>`<a href="${esc(item.url)}">${icon(k==="identities"?"user":"workflow")}<span>${esc(item.name)}</span>${icon("chev",14)}</a>`)
    return `<section><div class="pd-between"><strong>${label}</strong>${btn("connect:"+k,icon("plus"),"pd-link","Link "+label.toLowerCase())}</div>${rows.join("")}</section>`
  }
  function show(){
    const tags=actions.find(a=>a.key==="tags")
    shelf.hidden=false
    s.host.querySelector('[data-pd="info"]').setAttribute("aria-expanded","true")
    shelf.innerHTML=`<div class="pd-between"><strong>Project info</strong>${btn("closeShelf",icon("close"),"","Close info")}</div>
      <div class="pd-info"><h3>${esc(project.title)}</h3>
      <small class="pd-sync"></small>
      ${s.rooms.map(r=>`<a href="${esc(r.url)}">${icon("chat")}${esc(r.name)}${icon("chev",14)}</a>`).join("")}
      <section><div class="pd-between"><strong>Tags</strong>${tags?action(tags):""}</div>${s.chips(project.tags||[])}</section>
      ${Object.entries(lists).map(section).join("")}
      ${briefDetails(s)}
      <section class="pd-info-actions">${btn("history",icon("clock")+" Document history","pd-link")}
      ${actions.filter(a=>a!==tags&&!a.danger&&!a.disabled).map(action).join("")}</section></div>`
    s.writing.status()
  }
  function connect(k){
    const current=selected(s,k),items=s.directory[k]
    const choices=items.map(item=>`<label><input type="checkbox" name="ref" value="${esc(item.id)}" ${current.has(item.id)?"checked":""} ${item.id===origin(s,k)?"disabled":""}>${esc(item.name)}</label>`).join("")
    if(!choices)return s.toast("No "+lists[k].toLowerCase()+" available in this workspace.")
    const form=s.modal("Link "+lists[k].toLowerCase(),`<p>Project chat can use these references. The original assignment stays in place.</p><input type="search" placeholder="Search" aria-label="Search connections"><div class="pd-options">${choices}</div>`,"Done",d=>{
      const original=s.book.connections||{identities:[],workflows:[]}
      const missing=original[k].filter(id=>!items.some(x=>x.id===id))
      const ids=[...missing,...d.getAll("ref")]
      if(ids.length>100)throw Error("Choose up to 100 references.")
      if(ids.length!==original[k].length||ids.some(id=>!current.has(id))){
        s.book.connections={...original,[k]:ids}
        s.changed()
      }
      show()
    })
    form.querySelector("input").oninput=e=>form.querySelectorAll("label").forEach(el=>el.hidden=!el.textContent.toLowerCase().includes(e.target.value.toLowerCase()))
  }
  return {connect,info(){
    if(shelf.querySelector(".pd-info"))return s.content.close()
    s.notes.close();s.content.close();s.chat.fold()
    s.host.classList.remove("pd-show-pages")
    show()
  },projectAction:async n=>{
    if(s.dirty&&!await s.writing.flush())return
    return actions[n].onSelect()
  }}
}
