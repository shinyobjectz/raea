// Source choices belong to one draft. Persistent corrections require their own explicit action.
import {requireProjectInput} from "/project-mode.js"
import {sourceSelection,sourceRows,sourceContext} from "/source-draft.js"

export function sourceReview(host,keep,api,changed,canSave) {
  const box=document.createElement("div")
  box.className="brf-review"
  const summary=document.createElement("small"), body=document.createElement("div")
  box.append(summary,body)
  box.hidden=true
  if(host && keep?.client)host.append(box)
  let version=0, rows=null, signature="", loading=false, problem="", places=[]
  const text=(tag,parent,value)=>{
    const el=document.createElement(tag)
    el.textContent=value
    parent.append(el)
    return el
  }
  const button=(parent,label,action)=>{
    const el=text("button",parent,label)
    el.type="button"
    el.onclick=action
    return el
  }
  const read=async remember=>api("/v1/libraries/footage",{method:"POST",body:JSON.stringify({...sourceContext(keep),review:places,remember})})
  let active=-1, names=[], query=""
  function count(){
    for(const btn of host.querySelectorAll(".brf-browse")){
      const index=Number(btn.dataset.place)
      btn.setAttribute("aria-expanded",String(index===active))
      btn.disabled=!rows
      const hint=btn.querySelector("small")
      if(!rows){hint.textContent="Checking source versions…";continue}
      const items=rows.filter(r=>r.place===index)
      hint.textContent=items.filter(r=>r.use).length+" of "+items.length+" selected · Browse"
    }
    if(active>=0 && rows){
      const items=rows.filter(r=>r.place===active)
      summary.textContent=names[active]+" · "+items.filter(r=>r.use).length+" selected · "+items.filter(r=>!r.use).length+" held out"
    }
  }
  function browse(index){
    active=active===index?-1:index
    query=""
    draw()
    if(active>=0)box.querySelector("input[type=search]")?.focus()
    else host.querySelector('[data-place="'+index+'"]')?.focus()
  }
  async function remember(row,use,btn){
    const id=version
    if(!canSave?.()){
      text("small",btn.parentNode,"This choice stays in the draft. Reopen the form in the original workspace to save.")
      return
    }
    btn.disabled=true
    try {
      const result=await read([{item:row.item,revision:row.revision,use}])
      if(id!==version)return
      const saved=result.rows.find(r=>r.item===row.item && (r.content??r.revision)===(row.content??row.revision))
      requireProjectInput(saved,"Review these sources again.")
      row.remembered=saved.remembered
      if(use===null)row.use=saved.use
      draw()
      changed()
    } catch(e) { if(id===version){btn.disabled=false;text("small",btn.parentNode,e.message)} }
  }
  function draw(){
    count()
    body.replaceChildren()
    box.hidden=active<0
    if(box.hidden)return
    const head=text("div",body,"")
    head.className="brf-actions"
    button(head,"Refresh",()=>load(places,true))
    button(head,"Done",()=>browse(active))
    const search=document.createElement("input")
    search.type="search"
    search.placeholder="Search by name, group or folder"
    search.setAttribute("aria-label","Search clips in "+names[active])
    search.value=query
    search.onkeydown=e=>{if(e.key==="Enter")e.preventDefault()}
    body.append(search)
    const status=text("small",body,"")
    status.setAttribute("role","status")
    const grid=text("div",body,"")
    grid.className="brf-clips"
    const lines=new Map()
    for(const row of sourceRows(rows,active,"")) {
      const line=text("div",grid,"")
      lines.set(row,line)
      const label=text("label",line,"")
      const check=document.createElement("input")
      check.type="checkbox"; check.checked=row.use;check.disabled=!row.selectable
      label.append(check)
      const title=text("span",label,row.name)
      text("small",title,row.group)
      label.title=row.path
      if(!row.selectable){ text("small",line,row.group==="Excluded"?"Excluded":"Unavailable or indexing");continue }
      const save=button(line,"",()=>remember(row,row.remembered===row.use?null:row.use,save))
      function refresh(){
        save.textContent=row.remembered===row.use?"Forget preference":"Remember for this shoot"
        save.title=row.remembered===row.use?"Reset the choice for this version":"Save this choice for future projects in this client"
      }
      refresh()
      check.onchange=()=>{
        row.use=check.checked
        if(row.use && rows.some(r=>r!==row && r.use && (r.content??r.revision)===(row.content??row.revision))){
          for(const r of rows)if(r!==row && (r.content??r.revision)===(row.content??row.revision))r.use=false
          draw()
        }else{refresh(); count()}
        changed()
      }
    }
    search.oninput=()=>{
      query=search.value
      const found=new Set(sourceRows(rows,active,query))
      for(const [row,line] of lines)line.hidden=!found.has(row)
      status.textContent=!lines.size ? "No files here. Check sync or overlapping folders." :
        !found.size ? "No matching files" : query ? found.size+" of "+lines.size+" shown" : ""
    }
    search.oninput()
  }
  async function load(next,force=false,saved=null) {
    if(!keep?.client||!host)return
    const key=JSON.stringify(next.map(p=>[p.library,p.folder,p.only]))
    if(!force && key===signature){count();return}
    if(!force){
      active=-1
      query=""
      names=next.map(p=>p.name?.split(" › ").at(-1)||"Source")
    }
    signature=key
    const id=++version
    const prior=new Map((!force && rows||[]).map(r=>[r.item,r]))
    places=next.map(p=>({library:p.library,folder:p.folder??null,...(p.only?{only:p.only}:{})}))
    box.hidden=!places.length
    rows=null; problem="";loading=!!places.length
    count()
    if(!loading)return
    body.replaceChildren()
    summary.textContent="Checking source versions…"
    try {
      const r=await read()
      if(id!==version)return
      requireProjectInput(Array.isArray(r.rows),"Source review is unavailable. Refresh before starting.")
      rows=r.rows
      for(const r of rows){
        const last=prior.get(r.item)
        if(last && last.revision===r.revision && r.selectable)r.use=last.use
      }
      if(saved){
        const selected=saved.flatMap(p=>p.picks||[])
        requireProjectInput(!selected.some(p=>!rows.some(r=>r.item===p.item && r.revision===p.revision && r.selectable)),"A saved source changed. Refresh to review the new choices.")
        for(const r of rows)r.use=selected.some(p=>p.item===r.item && p.revision===r.revision)
      }
      draw()
    }catch(e){
      if(id===version){
        problem=e.message
        summary.textContent="Check sources"
        text("p",body,problem)
        button(body,"Refresh",()=>load(places,true))
      }
    }finally{if(id===version)loading=false}
  }
  return {
    load,browse,selection:current=>sourceSelection(current,rows),
    check:()=>loading?"Wait for the source check.":problem || (rows && !rows.some(x=>x.use)?"Choose at least one available source or remove the selection.":null),
    dispose:()=>{version++}
  }
}
