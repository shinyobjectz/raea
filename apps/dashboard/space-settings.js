import { api, state } from "/base.js"
import { form, icon, choose, toast } from "/ui.js"
import { tagField } from "/project-tags.js"
import * as B from "/boards.js"
import * as V from "/views.js"
import { defaultWorker,identityKit,inSpace,projectPath,threadURL } from "./space-model.js"
import { field } from "/sheet.js"
import { projectOn } from "/newproject.js"

const option = item => ({value:item.id,label:item.name})
const save = (ws,path,method,body) => api(path,{ws,method,body:JSON.stringify(body)})
export const updateSpace = (ws,body) => save(ws,"/v1/boards/spaces","PUT",body)
export const spaceClient = s => s.tags.clients.length === 1 ? s.tags.clients[0] : null
export function usedSkills(ctx,s) {
  const ids = new Set(s.primary.skills)
  for (const w of s.flows) {
    const trigger = ctx.triggers.find(t => t.id === w.id)
    if (trigger?.skill) ids.add(trigger.skill)
    for (const id of ctx.agents.find(a => a.id === w.agent)?.skills ?? []) ids.add(id)
  }
  return ctx.skills.filter(k => ids.has(k.id))
}

export async function skill(ctx, item) {
  const {ws,triggers} = ctx
  const users = item ? ctx.rooms.filter(s=>s.primary.skills.includes(item.id)).map(s=>s.name) : []
  const flows = item ? triggers.filter(t => t.skill===item.id).map(t => t.name) : []
  const changed = await form({
    title:item ? "Edit skill" : "New skill", size:"wide",
    body: users.length || flows.length ? "Used by " + [...users,...flows].join(", ") + ". Changes apply to future work." :
      "Write reusable instructions for your spaces and workflows.",
    fields:[
      {key:"name",type:"line",label:"Name",required:true,value:item?.name},
      {key:"description",type:"text",required:false,label:"When to use it",value:item?.description},
      {key:"instructions",type:"text",tall:true,label:"Instructions",required:true,value:item?.instructions},
      {key:"output",type:"text",required:false,label:"Expected result",value:item?.output},
      !item && {key:"client",type:"select",label:"Available to",options:[{value:"",label:"Whole workspace"},...ctx.clients.map(option)],value:""},
    ],
    submit:async v=>{
      if (!item) return save(ws,"/v1/skills","POST",{...v,client:v.client || null})
      const latest = (await api("/v1/skills",{ws})).data.find(k => k.id === item.id)
      if (!latest || Object.keys(v).some(key=>latest[key]!==item[key])) throw Error("The skill changed. Copy your edits and reopen it.")
      return save(ws,`/v1/skills/${item.id}`,"PATCH",v)
    },
  })
  if (changed) { toast("Skill saved"); await ctx.reload() }
}

export async function configure(ctx, room = null) {
  const {ws,agents,boards,clients} = ctx
  const {componentChoices}=await import("/document.js")
  const known = ctx.all.flatMap(p => p.tags || [])
  let id = room?.id
  const result = await form({
    title:room ? "Edit space" : "New space", size:"wide",
    body:room?"Changes apply to future messages.":"Start with a name. You can add the rest as you go.",
    fields:[
      {key:"name",type:"line",label:"Name",required:true,value:room?.name},
      {key:"purpose",type:"text",required:false,label:"What is this space for?",placeholder:"An idea, a goal or a way of working",value:room?.purpose||""},
      {key:"clients",type:"multi",label:"Identities",value:room?.tags.clients ?? [],options:clients.map(option),placeholder:"Optional"},
      {key:"workflows",type:"multi",label:"Workflows",value:room?.workflows || [],options:boards.map(w=>({...option(w),icon:icon("workflow")})),placeholder:"Optional"},
      room && {key:"include",type:"multi",label:"Include projects",value:room.include,
        options:[...new Set([...room.include,...ctx.all.filter(p=>!p.mode).map(p=>p.id)])].map(id=>({value:id,label:ctx.all.find(p=>p.id===id)?.title||id}))},
      room && tagField(room.tags.project_tags ?? [],known,true),
      room && {key:"components",type:"multi",label:"Document inserts",placeholder:"All components",value:room.components||[],options:componentChoices()},
    ],
    submit:async v=>{
      const allowed = a => a && (!a.client || (v.clients.length===1 && a.client===v.clients[0]))
      const worker=defaultWorker(agents,v.clients,room?.agent)
      if(!worker)throw Error("This workspace needs a default connection in Settings.")
      if (v.workflows.some(k=>!allowed(boards.find(w=>w.id===k)))) throw Error("Choose a workflow available to these identities.")
      if((v.purpose||"").length>2000)throw Error("Keep the purpose under 2,000 characters.")
      const tags = {...(room?.tags || {}),clients:v.clients,project_tags:v.project_tags}
      if ((v.include||[]).some(id=>!allowed(ctx.all.find(p=>p.id===id) || {client:room.tags.clients[0]})))
        throw Error("Remove projects from the previous identity before changing identities.")
      const filtered=Object.values(tags).some(xs=>xs?.length)
      const isolated=!filtered&&(!room||room.isolated||Object.values(room.tags).some(xs=>xs?.length))
      const body = {name:v.name,tags}
      const b = await save(ws,id ? `/v1/boards/${id}` : "/v1/boards",id?"PATCH":"POST",body)
      id = b.id
      V.forget()
      return updateSpace(ws,{id,purpose:(v.purpose||"").trim(),isolated,components:v.components||[],agent:worker.id,workflows:v.workflows,include:v.include || room?.include || [],version:room?.version || 0})
    },
  })
  if (result && state.ws===ws) await ctx.reload(id)
}

