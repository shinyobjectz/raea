// The project-local brick. All transport, editor, voice and agent capabilities come from the host.
import { id, page, embed, marker, components, readBook, requirements, directions, resultLocation } from "./model.js"
import { prose, stored } from "./prose.js"
import { writing } from "./save.js"
import { connections } from "./info.js"
import { editorDoc, inlineTools } from "./inline.js"
import { content } from "./content.js"
import { blockViews } from "./blocks.js"
import { production } from "./production.js"
import { conversation } from "./conversation.js"
import { discussion } from "./discuss.js"

export const componentChoices=()=>Object.entries(components).map(([value,label])=>({value,label}))
export function mountDocument(host, io, saved) {
  const {esc,icon,project,tt,toast,storageKey,files,report}=io
  const btn=(action,html,cl="",hint="")=>`<button type="button" class="${cl}" data-pd="${esc(action)}" ${hint?`aria-label="${esc(hint)}" title="${esc(hint)}"`:""}>${html}</button>`
  const $=q=>host.querySelector(q)
  let draft,storage
  try {storage=sessionStorage;draft=JSON.parse(storage.getItem(storageKey))}
  catch {toast("Could not recover a local draft.")}
  const s={...io,host,btn,threads:saved.threads||[],brief:requirements(project),groups:directions(report,files,io.sections),
    version:draft?.version??saved.version,book:readBook(draft??saved,project.status==="draft"),dirty:!!draft,busy:false}
  const layout=`<div class="sp-bar pd-bar">${io.back}
    <div class="sp-flex pd-page-controls">${btn("pages",icon("panel",18),"pd-pages","Hide pages")}
      ${btn("picker","<span></span>"+icon("chev",13),"pd-picker","Switch page")}</div>
    ${btn("all",icon("folder",19),"","Project assets")}
    ${btn("info",icon("info",18),"","Project info")}
    ${btn("ideas",s.assistant("")+"<span>Chat</span>","pd-chat-toggle","Project chat")}</div>
    <div class="pd-body"><nav class="pd-outline" aria-label="Pages"></nav>
    <div class="pd-desk"><div class="sp-paper"><article>
    <div class="pd-title"><h1>${esc(project.title)}</h1>${btn("note:page",icon("chat",17),"pd-page-note","Comment on this page")}</div>
    <div class="pd-sub"></div><div role="status" class="pd-status"></div>
    ${s.follow || s.completedTitle?'<div class="pd-production"></div>':""}
    <div class="sp-editor"></div>
    ${btn("add",icon("plus",17),"pd-add","Add a block")}
    <div class="pd-pins"></div>
    <section class="pd-note" role="dialog" aria-label="Comment" hidden></section>
    </article></div></div>
    <section class="pd-talk" aria-label="Project conversation" hidden></section>
    <div role="complementary" class="pd-shelf" aria-label="Project content" hidden></div></div>
    <div class="pd-content" hidden></div>
    <div class="pd-palette" hidden></div>
    <div class="pd-float" hidden>
    ${[["toggleBold","<b>B</b>","Bold"],["toggleItalic","<i>I</i>","Italic"],["toggleHeading","H","Heading"],
      ["toggleBulletList","• ≡","List"],["toggleBlockquote","❞","Quote"]].map(([k,v,label])=>btn("format:"+k,v,"",label)).join("")}
    ${btn("note:quote",icon("chat",16),"","Comment on selection")}</div>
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
  s.writing=writing(s,saved,storage,(error,conflict)=>{
    const text=$(".pd-status")
    if(!text)return
    text.innerHTML=error?esc(error)+" "+(conflict?btn("history","History","pd-link"):btn("retrySave","Retry","pd-link")):""
    const sync=$(".pd-sync")
    if(sync)sync.textContent=error|| (s.busy?"Saving…":s.dirty?"Changes in this tab":s.version?"Saved":"")
  })
  s.changed=s.writing.changed
  async function history(){
    if(s.dirty&&s.version===s.writing.latest()&&!await s.writing.flush())return
    if(!host.isConnected)return
    const latest=s.writing.latest()
    const options=Array.from({length:latest},(_,i)=>btn("version:"+(latest-i),i?"Revision "+(latest-i):"Latest saved document","pd-entry"))
    s.modal("Document history",`<p>Includes all pages and artifacts. Live references show current results. Comments keep their own history.</p>${options.join("")||"No saved revisions."}`)
  }
  async function version(n){
    if(s.busy)return
    if((s.dirty||n!==s.writing.latest())&&!confirm("Restore this revision? It will replace the current draft. Earlier saved revisions stay in History."))return
    const at=JSON.stringify(s.book)
    const v=await s.load("?book&version="+n)
    if(!host.isConnected||at!==JSON.stringify(s.book)||s.busy||!modal.open)return
    modal.close();s.notes.close();s.content.close()
    s.book=readBook(v,project.status==="draft");s.writing.reset(v.latest);s.threads=v.threads||[];s.notes.count()
    s.switchTo(s.book.pages[0])
    if(v.version!==v.latest)s.changed()
  }
  const kit=tt.StarterKit.configure({heading:{levels:[1,2,3]},link:false,codeBlock:false,horizontalRule:false})
  s.prose=prose(s,kit)
  const inline=inlineTools(s)
  s.views=blockViews(s)
  s.content=content(s)
  s.find=k=>s.page.doc.content.find(n=>n.type===marker&&n.attrs.id===k)?.attrs
  s.mount=()=>{
    inline.reset();s.editor?.destroy()
    const title=s.page.title
    outline();s.chat.sync()
    if(s.follow||s.completedTitle)$(".pd-production").hidden=s.page!==s.book.pages[0]
    $(".pd-sub").textContent=s.page.id==="overview"&&title==="Overview"?"":title
    s.editor=new tt.Editor({
      element:$(".sp-editor"),content:s.prose.project(editorDoc(s.page.doc)),
      extensions:[kit,s.prose.extension,
        tt.Placeholder.configure({placeholder:"Write, or type / for blocks"}),s.views.extension],
      editorProps:{handlePaste:s.prose.paste,attributes:{"aria-label":title,spellcheck:"true"},
        handleKeyDown(view,e){
          if(e.key!=="/"||e.isComposing||e.metaKey||e.ctrlKey||e.altKey)return false
          const pos=view.state.selection.$from
          if(pos.parent.content.size||!view.state.selection.empty)return false
          return inline.slash(view)
        }},
      onUpdate({editor}){s.page.doc=stored(editor.getJSON(),s.page.doc);s.changed();s.notes.refresh();inline.cursor(editor)},
      onSelectionUpdate:({editor})=>inline.cursor(editor),
      onFocus:({editor})=>inline.cursor(editor),
    })
    s.notes.refresh()
  }
  s.switchTo=p=>{
    s.page=p;s.mount();$(".sp-paper").scrollTop=0;host.classList.remove("pd-show-pages")
    try{sessionStorage.setItem(storageKey+":page",p.id)}catch{toast("Could not remember this page.")}
  }
  function outline(){
    const nav=$(".pd-outline"),scroll=nav.querySelector(".pd-page-list")?.scrollTop||0
    $(".pd-picker span").textContent=s.page.title
    $(".pd-picker").title="Switch page · "+s.page.title
    $(".pd-picker").setAttribute("aria-label",$(".pd-picker").title)
    nav.innerHTML=`
      <div class="pd-page-list">${s.book.pages.map(p=>`<div ${p===s.page?'aria-current="page"':""}>
        ${btn("page:"+p.id,icon("file",15)+"<span>"+esc(p.title)+"</span>","",p.title)}
        ${p===s.page?btn("manage",icon("more"),"","Page options"):""}</div>`).join("")}
      ${btn("new",icon("plus")+" New page","pd-link")}</div>
      `
    s.notes.refresh()
    nav.querySelector(".pd-page-list").scrollTop=scroll
    const list=nav.querySelector(".pd-page-list"),current=list.querySelector("[aria-current]")
    if(current.offsetTop<list.scrollTop||current.offsetTop+current.offsetHeight>list.scrollTop+list.clientHeight)
      list.scrollTop=current.offsetTop
  }
  function pages(){
    host.classList.remove("pd-show-pages")
    if(host.clientWidth<=1040&&host.querySelector(".pd-body > :not([hidden]):is(.pd-talk,.pd-shelf)")){
      s.chat.fold();s.content.close();host.classList.remove("pd-no-pages")
    }else host.classList.toggle("pd-no-pages")
    const name=host.classList.contains("pd-no-pages")?"Show pages":"Hide pages"
    $(".pd-pages").title=name;$(".pd-pages").setAttribute("aria-label",name)
  }
  function picker(){
    s.chat.fold();s.content.close();s.notes.close()
    host.classList.toggle("pd-show-pages")
    if(host.classList.contains("pd-show-pages"))outline()
  }
  const hidePages=()=>host.classList.remove("pd-show-pages")
  const dismiss=e=>{
    if(e.key==="Escape")hidePages()
    if(e.type==="pointerdown"&&!e.target.closest(".pd-outline,.pd-page-controls,.pd-dialog"))hidePages()
  }
  host.addEventListener("pointerdown",dismiss,true)
  host.addEventListener("keydown",dismiss)
  function manage(){
    const index=s.book.pages.indexOf(s.page)
    s.modal(s.page.title,btn("rename","Rename","pd-entry")+s.notes.options()+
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
  s.insert=(kind,attrs)=>inline.insert([embed(kind,attrs),{type:"paragraph"}])
  s.chat=conversation(s)
  const stopProduction=production(s)
  s.notes=discussion(s)
  const asset=k=>s.book.artifacts.find(x=>x.id===k)
  function artifactNote(k){
    const p=s.book.pages.find(p=>p.doc.content.some(n=>n.attrs?.ref===k))
    if(!p)throw Error("Insert this artifact on a page to discuss it.")
    s.content.back();s.switchTo(p)
    s.notes.start(p.doc.content.find(n=>n.attrs?.ref===k).attrs.id)
  }
  const actions={
    ...s.notes.actions,...s.chat.actions,...connections(s),...inline.actions,history,version,pages,
    retrySave:s.writing.flush,picker,manage:()=>manage(),earlier:()=>move(-1),later:()=>move(1),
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
    modify:k=>s.content.collect(s.find(k)),
    artifact:k=>{s.notes.close();s.content.view(asset(k))},artifactNote,
    editAsset:k=>s.content.edit(asset(k).kind,asset(k)),
  }
  const click=async e=>{
    const b=e.target.closest("[data-pd]")
    if(!b||b.disabled)return
    const [key,arg]=b.dataset.pd.split(":")
    if(key!=="voice")b.disabled=true
    try{await actions[key](arg)}
    catch(err){toast(err.status===409?"This changed. Reopen the discussion for the latest changes.":err.message)}
    finally{b.disabled=false}
  }
  host.addEventListener("click",click)
  $(".pd-add").onmousedown=e=>e.preventDefault()
  let target=draft?.page
  try{target??=sessionStorage.getItem(storageKey+":page")}catch{target=null}
  const destination=io.reveal&&resultLocation(s.book.pages,files,s.groups,io.reveal)
  s.switchTo(destination?.page||s.book.pages.find(p=>p.id===target)||s.book.pages[0])
  const landing=destination&&s.views.reveal(destination)
  s.writing.status()
  if(s.book.pages.some(p=>p.doc.content.some(n=>n.attrs?.kind==="swipe")))s.graphs().then(()=>{if(host.isConnected)s.views.refreshSwipes()}).catch(e=>toast(e.message))
  return ()=>{stopProduction?.();host.removeEventListener("pointerdown",dismiss,true);host.removeEventListener("keydown",dismiss);s.writing.leave();inline.dispose();landing?.disconnect();s.chat.dispose();s.notes.dispose();s.editor.destroy();s.resetAgent();host.removeEventListener("click",click)}
}
