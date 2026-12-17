import { id, restoreThread, textOf } from "./model.js"

export function discussion(s) {
  const {host,esc,btn,icon}=s
  const margin=host.querySelector(".pd-margin")
  const float=host.querySelector(".pd-float")
  let anchor, thread, quote, pane, loading=false, serial=0, task="", answer="", question="", ideaTarget
  const pending=new Map()
  function count(){
    const n=s.threads.filter(t=>!t.done).length
    host.querySelector(".pd-count").textContent=n||""
  }
  function close(){
    serial++;margin.hidden=true;panel(null)
    s.stopVoice()
    host.querySelector(".pd-active")?.classList.remove("pd-active")
  }
  function panel(type,title,body){
    pane=type
    if(!type){margin.replaceChildren();return}
    margin.hidden=false
    margin.innerHTML=`<div class="pd-between"><strong>${esc(title)}</strong>${btn("hide",icon("close"),"","Close")}</div>${body}`
  }
  const label=a=>`<small>${esc(a.label)}</small>${a.quote?`<blockquote>${esc(a.quote)}</blockquote>`:""}`
  function selection(){
    const sel=getSelection()
    float.hidden=true
    if(!sel.rangeCount||sel.isCollapsed||!sel.toString().trim())return
    const r=sel.getRangeAt(0), el=r.commonAncestorContainer
    if(!s.editor?.view.dom.contains(el))return
    const parent=(el.nodeType===3?el.parentElement:el).closest("[data-block]")
    quote={text:sel.toString().trim().slice(0,4000),block:parent?.dataset.block}
    const box=r.getBoundingClientRect(),frame=host.getBoundingClientRect()
    float.style.left=Math.max(6,Math.min(frame.width-126,box.left-frame.left))+"px"
    float.style.top=Math.max(6,box.top-frame.top-40)+"px"
    float.hidden=false
  }
  host.ownerDocument?.addEventListener("selectionchange",selection)
  host.querySelector(".sp-paper").onscroll=()=>float.hidden=true
  float.onmousedown=e=>e.preventDefault()
  function mark(a){
    host.querySelector(".pd-active")?.classList.remove("pd-active")
    const el=a.block==="page"?s.editor.view.dom:host.querySelector('[data-block="'+CSS.escape(a.block)+'"]')
    if(!el)return false
    if(a.block!=="page")el.classList.add("pd-active")
    if(!a.quote){
      if(a.block!=="page")el.scrollIntoView({block:"nearest"})
      return true
    }
    const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT)
    let text="",node,nodes=[]
    while(node=walker.nextNode()){nodes.push({node,start:text.length});text+=node.data}
    const start=text.indexOf(a.quote),end=start+a.quote.length
    if(start<0||text.indexOf(a.quote,start+1)>=0)return false
    const left=nodes.findLast(x=>x.start<=start),right=nodes.findLast(x=>x.start<end)
    const range=new Range()
    range.setStart(left.node,start-left.start);range.setEnd(right.node,end-right.start)
    left.node.parentElement.scrollIntoView({block:"center"})
    const sel=getSelection();sel.removeAllRanges();sel.addRange(range)
    return true
  }
  async function list(){
    close()
    const request=++serial
    panel("list","Comments","<p>Loading…</p>")
    const result=await s.load("?discussion")
    if(!host.isConnected||request!==serial)return
    s.threads=result.threads;count()
    panel("list","Comments",btn("note:page",icon("plus")+" Comment on this page","pd-link")+
      [...s.threads].reverse().sort((a,b)=>Number(a.done)-Number(b.done)).map(t=>
        btn("thread:"+t.id,`<small>${esc(t.anchor.label)}${t.done?" · Resolved":""}</small><span>${esc(t.messages.at(-1).text)}</span>`,"pd-entry")).join(""))
  }
  function start(k){
    const a=k==="quote"?quote:null
    const block=a?.block||(a?"page":k)
    const attrs=s.find(block)
    anchor={block,quote:a?.text||"",page:s.page.id,label:(attrs?s.views.title(attrs):s.page.title).slice(0,240)}
    float.hidden=true
    show(null)
  }
  function show(t){
    close()
    thread=t
    if(t)anchor=t.anchor
    const a=anchor
    const dest=restoreThread(s.book,a)
    if(dest&&s.page!==dest)s.switchTo(dest)
    const found=dest&&mark(a)
    const messages=t?.messages.map(m=>`<div class="pd-message"><small>${esc(m.by)} · ${esc(new Date(m.at).toLocaleDateString())}</small><p>${esc(m.text)}</p></div>`).join("")||""
    panel("thread",t?"Discussion":"New comment",`${label(a)}
      ${!found?"<small>The target changed. The original note is preserved.</small>":""}
      ${messages}
      ${t?.done?"":`<textarea aria-label="Comment" rows="3" placeholder="${t?"Reply…":"Comment…"}"></textarea>
       <div class="pd-between"><small>Workspace only</small>${btn("post",t?"Reply":"Comment","pd-primary")}</div>`}
      ${t?`<div class="pd-between">${btn("resolve",t.done?"Reopen":"Resolve","pd-link")}
       ${!t.done&&found?btn("propose","Ask agent","pd-link"):""}</div>`:""}
      ${btn("notes","All comments","pd-link")}`)
    const box=margin.querySelector("textarea")
    if(box){
      const key=t?.id||JSON.stringify(anchor)
      box.value=pending.get(key)||""
      box.oninput=()=>pending.set(key,box.value)
      if(!t)box.focus()
    }
  }
  async function post(resolve){
    const t=thread,a=anchor,box=margin.querySelector("textarea")
    const text=box?.value.trim()
    if(!resolve&&!text)return box?.focus()
    if(!t&&s.dirty)throw Error("Save your page before attaching a new comment.")
    const body={id:t?.id||id(),version:t?.version||0,revision:s.version,anchor:a,...resolve?{done:!t.done}:{text}}
    const saved=await s.put(body,"?discussion")
    const entry=saved.threads
    s.threads=s.threads.filter(x=>x.id!==entry.id).concat(entry)
    count();pending.delete(t?.id||JSON.stringify(a))
    if(pane==="thread"&&anchor===a)show(entry)
  }
  function ideas(fromNote=false){
    if(loading&&(fromNote||ideaTarget?.page!==s.page.id))return s.toast("A draft is in progress on "+ideaTarget.label+".")
    if(fromNote){
      task=thread.messages.map(m=>m.text).join("\n");ideaTarget={...anchor}
      question="Suggest a revision based on this discussion.";answer=""
    }else if(!loading&&ideaTarget?.page!==s.page.id){
      task="";answer="";ideaTarget=null;question=""
    }
    ideaTarget??={page:s.page.id,label:s.page.title,block:"page"}
    const context=ideaTarget
    panel("idea","Ideate",`${label(context)}
      ${task?`<blockquote>${esc(task)}</blockquote>`:""}
      ${answer?`<label>Draft<textarea class="pd-answer" rows="7">${esc(answer)}</textarea></label>
       <div class="pd-actions">${btn("insertDraft","Insert writing","pd-link")}
       ${btn("draftArtifact","As artifact","pd-link")}
       ${s.stage?btn("stage","Suggest to reviewer","pd-link"):""}</div>`:""}
      <textarea rows="4" class="pd-ask" aria-label="Ask the project agent" placeholder="Talk through an idea or ask for a draft…">${esc(question)}</textarea>
      <div class="pd-between">${btn("voice",s.listening()?"Stop mic":"Dictate","pd-link")}
      ${btn(loading?"stop":"ask",loading?"Stop":"Ask agent","pd-primary")}</div>
      <small>Uses this project’s pages and the selected discussion. Insert only what you want to keep.</small>
      ${!loading&&(answer||task)?btn("fresh","New conversation","pd-link"):""}`)
    margin.querySelector(".pd-ask").oninput=e=>question=e.target.value
    const draft=margin.querySelector(".pd-answer")
    if(draft)draft.oninput=e=>answer=e.target.value
  }
  async function ask(){
    if(loading||!question.trim())return
    const context=[s.page,...s.book.pages.filter(p=>p!==s.page)].map(p=>p.title+"\n"+textOf(p.doc,s.views.describe)).join("\n\n").slice(0,22000)
    const prompt=[s.project.title,context,task,ideaTarget?.quote,question].filter(Boolean).join("\n\n")
    const page=s.page.id,submitted=question
    loading=true;ideas()
    try{
      const response=await s.ask(prompt)
      if(!response)throw Error("No draft returned. Try again.")
      answer=response;if(question===submitted)question=""
    }finally{
      loading=false
      if(host.isConnected&&pane==="idea"&&s.page.id===page)ideas()
    }
  }
  count()
  return {close,start,count,dispose(){close();host.ownerDocument?.removeEventListener("selectionchange",selection)},actions:{
    notes:list,note:start,hide:close,thread:key=>show(s.threads.find(t=>t.id===key)),post:()=>post(false),resolve:()=>post(true),
    propose:()=>ideas(true),ideas:()=>ideas(),ask,stop:s.stop,
    fresh:()=>{s.resetAgent();answer=question=task="";ideaTarget=null;ideas()},
    voice:async()=>{
      if(s.listening())s.stopVoice()
      else await s.dictate(words=>{
        const el=margin.querySelector(".pd-ask")
        if(!el)return
        question=(question+" "+words).trim();el.value=question
      })
      if(pane==="idea")ideas()
    },
    draftArtifact:()=>s.content.edit("html",null,answer.replace(/^```(?:html)?\s*|\s*```$/gi,"")),
    insertDraft:()=>{
      if(answer.trim())s.editor.chain().focus().insertContentAt(s.editor.state.selection.to,answer.split("\n").map(text=>text?{type:"paragraph",content:[{type:"text",text}]}:{type:"paragraph"})).run()
      close()
    },
    stage:()=>s.modal("Suggest a change",`<p>This adds an edit to your private review draft. It leaves the signed brief unchanged. You decide when to send it.</p>
      ${ideaTarget?.quote?`<blockquote>${esc(ideaTarget.quote)}</blockquote>`:""}<p>${esc(answer)}</p>`,"Add to review draft",()=>{
      s.stage(ideaTarget?.quote,answer).catch(e=>s.toast(e.message))
    })
  }}
}
