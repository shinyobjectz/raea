import { api, state } from "/base.js"
import { form, icon, choose, toast } from "/ui.js"
import { tagField } from "/project-tags.js"
import * as B from "/boards.js"
import * as V from "/views.js"
import { newAgent } from "/agents.js"
import { newProject } from "/newproject.js"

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
  const {ws,agents,triggers} = ctx
  const users = item ? agents.filter(a => a.skills.includes(item.id)).map(a => a.name) : []
  const flows = item ? triggers.filter(t => t.skill===item.id).map(t => t.name) : []
  const changed = await form({
    title:item ? "Edit skill" : "New skill", size:"wide",
    body: users.length || flows.length ? "Used by " + [...users,...flows].join(", ") + ". Changes apply to future work." :
      "Write reusable instructions. Attach this skill to an agent for its work or select it in a workflow.",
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
    body:"Conversations use the primary agent. Forms run their own workflows. Project filters can overlap.",
    fields:[
      {key:"name",type:"line",label:"Name",required:true,value:room?.name},
      {key:"clients",type:"multi",label:"Clients",value:room?.tags.clients ?? [],options:clients.map(option),placeholder:"All clients"},
      tagField(room?.tags.project_tags ?? [],known,true),
      room?.include?.length && {key:"include",type:"multi",label:"Always include these projects",value:room.include,
        options:room.include.map(id=>({value:id,label:ctx.all.find(p=>p.id===id)?.title||id}))},
      {key:"agent",type:"select",label:"Primary agent",options:agents.map(option),required:true,value:room?.agent || agents.find(a=>a.primary)?.id},
      {key:"components",type:"multi",label:"Document inserts",placeholder:"All components",value:room?.components||[],options:componentChoices()},
      {key:"workflows",type:"multi",label:"Available workflows",value:room?.workflows || [],options:boards.map(w=>({...option(w),icon:icon("workflow")}))},
    ],
    submit:async v=>{
      const allowed = a => a && (!a.client || (v.clients.length===1 && a.client===v.clients[0]))
      if (!allowed(agents.find(a=>a.id===v.agent)) || v.workflows.some(k=>!allowed(boards.find(w=>w.id===k)))) throw Error("Choose a shared agent and workflows or match their client.")
      const tags = {...(room?.tags || {}),clients:v.clients,project_tags:v.project_tags}
      if ((v.include||[]).some(id=>!allowed(ctx.all.find(p=>p.id===id) || {client:room.tags.clients[0]})))
        throw Error("Remove projects from the previous client before changing clients.")
      const body = {name:v.name,tags}
      const b = await save(ws,id ? `/v1/boards/${id}` : "/v1/boards",id?"PATCH":"POST",body)
      id = b.id
      V.forget()
      return updateSpace(ws,{id,components:v.components||[],agent:v.agent,workflows:v.workflows,include:v.include || room?.include || [],version:room?.version || 0})
    },
  })
  if (result && state.ws===ws) await ctx.reload(id)
}

export async function createTool(ctx,key) {
  if (key==="skills") return skill(ctx)
  const made=await (key==="agents" ? newAgent() : B.newBoard())
  if (!made || !ctx.alive()) return
  const data=await B.load()
  if (ctx.alive()) Object.assign(ctx,data)
}

export async function create(ctx,kind) {
  kind ??= await choose({title:"New",options:[
    ["space","Space","chat","Bring projects and an agent together"],
    ["project","Project","folder","Start with a workflow or an idea"],
    ["workflow","Workflow","workflow","Define a form and the steps that follow"],
    ["skill","Skill","layers","Write reusable instructions"],
    ["agent","Agent","user","Choose a role, tools and skills"],
  ].filter(([value])=>ctx.admin||value==="project").map(([value,label,i,hint])=>({value,label,icon:icon(i,19),hint}))})
  if (!kind || state.ws!==ctx.ws) return
  if (kind==="space") return configure(ctx)
  if (kind!=="project") return createTool(ctx,kind+"s")
  const p = await newProject()
  if (p && !p.mode && state.ws===ctx.ws) await ctx.created(p)
}
