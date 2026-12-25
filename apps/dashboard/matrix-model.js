// A round of cuts read as a test: what each cut varies (its hook, body, angle ...) comes from its file name, as
// deliver.js reads names, so the matrix keeps no second record of the plan. Nothing here touches the page.
import { deliveryOf, kindByName, partsOf, tagOf } from "./deliver.js"

const spaced = w => tagOf(w).replace(/([a-z])([A-Z])/g,"$1 $2")
const SHORT = {A:"Angle",H:"Hook",B:"Body",E:"Ending"}
// "Hook A" is value A of Hook. A word without a letter or number after it describes the value before it.
const valued = word => {
  const m = /^([A-Za-z]+) ([A-Z]|\d+)$/.exec(tagOf(word))
  return m && {kind:SHORT[m[1]] ?? m[1],mark:m[2]}
}
/** each thing a cut's name says it varies: { Hook: {id, name, about} } */
export function varies(words) {
  const out = {}
  // The campaign workflow's own names: D2_03_SummerRain_H50_Win
  if (/^d\d+$/i.test(words[0]) && /^\d+$/.test(words[1]) && words.length>3) {
    out.Concept = {name:"Concept "+words[0].slice(1)}
    const place = []
    for (const w of words.slice(2)) {
      if (/^(win|loss)$/i.test(w)) out.Outcome = {name:spaced(w.toLowerCase())}
      else if (/^[hc]\d+$/i.test(w)) out.Length = {name:w.slice(1)+" s"}
      else place.push(spaced(w))
    }
    if (place.length) out.Setting = {name:place.join(" ")}
  } else {
    let last = null
    const lead = []
    for (let i=0;i<words.length;i++) {
      let v = valued(words[i])
      if (!v && /^([a-z]|\d+)$/i.test(words[i+1] ?? "") && (v = valued(words[i]+words[i+1]))) i++
      if (v) out[v.kind] = last = {name:v.kind+" "+v.mark,about:[]}
      else (last ? last.about : lead).push(spaced(words[i]))
    }
    if (lead.length) out.Concept ??= {name:lead.join(" ")}
  }
  for (const v of Object.values(out)) { v.id = v.name; v.about = v.about?.join(" ") || "" }
  return out
}
const order = (a,b) => a.id==="" ? 1 : b.id==="" ? -1 : a.name.localeCompare(b.name,undefined,{numeric:true})
const address = (item,keys) => keys.map(k=>item.at[k]).join("\n")

/** files -> { axes: [{key, values}], items: [{id, n, at, name, file}], across, on }, or null when the cuts aren't a test:
 *  a test crosses two things or more, so some value is in more than one cut */
