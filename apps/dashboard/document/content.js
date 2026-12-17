import { id, tabulate, components } from "./model.js"

// A generated tool is an attachment. No origin, parent access, ambient form submissions, popups, or API bridge.
// Only a deliberate Open runs it. The document and its editor render a reference, never the source.
export function isolatedPage(source){
  return '<!doctype html><meta charset="utf-8"><meta name="referrer" content="no-referrer">'+
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; form-action 'none'; base-uri 'none'; frame-src 'none'">`+source
}
export function content(s){
  const {esc,icon,btn,modal,files}=s
  const slot=s.host.querySelector(".pd-content")
  function back(){
    slot.hidden=true;slot.replaceChildren()
    s.host.classList.remove("pd-open")
    s.returnFocus?.focus({preventScroll:true})
  }
  function open(title,body,tools=""){
    if(slot.hidden)s.returnFocus=document.activeElement
    s.host.classList.add("pd-open");slot.hidden=false
    slot.innerHTML=`<div class="sp-bar">${btn("exit",icon("back")+" Document")}<strong class="sp-flex">${esc(title)}</strong>${tools}</div>${body}`
    slot.querySelector("button").focus()
  }
  let resources=[]
  function tile(f,key,n) {
    const image=!f.tag||["image","video"].includes(f.type)
    return btn(key,`<span>${image?s.preview(f):icon("file",35)}</span><b>${esc(f.name||"File "+(n+1))}</b><small>${esc(f.tag||"Result")}</small>`,"pd-tile")
  }
  async function all(){
    open("Content",`<div class="pd-album">${s.book.artifacts.map(s.views.card).join("")}
      <div class="pd-cuts">${files.map((f,n)=>tile(f,"file:"+n,n)).join("")}</div><small>Loading source files…</small></div>`)
    const el=slot.querySelector(".pd-album>small")
    try{
      const data=await s.resources()
      if(!el.isConnected)return
      resources=data
      if(!data.length)el.textContent=files.length||s.book.artifacts.length?"":"No project content yet."
      else el.outerHTML=`<h2>Sources and other files</h2><div class="pd-cuts">${data.map((x,n)=>tile(x,"resource:"+n,n)).join("")}</div>`
    }catch(e){el.textContent="Source files unavailable. "+e.message}
  }
  function resource(n){
    const f=resources[n], src=esc(f.src)
    const media=f.type==="image"?`<img src="${src}" alt="${esc(f.name)}">`:["video","audio"].includes(f.type)?`<${f.type} controls playsinline src="${src}"></${f.type}>`:icon("file",54)
    open(f.name,`<div class="pd-resource">${media}<a href="${esc(f.url)}" target="_blank" rel="noopener noreferrer">Open original</a></div>`,btn("all","Content"))
  }
  function view(x){
    const body=x.kind==="html"?`<iframe sandbox="allow-scripts" referrerpolicy="no-referrer" title="${esc(x.title)}"></iframe>`:
      `<div class="pd-album"><input class="pd-find" type="search" aria-label="Filter rows" placeholder="Filter rows">
      <div class="pd-table"><table>${tabulate(x.source).map((r,n)=>"<tr>"+r.map(v=>n?`<td>${esc(v)}</td>`:`<th>${esc(v)}</th>`).join("")+"</tr>").join("")}</table></div></div>`
    open(x.title,body,btn("artifactNote:"+x.id,icon("chat")+" Comment")+btn("editAsset:"+x.id,icon("edit")+" Edit"))
    if(x.kind==="html")slot.querySelector("iframe").srcdoc=isolatedPage(x.source)
    else slot.querySelector("input").oninput=e=>slot.querySelectorAll("tr").forEach((tr,n)=>{
      tr.hidden=n>0&&!tr.textContent.toLocaleLowerCase().includes(e.target.value.toLocaleLowerCase())
    })
  }
  function edit(kind,old=null,source=""){
    const table=kind==="table"
    modal(old?"Edit "+old.title:table?"New table":"New artifact",`
      <label>Title<input name="title" required maxlength="180" value="${esc(old?.title)}"></label>
      <label>${table?"Paste rows with tab-separated columns. The first row holds headings.":"Self-contained HTML. Inline styles and scripts run in an isolated frame when opened."}
      <textarea name="source" rows="10" required maxlength="160000" spellcheck="false">${esc(old?.source??source)}</textarea></label>`,old?"Update":"Insert",data=>{
      const source=data.get("source").trim(),title=data.get("title").trim()
      if(!source||!title)throw Error("Add a title and content.")
      if(table)tabulate(source)
      const x={id:old?.id||id(),title,kind,source}
      if(old){
        Object.assign(old,x);s.mount();s.changed();view(x)
      }else{
        s.book.artifacts.push(x);s.insert(table?"table":"artifact",{ref:x.id})
      }
    })
  }
  function collect(group){
    const chosen=new Set(group?.files.map(k=>files.find(f=>f.aliases?.has(k))?.id||k))
    const box=modal(group?"Edit group":"Group of cuts",`<label>Group name<input name="title" required maxlength="180" value="${esc(group?.title)}"></label>
      <label>Description<textarea name="description" maxlength="2000">${esc(group?.description)}</textarea></label>
      <input type="search" placeholder="Find by file name" aria-label="Find by file name">
      <div class="pd-options">${files.map((f,n)=>`<label><input type="checkbox" value="${esc(f.id)}" ${chosen.has(f.id)?"checked":""}>${esc(f.name||"File "+(n+1))}</label>`).join("")}</div>`,"Save group",data=>{
      const attrs={title:data.get("title").trim(),description:data.get("description").trim(),files:[...chosen]}
      if(!attrs.title||!chosen.size)throw Error("Name the group and select at least one file.")
      if(group)s.updateBlock(group.id,attrs)
      else s.insert("collection",attrs)
    })
    box.querySelector('[type="search"]').oninput=e=>box.querySelectorAll(".pd-options label").forEach(l=>l.hidden=!l.textContent.toLowerCase().includes(e.target.value.toLowerCase()))
    box.onchange=e=>{if(e.target.type==="checkbox")chosen[e.target.checked?"add":"delete"](e.target.value)}
  }
  async function add(k){
    if(k==="collection")return collect()
    if(k==="table"||k==="artifact")return edit(k==="artifact"?"html":k)
    if(k==="project"||k==="swipe"){
      if(k==="swipe")await s.graphs()
      if(!s.host.isConnected)return
      const list=s.refs[k]
      if(!list?.length)return s.toast("No references available.")
      return modal(components[k],`<select name="ref" aria-label="Reference">${list.map(r=>`<option value="${esc(r.id)}">${esc(r.title)}</option>`).join("")}</select>`,"Insert",d=>s.insert(k,{ref:d.get("ref")}))
    }
    s.insert(k)
  }
  return {view,all,back,edit,collect,add,resource}
}
