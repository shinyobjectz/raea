// A read-only view above the editor. Progress and preview files are never saved into the book.
const distinct = values => [...new Set(values.filter(v=>typeof v==="string"&&v.trim()).map(v=>v.trim()))]
export function creative({format,note},card) {
  const plan=card?.plan, cuts=card?.cuts||[]
  return {
    aim:card?.logline, format:card?.formats?.join(" · ")||format,
    note, hooks:distinct(cuts.map(c=>c.hook)), avoid:distinct(plan?.notDoing||[]).slice(0,4),
    count:card?.rows?.find(r=>r.key==="count")?.text,
    direction:[["Audience",plan?.audience],["Takeaway",plan?.believe],["Voice",plan?.voice],["Look",plan?.look],["Sound",plan?.sound],["Closing line",card?.cta]].filter(([,text])=>text),
  }
}

export function draftCuts(report) {
  const {done,frames}=report?.rendering?.[0]||{}
  return {
    cuts:(report?.cuts||[]).map(c=>({...c,poster:(c.cards?.find(k=>k.still && k.box?.[3]>.35) || c.cards?.find(k=>k.still))?.still})),
    percent:frames>0&&done>=0?Math.min(100,Math.round(100*done/frames)):null,
  }
}

export function playDraft(player,url) {
  player.onloadedmetadata=()=>player.scrollIntoView({block:"nearest"})
  player.src=url
  player.play().catch(()=>{player.controls=true})
}