export function testOf(files) {
  const shown = files.map(f=>({src:f.url||f.src,name:f.name||"",kind:kindByName(f.name)==="file" && f.type ? f.type : kindByName(f.name)}))
  const ads = deliveryOf({rounds:[{step:"",files:shown}]}).concepts.flatMap(c=>c.ads)
  if (ads.length<4) return null
  const read = ads.map(ad=>({ad,words:partsOf(ad.cover.name).words}))
  // the client, which every name starts with
  const first = read[0].words[0]?.toLowerCase()
  const client = read.every(r=>r.words.length>1 && r.words[0].toLowerCase()===first) && !valued(read[0].words[0]) && !/^d\d+$/i.test(first)
  const cuts = read.map(r=>varies(client ? r.words.slice(1) : r.words))
  const keys = [...new Set(cuts.flatMap(c=>Object.keys(c)))]
  let axes = keys.map(key=>{
    const values = new Map()
    for (const c of cuts) {
      const v = c[key] ?? {id:"",name:"No "+key.toLowerCase(),about:""}
      const had = values.get(v.id)
      if (!had) values.set(v.id,{...v})
      else if (had.about!==v.about) had.about = ""
    }
    return {key,values:[...values.values()].sort(order)}
  }).filter(a=>a.values.length>1)
  if (axes.length<2) return null
  const items = ads.map((ad,i)=>({id:ad.cover.src.split(/[?#]/)[0],n:i+1,file:ad.cover,
    at:Object.fromEntries(axes.map(a=>[a.key,cuts[i][a.key]?.id ?? ""]))}))
  if (axes.every(a=>a.values.length>=items.length)) return null
  const across = axes.find(a=>a.key==="Hook") ?? axes.reduce((a,b)=>b.values.length>a.values.length ? b : a)
  axes = [across,...axes.filter(a=>a!==across)]
  for (const item of items) item.name = axes.map(a=>a.values.find(v=>v.id===item.at[a.key]).name).join(" · ")
  // Only as many groups as it takes to give every cut its own square.
  const on = [across.key]
  let places = new Set(items.map(i=>address(i,on))).size
  for (const a of axes.slice(1)) {
    const next = new Set(items.map(i=>address(i,[...on,a.key]))).size
    if (next>places) { on.push(a.key); places = next }
  }
  return on.length<2 ? null : {axes,items,on}
}

export const STATUSES = {key:"Status",values:[{id:"review",name:"To review"},{id:"changing",name:"To change"},{id:"approved",name:"Approved"}]}
export const inside = (item,place,status) => Object.entries(place).every(([k,v])=>(k==="Status" ? status(item) : item.at[k])===v)
/** the groups turned on, as columns and nested rows. The first is the columns; with none on, status makes the rows. */
export function arrange(test,{on,hide={}},status=()=>"review") {
  const values = a => a.values.filter(v=>!hide[a.key]?.includes(v.id))
  const items = test.items.filter(i=>test.axes.every(a=>!hide[a.key]?.includes(i.at[a.key])))
  const [column,...side] = test.axes.filter(a=>on.includes(a.key))
  const levels = side.length ? side : [STATUSES]
  const cols = column ? values(column).filter(v=>items.some(i=>i.at[column.key]===v.id)) : [null]
  const rows = levels.reduce((list,a)=>list.flatMap(row=>values(a).map(v=>({...row,[a.key]:v.id}))),[{}])
    .filter(row=>items.some(i=>inside(i,row,status)))
  return {column,cols,levels,rows,items,cells:rows.map(row=>cols.map(c=>items.filter(i=>inside(i,row,status) && (!c || i.at[column.key]===c.id))))}
}

const plural = {Body:"bodies"}
const count = (n,word) => n+" "+(n===1 ? word.toLowerCase() : plural[word] ?? word.toLowerCase()+"s")
/** what a test holds, in words: "48 cuts from 6 hooks, 4 bodies and 2 endings" */
export function contents(test) {
  const parts = test.axes.filter(a=>test.on.includes(a.key)).map(a=>count(a.values.filter(v=>v.id).length,a.key))
  return `${count(test.items.length,"Cut")} from ${parts.slice(0,-1).join(", ")} and ${parts.at(-1)}`
}

/* ---------- where each cut stands: read from the project and the review's own unsent comments ---------- */
const APPROVED = "Approved"
const kept = store => store.notes.find(n=>n.approved)
export function standing(project,store) {
  if (["done","delivered"].includes(project.status)) return ()=>"approved"
  const yes = new Set(kept(store)?.approved), change = new Set()
  for (const n of store.notes) if (n.kind!=="note") for (const id of n.cuts ?? [n.file]) change.add(id)
  return item=>yes.has(item.id) ? "approved" : change.has(item.id) ? "changing" : "review"
}
/** approve cuts, or take it back: one line in the review's unsent feedback, so it goes to the agent with the comments */
export function approve(test,store,ids,yes) {
  const note = kept(store), have = new Set(note?.approved)
  for (const id of ids) yes ? have.add(id) : have.delete(id)
  const list = test.items.filter(i=>have.has(i.id))
  if (!list.length) return void (note && store.remove(note.id))
  const text = list.length===test.items.length ? `All ${list.length} cuts` : list.map(i=>i.file.name || i.name).join(", ")
  const value = {approved:list.map(i=>i.id),text,kind:"note",place:APPROVED,where:APPROVED}
  note ? store.set(note.id,value) : store.add(null,null,text,value)
}
