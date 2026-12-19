import { matcher } from "./project-tags.js"

export function inSpace(space, list) {
  const matches = space.isolated ? p=>!!p.from && space.workflows?.includes(p.from) : matcher(space.tags)
  return list.filter(p => !p.mode && !cleared(p) &&
    (matches(p) || space.include.includes(p.id) && (!p.client || space.tags.clients.includes(p.client))))
}
export const cleared = p => !!p.cleared && p.cleared.status === p.status
export const projectRef = (id, list) => list.find(p => p.id === id)
export function formRoute(b, client) {
  if (client && b.client && b.client !== client) throw Error("The workflow belongs to a different client.")
  return client && !b.client
    ? {path:"/v1/projects", fields:{client, workflow:b.id, from:"dashboard"}}
    : {path:`/v1/triggers/${b.id}/fire`,fields:{}}
}

export function timeline(projects, events, turns) {
  const linked = new Map(projects.map(p => [p.id,p]))
  const seen = new Set(), shown = new Set(), rows = []
  for (const event of events) {
    const project = linked.get(event.project)
    if (!project || event.hidden || seen.has(event.id)) continue
    seen.add(event.id)
    shown.add(project.id)
    rows.push({at:event.at, project, event})
  }
  for (const project of projects) if (!shown.has(project.id)) rows.push({at:project.updated_at, project})
  for (const turn of turns) rows.push({at:turn.at || turn.created_at || Date.now(), turn})
  return rows.sort((a,b) => a.at - b.at)
}

export { sections } from "./review-entry.js"

export const unreadHere = (projects, waiting) => waiting.some(e =>
  !e.hidden && !e.seen && projects.some(p => p.id === e.project))

// Suggest a specific form only when the person names it. The message is still theirs to send.
export function suggestedForm(forms, draft, hasFootage = false) {
  const text = draft.trim().toLowerCase()
  const named = forms.filter(w => w.name && text.includes(w.name.toLowerCase()))
  if (named.length === 1) return named[0]
  if (named.length) {
    const exact = named.filter(w => text === w.name.trim().toLowerCase())
    return exact.length === 1 ? exact[0] : null
  }
  if (!hasFootage) return null
  const briefs = forms.filter(w => /^(?:brief|.*brief[ -]+to[ -]+video.*)$/i.test(w.name?.trim()))
  return briefs.length === 1 ? briefs[0] : null
}

export const threadURL = (space, project) => "#/spaces/" + space.id + (project ? "~" + project.id : "")
export function projectPath(rooms,id) {
  const room = rooms.find(s => !s.mine.hidden && projectRef(id,s.items))
  return room ? threadURL(room,{id}) : "#/activity/projects/"+encodeURIComponent(id)
}

// A space can overlap other spaces. Removing a required binding would invalidate the entire view.
export function deletionReason(ctx,kind,item) {
  if (!ctx.admin) return "Admins only"
  const {id}=item
  const room=ctx.rooms.find(s=>({
    agents:s.agent===id, workflows:s.workflows.includes(id), projects:s.include.includes(id),
    clients:s.tags?.clients.includes(id),
  })[kind])
  if(room) return "Used by "+room.name
  if(kind==="projects" && ["working","queued"].includes(item.status)) return "Stop the run first"
  if(kind==="agents") {
    if(item.primary) return "Default agent"
    if(ctx.triggers.some(w=>w.agent===id)) return "Used by a workflow"
  }
  if(kind==="libraries") {
    if(id==="lb-main") return "Default library"
    if(item.sources?.length) return "Disconnect sources first"
    if(Object.values(item.related||{}).some(ids=>ids?.length)) return "Linked library"
    if(ctx.profiles?.some(p=>p.library===id)) return "Used by an app kit"
    if(item.agents?.length || ctx.triggers.some(w=>w.libraries?.includes(id))) return "In use"
  }
  if(kind==="folders" && item.source) return "Synced folder"
  if(kind==="skills" && (ctx.agents.some(a=>a.skills.includes(id)) || ctx.triggers.some(w=>w.skill===id))) return "In use"
  return ""
}

export function recentWork(ctx,graphs) {
  return [
    ...ctx.all.map(item=>({kind:"projects",item,at:item.updated_at})),
    ...ctx.triggers.map(item=>({kind:"workflows",item,at:item.last_fired_at})),
    ...graphs.map(item=>({kind:"research",item,at:item.updated})),
  ].filter(x=>x.at && (x.kind!=="research" || x.item.posts || x.item.added?.ours || x.item.added?.found)).sort((a,b)=>b.at-a.at).slice(0,4)
}

// Existing coworkers keep their runtime. New spaces inherit the workspace default within the selected identities.
export function defaultWorker(list,clients=[],keep) {
  const allowed=a=>!a.client||clients.length===1&&clients[0]===a.client
  const choices=list.filter(allowed)
  return choices.find(a=>a.id===keep)||choices.find(a=>a.primary&&!a.client)||choices.find(a=>!a.client)||choices[0]
}

export function contextFor(s,clients) {
  if(!s)return ""
  const identities=clients.filter(c=>s.tags.clients.includes(c.id)).map(c=>({id:c.id,name:c.name,about:c.kit?.about}))
  return JSON.stringify({space:s.name,purpose:s.purpose||undefined,identities,
    workflows:s.flows?.map(w=>({id:w.id,name:w.name})),projects:s.items?.slice(0,30).map(p=>({id:p.id,title:p.title}))})
}

// The kit already stores website, app and creator evidence separately. A listing is never a logo or a domain.
export function identityKit(source,about="") {
  const result={about:about.trim()}
  const text=source.trim()
  if(!text)return result
  const bad=()=>{throw Error("Use a website, app listing or YouTube channel link.")}
  let u
  try{u=new URL(/^https?:\/\//i.test(text)?text:"https://"+text)}catch{return bad()}
  const host=u.hostname.toLowerCase().replace(/^www\./,"")
  if(!host.includes(".")||u.username||u.password||u.port||u.protocol!=="https:"&&u.protocol!=="http:")return bad()
  if(["play.google.com","apps.apple.com"].includes(host)){
    if(host==="play.google.com"?u.pathname!=="/store/apps/details"||!u.searchParams.get("id"):!u.pathname.match(/\/id\d+/))return bad()
    u.protocol="https:"
    return {...result,listing:u.href}
  }
  if(/(^|\.)youtube\.com$/.test(host)||host==="youtu.be"){
    const name=u.pathname.match(/^\/(@[^/]+|channel\/[\w-]+|c\/[^/]+|user\/[^/]+)\/?$/)?.[1]
    if(!name||host==="youtu.be"||name.length>80)return bad()
    return {...result,accounts:{youtube:name}}
  }
  return {...result,site:host}
}
export const libraryURL=id=>"#/library/assets/"+encodeURIComponent(id)