export function production(s) {
  const root=s.host.querySelector(".pd-production")
  if(!root)return
  const {esc,icon}=s
  root.innerHTML=`<div class="pd-now"><span role="status"></span>${s.btn("direct",icon("chat",15)+"Give direction","pd-link")}</div>
    <div class="pd-questions"></div><div class="pd-live-plan"></div><div class="pd-drafts"></div><small class="pd-refresh" role="status"></small>`
  const plan=root.querySelector(".pd-live-plan"), drafts=root.querySelector(".pd-drafts")
  drafts.innerHTML='<div class="pd-preview-list"></div><video controls playsinline hidden></video>'
  const player=drafts.querySelector("video"),gallery=drafts.querySelector(".pd-preview-list")
  const directButton=root.querySelector("[data-pd=direct]")
  let prior="", selection="", alive=true
  const urls=new Map()
  async function media(name,node,play=false){
    if(!name)return
    node.dataset.picture=name
    try{
      if(!urls.has(name))urls.set(name,s.picture(name).then(blob=>alive?URL.createObjectURL(blob):""))
      const url=await urls.get(name)
      if(!alive||!node.isConnected||!url||node.dataset.picture!==name)return
      if(play)playDraft(node,url)
      else node.src=url
    }catch{
      urls.delete(name)
      if(alive && node.isConnected){node.hidden=true;root.querySelector(".pd-refresh").textContent="This preview is unavailable. Try again shortly."}
    }
  }
  const paint=({project,card,report,state,ended,offline})=>{
    if(!alive)return
    const line=root.querySelector(".pd-now span")
    const heading=ended ? esc(state.title) : s.signal(state.animate)+esc(state.title)
    if(line.dataset.label!==heading){line.dataset.label=heading;line.innerHTML=heading}
    directButton.hidden=project.status!=="working"
    if(s.follow)s.chat.canDirect(project.status==="working")
    root.querySelector(".pd-refresh").textContent=offline?"Updates interrupted. Reconnecting…":""
    const asking=s.showQuestions?.(root.querySelector(".pd-questions"),project)
    line.parentElement.hidden=!!asking
    if(ended&&!asking&&!s.reviewLabel){
      if(!root.querySelector(".pd-now a")){
        const action=document.createElement("a")
        action.className="pd-link"
        action.href=s.review
        action.textContent=project.status==="needs_you"?"View details":"View project status"
        root.querySelector(".pd-now").append(action)
      }
    }
    const {aim,format,note,hooks,avoid,count,direction}=creative(s.requestContext,card)
    const tags=[format,count&&"Requested · "+count].filter(Boolean)
    const building=!ended && s.videoBrief && !card
    const lines=building?`<div class="pd-await"><b>Creative brief</b>
      <small>${offline?"Waiting for updates":state.queued?"Waiting to start":"The brief will appear here as it takes shape."}</small>
      <div aria-hidden="true"><i></i><i></i><i></i></div></div>`:""
    const blocks=[
      ["facts",tags.map(v=>`<span>${esc(v)}</span>`).join("")],
      ["forming",lines],
      ["aim",aim?`<h2>Creative direction</h2><p>${esc(aim)}</p>`:""],
      ["note",note?`<blockquote><b>Project note</b>${esc(note)}</blockquote>`:""],
      ["direction",direction.map(([k,v])=>`<p><b>${esc(k)}</b> ${esc(v)}</p>`).join("")],
      ["hooks",hooks.length?`<h3>Opening ideas</h3><ol>${hooks.slice(0,5).map(h=>`<li>${esc(h)}</li>`).join("")}</ol>`:""],
      ["avoid",avoid.length?`<h3>What to avoid</h3><ul>${avoid.map(v=>`<li>${esc(v)}</li>`).join("")}</ul>`:""],
    ]
    for(const [key,html] of blocks){
      let block=plan.querySelector(".pd-part-"+key)
      if(!block){block=document.createElement("div");block.className="pd-part-"+key;plan.append(block)}
      if(block._content===html)continue
      block._content=html
      block.hidden=!html
      block.innerHTML=html
      if(html&&!matchMedia("(prefers-reduced-motion: reduce)").matches)
        block.animate([{opacity:0,transform:"translateY(7px)",filter:"blur(3px)"},{opacity:1,transform:"none",filter:"none"}],{duration:420,delay:blocks.findIndex(b=>b[0]===key)*65,fill:"backwards"})
    }
    const {cuts,percent}=draftCuts(report)
    const playable=cuts.filter(c=>c.proxy||c.poster).slice(0,6)
    const signature=JSON.stringify([cuts.length,...playable.map(c=>[c.id,c.proxy,c.poster])])
    if(signature!==prior){
      prior=signature
      const title=cuts.length?`<h3>Draft cuts <small>${playable.length<cuts.length?playable.length+" of ":""}${cuts.length}</small></h3>`:""
      const rail=root.ownerDocument.createElement("div")
      rail.className="pd-film"
      for(const [i,cut] of playable.entries()){
        const tile=document.createElement(cut.proxy?"button":"div")
        const name="Cut "+(i+1)
        const duration=cut.dur>0?" · "+Math.round(cut.dur)+"s":""
        tile.innerHTML=`<img alt=""><span>${cut.proxy?icon("play",13):""}${name}${duration}</span>`
        if(cut.proxy){
          tile.type="button"
          tile.setAttribute("aria-label","Play "+name+duration)
          tile.onclick=()=>{
            player.hidden=false
            player.pause()
            selection=cut.proxy
            media(cut.proxy,player,true)
          }
        }
        rail.append(tile)
      }
      gallery.innerHTML=title+'<div class="pd-render"></div>'
      gallery.append(rail)
      if(selection&&!cuts.some(c=>c.proxy===selection)){
        selection=""
        delete player.dataset.picture
        player.pause()
        player.hidden=true
        player.removeAttribute("src")
      }
      for(const [i,cut] of playable.entries()){
        const img=rail.children[i].querySelector("img")
        if(cut.poster)media(cut.poster,img)
        else img.hidden=true
      }
    }
    drafts.querySelector(".pd-render").textContent=!ended&&percent!=null?"Rendering · "+percent+"%":""
  }
  if(!s.follow){
    paint({project:s.project,card:s.report?.brief,ended:true,state:{title:s.completedTitle}})
    return
  }
  const stop=s.follow(paint)
  return ()=>{
    alive=false
    stop()
    for(const p of urls.values())p.then(url=>URL.revokeObjectURL(url),()=>{})
  }
}
