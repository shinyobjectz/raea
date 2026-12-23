import { briefQuestion, showBriefQuestion, reviewAction } from "./brief-questions.js"
import { assistant, spaceColor, pending } from "/assistant/index.js"
import { backLink } from "/space-navigation.js"
import { activity, signal } from "/space-launch.js"
import { projectContext } from "/source-draft.js"
import { followProject } from "/project-live.js"
import { api, esc, state, request, statusWord } from "/base.js"
import { icon, toast } from "/ui.js"
import { thumbImg } from "/thumbs.js"
import { eventMedia, mediaKind } from "./inbox-event.js"
import { previewable } from "./project-groups.js"
import { currentVersions, referencedCuts, versionKey, aspect, cutMeta, groupMeta } from "/deliver.js"
import { fileKey } from "/notes.js"
import { thread, replyText } from "/chats.js"
import { mdx } from "/chat-markdown.js"
import { stageRevision } from "/review.js"
import { projectPath, sections, contextFor, isBriefWorkflow } from "./space-model.js"

import { threadURL, libraryURL } from "./space-model.js"
import { bindMenu, projectActions } from "/space-actions.js"
export { threadURL }
export const reviewURL = p => "#/review/" + p.id
// Use decoded dimensions when available. A thumbnail can differ by one pixel from the original ratio.
function dimensions({target}){
  const frame=target.closest?.(".sp-frame")
  if(!frame)return
  const ratio=aspect(target.videoWidth||target.naturalWidth,target.videoHeight||target.naturalHeight)
  if(ratio)frame.querySelector(".sp-ratio").textContent=ratio
}
document.addEventListener("load",dimensions,true)
document.addEventListener("loadedmetadata",dimensions,true)
const chips=tags=>tags.length?`<span class="sp-chips">${tags.map(t=>`<span>${esc(t)}</span>`).join("")}</span>`:""
function media(f,n,shared=[]){
  const {name,badge,ratio,tags}=cutMeta(f)
  const video=mediaKind(f)==="video"
  if(f.tag&&!video&&f.type!=="image")return `<span class="sp-attachment">${icon("file",22)}${esc(f.name)}</span>${chips(tags)}`
  return `<span class="sp-frame" title="${esc(f.name)}">
    ${preview(f)}<span class="sp-badge">${esc(badge)}</span><span class="sp-ratio">${esc(ratio)}</span>
    ${video?icon("play",17):""}<span class="sp-caption">${esc(name||"Result "+(n+1))}</span></span>${chips(tags.filter(t=>!shared.includes(t)))}`
}
export function preview(file) {
  if (!file) return icon("folder", 22)
  const video=mediaKind(file)==="video"
  return thumbImg(file.src || file.url, video ? "video" : "image")
}

export function output(p, events) {
  const report = p.reports?.at(-1) || p.waiting
  const event = events.find(e => e.project === p.id && e.kind === "check" && !e.hidden && (!report?.at || e.at === report.at))
  const files = event ? eventMedia(event) : []
  if (!files.length) for (const [n,link] of (report?.links ?? []).entries()) {
    if (typeof link === "string") files.push(...eventMedia({files:[{url:link,name:report.names?.[n]}]}))
  }
  return {report,files:currentVersions(files)}
}
export function cardIndices(files,event){
  return event && files.length ? referencedCuts(files,eventMedia(event),fileKey) : []
}
export function gallery(files, indices) {
  return indices.map(i=>`<button type="button" data-cut="${i}" title="${esc(files[i].name)}">${media(files[i],i)}</button>`).join("")
}

export function mountQuestion(host,project,ctx) {
  return showBriefQuestion(host,project,{esc,viewer:ctx.viewer,admin:ctx.admin,send:async(item,body)=>{
    if(!host.isConnected || !ctx.alive())throw Error("Reopen this Space to answer.")
    await api(`/v1/projects/${encodeURIComponent(item.id)}/decide`,{ws:ctx.ws,method:"POST",body:JSON.stringify(body)})
    await ctx.refresh()
  }})
}

