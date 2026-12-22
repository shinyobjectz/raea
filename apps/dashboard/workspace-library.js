import { api, esc } from "/base.js"
import { wrap, bindRows, more, bindMenu } from "/space-actions.js"
import { resourceActions, libraryFields as fields, resourceRemoval } from "/library-actions.js"
import { albumCover, recent, bindRecent } from "/library-home.js"
import { visit } from "/app.js"
import { choose, form, icon, toast } from "/ui.js"
import { pickSync, playUrl, preview, synced } from "/libraries.js"

import { libraryURL, sourceURL } from "./space-model.js"
const external=url=>/^https?:\/\//i.test(url||"")?url:""
const cover=i=>i.type==="video" && !i.thumb_src && !i.proxy_src && !i.file ? icon("play",27):preview(i)
function album(ctx,l) {
  const count=Number(l.items)||0
  return wrap(l,`<a class="sw-album" href="${libraryURL(l.id)}">${albumCover(ctx,l)}
    <span><strong>${esc(l.name)}</strong><small>${count.toLocaleString()} ${count===1?"item":"items"}</small></span></a>`)
}
async function detail(page,ctx,i,parent,back,save) {
  const {el,open,head}=page
  head(i.name,parent,back)
  let url=external(i.proxy_src||i.src||i.url)
  if(synced(i) && ["image","audio","video"].includes(i.type)) url=external(await playUrl(i))
  if(!open()) return
  const src=esc(url)
  const media=!url?"":i.type==="image"?`<img src="${src}" alt="${esc(i.name)}">`:["video","audio"].includes(i.type)?`<${i.type} src="${src}" controls playsinline preload="metadata"></${i.type}>`:""
  el.innerHTML=`<article class="sw-asset">${media||icon("file",64)}<h2>${esc(i.name)}</h2>
    <small>${esc([i.type,i.status,i.bytes?Math.ceil(i.bytes/1024).toLocaleString()+" KB":""].filter(Boolean).join(" · "))}</small>
    <div>${src?`<a rel="noopener noreferrer" target="_blank" href="${src}">Open original ${icon("link")}</a>`:""}${save?`<button>Rename</button>${more(i.name)}`:""}</div></article>`
  if (!save) return
  const rename=el.querySelector("button")
  const menu=el.querySelector(".sw-asset>div")
  const remove=resourceRemoval(ctx,"files",i,"#/"+parent)
  const actions=()=>[{label:"Rename file…",onSelect:()=>rename.click()},"-",remove]
  bindMenu(menu,actions)
  bindMenu(el.querySelector(".sw-asset"),actions)
  rename.onclick=()=>form({title:"Rename file",fields:[{...fields[0],value:i.name}],submit:v=>save(`/v1/library/${i.id}`,v,"PATCH")}).then(r=>{if(r&&open())visit(location.hash)})
}

