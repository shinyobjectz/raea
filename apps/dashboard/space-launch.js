// Pending submissions belong only to the initiating viewer, workspace and Space in this tab.
// Keep rejected drafts in memory. Never replay a create request on reconnect.
const pending = new Map(), observers = new Map()
export const launches = key => [...(pending.get(key)?.values() ?? [])]
export function observeLaunch(key, draw) {
  observers.set(key,draw)
  return () => { if(observers.get(key)===draw) observers.delete(key) }
}
export function forgetLaunch(key,id,project) {
  const items=pending.get(key)
  items?.delete(id)
  if(!items?.size) pending.delete(key)
  observers.get(key)?.(project)
}
export async function startInSpace(key, workflow, input, send) {
  const items=pending.get(key) ?? new Map()
  const id=workflow.id, prior=items.get(id)
  if(prior && !prior.error)return null
  const item={id,title:input.title || workflow.name, draft:input.draft, at:Date.now()}
  pending.set(key,items)
  items.set(id,item)
  observers.get(key)?.()
  let project
  try {
    project=await send()
  } catch(e) {
    item.error=e.status>=400 && e.status<500 ? e.message : "Couldn’t confirm the submission. Check Projects before trying again."
    observers.get(key)?.()
    return null
  }
  forgetLaunch(key,id,project)
  return project
}

export function activity(project,event,now=Date.now()) {
  if(event && event.kind!=="working")return null
  if(!["working","queued"].includes(project.status))return null
  const at=Math.max(project.updated_at || 0,event?.at || 0)
  return {queued:project.status==="queued",at,animate:!!at && now-at<120000}
}
