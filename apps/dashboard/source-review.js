// Source choices belong to one draft. Persistent corrections require their own explicit action.
import {requireProjectInput} from "/project-mode.js"
import {sourceSelection,matchesClip} from "/source-draft.js"

export function sourceReview(host,keep,api,changed,canSave) {
  const box=document.createElement("details")
  box.className="brf-review"
  const summary=document.createElement("summary"), body=document.createElement("div")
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
  const read=async remember=>api("/v1/libraries/footage",{method:"POST",body:JSON.stringify({client:keep.client,review:places,remember})})
  function count(){
    const size=rows.filter(r=>r.use).length
    summary.textContent="Review sources · "+size+" selected · "+(rows.length-size)+" held out"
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
  let query=""
  function draw(){
    count()
    body.replaceChildren()
    const head=text("div",body,"Only checked versions enter the project. ")
    button(head,"Refresh",()=>load(places,true))
    const groups=new Map(), lines=new Map()
    const search=document.createElement("input")
    search.type="search"
    search.placeholder="Search clips by name or folder"
    search.setAttribute("aria-label","Search clips")
    search.value=query
    search.onkeydown=e=>{if(e.key==="Enter")e.preventDefault()}
    if(rows.length)body.append(search)
    for(const row of rows) {
      if(!groups.has(row.group)){
        const section=document.createElement("details")
        text("summary",section,row.group+" · "+rows.filter(r=>r.group===row.group).length)
        body.append(section)
        groups.set(row.group,section)
      }
      const line=text("div",groups.get(row.group),"")
      lines.set(row,line)
      const label=text("label",line,"")
      const check=document.createElement("input")
      check.type="checkbox"; check.checked=row.use;check.disabled=!row.selectable
      label.append(check,document.createTextNode(" "+row.name))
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
    if(!rows.length)return text("p",body,"No footage here yet. Wait for sync or choose a different source.")
    const status=text("small",body,"")
    status.setAttribute("role","status")
    let expanded
    search.oninput=()=>{
      query=search.value.trim()
      if(query && !expanded)expanded=new Set([...groups.values()].filter(s=>s.open))
      const matched=new Set()
      let visible=0
      for(const [row,line] of lines){
        line.hidden=!matchesClip(row,query)
        if(!line.hidden){matched.add(row.group);visible++}
      }
      for(const [group,section] of groups){
        section.hidden=!matched.has(group)
        section.open=query ? !section.hidden : !!expanded?.has(section)
      }
      if(!query)expanded=null
      status.textContent=query ? (visible ? visible+" of "+rows.length+" clips shown" : "No matching clips") : ""
    }
    if(query)search.oninput()
  }
  async function load(next,force=false,saved=null) {
    if(!keep?.client||!host)return
    const key=JSON.stringify(next.map(p=>[p.library,p.folder,p.only]))
    if(!force && key===signature)return
    if(signature!==key)query=""
    signature=key
    const id=++version
    const prior=new Map((!force && rows||[]).map(r=>[r.item,r]))
    places=next.map(p=>({library:p.library,folder:p.folder??null,...(p.only?{only:p.only}:{})}))
    box.hidden=!places.length
    rows=null; problem="";loading=!!places.length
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
    load,selection:current=>sourceSelection(current,rows),
    check:()=>loading?"Wait for the source check.":problem || (rows && !rows.some(x=>x.use)?"Choose at least one available source or remove the selection.":null),
    dispose:()=>{version++}
  }
}
