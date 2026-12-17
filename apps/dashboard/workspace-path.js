// One address space for every link into an enabled workspace, including saved dashboard URLs.
export function workspacePath(hash) {
  const [path, query=""] = hash.replace(/^#\/?/, "").split(/\?(.*)/)
  const [name, ...parts] = path.split("/")
  const sub = parts.join("/")
  const tail = sub ? "/"+sub : ""
  const suffix = query ? "?"+query : ""
  switch(name) {
    case "spaces": case "library": case "activity": case "review": return path+suffix
    case "inbox": return "activity"
    case "projects": return /^t-[\w-]+$/.test(sub) ? "review"+tail+suffix : "activity/projects"
    case "chat": case "chats": return "activity/chats"+tail+suffix
    case "publish": case "share": return "activity/sharing"
    case "libraries": return "library"+(sub.startsWith("lb-")?"/assets":"")+tail+suffix
    case "agents": return "library/agents"+tail+suffix
    case "forms": case "triggers": case "workflows":
      return "library"+(["agents","campaigns"].includes(sub) ? "" : "/workflows")+tail+suffix
    case "swipe": return "library/research"+tail+suffix
    case "settings":
      if(sub==="clients") return "library/clients"
      if(sub.startsWith("client-")) return "library/clients/"+sub.slice(7)
      return path+suffix
    case "plugins": case "connections": return "settings/connections"
    case "link": case "admin": return "settings/"+name+tail+suffix
    default: return "spaces"
  }
}
