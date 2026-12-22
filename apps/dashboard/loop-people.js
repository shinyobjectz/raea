// Stored projects and drafts can predate email-only loops. Never reinterpret
// an MCP identity as the human whose address is part of its identifier.
export const emailAddress = /^[^\s@:,;<>]+@[^\s@:,;<>]+\.[^\s@:,;<>]+$/
export function loopLines(entries) {
  const lines=new Set()
  for(const e of entries) {
    const value=typeof e==="string"?e:e?.via==="email"?e.id:!e?.via?e?.email:null
    const email=String(value??"").trim().toLowerCase().replace(/^email:/,"")
    if(emailAddress.test(email))lines.add("email:"+email)
  }
  return [...lines]
}
export function loopPeople(people,selected) {
  const names=new Map()
  for(const p of people) {
    if(p.kind==="agent" || p.via && p.via!=="email")continue
    const [line]=loopLines([p.email])
    if(line)names.set(line,p.name?.trim())
  }
  return loopLines([...names.keys(),...selected]).map(line=>{
    const email=line.slice(6), name=names.get(line) || email
    return {line,name,detail:name===email?"":email,kind:"person"}
  })
}
