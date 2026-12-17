// The project-local brick. All transport, editor, voice and agent capabilities come from the host.
import { id, page, embed, marker, components, available, serialize, readBook, requirements, directions, resultLocation } from "./model.js"
import { content } from "./content.js"
import { blockViews } from "./blocks.js"
import { conversation } from "./conversation.js"
import { discussion } from "./discuss.js"

export const componentChoices=()=>Object.entries(components).map(([value,label])=>({value,label}))
export function mountDocument(host, io, saved) {
  const {esc,icon,project,tt,toast,storageKey,files,report}=io
  const btn=(action,html,cl="",hint="")=>`<button type="button" class="${cl}" data-pd="${esc(action)}" ${hint?`aria-label="${esc(hint)}" title="${esc(hint)}"`:""}>${html}</button>`
  const $=q=>host.querySelector(q)
  let draft
  try {draft=JSON.parse(sessionStorage.getItem(storageKey))}
  catch {toast("Could not recover a local draft.")}
  const s={...io,host,btn,threads:saved.threads||[],brief:requirements(project),groups:directions(report,files,io.sections),
    version:draft?.version??saved.version,book:readBook(draft??saved,project.status==="draft"),dirty:!!draft,busy:false}
  const layout=`<div class="sp-bar pd-bar">${io.back}
    <div class="sp-flex">${btn("pages",icon("panel",18),"pd-pages","Pages")}</div>
    ${btn("all",icon("folder")+"<span>Content</span>","","Project content")}
    ${btn("notes",icon("chat")+'<b class="pd-count"></b>',"","Comments")}
    ${files.length||project.status==="needs_you"?`<a href="${esc(io.review)}">Review</a>`:""}
    ${btn("save","Save","sp-save pd-primary")}${io.more}</div>
    <div class="pd-body"><nav class="pd-outline" aria-label="Pages"></nav>
    <div class="pd-desk"><div class="sp-paper"><article>
    <h1>${esc(project.title)}</h1>
    <div class="pd-sub"></div><div role="status" class="pd-status"></div>
    <div class="sp-format">
      ${btn("add",icon("plus")+" Insert","pd-add")}
      ${[["undo",icon("undo")],["redo",icon("again")],["toggleHeading","H"],["toggleBold","<b>B</b>"],
      ["toggleItalic","<i>I</i>"],["toggleBulletList","• ≡"],["toggleOrderedList","1 ≡"],["toggleBlockquote","❞"]]
      .map(([k,v])=>btn("format:"+k,v,"",k.replace("toggle",""))).join("")}
    </div><div class="sp-editor"></div></article></div>
    <section class="pd-talk" aria-label="Project conversation"></section></div>
    <div role="complementary" class="pd-shelf" aria-label="Project content" hidden></div>
    <div role="complementary" class="pd-margin" aria-label="Project comments" hidden></div></div>
    <div class="pd-content" hidden></div><div class="pd-float" hidden>${btn("note:quote",icon("chat")+" Comment")}</div>
    <dialog class="pd-dialog"></dialog>`
  host.classList.add("pd");host.innerHTML=layout
  const modal=$("dialog")
  s.modal=(title,body,ok,apply)=>{
    modal.innerHTML=`<form><div class="pd-between"><h2>${esc(title)}</h2>${btn("cancel",icon("close"),"","Close")}</div>
      ${body}<div role="alert"></div>${ok?`<button class="pd-primary" type="submit">${ok}</button>`:""}</form>`
    modal.setAttribute("aria-label",title)
    modal.onsubmit=e=>{
      e.preventDefault()
      try{apply?.(new FormData(e.target));modal.close()}
      catch(err){modal.querySelector("[role=alert]").textContent=err.message}
    }
    if(!modal.open)modal.showModal()
    return modal.querySelector("form")
  }
  let latest=saved.latest
  const status=msg=>{
    $(".sp-save").disabled=!s.dirty||s.busy
    $(".pd-status").textContent=msg||(!s.dirty?"":s.version===latest?"Unsaved draft":"A newer document exists. Copy your changes or open History.")
  }
  s.changed=()=>{
    s.dirty=true;status()
    try{sessionStorage.setItem(storageKey,JSON.stringify({version:s.version,book:s.book,page:s.page.id}))}
    catch{status("Browser storage full. Save before leaving.")}
  }
  async function save(){
    if(s.busy||!s.dirty)return
    const text=serialize(s.book)
    s.busy=true;status("Saving…")
    try{
      const v=await s.put({version:s.version,book:JSON.parse(text)})
      if(!v.book)throw Error("This server does not support project pages.")
      s.version=latest=v.version
      const kept=JSON.parse(sessionStorage.getItem(storageKey)||"null")
      if(kept?.book&&JSON.stringify(kept.book)!==JSON.stringify(s.book))return
      if(serialize(s.book)===text){sessionStorage.removeItem(storageKey);s.dirty=false}
      else s.changed()
    }catch(e){
      if(e.status!==409)throw e
      latest=(await s.load("?book")).latest
      toast("A teammate saved changes. Your draft is still here.")
    }finally{s.busy=false;status()}
  }
  function history(){
    const options=Array.from({length:latest},(_,i)=>btn("version:"+(latest-i),i?"Revision "+(latest-i):"Latest saved document","pd-entry"))
    s.modal("Document history",`<p>Includes all pages and artifacts. Live references show current results. Comments keep their own history.</p>${options.join("")||"No saved revisions."}`)
  }
  async function version(n){
    if(s.busy||s.dirty&&!confirm("Replace your local draft with this revision?"))return
    const at=JSON.stringify(s.book)
    const v=await s.load("?book&version="+n)
    if(!host.isConnected||at!==JSON.stringify(s.book)||s.busy||!modal.open)return
    modal.close();s.notes.close()
    s.book=readBook(v,project.status==="draft");latest=s.version=v.latest;s.threads=v.threads||[];s.notes.count()
    s.switchTo(s.book.pages[0])
    if(v.version!==latest)s.changed()
    else{s.dirty=false;sessionStorage.removeItem(storageKey);status()}
  }
  s.views=blockViews(s)
  s.content=content(s)
  s.find=k=>s.page.doc.content.find(n=>n.type===marker&&n.attrs.id===k)?.attrs
  s.mount=()=>{
    s.editor?.destroy()
    const title=s.page.title
    outline();s.chat.sync()
    $(".pd-sub").textContent=s.page.id==="overview"&&title==="Overview"?"":title
    s.editor=new tt.Editor({
      element:$(".sp-editor"),content:s.page.doc,
      extensions:[tt.StarterKit.configure({heading:{levels:[1,2,3]},link:false,codeBlock:false,horizontalRule:false}),
        tt.Placeholder.configure({placeholder:"Write the idea here…"}),s.views.extension],
      editorProps:{attributes:{"aria-label":title,spellcheck:"true"},
        handleKeyDown(view,e){
          if(e.key!=="/"||e.isComposing||e.metaKey||e.ctrlKey||e.altKey)return false
          const pos=view.state.selection.$from
          if(pos.parent.content.size||!view.state.selection.empty)return false
          add();return true
        }},
      onUpdate({editor}){s.page.doc=editor.getJSON();s.changed()},
    })
  }
  s.switchTo=p=>{
    s.page=p;s.mount();$(".sp-paper").scrollTop=0;host.classList.remove("pd-show-pages")
    try{sessionStorage.setItem(storageKey+":page",p.id)}catch{toast("Could not remember this page.")}
  }
  function outline(){
    const nav=$(".pd-outline"),scroll=nav.querySelector(".pd-page-list")?.scrollTop||0
    nav.innerHTML=`<div class="pd-between"><strong>Pages</strong>${btn("pages",icon("close"),"","Close pages")}</div>
      <div class="pd-page-list">${s.book.pages.map(p=>`<div ${p===s.page?'aria-current="page"':""}>
        ${btn("page:"+p.id,icon("file",15)+"<span>"+esc(p.title)+"</span>","",p.title)}
        ${p===s.page?btn("manage",icon("more"),"","Page options"):""}</div>`).join("")}
      ${btn("new",icon("plus")+" New page","pd-link")}</div>
      ${btn("history",icon("clock")+" History","pd-history")}`
    nav.querySelector(".pd-page-list").scrollTop=scroll
    const list=nav.querySelector(".pd-page-list"),current=list.querySelector("[aria-current]")
    if(current.offsetTop<list.scrollTop||current.offsetTop+current.offsetHeight>list.scrollTop+list.clientHeight)
      list.scrollTop=current.offsetTop
  }
  function pages(){
    if(host.clientWidth>840)host.classList.toggle("pd-no-pages")
    else {s.content.close();s.notes.close();host.classList.toggle("pd-show-pages")}
  }
  function manage(){
    const index=s.book.pages.indexOf(s.page)
    s.modal(s.page.title,btn("rename","Rename","pd-entry")+
      (index?btn("earlier","Move up","pd-entry"):"")+
      (index<s.book.pages.length-1?btn("later","Move down","pd-entry"):"")+
      (s.book.pages.length>1?btn("drop","Remove page","pd-entry"):""))
  }
  function move(delta){
    const pages=s.book.pages,i=pages.indexOf(s.page)
    pages.splice(i,1);pages.splice(i+delta,0,s.page);modal.close();outline();s.changed()
  }
  function name(rename){
    s.modal(rename?"Rename page":"New page",`<label>Page title<input maxlength="120" name="title" value="${rename?esc(s.page.title):""}" required></label>`,
      rename?"Rename":"Create",data=>{
        const title=data.get("title").trim()
        if(!title)throw Error("Name this page.")
        if(rename)s.page.title=title
        else s.book.pages.push(page(title))
        s.notes.close();s.switchTo(rename?s.page:s.book.pages.at(-1));s.changed()
      })
  }
  function changeBlock(key,patch){
    const {state,view}=s.editor
    state.doc.forEach((node,pos)=>{
      if(node.type.name===marker&&node.attrs.id===key){
        if(patch)view.dispatch(state.tr.setNodeMarkup(pos,null,{...node.attrs,...patch}))
        else view.dispatch(state.tr.delete(pos,pos+node.nodeSize))
      }
    })
  }
  s.updateBlock=changeBlock
  s.insert=(kind,attrs)=>{
    const {state}=s.editor
    const p=state.selection.$from
    const after=p.depth?p.after(1):p.pos
    s.editor.chain().focus().insertContentAt(after,[embed(kind,attrs),{type:"paragraph"}]).run()
  }
  function add(){
    const keys=available(components,io.enabled)
    s.modal("Insert",btn("requestBlock",icon("chat")+" Ask for a block","pd-entry")+keys.filter(k=>k!=="collection"||files.length).map(k=>btn("addBlock:"+k,components[k],"pd-entry")).join("")+
      s.book.artifacts.map(x=>btn("reuse:"+x.id,"Link "+esc(x.title),"pd-entry")).join(""))
  }
  s.chat=conversation(s)
  s.notes=discussion(s)
  const asset=k=>s.book.artifacts.find(x=>x.id===k)
  function artifactNote(k){
    const p=s.book.pages.find(p=>p.doc.content.some(n=>n.attrs?.ref===k))
    if(!p)throw Error("Insert this artifact on a page to discuss it.")
    s.content.back();s.switchTo(p)
    s.notes.start(p.doc.content.find(n=>n.attrs?.ref===k).attrs.id)
  }
  const actions={
    ...s.notes.actions,...s.chat.actions,save,history,version,add,pages,manage:()=>manage(),earlier:()=>move(-1),later:()=>move(1),
    requestBlock:()=>{modal.close();s.chat.prompt("Create a draft for this page: ")},
    new:()=>name(false),rename:()=>name(true),
    page:k=>{modal.close();s.notes.close();s.switchTo(s.book.pages.find(p=>p.id===k))},
    drop:()=>{if(confirm("Remove this page? Content and comments will remain.")){
      modal.close();s.notes.close();s.book.pages=s.book.pages.filter(p=>p!==s.page);s.switchTo(s.book.pages[0]);s.changed()
    }},
    format:key=>{
      const chain=s.editor.chain().focus()
      if(key==="toggleHeading")chain.toggleHeading({level:2}).run()
      else chain[key]().run()
    },
    resource:s.content.resource,file:n=>{s.chat.fold();s.openFile(files[n])},
    all:()=>{s.notes.close();s.chat.fold();host.classList.remove("pd-show-pages");return s.content.all()},
    closeShelf:s.content.close,upload:s.content.upload,exit:s.content.back,
    cancel:()=>modal.close(),remove:k=>{if(confirm("Remove this block from the page? Its source will stay intact."))changeBlock(k)},
    modify:k=>s.content.collect(s.find(k)),reuse:k=>{modal.close();s.insert("artifact",{ref:k})},
    artifact:k=>{s.notes.close();s.content.view(asset(k))},artifactNote,
    editAsset:k=>s.content.edit(asset(k).kind,asset(k)),
    addBlock:k=>{modal.close();return s.content.add(k)},
  }
  const click=async e=>{
    const b=e.target.closest("[data-pd]")
    if(!b||b.disabled)return
    const [key,arg]=b.dataset.pd.split(":")
    if(key!=="voice")b.disabled=true
    try{await actions[key](arg)}
    catch(err){toast(err.status===409?"This changed. Refresh the discussion or save your page.":err.message)}
    finally{if(key!=="save")b.disabled=false}
  }
  host.addEventListener("click",click)
  $(".sp-format").onmousedown=e=>e.preventDefault()
  let target=draft?.page
  try{target??=sessionStorage.getItem(storageKey+":page")}catch{target=null}
  const destination=io.reveal&&resultLocation(s.book.pages,files,s.groups,io.reveal)
  s.switchTo(destination?.page||s.book.pages.find(p=>p.id===target)||s.book.pages[0])
  const landing=destination&&s.views.reveal(destination)
  if(s.dirty)s.changed()
  else status()
  if(s.book.pages.some(p=>p.doc.content.some(n=>n.attrs?.kind==="swipe")))s.graphs().then(()=>{if(host.isConnected)s.views.refreshSwipes()}).catch(e=>toast(e.message))
  return ()=>{landing?.disconnect();s.chat.dispose();s.notes.dispose();s.editor.destroy();s.resetAgent();host.removeEventListener("click",click)}
}
