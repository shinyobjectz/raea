// A space's projects as a list, and the first thing the space shows. Each row says what the project is, what's in it
// and where it stands; starting one is the row at the top. A test's row draws its own matrix, small.
import { api, esc, boardGroup, statusWord } from "/base.js"
import { icon, dropdown, toast } from "/ui.js"
import { keyed } from "/keyed.js"
import { mediaCount } from "/inbox-event.js"
import { projectGroups, groupLabel } from "./project-groups.js"
import { more, wrap, bindMenu, projectActions, spaceActions } from "/space-actions.js"
import { preview, output } from "/space-document.js"
import { summary } from "/space-panels.js"
import { startProject } from "/space-settings.js"
import { chatURL, threadURL } from "./space-model.js"
import { arrange, contents } from "./matrix-model.js"
import { projectTest, testOpens, verdict } from "/space-matrix.js"
import { find, sorted, SORTS } from "./project-list.js"

const when = ms => new Date(ms).toLocaleDateString([],{month:"short",day:"numeric"})
let sort = "Status" // for as long as the page is open, in every space

function drawing(test,status) {
  const {cells,cols} = arrange(test,test), step = 10
  const squares = cells.flatMap((row,r)=>row.map((items,c)=>items.length ? `<rect x="${c*step}" y="${r*step}" width="8" height="8" rx="2" class="${status(items[0])}"/>` : "")).join("")
  const scale = Math.min(1,42/(cells.length*step),110/(cols.length*step))
  return `<svg class="fd-grid" aria-hidden="true" width="${cols.length*step*scale}" height="${cells.length*step*scale}" viewBox="0 0 ${cols.length*step} ${cells.length*step}">${squares}</svg>`
}
function standingWords(p,test,status) {
  if (p.status!=="needs_you") return statusWord(p.status)
  if (!test || p.waiting?.decides==="ack") return p.waiting?.decides==="ack" ? "For review" : statusWord(p.status)
  const left = test.items.filter(i=>status(i)==="review").length
  return left ? left+" to review" : "Ready to send"
}
function row(ctx,p,hit) {
  const {files,report} = output(p,ctx.events), test = projectTest(ctx,p), status = test && verdict(p)
  const about = hit?.line || (test ? contents(test) : [files.length>1 && mediaCount(files),p.status==="needs_you" && report?.summary?.trim().split("\n")[0] || summary(ctx,p)].filter(Boolean).join(" · "))
  const said = standingWords(p,test,status), url = threadURL(ctx.space,p)
  const cuts = testOpens(p) && hit?.cuts.length ? `<div class="fd-cuts">${hit.cuts.map(c=>`<a href="${url}?cut=${c.n}">${esc(c.name)}</a>`).join("")}</div>` : ""
  return `<div class="fd-item">${wrap(p,`<a class="fd-row" href="${url}">
    <span class="fd-pic">${preview(files[0])}</span>
    <span class="fd-what"><strong>${esc(p.title)}</strong><span title="${esc(about)}">${about===said ? "" : esc(about)}</span></span>
    ${test ? drawing(test,status) : ""}
    <span class="fd-state" data-group="${boardGroup(p)}"><b>${esc(said)}</b><time>${when(p.updated_at)}</time></span></a>`,"project")}${cuts}</div>`
}

export function spaceProjects(host,ctx) {
  const s = ctx.space, expanded = new Set()
  host.innerHTML = `<header class="sp-top fd-top">
      <button type="button" class="sp-mobile" data-list aria-label="Spaces">${icon("back",20)}</button>
      <button type="button" data-info title="Space info">${ctx.avatar(s,34)}<strong>${esc(s.name)}</strong></button>
      <label class="sp-search">${icon("search",16)}<input type="search" placeholder="Search inside these projects" aria-label="Search inside this space's projects"></label>
      <button type="button" class="fd-tool" data-sort>${icon("sort",17)}<span></span></button>
      <a class="fd-tool" href="${chatURL(s)}">${icon("chat",17)}<span>Chat</span></a>${more(s.name)}</header>
    <div class="sw-scroll fd-scroll"><form class="fd-new"><button aria-label="Start a project" title="Start a project">${icon("plus",20)}</button><input maxlength="200" autocomplete="off" placeholder="New project" aria-label="New project"></form>
      <div class="fd-list"></div><p class="sp-empty" hidden></p></div>`
  const q = x => host.querySelector(x), input = q(".sp-search input"), list = q(".fd-list")
  bindMenu(q(".fd-top"),()=>spaceActions(ctx,s))
  dropdown(q("[data-sort]"),()=>SORTS.map(label=>({label,checked:label===sort,onSelect:()=>{sort=label;draw()}})),{align:"end"})
  let meant = new Set(), asked = 0, timer
  function draw() {
    if (!host.isConnected) return
    const query = input.value.trim()
    const words = id => ctx.boards.find(w=>w.id===id)?.name ?? ""
    const hits = query ? find(s.items,query,p=>({test:projectTest(ctx,p),also:[words(p.from),ctx.clients.find(c=>c.id===p.client)?.name]})) : null
    const shown = sorted(s.items.filter(p=>!hits || hits.has(p.id) || meant.has(p.id)),sort)
    const {visible,folds} = projectGroups(shown,expanded,!!query)
    q("[data-sort] span").textContent = sort
    q("[data-sort]").setAttribute("aria-label","Sort by: "+sort)
    q(".fd-new").hidden = !!query
    keyed(list,visible.flatMap(p=>{
      const fold = folds.get(p.id)
      return [{key:p.id,html:row(ctx,p,hits?.get(p.id))},
        ...(fold ? [{key:p.id+":more",html:`<button type="button" class="fd-more" data-expand="${esc(p.id)}">${esc(groupLabel(fold))}</button>`}] : [])]
    }))
    for (const el of list.querySelectorAll(".fd-item>.sw-actions")) {
      if (el.bound) continue
      el.bound = true
      const id = el.dataset.key
      bindMenu(el,()=>projectActions(ctx,s.items.find(p=>p.id===id)))
    }
    const none = q(".sp-empty")
    none.hidden = !!visible.length
    none.textContent = query ? "Nothing found in this space" : "No projects yet"
  }
  input.oninput = ()=>{
    const query = input.value.trim(), turn = ++asked
    clearTimeout(timer)
    meant = new Set()
    draw()
    // then by meaning, as the account searches its projects
    if (query.length>2) timer = setTimeout(()=>api("/v1/search?scope=projects&q="+encodeURIComponent(query),{ws:ctx.ws}).then(r=>{
      if (turn!==asked) return
      meant = new Set((r.data ?? []).filter(x=>x.match).map(x=>x.id))
      draw()
    }).catch(()=>{}),250)
  }
  list.onclick = e=>{
    const id = e.target.closest("[data-expand]")?.dataset.expand
    if (!id) return
    expanded.has(id) ? expanded.delete(id) : expanded.add(id)
    draw()
  }
  q(".fd-new").onsubmit = e=>{
    e.preventDefault()
    startProject(ctx,s,e.target.elements[1].value.trim()).catch(e=>toast(e.message))
  }
  draw()
  return {draw,close:()=>{clearTimeout(timer);asked++}}
}
