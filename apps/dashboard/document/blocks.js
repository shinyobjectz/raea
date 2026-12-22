import { components, marker, tabulate, collectionIndices } from "./model.js"

export function blockViews(s) {
  const {esc,btn,icon,files,brief,groups,preview}=s
  function summary(text){
    const root=document.createElement("div")
    root.innerHTML=s.markdown(text)
    for(const el of root.querySelectorAll("a"))el.replaceWith(...el.childNodes)
    return root.innerHTML
  }
  const item=(n,tags)=>btn("file:"+n,s.media(files[n],n,tags),"pd-file",files[n].name)
  const group=(title,detail,indices,missing=0,labels=[])=>{
    const {name,tags}=s.groupMeta(title,indices.map(i=>s.meta(files[i])),labels)
    const distinct=indices.slice(0,3)
    const strip=distinct.map(n=>preview(files[n])).join("")
    const info=`<span>${s.chips(tags)}<b>${esc(name)}</b>${detail?`<span class="pd-detail">${summary(detail)}</span>`:""}
      <small>${indices.length} ${indices.length===1?"file":"files"}${missing?" · "+missing+" from an earlier round":""}</small></span>`
    if(indices.length===1&&!missing)return btn("file:"+indices[0],`${info}${s.media(files[indices[0]],indices[0],tags)}`,"pd-single",files[indices[0]].name)
    return `<details class="pd-set"><summary><span class="pd-stack">${strip}</span>${info}${icon("chev")}</summary>
      <div class="pd-gallery">${indices.map(n=>item(n,tags)).join("")}</div></details>`
  }
  const artifact=a=>s.book.artifacts.find(x=>x.id===a.ref)
  const resource=a=>s.refs[a.kind]?.find(r=>r.id===a.ref)
  const title=a=>artifact(a)?.title||resource(a)?.title||a.title||components[a.kind]
  const reference=a=>{
    const ref=resource(a)
    return ref?`<a href="${esc(ref.url)}">${icon("link")} ${esc(ref.title)}</a>`:`<small>${components[a.kind]} unavailable</small>`
  }
  const rules=()=>{
    if(!brief.rows.length)return "<small>No brief requirements yet.</small>"
    const row=r=>`<div class="pd-rule">${r.key==="input"?"":"<small>"+esc(r.label)+"</small>"}<div class="pd-prose">${s.markdown(r.text)}</div></div>`
    const [first,...rest]=brief.rows
    const long=first.text.length>380 || (s.follow && first.key==="input")
    const tail=long?brief.rows:rest
    const top=long?"":row(first)
    return top+(tail.length?`<details><summary>${long?"Read the request":"Show "+tail.length+" more"}</summary>${tail.map(row).join("")}</details>`:"")
  }
  const card=x=>btn("artifact:"+x.id,icon(x.kind==="html"?"folder":"file",21)+`<span><b>${esc(x.title)}</b><small>${x.kind==="html"?"Interactive artifact":"Table"}</small></span>`+icon("chev"),"pd-card")
  const render={
    brief:()=>`<div class="pd-source"><b>${icon("link",14)} ${esc(brief.source)}</b>${rules()}</div>`,
    results:()=>groups.length?(s.reviewLabel?`<a class="pd-review-all" href="${esc(s.review)}">${icon("play",14)}${esc(s.reviewLabel)}</a>`:"")+groups.map(g=>group(g.title,g.detail,g.files,0,g.tags)).join(""):"<small>Results will appear here.</small>",
    collection:a=>{
      const indices=collectionIndices(a.files,files)
      return group(a.title,a.description,indices,a.files.length-indices.length)
    },
    project:reference,swipe:reference,
    artifact:a=>card(artifact(a)),
    table:a=>{
      const x=artifact(a), rows=tabulate(x.source)
      return `<div class="pd-table"><table>${rows.slice(0,7).map((row,i)=>"<tr>"+row.map(v=>i?`<td>${esc(v)}</td>`:`<th>${esc(v)}</th>`).join("")+"</tr>").join("")}</table></div>${btn("artifact:"+x.id,"Open "+esc(x.title)+" "+icon("arrow"),"pd-link")}`
    },
  }
  const describe=a=>{
    if(a.kind==="brief")return brief.rows.map(r=>r.label+" — "+r.text).join("\n")
    if(a.kind==="results")return groups.map(g=>g.title+" "+g.detail+" ("+g.files.length+")").join("\n")
    if(a.kind==="table")return artifact(a).source
    return [title(a),a.description].filter(Boolean).join("\n")
  }
  const extension=s.tt.Node.create({
    name:marker,group:"block",atom:true,isolating:true,selectable:true,
    addAttributes:()=>Object.fromEntries(["kind","id","title","description","ref","files"].map(k=>[k,{default:null}])),
    renderHTML:({node})=>["div",{},title(node.attrs)],
    addNodeView(){return ({node})=>{
      const a=node.attrs,dom=document.createElement("div")
      dom.className="pd-block";dom.dataset.block=a.id
      dom.contentEditable="false"
      dom.innerHTML=`<div class="pd-tools">
       ${a.kind==="collection"?btn("modify:"+a.id,"Edit group"):""}
       ${btn("note:"+a.id,icon("chat"),"","Comment on "+title(a))}
       ${btn("remove:"+a.id,icon("close",14),"","Remove from page")}
       </div>${render[a.kind](a)}`
      return {dom,stopEvent:()=>true,ignoreMutation:()=>true}
    }}
  })
  function reveal(destination){
    const block=s.host.querySelector(".pd-block[data-block="+CSS.escape(destination.block)+"]")
    const group=block?.querySelectorAll(".pd-set,.pd-single")[destination.group]
    if(group?.matches("details"))group.open=true
    function summary(text){
    const root=document.createElement("div")
    root.innerHTML=s.markdown(text)
    for(const el of root.querySelectorAll("a"))el.replaceWith(...el.childNodes)
    return root.innerHTML
  }
  const item=s.reveal.length===1&&group?.querySelector('[data-pd="file:'+s.reveal[0]+'"]')
    const paper=s.host.querySelector(".sp-paper"),anchor=item||group||block
    if(anchor){
      // A short page may only become scrollable when the video decodes. Yield as soon as the reader moves.
      let top=paper.scrollTop
      const align=()=>{
        if(!anchor.isConnected||paper.scrollTop!==top)return landing.disconnect()
        const shift=anchor.getBoundingClientRect().top-paper.getBoundingClientRect().top-24
        paper.scrollTop+=shift
        if(Math.abs(paper.scrollTop-top-shift)<1)landing.disconnect()
        top=paper.scrollTop
      }
      const landing=new ResizeObserver(align)
      landing.observe(paper.querySelector("article"))
      align()
      return landing
    }
  }
  function refreshSwipes(){
    for(const block of s.host.querySelectorAll(".pd-block")){
      const a=s.find(block.dataset.block)
      if(a?.kind==="swipe")block.lastElementChild.outerHTML=reference(a)
    }
  }
  return {extension,describe,title,item,card,reveal,refreshSwipes}
}
