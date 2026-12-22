import { isBriefWorkflow } from "./space-model.js"

// Draft parsing is local. Only the signed-in resolver can confirm access or choose footage.
export function folderLink(value) {
  let url
  try {url=new URL(value)} catch {return null}
  if(url.protocol!=="https:" || url.username || url.password || url.port)return null
  const path=url.pathname
  const drive=url.hostname==="drive.google.com" && /^\/drive\/(?:u\/\d+\/)?folders\/([\w-]{10,})\/?$/.exec(path)
  if(drive)return {app:"drive",ref:drive[1],path:"Drive folder · "+drive[1]}
  const air=/^(app\.)?air\.inc$/.test(url.hostname) && /\/boards?\/([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})(?:\/|$)/i.exec(path)
  return air ? {app:"air",ref:air[1],path:"Air board · "+air[1]} : null
}
export function sourceKey(url) {
  const folder=folderLink(url)
  if (folder) return folder.app+"/"+folder.ref
  try {
    const u=new URL(url)
    if (u.protocol==="https:" && !u.port && !u.username && !u.password && ["drive.google.com","docs.google.com"].includes(u.hostname)) {
      const id=/^\/(?:file|document)\/(?:u\/\d+\/)?d\/([\w-]{10,})(?:\/|$)/.exec(u.pathname)?.[1] ?? (/^\/(?:open|uc)$/.test(u.pathname) && u.searchParams.get("id"))
      if (id) return "drive/file/"+id
    }
  } catch { return url }
  return url
}
const urls = /https:\/\/[^\s<>"']+/gi
const withoutPunctuation = url => url.replace(/[),.;!?\]}]+$/, "")
export function sourceDraft(text="",files=[],attached=[]) {
  const seen=new Map()
  for(const a of attached)if(a.url && !seen.has(sourceKey(a.url)))seen.set(sourceKey(a.url),a)
  for(const found of text.match(urls)??[]){
    const url=withoutPunctuation(found)
    const folder=folderLink(url)
    if(folder && !seen.has(sourceKey(url)))seen.set(sourceKey(url),{url,name:folder.app==="air"?"Air board":"Google Drive folder"})
  }
  return {links:[...seen.values()],files:[...files]}
}
export function sourceSelection(places,rows) {
  return places.map(({library,folder,only},n)=>({library,folder:folder??null,...(only?{only}:{}),
    ...(rows?{picks:rows.filter(r=>r.place===n && r.use).map(({item,revision})=>({item,revision}))}:{})}))
}

// The standard workflow stores the brief as a long answer. Keep its field key even
// when the person supplies a PDF instead of typing the answer.
export function projectFields(workflow) {
  const fields = workflow.fields
  const written = f => !f.type || f.type === "text" || f.type === "long"
  const file = fields.find(f => f.type === "document" || f.type === "file")
  const brief = fields.find(f => f.key === "brief" && written(f))
  const named = isBriefWorkflow(workflow) && !!(file || brief) && !fields.some(f => written(f) && ["title","project_name"].includes(f.key))
  const doc = file ?? (named ? brief : undefined)
  const lead = named ? undefined : fields.find(written)
  return { named, doc, lead, rest: fields.filter(f => f !== doc && f !== lead) }
}

export function briefText(workflow, message) {
  const text = message.replace(urls, url => folderLink(withoutPunctuation(url)) ? "" : url).trim()
  return text.toLowerCase() === workflow.name.trim().toLowerCase() ? "" : text
}

export const briefLinks = links => links.filter(l => !l.saved && !folderLink(l.url))
export function briefAnswer(field, { text, links }) {
  if (text || field.type === "document" || field.type === "file") return text
  return briefLinks(links).map(l => l.name || l.url).join(", ")
}

// Only the sync root carries `synced`. Nested Drive folders have a provider reference instead.
export function footageApp(place, catalog = []) {
  if (!place.folder) return null
  if (place.app || place.synced) return place.app || place.synced
  if (place.driveFolder) return "drive"
  if (place.kind === "sync") return folderLink(place.url)?.app ?? null
  // Older drafts and suggestions can contain just the local folder ID.
  const sources = catalog.find(l=>l.id===place.library)?.sources ?? []
  return sources.find(s=>s.direction!=="out" && s.status==="synced" &&
    Object.values(s.folders ?? {}).includes(place.folder))?.app ?? null
}

