import { marker, components, tableRows, parseBook, bookLimit } from "../../../sdk/contract/src/document.ts"
export { marker, components }
export const id=()=>crypto.randomUUID()
export const paragraph=()=>({type:"paragraph"})
export const page=title=>({id:id(),title,doc:{type:"doc",content:[paragraph()]}})
export const embed=(kind,attrs={})=>({type:marker,attrs:{kind,id:id(),...attrs}})
export const serialize=book=>{
  const value=JSON.stringify(parseBook(book,()=>{throw Error("Check the content and titles on each page.")}))
  if (value.length>bookLimit-100) throw Error("This document is too large. Shorten a page or artifact before saving.")
  return value
}
// Legacy overviews have no block IDs. Give their two live sections deterministic anchors even before the first save.
export function readBook(snapshot,blank=false) {
  if(snapshot.book)return structuredClone(snapshot.book)
  if(blank&&!snapshot.doc)return {pages:[{...page("Overview"),id:"overview"}],artifacts:[]}
  const content=[...(snapshot.doc?.content||[paragraph()]),embed("brief",{id:"brief"}),embed("results",{id:"results"})]
  return {pages:[{id:"overview",title:"Overview",doc:{type:"doc",content}}],artifacts:[]}
}
// The original auto-inserted block remains a stable anchor for existing threads.
// User-inserted brief references have their own IDs and stay on the page.
export const autoBrief=n=>n.type===marker && n.attrs.kind==="brief" && n.attrs.id==="brief"
export function requirements(p) {
  const r=p.reports?.at(-1), card=r?.brief
  const rows=[]
  const add=(key,label,text)=>{if(typeof text==="string"&&text.trim())rows.push({key,label,text:text.trim()})}
  if(card){
    add("intent","Intent",card.logline)
    for(const [key,label] of Object.entries({audience:"Audience",believe:"Takeaway",voice:"Voice",look:"Look",sound:"Sound"}))add(key,label,card.plan?.[key])
    for(const rule of card.rows||[])add("row-"+rule.key,rule.group,rule.text)
  }
  if(!rows.length){
    add("input","Request",p.input)
    add("expected","Expected result",p.expected)
  }
  return {source:card&&rows.some(x=>x.key!=="input"&&x.key!=="expected")?"Brief":"Project request",rows,at:r?.at}
}
// Keep report positions intact. A non-video reference must not shift every following group.
export function directions(report,files,sections) {
  const positions=new Map(files.flatMap((f,i)=>f.position>=0?[[f.position,i]]:[]))
  const groups=(report?.board?.groups||[]).map(g=>({...g,files:g.files.map(n=>positions.get(n)).filter(Number.isInteger)}))
  const lines=(report?.summary||"").split("\n").map(line=>line.trim())
  return sections(files,{groups}).map(g=>{
    const topic=groups.find(x=>x.title===g.title)
    const key=g.title.split(" · ")[0]
    const line=key && lines.find(l=>l.startsWith(key+" · "))
    return {...g,tags:topic?.tags||[],title:g.title||"Results",detail:topic?.description||line?.slice(key.length+3)||""}
  })
}
export const collectionIndices=(keys,files)=>[...new Set(keys.map(k=>files.findIndex(f=>f.id===k||f.aliases?.has(k))).filter(n=>n>=0))]

// Prefer the smallest group containing the whole selection. Keep several directions collapsed.
export function resultLocation(pages,files,groups,indices) {
  let best,results,size=Infinity
  const wanted=new Set(indices)
  for(const page of pages)for(const node of page.doc.content){
    if(node.type!==marker)continue
    const {kind,id:block,files:keys}=node.attrs
    if(kind==="results")results??={page,block,group:-1}
    if(!wanted.size||kind!=="results"&&kind!=="collection")continue
    const sets=kind==="collection"?[{files:collectionIndices(keys,files)}]:groups
    sets.forEach(({files:items},group)=>{
      if(items.length>size||items.length===size&&kind==="results")return
      if(items.filter(n=>wanted.has(n)).length!==wanted.size)return
      size=items.length
      best={page,block,group}
    })
  }
  return best||results
}
export const cutLabel=(file,n)=>String(file.name||"Result "+(n+1)).replace(/\.[a-z0-9]{2,5}$/i,"").replace(/_/g," ")
export function tabulate(source){
  return tableRows(source,()=>{throw Error("Use up to 300 rows and 25 columns.")})
}
export function textOf(node,describe){
  if(node.type===marker)return describe(node.attrs)
  if(node.type==="hardBreak")return "\n"
  return node.text??(node.content||[]).map(n=>textOf(n,describe)).join(["paragraph","heading"].includes(node.type)?"":"\n")
}
export const available=(registry,scope)=>Object.keys(registry).filter(k=>!scope||scope.includes(k))
export function restoreThread(book,anchor){
  const page=book.pages.find(p=>p.id===anchor.page)
  if(!page)return null
  if(anchor.block==="page")return page
  return page.doc.content.some(n=>n.type===marker&&n.attrs.id===anchor.block)?page:null
}
