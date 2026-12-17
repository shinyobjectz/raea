// The persisted page vocabulary. UI renderers and the workspace write boundary consume the same registry.
// Rich text uses Tiptap JSON. A project block names a resource. It cannot carry markup, URLs or commands.
export const components = {
  brief: "Brief requirements", results: "Results", collection: "Group of cuts",
  project: "Project reference", swipe: "Swipe graph", artifact: "Artifact", table: "Table",
}
export const marker = "projectBlock"
type Data = Record<string, unknown>
export const recordOf = (v: unknown): v is Data => !!v && typeof v === "object" && !Array.isArray(v)
export const validId = (v: unknown): v is string => typeof v === "string" && /^[a-zA-Z0-9_-]{1,160}$/.test(v)
export const short = (v: unknown, max: number): v is string => typeof v === "string" && !!v.trim() && v.length <= max
export const bookLimit = 400000

export function tableRows(source:string, fail:()=>never) {
  const rows=source.trim().split(/\r?\n/).map(s=>s.split("\t"))
  if(rows.length>300||rows.some(r=>r.length>25))return fail()
  return rows
}

export function parseBook(b: unknown, fail: () => never) {
  if (!recordOf(b) || !Array.isArray(b.pages) || b.pages.length < 1 || b.pages.length > 40 ||
      !Array.isArray(b.artifacts) || b.artifacts.length > 80) return fail()
  const ids = new Set<string>()
  const unique = (id: unknown) => {
    if (!validId(id) || ids.has(id)) return fail()
    ids.add(id)
    return id
  }
  const artifacts = b.artifacts.map((a:unknown) => {
    if (!recordOf(a) || !short(a.title,180) || !short(a.source,160000)) return fail()
    if (a.kind !== "html" && a.kind !== "table") return fail()
    if (a.kind==="table") tableRows(a.source,fail)
    return { id:unique(a.id), title:a.title, kind:a.kind, source:a.source }
  })
  const embeds = (a:unknown) => {
    if (!recordOf(a) || typeof a.kind !== "string" || !Object.hasOwn(components,a.kind)) return fail()
    const base = { id:unique(a.id), kind:a.kind }
    if (a.kind==="brief" || a.kind==="results") return base
    if (a.kind==="collection") {
      if (!short(a.title,180) || typeof a.description!=="string" || a.description.length>2000 ||
          !Array.isArray(a.files) || !a.files.length || a.files.length>500 ||
          !a.files.every(validId) || new Set(a.files).size!==a.files.length) return fail()
      return {...base,title:a.title,description:a.description,files:a.files}
    }
    const ref=a.ref
    if (!validId(ref)) return fail()
    if (a.kind==="artifact" || a.kind==="table") {
      if (!artifacts.some(item=>item.id===ref && (a.kind!=="table" || item.kind==="table"))) return fail()
    }
    return {...base,ref}
  }
  let left=8000
  const pages = b.pages.map((p: unknown) => {
    if (!recordOf(p) || !short(p.title,120)) return fail()
    const doc = parseText(p.doc, fail, embeds,()=>--left>=0)
    return {id:unique(p.id),title:p.title,doc}
  })
  if(b.connections===undefined)return {pages,artifacts}
  if(!recordOf(b.connections))return fail()
  const refs=(value:unknown)=>{
    if(!Array.isArray(value)||value.length>100||!value.every(validId)||new Set(value).size!==value.length)return fail()
    return value
  }
  const connections={identities:refs(b.connections.identities),workflows:refs(b.connections.workflows)}
  return {pages,artifacts,connections}
}

export function parseText(value:unknown, fail:()=>never, embeds?:(a:unknown)=>Data,room=()=>true) {
  const block = ["paragraph","heading","bulletList","orderedList","blockquote"]
  const inline = ["text","hardBreak"]
  let left = 4000
  function node(n: unknown, allow: string[], depth: number): Data {
    if (!recordOf(n) || typeof n.type !== "string" || !allow.includes(n.type) || depth > 12 || --left < 0 || !room()) return fail()
    const type = n.type
    if (type===marker && embeds) return { type,attrs:embeds(n.attrs) }
    if (type === "hardBreak") return { type }
    if (type === "text") {
      if (typeof n.text !== "string" || !n.text) return fail()
      if (!n.marks) return {type,text:n.text}
      if (!Array.isArray(n.marks) || n.marks.length>5) return fail()
      const marks = n.marks.map((m: unknown) => {
        if (!recordOf(m) || typeof m.type !== "string" || !["bold","italic","strike","code","underline"].includes(m.type)) return fail()
        return {type:m.type}
      })
      return {type,text:n.text, marks}
    }
    const children = n.content ?? []
    if (!Array.isArray(children)) return fail()
    const list = type === "bulletList" || type === "orderedList"
    const text = type === "heading" || type === "paragraph"
    const content = children.map(c => node(c, text ? inline : list ? ["listItem"] : type==="doc" && embeds ? [...block,marker] : block, depth+1))
    if (!text && !content.length || type === "listItem" && content[0].type !== "paragraph") return fail()
    const out: Data = content.length ? { type, content } : { type }
    if (type === "heading") {
      if (!recordOf(n.attrs) || ![1,2,3].includes(Number(n.attrs.level))) return fail()
      out.attrs = {level:Number(n.attrs.level)}
    }
    if (type==="orderedList" && recordOf(n.attrs) && Number.isSafeInteger(n.attrs.start)) out.attrs={start:n.attrs.start}
    return out
  }
  return node(value, ["doc"], 0)
}
