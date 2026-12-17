import { id, restoreThread } from "./model.js"

// A marker follows its passage. On ambiguous or missing text, stay at the block and retain the original quote.
export function quoteStart(text,quote){
  if(!quote)return -1
  const at=text.indexOf(quote)
  return at<0||text.indexOf(quote,at+1)>=0?-1:at
}
export function markerRows(points){
  let bottom=-30
  return points.sort((a,b)=>a.at-b.at).map(p=>{
    bottom=Math.max(p.at,bottom+30)
    return {...p,top:bottom}
  })
}
function passage(root,quote){
  if(!quote)return
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT)
  let text="",node
  const nodes=[]
  while(node=walker.nextNode()){
    if(node.parentElement.closest(".pd-tools,button:not(.pd-single)"))continue
    nodes.push({node,start:text.length})
    text+=node.data
  }
  const start=quoteStart(text,quote),end=start+quote.length
  if(start<0)return
  const left=nodes.findLast(x=>x.start<=start),right=nodes.findLast(x=>x.start<end)
  const range=new Range()
  range.setStart(left.node,start-left.start);range.setEnd(right.node,end-right.start)
  return range
}

export function discussion(s) {
  const {host,esc,btn,icon}=s
  const paper=host.querySelector(".sp-paper"),article=paper.querySelector("article")
  const card=article.querySelector(".pd-note"),pins=article.querySelector(".pd-pins")
  const float=host.querySelector(".pd-float")
  const pending=new Map()
  let anchor,thread,quote,resolved=false,frame=0,serial=0
  function close(){
    serial++;anchor=thread=null;card.hidden=true;card.replaceChildren()
    CSS.highlights?.delete("pd-quote")
    pins.querySelector("[aria-expanded=true]")?.setAttribute("aria-expanded","false")
  }
  function locate(a){
    const page=a.block==="page"
    const root=page?s.editor.view.dom:article.querySelector('[data-block="'+CSS.escape(a.block)+'"]')
    const range=root&&passage(root,a.quote)
    const rect=range?.getClientRects()[0]||(page?null:root?.getClientRects()[0])
    const origin=article.getBoundingClientRect()
    const y=(rect||article.querySelector("h1").getBoundingClientRect()).top-origin.top
    return {range,at:Math.max(0,y),found:!!root&&(!a.quote||!!range)}
  }
  function position(){
    if(!anchor||!host.isConnected)return
    const {range,at}=locate(anchor)
    if(CSS.highlights){
      if(range)CSS.highlights.set("pd-quote",new Highlight(range))
      else CSS.highlights.delete("pd-quote")
    }
    const pin=thread&&pins.querySelector('[data-pd="thread:'+CSS.escape(thread.id)+'"]')
    pin?.setAttribute("aria-expanded","true")
    const y=pin?pin.offsetTop:at
    const min=paper.scrollTop+8,max=min+paper.clientHeight-card.offsetHeight-16
    const above=y-card.offsetHeight-8
    card.style.top=(y+38>max&&above>=min?above:Math.max(min,Math.min(max,y+34)))+"px"
  }
  function render(){
    if(!s.page||!host.isConnected)return
    const points=[]
    for(const t of s.threads){
      if(t.anchor.page!==s.page.id||(t.done&&!resolved))continue
      points.push({id:t.id,at:locate(t.anchor).at,done:t.done,name:t.messages.at(-1).by})
    }
    const focused=pins.contains(document.activeElement)&&document.activeElement.dataset.pd
    const rows=markerRows(points)
    const signature=rows.map(p=>p.id+p.done).join("/")
    if(signature!==pins.dataset.rows){
      pins.dataset.rows=signature
      pins.innerHTML=rows.map(p=>btn("thread:"+p.id,icon(p.done?"check":"chat",16),"pd-pin"+(p.done?" pd-resolved":""),(p.done?"Resolved comment":"Comment")+" by "+p.name)).join("")
      if(focused)Array.from(pins.children).find(b=>b.dataset.pd===focused)?.focus({preventScroll:true})
    }
    rows.forEach((r,i)=>pins.children[i].style.top=r.top+"px")
    for(const el of host.querySelectorAll(".pd-page-list [data-pd^='page:']")){
      el.classList.toggle("pd-noted",s.threads.some(t=>!t.done&&"page:"+t.anchor.page===el.dataset.pd))
    }
    position()
  }
  function refresh(){
    cancelAnimationFrame(frame)
    frame=requestAnimationFrame(render)
  }
  function selection(){
    const sel=getSelection()
    float.hidden=true
    if(!sel.rangeCount||sel.isCollapsed||!sel.toString().trim())return
    const r=sel.getRangeAt(0),el=r.commonAncestorContainer
    if(!s.editor?.view.dom.contains(el))return
    const parent=(el.nodeType===3?el.parentElement:el).closest("[data-block],.pd-written")
    let text=sel.toString().trim().slice(0,4000)
    // A punctuation mark or repeated word needs enough context to return to the right line.
    const line=(el.nodeType===3?el.parentElement:el).closest("p,li,h1,h2,h3,td,th")?.textContent.trim()
    const root=parent||s.editor.view.dom
    if(line&&line.length<=240&&quoteStart(root.textContent,text)<0&&quoteStart(root.textContent,line)>=0)text=line
    quote={text,block:parent?.dataset.block}
    const box=r.getBoundingClientRect(),frame=host.getBoundingClientRect()
    float.hidden=false
    float.querySelectorAll("[data-pd^=format]").forEach(b=>b.hidden=!!parent)
    float.style.left=Math.max(6,Math.min(frame.width-float.offsetWidth-6,box.left-frame.left))+"px"
    float.style.top=(box.top-frame.top>46?box.top-frame.top-45:box.bottom-frame.top+5)+"px"
  }
  function start(k){
    const q=k==="quote"?quote:null
    const block=q?.block||(q?"page":k)
    const attrs=s.find(block)
    show(null,{block,quote:q?.text||"",page:s.page.id,label:(attrs?s.views.title(attrs):s.page.title).slice(0,240)})
  }
  function show(t,a=t.anchor){
    close();s.chat.fold();s.content.close()
    float.hidden=true
    anchor=a;thread=t
    const messages=t?.messages.map(m=>`<div class="pd-message"><small><b>${esc(m.by)}</b> · ${esc(new Date(m.at).toLocaleString())}</small><p>${esc(m.text)}</p></div>`).join("")||""
    card.innerHTML=`<div class="pd-between"><strong>${t?.done?"Resolved":t?"Comment":"New comment"}</strong>
      ${btn("hide",icon("close"),"","Close comment")}</div>
      ${a.quote?`<blockquote>${esc(a.quote)}</blockquote>`:""}
      ${!restoreThread(s.book,a)||!locate(a).found?"<small>The original passage changed.</small>":""}
      <div class="pd-messages">${messages}</div>
      ${t?.done?"":`<textarea aria-label="Comment" rows="2" placeholder="${t?"Reply…":"Comment…"}"></textarea>`}
      <div class="pd-between">${t?btn("resolve",t.done?"Reopen":"Resolve","pd-link"):"<small>Workspace only</small>"}
      ${t?.done?"":btn("post",t?"Reply":"Comment","pd-primary")}</div>`
    card.hidden=false
    const box=card.querySelector("textarea"),list=card.querySelector(".pd-messages")
    list.scrollTop=list.scrollHeight
    if(box){
      const key=t?.id||JSON.stringify(a)
      box.value=pending.get(key)||""
      box.oninput=()=>pending.set(key,box.value)
    }
    render()
    if(!t)box.focus({preventScroll:true})
    else card.querySelector('[data-pd="hide"]').focus({preventScroll:true})
  }
  async function post(resolve){
    const t=thread,a=anchor,box=card.querySelector("textarea")
    const text=box?.value.trim()
    if(!resolve&&!text)return box?.focus()
    if(!t&&s.dirty&&!await s.writing.flush())throw Error("Resolve the document changes before attaching a comment.")
    if(!host.isConnected||anchor!==a||(!t&&!card.contains(box)))return
    const body={id:t?.id||id(),version:t?.version||0,revision:s.version,anchor:a,...resolve?{done:!t.done}:{text}}
    const saved=await s.put(body,"?discussion")
    const entry=saved.threads
    serial++
    s.threads=s.threads.filter(x=>x.id!==entry.id).concat(entry)
    pending.delete(t?.id||JSON.stringify(a))
    if(anchor===a)show(entry)
    else refresh()
  }
  async function sync(){
    const request=++serial
    try{
      const data=await s.load("?discussion")
      if(!host.isConnected||request!==serial)return
      s.threads=data.threads
      const latest=thread&&s.threads.find(t=>t.id===thread.id)
      if(latest&&latest.version!==thread.version)show(latest)
      else refresh()
    }catch(e){if(host.isConnected&&request===serial)s.toast(e.message)}
  }
  function outside(e){
    if(!card.hidden&&!card.contains(e.target)&&!pins.contains(e.target))close()
  }
  function escape(e){
    if(e.key!=="Escape"||card.hidden)return
    const key=thread?.id
    close()
    if(key)Array.from(pins.children).find(b=>b.dataset.pd==="thread:"+key)?.focus({preventScroll:true})
  }
  const size=new ResizeObserver(refresh)
  size.observe(article);size.observe(card)
  const listeners=new AbortController(),options={signal:listeners.signal}
  document.addEventListener("selectionchange",selection,options)
  document.addEventListener("pointerdown",outside,{...options,capture:true})
  host.addEventListener("keydown",escape,options)
  paper.addEventListener("toggle",refresh,{...options,capture:true})
  paper.addEventListener("scroll",()=>float.hidden=true,options)
  window.addEventListener("focus",sync,options)
  float.onmousedown=e=>e.preventDefault()
  return {close,start,count:refresh,refresh,dispose(){
    close();listeners.abort();size.disconnect();cancelAnimationFrame(frame)
  },options(){
    return s.threads.some(t=>t.done&&t.anchor.page===s.page.id)?btn("resolved",resolved?"Hide resolved comments":"Show resolved comments","pd-entry"):""
  },actions:{
    resolved(){host.querySelector("dialog").close();resolved=!resolved;close();refresh();host.classList.remove("pd-show-pages")},
    note:start,hide:close,post:()=>post(false),resolve:()=>post(true),
    thread:key=>{
      if(thread?.id===key)return close()
      const item=s.threads.find(t=>t.id===key)
      if(item){show(item);void sync()}
    }
  }}
}
