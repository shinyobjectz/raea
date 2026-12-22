export const sections = {
  clients:["Identities","user"], workflows:["Workflows","workflow"],
  skills:["Skills","file"], agents:["Agents","bot"], research:["Swipe graphs","search"], effects:["Effects","play"],
}
// One index for Settings, the plugin pages and their existing bookmarks.
export const pluginPages = {
  connections:["Overview","all"], apps:["Apps","composio"], ads:["Ads & social","zernio"],
  models:["Models"], agents:["Agents"], "paid-tools":["Usage & budget"],
}
export const pluginCatalog = (key,items) => items.filter(item=>{
  const provider=pluginPages[key]?.[1]
  return provider==="all" || item.kind===provider
})
export const preferences = {
  account:["My account","user","Name, photo and profile"],
  workspace:["Workspace","building","Name, logo, workspace switcher and pause controls"],
  people:["People & roles","users","Invite your team and manage workspace access"],
  spaces:["Spaces","chat","Identities, workflows and projects in each space"],
  connections:["Plugins","plug","Apps, ads, social accounts, models, agents and spending limits"],
  skills:[...sections.skills,"Reusable instructions for the workspace or an identity"],
  method:["Workspace instructions","workflow","Defaults for new work and previous versions"],
}

// Every menu and incoming bookmark uses these destinations.
const destinations = {
  library:{...sections, assets:true, campaigns:true},
  activity:{projects:true,chats:true,sharing:true},
  settings:{...preferences, ...pluginPages, invite:true, link:true, admin:true},
}
export function workspacePath(hash) {
  const [path,query=""]=hash.replace(/^#\/?/,"").split(/\?(.*)/)
  const [name,...parts]=path.replace(/\/+$/,"").split("/")
  const sub=parts.join("/")
  const tail=sub?"/"+sub:""
  const suffix=query?"?"+query:""
  let route
  switch(name) {
    case "spaces": return (sub && !/^[\w-]+(~[\w-]+)?$/.test(sub)?"spaces":"spaces"+tail)+suffix
    case "projects": case "review":
      return (/^t-[\w-]+$/.test(sub)?"review"+tail:"activity/projects")+suffix
    case "inbox": route="activity";break
    case "chat": case "chats":
      if (sub==="new") return "spaces?compose=1"+(query?"&"+query:"")
      if (sub.startsWith("@")) return "spaces?agent="+sub.slice(1)+(query?"&"+query:"")
      if (/^outside~t-[\w-]+$/.test(sub)) return "review/"+sub.split("~")[1]+suffix
      route="activity/chats"+tail;break
    case "publish": case "share": route="activity/sharing";break
    case "libraries":
      if(sub.startsWith("swipe:")) route="library/research/"+sub.slice(6)
      else route="library"+(sub.startsWith("lb-")?"/assets":"")+tail
      break
    case "agents": route="library/agents"+tail;break
    case "forms": case "triggers": case "workflows":
      route="library"+(["agents","campaigns"].includes(parts[0])?"":"/workflows")+tail;break
    case "swipe": route="library/research"+tail;break
    case "settings":
      if(sub==="clients" || sub==="skills") route="library/"+sub
      else if(sub==="plugins") route="settings/connections"
      else if(sub.startsWith("client-")) route="library/clients/"+sub.slice(7)
      else if(["ai","app/agents","app/sharing"].includes(sub)) route="settings/models"
      else if(sub==="integrations") route="settings/apps"
      else if(sub==="app" || sub==="app/account") route="settings/account"
      else if(sub==="people-on-projects") route="settings/people"
      else route="settings"+tail
      break
    case "plugins": case "connections": route="settings/connections";break
    case "link": case "admin": route="settings/"+name+tail;break
    case "activity": case "library": route=name+tail;break
    default: return "spaces"
  }
  const [section,key,id]=route.split("/")
  if (!key || !Object.hasOwn(destinations[section],key)) return section
  const parent=section+"/"+key
  if (!id) return parent+suffix
  try { if (/[/\\?#]/.test(decodeURIComponent(id))) return parent } catch { return parent }
  return parent+"/"+id+suffix
}

// A browser entry belongs to the workspace where it was made. Never resolve its ids in a different workspace.
export function workspaceEntry(ws,hash,entry) {
  if (entry?.workspace && entry.workspace!==ws) return {path:"spaces",entry:{i:entry.i,workspace:ws}}
  return {path:workspacePath(hash),entry:{...entry,workspace:ws}}
}

export function returnPath(ws,entry,parent) {
  return entry?.workspace===ws && entry.under?.startsWith("#/") ? entry.under : parent
}