// Dashboard base. The document brick receives capabilities, never credentials or transport internals.
export async function documentPage(host,ctx,project,resultId) {
  const {space,ws,viewer}=ctx
  const path=`/v1/boards/spaces/${project.id}`
  const load=query=>api(path+query,{ws})
  const put=(body,query="")=>api(path+query,{ws,method:"PUT",body:JSON.stringify(body)})
  const [{mountDocument},tt,saved]=await Promise.all([import("/document.js"),import("/vendor/tiptap.js"),load("?book")])
  if(!host.isConnected)return
  const {report,files}=output(project,ctx.events)
  const aliases=new Map()
  for(const round of project.reports||[])for(const [i,url] of (round.links||[]).entries()){
    const key=versionKey({name:round.names?.[i]})
    const id=fileKey(url).match(/file-[a-z0-9]+/i)?.[0]
    if(!key||!id)continue
    if(!aliases.has(key))aliases.set(key,new Set())
    aliases.get(key).add(id)
  }
  const positions=new Map((report?.links||[]).map((link,i)=>[fileKey(link),i]))
  const refs={project:ctx.all.filter(p=>p.id!==project.id&&!p.mode).map(p=>({id:p.id,title:p.title,url:projectPath(ctx.rooms,p.id)}))}
  let chat,voice,session,disposed=false,voiceTurn=0
  const current=()=>!disposed&&host.isConnected&&ws===state.ws
  const post=(url,body={})=>api(url,{ws,method:"POST",body:JSON.stringify(body)})
  const stopVoice=()=>{
    voiceTurn++
    const heard_seconds=(session?.heard_seconds||0)+(voice?.heard()||0)
    voice?.close();voice=null
    if(session)post(`/v1/voicebox/sessions/${session.id}/end`,{heard_seconds}).catch(e=>toast(e.message))
    session=null
  }
  const dictate=async (receive,onState)=>{
    const turn=++voiceTurn
    const {voice:connect}=await import("/voicelive.js")
    if(!current()||turn!==voiceTurn)return
    const opened=await api("/v1/voicebox/sessions",{ws,method:"POST",body:JSON.stringify({trigger:null})})
    if(!current()||turn!==voiceTurn)return post(`/v1/voicebox/sessions/${opened.id}/end`,{heard_seconds:0})
    session=opened
    try{
      const token=()=>post(`/v1/voicebox/sessions/${opened.id}/token`)
      const config=await token()
      if(!current()||session!==opened)return
      voice=connect({config,refresh:token,onState,onTurn:words=>{if(current()&&session===opened)receive(words)}})
      await voice.start()
    }catch(e){if(turn===voiceTurn)stopVoice();throw e}
  }
  const stage=project.status==="needs_you"&&report?.intent!=="fyi"?async(original,proposal)=>{
    const latest=await api(`/v1/projects/${project.id}`,{ws})
    if(!current())return
    if(latest.status!==project.status||latest.reports?.at(-1)?.at!==report?.at)throw Error("The brief has changed. Reopen the project before suggesting edits.")
    stageRevision(project,[original,proposal].filter(Boolean).join("\n\n"))
    toast("Added to the review draft. Review before sending.")
  }:null
  const storageKey="overview:"+JSON.stringify([ws,viewer,project.id])
  const key=storageKey+":chat"
  const failure=t=>({failed:"Message failed.",cancelled:"Stopped.",incomplete:"Reply interrupted."})[t?.status]
  let loading,progress,fault
  const restore=async notify=>{
    if(chat)return loading
    let saved
    try{saved=JSON.parse(localStorage.getItem(key))}catch{toast("Could not recover the previous conversation.")}
    const resume=saved?.bot&&saved?.id
    let replay=!!resume
    chat=thread(null,{surface:"project",answer:()=>host.querySelector(".pd-turns > .pd-answer:last-child .md"),
      bot:resume?saved.bot:null,id:resume?saved.id:null,agent:space?.agent||project.agent,render:turns=>{
      if(!current())return
      const ref=chat?.ref()
      if(ref?.bot&&!saved?.bot)try{
        localStorage.setItem(key,JSON.stringify(ref));saved=ref
      }catch{saved=ref;toast("Chat history is unavailable after refresh.")}
      if(!replay){
        const last=turns.at(-1)
        fault=failure(last)
        if(progress&&pending(last))progress(replyText(last))
        return
      }
      notify(turns.map(t=>({asked:t.asked,answer:replyText(t),running:pending(t),
        error:failure(t)})))
      replay=chat.running()
    }})
    if(resume)loading=chat.load().catch(e=>{
      chat.close();chat=null;loading=null
      if(e.status!==404)throw e
      localStorage.removeItem(key)
      return restore(notify)
    })
    return loading
  }
  const live=`/v1/projects/${encodeURIComponent(project.id)}/live`
  const cleanup=mountDocument(host,{
    signal,
    requestContext:projectContext(project.input||""),
    videoBrief:isBriefWorkflow(ctx.boards.find(b=>b.id===project.from)||{}),
    completedTitle:briefQuestion(project)?"Brief questions":report?.brief && project.status==="needs_you" ? project.waiting?.step || "Ready for review" : null,
    reviewLabel:reviewAction(files),
    showQuestions:(host,p)=>mountQuestion(host,p,ctx),
    follow:(activity(project) || briefQuestion(project)) && !project.mode ? paint=>followProject(ctx,project,paint,{
      current,activity,statusWord,read:(suffix,signal)=>api(live+suffix,{ws,signal}),
    }):null,
    picture:async name=>{
      const r=await request(live+"?pic="+encodeURIComponent(name),{ws})
      if(!r.ok || !current())throw Error("Preview unavailable")
      return r.blob()
    },
    direct:async text=>{
      if(!current())throw Error("Reopen this project to send a direction.")
      const result=await post(`/v1/projects/${encodeURIComponent(project.id)}/note`,{text})
      if(current())ctx.refresh()
      return result
    },
    reveal:resultId==null?null:cardIndices(files,ctx.events.find(e=>e.id===resultId&&e.project===project.id&&!e.hidden)),
    enabled:space?.components,project,report,refs,tt,load,put,icon,esc,toast,sections,preview,stage,
    back:backLink(space?threadURL(space):"#/activity/projects",space?.name||"Projects"),
    review:reviewURL(project),projectMenu:projectActions(ctx,project,"document"),
    rooms:ctx.rooms.filter(r=>!r.mine.hidden&&r.items.some(p=>p.id===project.id)).map(r=>({name:r.name,url:threadURL(r)})),
    directory:{
      identities:ctx.clients.map(c=>({id:c.id,name:c.name,url:"#/library/clients/"+encodeURIComponent(c.id)})),
      workflows:ctx.boards.map(w=>({id:w.id,name:w.name,url:"#/workflows/"+encodeURIComponent(w.id)})),
    },
    files:files.map((f,i)=>{
      const source=fileKey(f.url||f.src),position=positions.get(source)??(positions.size?-1:i)
      return {...f,position,aliases:aliases.get(versionKey(f)),id:source.match(/file-[a-z0-9]+/i)?.[0]||"r"+(report?.at??0)+"-"+i}
    }),
    storageKey,media,chips,groupMeta,meta:cutMeta,restore,
    markdown:mdx,assistant:activity=>assistant(spaceColor(space),32,activity),
    openFile:f=>ctx.review(project,f.url||f.src),
    resources:async()=>{
      const [sources,all]=await Promise.all([api(`/v1/library?project=${project.id}`,{ws}),api("/v1/libraries",{ws}).catch(()=>null)])
      const list=sources.data
      const workflow=ctx.triggers.find(t=>t.id===project.from)
      const linked=new Set([...list.map(i=>i.library),...workflow?.libraries||[],...project.libraries||[]])
      const libraries=(all?.data||[]).filter(l=>linked.has(l.id)).map(l=>({...l,url:libraryURL(l.id)}))
      const used=new Set(files.map(f=>fileKey(f.url||f.src)))
      for(const ids of aliases.values())for(const key of ids)used.add(key)
      const resources=[]
      for(const item of [...list,...(project.attachments||[])]){
        const url=item.src||item.url
        if(!previewable(url)||used.has(item.file)||used.has(fileKey(url)))continue
        used.add(fileKey(url))
        resources.push({name:item.name||"Source file",type:item.type,url,src:item.proxy_src||url,tag:item.kind||"Attachment",tags:item.tags,role:item.role})
      }
      return {items:resources,libraries}
    },
    upload:async file=>{
      const body=new FormData()
      body.append("project",project.id);body.append("file",file)
      const item=await api("/v1/library/upload",{ws,method:"POST",body})
      if(item.project!==project.id)throw Error("File saved to Library. Project attachment unavailable.")
    },
    graphs:async()=>{
      refs.swipe??=(await api("/v1/swipe",{ws})).data.map(x=>({id:x.id,title:x.title||x.name||x.id,url:"#/library/research/"+encodeURIComponent(x.id)}))
    },
    dictate,stopVoice,speak:text=>{
      const words=text.replace(/```[\s\S]*?```/g,"").trim()
      if(words&&!/^\s*</.test(words)){voice?.say(words);voice?.end()}
    },
    ask:async (text,update,mode)=>{
      if(!current())return
      await loading
      if(!current()||!chat)return
      progress=update
      try{
        const answer=await chat.ask([text,contextFor(space,ctx.clients)].filter(Boolean).join("\n\n"),[],mode)
        if(fault)throw Error(fault)
        return answer
      }finally{progress=null}
    },
    stop:()=>{voice?.stop();return chat?.stop()},
    resetAgent:()=>{chat?.close();chat=null},
  },saved)
  bindMenu(host.querySelector(".sp-bar"),()=>projectActions(ctx,project,"document"))
  return ()=>{disposed=true;cleanup()}
}
