import { ask, form } from "/ui.js"
import { leave } from "/app.js"
import { action, change, go, removeAction } from "/space-actions.js"
import { skill } from "/space-settings.js"

const resources={
  agents:["agent",id=>`/v1/agents/${id}`,"This removes the agent from the workspace. Finished projects stay."],
  workflows:["workflow",id=>`/v1/triggers/${id}`,"Projects stay. Its form, schedule or webhook will stop working."],
  skills:["skill",id=>`/v1/skills/${id}`,"This permanently removes the instructions and the skill’s repository."],
  clients:["client",id=>`/v1/clients/${id}`,"Its files, forms and apps move to the workspace."],
  research:["swipe graph",id=>`/v1/swipe/${id}`,"This removes its research, saved posts and scheduled updates for everyone."],
  libraries:["library",id=>`/v1/libraries/${id}`,"All its folders, items and uploads will be deleted for everyone. This cannot be undone."],
  folders:["folder",id=>`/v1/folders/${id}`,"Its files and subfolders move up one level."],
  files:["file",id=>`/v1/library/${id}`,"This removes the item for everyone. An uploaded original will also be deleted."],
}
export const libraryFields=[{key:"name",type:"line",label:"Name",required:true},{key:"about",type:"text",label:"Description",required:false}]

export function resourceRemoval(ctx,kind,x,back) {
  const [noun,endpoint,body]=resources[kind]
  return removeAction(ctx,kind,x,"Delete "+noun,body,endpoint(encodeURIComponent(x.id)),()=>{
    if(back) leave(back,false)
    ctx.reload()
  })
}

export function resourceActions(ctx,kind,x,href,create) {
  const [noun,endpoint]=resources[kind]
  const path=endpoint(encodeURIComponent(x.id))
  const edit=fn=>action("Edit "+noun+"…","edit",fn,{disabled:!ctx.admin,kbd:ctx.admin?"":"Admins only"})
  const save=async body=>{const result=await change(ctx,path,body);ctx.reload();return result}
  const rename=action("Rename "+noun+"…","rename",async()=>{
    const name=await ask({title:"Rename "+noun,input:"line",value:x.name,ok:"Rename"})
    if (name && name!==x.name) await save({name})
  })
  const actions=[]
  if(kind!=="skills") actions.push(go("Open "+noun,kind==="workflows"?"workflow":"folder",href))
  if(kind==="skills") actions.push(edit(()=>skill(ctx,x)))
  if(kind==="libraries") {
    actions.push(edit(()=>form({title:"Edit library",fields:libraryFields.map(f=>({...f,value:x[f.key]})),submit:save})))
  }
  if(ctx.admin && kind==="workflows") {
    actions.push(go("Edit workflow…","edit",href+"?edit=1"))
    actions.push(action(x.paused?"Resume workflow":"Pause workflow",x.paused?"play":"pause",()=>save({paused:!x.paused})))
  }
  if(ctx.admin && ["agents","workflows","clients","files","folders"].includes(kind)) actions.push(rename)
  if(ctx.admin && kind==="agents") actions.push(action("Duplicate agent","copy",async()=>{
    const copy=await change(ctx,path+"/duplicate",{},"POST")
    if(ctx.alive()) {leave("#/library/agents/"+encodeURIComponent(copy.id),false);ctx.reload()}
  }))
  if(create) actions.push(action(["files","folders"].includes(kind)?"Add here…":"New "+noun+"…","plus",create))
  return [...actions,"-",resourceRemoval(ctx,kind,x)]
}
