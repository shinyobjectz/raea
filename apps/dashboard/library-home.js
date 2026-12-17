import { esc } from "/base.js"
import { icon } from "/ui.js"
import { clientMark } from "/app.js"
import { projectPath, recentWork } from "./space-model.js"
import { output, preview } from "/space-document.js"
import { eventMedia } from "/inbox-event.js"
import { wrap, bindRows, projectActions } from "/space-actions.js"
import { resourceActions } from "/library-actions.js"
import { sections } from "./workspace-path.js"

const categories={projects:["Projects","folder"],...sections}
export function category(kind) {
  return `<i class="sw-category" data-kind="${kind}">${icon(categories[kind][1],19)}</i>`
}
export function browse(row,lists) {
  return `<section class="sw-group"><h2>Browse</h2><div class="sw-browse">${
    Object.entries(categories).filter(([k])=>k!=="agents").map(([k,[name]])=>row(name,"",k==="projects"?"#/activity/projects":"#/library/"+k,category(k),lists[k]?.length??"")).join("")
  }</div></section>`
}
function media(ctx,p) {
  const files=output(p,ctx.events).files
  if(files.length) return files
  const event=ctx.events.find(e=>e.project===p.id && !e.hidden && eventMedia(e).length)
  return event?eventMedia(event):[]
}
export function albumCover(ctx,l) {
  const client=l.client && ctx.clients.find(x=>x.id===l.client)
  const project=client && ctx.all.find(p=>p.client===client.id)
  const file=project && media(ctx,project)[0]
  const cover=l.cover && /^https:\/\//.test(l.cover)?`<img alt="" src="${esc(l.cover)}" loading="lazy" onerror="this.remove()">`:""
  const fallback=client?clientMark(client,42):icon("layers",24)
  const mark=cover ? fallback+cover : file?preview(file):fallback
  return `<i class="sw-stack" data-type="${file?"art":client?"brand":"library"}"><i></i><i></i><span>${mark}</span></i>`
}
const titles={projects:"Project",workflows:"Workflow",research:"Swipe graph"}
function artwork(ctx,kind,x) {
  if (kind==="projects") {
    const files=media(ctx,x)
    const frames=files.length>2 ? [files[0],files[Math.floor(files.length/2)]] : files
    return `<div class="sw-film">${category(kind)}${frames.map(f=>`<span>${preview(f)}</span>`).join("")}</div>`
  }
  if (kind==="workflows") {
    const fields=(x.input||[]).map(f=>f.label||f.name||f.key).filter(Boolean).slice(0,3)
    return `<div class="sw-sheet"><div><b>${esc(x.name)}</b>${fields.map(name=>`<span>${esc(name)}</span>`).join("")||icon("workflow",28)}</div></div>`
  }
  const pictures=(x.covers||[]).filter(u=>/^https:\/\//.test(u)).slice(0,3)
  const caption=x.posts?`<b>${Number(x.posts).toLocaleString()}</b><span>${x.posts===1?"post":"posts"}</span>`:`<b>${esc(x.title)}</b>`
  return `<div class="sw-map"><div>${icon("layers",21)}${caption}</div><span class="sw-fan">${pictures.map(u=>`<img src="${esc(u)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">`).join("")}</span></div>`
}
export function recent(ctx,graphs) {
  const cards=recentWork(ctx,graphs).map(({kind,item:x})=>{
    const href=kind==="projects"?projectPath(ctx.rooms,x.id):"#/library/"+kind+"/"+encodeURIComponent(x.id)
    const name=esc(x.title||x.name)
    return wrap(x,`<a class="sw-recent" href="${href}" title="${name}">
      <div class="sw-art">${artwork(ctx,kind,x)}</div><strong>${name}</strong>
      <small>${icon(categories[kind][1],14)} ${titles[kind]}</small></a>`,kind)
  }).join("")
  return cards?`<section class="sw-group"><h2>Recent</h2><div class="sw-cards">${cards}</div></section>`:""
}
export function bindRecent(el,ctx,graphs) {
  bindRows(el,ctx.all,p=>projectActions(ctx,p),"projects")
  for(const [kind,items] of [["research",graphs],["workflows",ctx.triggers]]) {
    bindRows(el,items,(x,row)=>resourceActions(ctx,kind,x,row.querySelector("a").hash),kind)
  }
}