export function pickedSource(option) {
  const {library, folder, name, files} = option
  return {library, folder, name, files, app:footageApp(option), by:"you"}
}

// A client with one shoot needs the same search and refresh controls as one with many folders.
export function footagePicker(value, load) {
  return { label:"Sources", multi:true, search:true, value, load,
    empty:"No folders or syncs available",
    emptyHint:"Paste a Drive folder link or upload footage.",
    filter(items,query){
      const folder=folderLink(query)
      if(folder?.app==="drive")return items.filter(i=>i.driveFolder===folder.ref)
      const direct=[], nested=[]
      for(const item of items){
        if(matchesClip({name:item.label},query))direct.push(item)
        else if(matchesClip({name:item.label,group:item.group,path:item.hint},query))nested.push(item)
      }
      return [...direct,...nested]
    },
  }
}

// Reading a shared source must never change where the Space writes its next upload or sync.
export function footageDestination(keep,requested) {
  if(requested && (keep?.libraries ? keep.libraries.some(l=>l.id===requested) : !keep?.client))return requested
  return keep?.library ?? keep?.libraries?.[0]?.id ?? null
}

export function sourceRows(rows, place, query) {
  return rows.filter(row => row.place === place && matchesClip(row, query))
}

export function matchesClip(row, query) {
  const text = [row.name, row.group, row.path].join(" ").toLowerCase()
  return query.trim().toLowerCase().split(/\s+/).every(word => text.includes(word))
}

const projectNote="Project notes (override the brief)"
export function projectContext(input="") {
  const format=input.split("\n\n")[0].match(/^First size:\s*(\d{1,3}:\d{1,3})\b/m)?.[1]
  const extras=input.split("\n\nSent with it:\n").slice(1).at(-1)
  const prefix="- "+projectNote+": "
  const note=extras?.split(/\n(?=- [^\n:]+: )/).find(v=>v.startsWith(prefix))?.slice(prefix.length).split("\n\n")[0].trim()
  return {format,note}
}

export function briefValues(field,g) {
  const values = field ? { [field.key]: briefAnswer(field,g) } : g.text ? {Brief:g.text} : {}
  if (g.notes) values[projectNote] = g.notes
  return values
}

// The project's identity ranks documents. Only its own libraries supply other media.
export const isDocument=i=>["doc","document"].includes(i.type) || (!i.type || i.type==="link") && (/\.(pdf|docx?|txt|md)$/i.test(i.name) || /^https:\/\/docs\.google\.com\/document\//.test(i.url))
export function briefRows(items,client,libraries) {
  const local=i=>!client || i.client===client || (!i.client && libraries.includes(i.library))
  const rank=i=>(isDocument(i)?0:8)+(local(i)?0:i.client?4:2)+(/\.txt$/i.test(i.name)?1:0)
  const seen=new Set()
  return items.filter(i=>i && (i.src || i.url) && (isDocument(i) || local(i) && (!client || libraries.includes(i.library))))
    .sort((a,b)=>rank(a)-rank(b)).filter(i=>{
      const key=sourceKey(i.src || i.url)
      return !seen.has(key) && seen.add(key)
    })
}

// A shortcut affects discovery only. The server validates its current provider reference.
export const identitySources = options => options.filter(o=>o.saved || o.match || (o.client && !o.folder))
const matchReasons = {items:"Contains files for this identity",name:"Suggested by folder name",tags:"Suggested by file tags"}
export function sourceHint(o) {
  const reason = o.saved ? "Saved shortcut for this identity" : matchReasons[o.match]
  const id = o.ambiguous ? o.driveFolder || o.folder || o.library : ""
  return [reason,o.unverified ? "Shortcut unavailable until the source is verified" : "",id].filter(Boolean).join(" · ")
}
export function sourceShortcut(client,o) {
  if (!client || !o.folder || !o.folderKey || o.unverified) throw Error("Refresh the source list and choose a verified folder.")
  return {client,rememberFolder:{library:o.library,folder:o.folder,key:o.folderKey,saved:!o.saved}}
}

// Discovery, link inspection and review all use the project context, never the upload library.
export function sourceContext(keep) {
  if (!keep.client && !keep.workflow) return {client:"none"}
  return {...(keep.client?{client:keep.client}:{}),...(keep.workflow?{workflow:keep.workflow}:{})}
}
export const startingSources = value => (value?.footage ?? []).map(p=>({...p,...(p.only?{only:[...p.only]}:{})}))
