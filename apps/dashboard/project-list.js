import { boardGroup } from "./status.js"
import { tagOf } from "./deliver.js"

export const SORTS = ["Status","Newest","Name"]
const PLACE = {you:0,working:1,todo:2,stopped:3,done:4}
export function sorted(list,by) {
  const newest = (a,b)=>b.updated_at-a.updated_at
  return [...list].sort(by==="Name" ? (a,b)=>a.title.localeCompare(b.title,undefined,{numeric:true})
    : by==="Status" ? (a,b)=>PLACE[boardGroup(a)]-PLACE[boardGroup(b)] || newest(a,b) : newest)
}

function around(text,word) {
  const at = text.toLowerCase().indexOf(word), from = Math.max(0,at-50), to = at+word.length+90
  return (from ? "…" : "")+text.slice(from,to).replace(/\s+/g," ").trim()+(to<text.length ? "…" : "")
}
// "hook 2" is one thing to look for, never any 2
const terms = query => query.toLowerCase().split(/\s+/).filter(Boolean).reduce((list,w)=>{
  const said = list.length && /^([a-z]|\d+)$/.test(w) && tagOf(list.at(-1)+w).toLowerCase()
  return said && said===list.at(-1)+" "+w ? [...list.slice(0,-1),said] : [...list,w]
},[])
/** projects whose words hold every word of the query, wherever in the project they are: id -> { line: the passage it
 *  was found in (none: its title), cuts: the test's cuts that match } */
export function find(projects,query,more=()=>({})) {
  const words = terms(query), out = new Map()
  const has = (text,w) => text.includes(w) || w.includes(" ") && text.includes(w.replace(" ",""))
  const all = text => words.every(w=>has(text.toLowerCase(),w))
  for (const p of projects) {
    const {test,also=[]} = more(p)
    const inside = [...(p.tags ?? []),...also,p.input,...(p.reports ?? []).flatMap(r=>[r.step,r.summary,...(r.names ?? [])]).reverse(),p.result,p.error].filter(x=>typeof x==="string" && x)
    if (!all([p.title,p.id,...inside].join("\n"))) continue
    const cuts = (test?.items ?? []).filter(i=>all([i.name,i.file.name,...test.axes.map(a=>a.values.find(v=>v.id===i.at[a.key])?.about)].join(" ")))
    const outside = words.find(w=>!has(p.title.toLowerCase(),w)), passage = outside && inside.find(t=>has(t.toLowerCase(),outside))
    out.set(p.id,{line:cuts.length || !passage ? "" : around(passage,outside),cuts:cuts.length===test?.items.length ? [] : cuts.slice(0,6)})
  }
  return out
}