export async function createTool(ctx,key) {
  if (key==="skills") return skill(ctx)
  const made=await B.newBoard()
  if (!made || !ctx.alive()) return
  const data=await B.load()
  if (ctx.alive()) Object.assign(ctx,data)
}

export async function create(ctx,kind) {
  kind ??= await choose({title:"New",options:[
    ["space","Space","chat","Start with an idea"],
    ["project","Project","folder","Start with a workflow or an idea"],
    ["workflow","Workflow","workflow","Define a form and the steps that follow"],
    ["skill","Skill","layers","Write reusable instructions"],
    ["identity","Identity","user","A brand, person, app, product or channel"],
  ].filter(([value])=>ctx.admin||value==="project").map(([value,label,i,hint])=>({value,label,icon:icon(i,19),hint}))})
  if (!kind || state.ws!==ctx.ws) return
  if (kind==="space") return configure(ctx)
  if (kind==="identity") {
    const client=await createIdentity(ctx)
    if(client&&ctx.alive()){await ctx.reload();location.hash="#/library/clients/"+encodeURIComponent(client.id)}
    return
  }
  if (kind!=="project") return createTool(ctx,kind+"s")
  return startProject(ctx)
}

function identityURL() {
  const input = field({type:"line", label:"URL", placeholder:"Website, app listing or social profile", required:true})
  const hint = input.el.querySelector(".sh-h")
  hint.setAttribute("aria-live","polite")
  const describe = () => {
    let text = "Use a brand website, App Store, Google Play, Instagram, TikTok, YouTube or Facebook link."
    try {
      const kit = identityKit(input.get())
      if (kit.site) text = `We’ll look up the brand kit for ${kit.site}.`
      if (kit.listing) text = "We’ll use the description and icon from this app listing."
      if (kit.accounts) text = `We’ll use the public profile for ${Object.values(kit.accounts)[0]}.`
    } catch { /* The URL may still be incomplete. Submit validates it. */ }
    hint.textContent = text
    hint.hidden = false
  }
  input.target().addEventListener("input", describe)
  describe()
  return input
}

export function createIdentity(ctx){
  return form({
    title:"New identity",ok:"Create",
    fields:[
      {key:"name",type:"line",label:"Name",required:true,placeholder:"A person, product, brand or place"},
      {key:"source",type:"custom",make:identityURL},
    ],
    submit:async v=>{
      const kit = identityKit(v.source)
      const client = await save(ctx.ws,"/v1/clients","POST",{name:v.name,kit})
      try {
        const r = await save(ctx.ws,`/v1/clients/${client.id}/fill`,"POST",{})
        toast(r.filled.length ? `${client.name} created from its source` : "Identity saved. No additional details were found.")
        return r.client
      } catch (e) {
        toast(`Identity saved. Couldn’t load details from the URL. ${e.message}`)
        return client
      }
    },
  })
}

export async function startProject(ctx,room=null) {
  const forms=room?room.forms:ctx.boards.filter(b=>b.kind==="form"&&!b.paused)
  const id=await choose({title:room?"Start in "+room.name:"New project",options:[
    {value:"blank",label:"Blank document",icon:icon("file"),hint:"Write or talk through an idea"},
    ...forms.map(w=>({value:w.id,icon:icon("workflow"),label:w.name})),
  ]})
  if(!id||!ctx.alive())return
  const client=room?spaceClient(room):null,tags=room?.tags.project_tags
  if(id!=="blank"){
    const p=await projectOn(forms.find(w=>w.id===id),"",{form:true,client,tags})
    if(p&&!p.mode&&ctx.alive())await ctx.created(p)
    return
  }
  return blankDocument(ctx,room)
}

export async function blankDocument(ctx,room){
  const client=room?spaceClient(room):null,tags=room?.tags.project_tags
  const p=await form({title:"Blank document",ok:"Create",fields:[
    {key:"title",label:"Project title",type:"line",required:true},
  ],submit:({title})=>{
    const worker=defaultWorker(ctx.agents,room?.tags.clients,room?.agent)
    if(!worker)throw Error("Choose a default connection in Settings.")
    return save(ctx.ws,"/v1/projects","POST",{document:true,title,client,tags,agent:worker.id})
  }})
  if(!p||!ctx.alive())return
  if(room&&!inSpace(room,[p]).length&&ctx.admin){
    const {purpose,isolated,components,agent,workflows,include,version}=room
    try{
      const linked=await updateSpace(ctx.ws,{id:room.id,purpose,isolated,components,agent,workflows,include:[...include,p.id],version})
      Object.assign(room,linked)
    }catch{toast("Document created. It’s in Projects. Add it to this space from Edit space.")}
  }
  await ctx.refresh()
  if(ctx.alive())location.hash=room&&inSpace(room,[p]).length?threadURL(room,p):projectPath(ctx.rooms,p.id)
}