export async function collections(page,ctx,id,params,rest) {
  const {el,read,head,search,open,failure}=page
  const client = id && params.get("client")
  const identity = client && ctx.clients.find(c=>c.id===client)
  if (client && !identity) throw Error("Identity unavailable")
  const scoped = client ? "?client="+encodeURIComponent(client) : ""
  const save=(path,body,method="POST")=>{
    if(!open()) throw Error("Reopen this workspace to save.")
    return api(path,{ws:ctx.ws,method,body:JSON.stringify(body)})
  }
  async function create() {
    const l=await form({title:"New library",fields,submit:v=>save("/v1/libraries",v)})
    if(l?.id&&open()) visit(libraryURL(l.id))
  }
  if (!id) head("Library","","","New library",create)
  const [libraries,swipe]=await Promise.all([read(id?"/v1/libraries"+scoped:"/v1/libraries?covers=1"),!id && read("/v1/swipe?covers=1").catch(()=>null)])
  const libs=libraries.data
  if(!open()) return
  if(!id) {
    const graphs=swipe?.data||[]
    el.innerHTML=recent(ctx,graphs)+`<section class="sw-group"><h2>Libraries</h2><div class="sw-albums">${libs.map(l=>album(ctx,l)).join("")||'<small>No libraries yet</small>'}</div></section>`+rest(swipe?.data)
    bindRows(el,libs,l=>resourceActions(ctx,"libraries",l,libraryURL(l.id),create))
    bindRecent(el,ctx,graphs)
    const bar=el.closest(".sp-host").querySelector(".sw-header")
    bar.classList.add("sw-library")
    bar.insertBefore(el.parentElement.querySelector("label"),bar.querySelector("button"))
    return search("Search your library")
  }
  const l=libs.find(x=>x.id===id)
  if(!l) throw Error("Collection unavailable")
  head(l.name,"library","Library")
  const all=(await read("/v1/folders"+scoped)).data.filter(f=>f.library===id)
  const folder=params.get("folder")||null
  const current=all.find(f=>f.id===folder)
  if(folder&&!current) {
    head("Folder",sourceURL(l.id,null,client).slice(2),l.name)
    throw Error("Folder unavailable")
  }
  const parent=all.find(f=>f.id===current?.parent)
  const title=current?.name||l.name
  const url=f=>sourceURL(id,f,client)
  const here=url(folder)
  async function refresh(source) {
    const result=await save(`/v1/libraries/${id}/syncs/${source.id}/run`,{})
    if(!open())return
    toast(result.status==="synced" ? "Synced "+result.files+" assets" : result.error || "Sync in progress")
    ctx.reload()
  }
  async function add() {
    const kind=await choose({title:"Add to "+title,options:[
      {value:"upload",label:"Upload a file",icon:icon("file")},{value:"link",label:"Link",icon:icon("link")},{value:"folder",label:"Folder",icon:icon("folder")},
      !folder&&{value:"sync",label:"Connect a source",icon:icon("plug")},
    ].filter(Boolean)})
    if(!kind||!open()) return
    if(kind==="upload") {
      const picker=document.createElement("input")
      picker.type="file"
      picker.onchange=async()=>{
        const file=picker.files[0]
        if(!file||!open()) return
        const body=new FormData()
        body.append("file",file)
        body.append("library",id)
        if(folder) body.append("folder",folder)
        if(l.client) body.append("client",l.client)
        try {
          toast("Uploading "+file.name)
          await api("/v1/library/upload",{ws:ctx.ws,method:"POST",body})
          if(open()) ctx.reload()
        } catch(e) { if(open()) toast(e.message) }
      }
      return picker.click()
    }
    if(kind==="sync") {
      const source=await pickSync()
      if(!source) return
      const result=await save(`/v1/libraries/${id}/sources`,source)
      if(source.app==="store" && open()){
        const sync=result.sources.find(s=>s.app==="store" && !l.sources?.some(old=>s.id===old.id))
        if(sync)return refresh(sync)
      }
    } else {
      const link=kind==="link"
      const result=await form({title:link?"New link":"New folder",fields:[fields[0],link&&{key:"url",type:"line",label:"URL",required:true}],submit:v=>{
        if(link&&!external(v.url)) throw Error("Enter an http or https link.")
        return link?save("/v1/library",{...v,library:id,folder,kind}):save("/v1/folders",folder?{parent:folder,name:v.name}:{library:id,name:v.name})
      }})
      if(!result) return
    }
    if(open()) ctx.reload()
  }
  const folders=all.filter(f=>(f.parent||null)===folder)
  const sources=folder||client?[]:l.sources||[]
  let request=0,timer
  ctx.cleanup=()=>{clearTimeout(timer);request++}
  async function draw(term,n) {
    const q=term.trim()
    const query=new URLSearchParams({library:id})
    if(client) query.set("client",client)
    if(folder||!q) query.set("folder",folder||"none")
    if(q) query.set("q",q)
    const items=(await read("/v1/library?"+query)).data
    if(!open()||n!==request) return
    const suffix=(folder||client?"&":"?")
    const file=params.get("file")
    if(file) {
      const i=items.find(x=>x.id===file)
      if(!i) throw Error("File unavailable")
      return detail(page,ctx,i,here.slice(2)+(q?suffix+"q="+encodeURIComponent(q):""),title,client?null:save)
    }
    const tile=client ? (_,html)=>html : wrap
    const directories=q?"":folders.map(f=>tile(f,`<a class="sw-album" href="${esc(url(f.id))}">${icon("folder",22)}<strong>${esc(f.name)}</strong></a>`,"folders")).join("")
    const fileURL=here+suffix+(q?"q="+encodeURIComponent(q)+"&":"")+"file="
    const tiles=items.map(i=>tile(i,`<a class="sw-tile" href="${esc(fileURL+encodeURIComponent(i.id))}"><span>${cover(i)}</span><strong>${esc(i.name)}</strong><small>${esc(i.type)}</small></a>`,"files")).join("")
    el.innerHTML=`${!q&&!folder&&l.about?`<p class="sw-about">${esc(l.about)}</p>`:""}
      ${!q&&sources.length?`<details class="sw-sources"><summary>Sources · ${sources.length}</summary>${sources.map(s=>s.app==="store"
        ? `<p>${esc([s.path,s.release,s.status,s.error].filter(Boolean).join(" · "))} <button type="button" data-refresh="${esc(s.id)}">Refresh</button></p>`
        : `<p>${esc([s.app,s.path,s.status].filter(Boolean).join(" · "))}</p>`).join("")}</details>`:""}
      ${directories?`<div class="sw-albums">${directories}</div>`:""}<div class="sw-tiles">${tiles}</div>
      ${directories||tiles?"":`<p class="sp-empty">${q?"No matches":"No files yet"}</p>`}
      ${items.length>=500?'<p class="sp-empty">Showing 500 files. Search to narrow the results.</p>':""}`
    for(const button of el.querySelectorAll("[data-refresh]"))button.onclick=async()=>{
      button.disabled=true
      try{await refresh(sources.find(s=>s.id===button.dataset.refresh))}
      catch(e){if(open())toast(e.message)}
      finally{button.disabled=false}
    }
    if (client) return
    for(const [key,list] of [["folders",folders],["files",items]]) {
      bindRows(el,list,(x,r)=>resourceActions(ctx,key,x,r.querySelector("a").hash,add),key)
    }
  }
  if(!open()) return
  if (params.has("file")) head("File",here.slice(2),title)
  else if (client) head(title+" · "+identity.name,folder?url(parent?.id).slice(2):"library/clients/"+encodeURIComponent(client),folder?parent?.name||l.name:identity.name)
  else head(title,folder?url(parent?.id).slice(2):"library",folder?parent?.name||l.name:"Library","Add",add)
  if(!params.has("file")) {
    search("Search files",term=>{
      clearTimeout(timer)
      const n=++request
      timer=setTimeout(()=>draw(term,n).catch(e=>{if(open()&&n===request) toast(e.message)}),220)
    })
    el.parentElement.querySelector("input").value=params.get("q")||""
  }
  await draw(params.get("q")||"",++request).catch(failure)
}
