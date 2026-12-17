import { backLink } from "/space-navigation.js"
import { api, esc, state } from "/base.js"
import { icon, toast } from "/ui.js"
import { thumbImg } from "/thumbs.js"
import { eventMedia } from "./inbox-event.js"
import { previewable } from "./project-groups.js"
import { currentVersions, versionKey } from "/deliver.js"
import { fileKey } from "/notes.js"
import { thread } from "/chats.js"
import { stageRevision } from "/review.js"
import { projectPath, sections, contextFor } from "./space-model.js"

import { threadURL } from "./space-model.js"
import { more, bindMenu, projectActions } from "/space-actions.js"
export { threadURL }
export const reviewURL = p => "#/review/" + p.id
const label = (file, i) => (file.name || "Result " + (i+1)).replace(/\.[a-z0-9]{2,5}$/i, "").replace(/_/g," ")
export function preview(file) {
  if (!file) return icon("folder", 22)
  const video = file.type === "video" || /\.(mov|mp4|m4v|webm)(\?|$)/i.test(file.url)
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
export function gallery(files, indices) {
  return indices.map(i => `<button type="button" data-cut="${i}" title="${esc(label(files[i],i))}">
    <span>${preview(files[i])}${icon("play",17)}</span><b>${esc(label(files[i],i))}</b></button>`).join("")
}

// Dashboard base. The document brick receives capabilities, never credentials or transport internals.
export async function documentPage(host,ctx,project) {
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
  const dictate=async receive=>{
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
      voice=connect({config,refresh:token,onTurn:words=>{if(current()&&session===opened)receive(words)}})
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
  const cleanup=mountDocument(host,{
    enabled:space?.components,project,report,refs,tt,load,put,icon,esc,toast,sections,preview,stage,
    back:backLink(space?threadURL(space):"#/activity/projects",space?.name||"Projects"),
    review:reviewURL(project),more:more(project.title),
    files:files.map((f,i)=>{
      const source=fileKey(f.url||f.src),position=positions.get(source)??(positions.size?-1:i)
      return {...f,position,aliases:aliases.get(versionKey(f)),id:source.match(/file-[a-z0-9]+/i)?.[0]||"r"+(report?.at??0)+"-"+i}
    }),
    storageKey:"overview:"+JSON.stringify([ws,viewer,project.id]),
    openFile:f=>ctx.review(project,f.url||f.src),
    resources:async()=>{
      const list=(await api(`/v1/library?project=${project.id}`,{ws})).data
      const used=new Set(files.map(f=>fileKey(f.url||f.src)))
      const resources=[]
      for(const item of [...list,...(project.attachments||[])]){
        const url=item.src||item.url
        if(!previewable(url)||used.has(fileKey(url)))continue
        used.add(fileKey(url))
        resources.push({name:item.name||"Source file",type:item.type,url,src:item.proxy_src||url,tag:item.kind||"Attachment"})
      }
      return resources
    },
    graphs:async()=>{
      refs.swipe??=(await api("/v1/swipe",{ws})).data.map(x=>({id:x.id,title:x.title||x.name||x.id,url:"#/library/research/"+encodeURIComponent(x.id)}))
    },
    dictate,stopVoice,listening:()=>!!session,
    ask:async text=>{
      if(!current())return
      chat??=thread(null,{agent:space?.agent||project.agent,render:()=>{}})
      return chat.ask([text,contextFor(space,ctx.clients)].filter(Boolean).join("\n\n"))
    },
    stop:()=>chat?.stop(),
    resetAgent:()=>{chat?.close();chat=null},
  },saved)
  bindMenu(host.querySelector(".sp-bar"),()=>projectActions(ctx,project,"document"))
  return ()=>{disposed=true;cleanup()}
}
