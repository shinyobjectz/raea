import { matcher } from "./project-tags.js"

// A project's worker routes requests. Its public credit belongs to the poster or the Space.
export const projectCredit = (project, space) => project?.poster || space?.name || "RAEA"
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

export const isBriefWorkflow = w => /^(?:brief|.*brief[ -]+to[ -]+video.*)$/i.test(w.name?.trim())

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
  const briefs = forms.filter(isBriefWorkflow)
  return briefs.length === 1 ? briefs[0] : null
}

export const threadURL = (space, project) => "#/spaces/" + space.id + (project ? "~" + project.id : "")
export const chatURL = space => threadURL(space) + "?chat"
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
    if(ctx.profiles?.some(p=>p.library===id)) return "Used by a campaign"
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

// Never use a platform's own site as the brand of an app or creator.
export function identityKit(source) {
  const text = source.trim()
  const bad = () => { throw Error("Use a brand website, app store listing or public profile URL.") }
  let u
  try { u = new URL(/^https?:\/\//i.test(text) ? text : "https://" + text) } catch { return bad() }
  const host = u.hostname.replace(/^www\./,"")
  if (!/^[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}$/i.test(host) || u.username || u.password || u.port || /\s|\\/.test(text)) return bad()
  const path = u.pathname.replace(/\/$/,"")
  if (host === "apps.apple.com" && /^\/(?:[a-z]{2}\/)?app\/(?:[^/]+\/)?id[1-9]\d*$/i.test(path)) return { listing:"https://"+host+path }
  if (host === "play.google.com" && path === "/store/apps/details") {
    const id = u.searchParams.get("id")
    if (id && /^[\w.]+$/.test(id)) return { listing:"https://play.google.com/store/apps/details?id="+id }
  }
  const social = host.replace(/^(m|mobile)\./, "")
  if (social === "instagram.com" && /^\/[\w.]{1,30}$/.test(path) && !/^\/(p|reels?|stories|explore|accounts|tv|share|direct|about|developer|legal)$/i.test(path))
    return { accounts:{ instagram:path.slice(1) } }
  if (social === "tiktok.com" && /^\/@[\w.]{2,24}$/.test(path)) return { accounts:{ tiktok:path.slice(2) } }
  if (social === "youtube.com" && /^\/(@[\w.-]{2,60}|channel\/UC[\w-]{10,40}|(?:user|c)\/[\w.-]{2,60})$/.test(path))
    return { accounts:{ youtube:path.slice(1) } }
  if (social === "facebook.com" && /^\/[\w.-]{2,80}$/.test(path) && !/^\/(groups|events|watch|login|share|sharer|reels?|story|people|pages|profile\.php)$/i.test(path))
    return { accounts:{ facebook:path.slice(1) } }
  if (/(^|\.)(apps\.apple\.com|play\.google\.com|youtube\.com|youtu\.be|instagram\.com|tiktok\.com|facebook\.com|fb\.com|x\.com|twitter\.com|linkedin\.com|threads\.net|pinterest\.com|localhost|local|internal)$/.test(host)) return bad()
  return { site:host }
}
export const libraryURL=id=>"#/library/assets/"+encodeURIComponent(id)

/** Drop only this viewer's Space binding. The conversation remains available in Chat history. */
export async function clearSpaceChat(ctx,room,confirm) {
  const {bot,session}=room.mine
  const available=()=>ctx.alive() && room.mine.bot===bot && room.mine.session===session &&
    !(ctx.space===room && ctx.chat?.busy())
  if(!session || !available() || !await confirm()) return
  await room.pending
  if(!available()) return
  await ctx.preference(room,{bot:null,session:null})
  delete room.turn
  if(ctx.alive()) await ctx.redraw()
}

// The stored identity can include fields a parallel lookup supplied. Describe what is still missing.
export function identityFeedback({client}) {
  const kit=client.kit
  if(kit?.about?.trim())return `${client.name} saved with a description.`
  return `${client.name} saved. “What it does” is blank. You can add a description in Identities.`
}

export function sourceURL(library,folder,client) {
  const params = new URLSearchParams()
  if (folder) params.set("folder",folder)
  if (client) params.set("client",client)
  return libraryURL(library) + (params.size ? "?" + params : "")
}
