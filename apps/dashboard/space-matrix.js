// A project that tests cuts against each other, opened as the matrix they make: the grid to find a cut or a whole
// column of them, the cut playing beside it. Comments and approvals are the review's own unsent feedback
// (notes.js), and the review sends them: this page never decides for the project.
import { esc } from "/base.js"
import { icon } from "/ui.js"
import { createPlayer, fmt } from "/player.js"
import { noteStore } from "/notes.js"
import { reviewKey } from "/review.js"
import { thumbImg } from "/thumbs.js"
import { setHtml } from "/keyed.js"
import { more, bindMenu, projectActions } from "/space-actions.js"
import { backLink } from "/space-navigation.js"
import { threadURL } from "./space-model.js"
import { output } from "/space-document.js"
import { testOf, arrange, inside, standing, approve, STATUSES } from "./matrix-model.js"

/** the test a project's newest cuts make, or null. A project at work opens on its work instead. */
export const projectTest = (ctx,p) => testOf(output(p,ctx.events).files)
export const testOpens = p => !["working","queued","draft"].includes(p.status)
export const verdict = p => standing(p,noteStore(reviewKey(p)))

const same = (a,b) => JSON.stringify(Object.entries(a).sort())===JSON.stringify(Object.entries(b).sort())
const views = new Map() // project -> what's on, for as long as the page is open

export function matrixPage(host,ctx,project,wanted) {
  let p = project, test = projectTest(ctx,p), scope = null, open = null, player
  let view = views.get(p.id) ?? {on:test.on,hide:{}}
  const store = noteStore(reviewKey(p))
  const decides = () => p.status==="needs_you" && p.waiting?.decides!=="ack"
  let status = standing(p,store)
  let current = test.items.find(i=>i.n===wanted) ?? test.items.find(i=>status(i)==="review") ?? test.items[0]
  const tone = key => "tm-"+(key==="Status" ? "s" : test.axes.findIndex(a=>a.key===key)%5)
  const picked = grid => !scope ? [] : grid.items.filter(i=>inside(i,scope,status))
  const nameOf = place => Object.entries(place).map(([k,v])=>[...test.axes,STATUSES].find(a=>a.key===k).values.find(x=>x.id===v).name).join(" · ")

  host.classList.add("tm")
  host.innerHTML = `<div class="sp-bar">${backLink(threadURL(ctx.space),ctx.space.name)}<strong class="sp-flex" title="${esc(p.title)}">${esc(p.title)}</strong>
      <a href="${threadURL(ctx.space,p)}?document">Brief</a><button type="button" class="tm-send"></button>${more(p.title)}</div>
    <div class="tm-body"><div class="tm-scroll"></div>
      <section class="tm-side" aria-label="Cut"><div class="tm-nav"><button type="button" data-step="-1" title="Previous" aria-label="Previous">${icon("back",18)}</button>
        <strong></strong><button type="button" data-step="1" title="Next" aria-label="Next">${icon("chev",18)}</button></div>
        <div class="tm-stage"></div><button type="button" class="tm-approve"></button>
        <div class="tm-notes"></div>
        <form class="tm-say"><input maxlength="600" autocomplete="off"><button aria-label="Add comment" title="Add comment">${icon("arrow-up",17)}</button></form></section></div>
    <div class="tm-pop" role="dialog" aria-label="Filter" hidden></div>`
  const q = s => host.querySelector(s)
  bindMenu(q(".sp-bar"),()=>projectActions(ctx,p,"document"))

  function gridHtml(grid) {
    const H = grid.levels.length, chosen = picked(grid)
    const head = (key,value,place,area,extra="") => `<button type="button" class="tm-head ${tone(key)} ${extra}" style="grid-area:${area}" data-place="${esc(JSON.stringify(place))}" aria-pressed="${!!scope && same(scope,place)}">
      <b>${esc(value.name).replace(/ (\d+)$/,"&nbsp;$1")}</b>${value.about ? `<small>${esc(value.about)}</small>` : ""}</button>`
    const changed = Object.keys(view.hide).length>0 || view.on.join()!==test.axes.map(a=>a.key).filter(k=>test.on.includes(k)).join()
    let html = `<div class="tm-corner" style="grid-area:1/1/2/${H+1}"><button type="button" class="tm-head tm-s" data-place="{}" aria-pressed="${!!scope && !Object.keys(scope).length}"><b>Everything <span>${grid.items.length}</span></b></button>
      <button type="button" class="tm-filter" aria-label="Filter" title="Filter" aria-expanded="${!!open}">${icon("filter",18)}${changed ? "<i></i>" : ""}</button></div>`
    grid.cols.forEach((c,x)=>{
      if (!c) return
      const cut = grid.column.key==="Hook" && grid.items.find(i=>i.at.Hook===c.id)
      html += `<div class="tm-col" style="grid-area:1/${H+1+x}">${cut ? thumbImg(cut.file.src,cut.file.kind) : ""}${head(grid.column.key,c,{[grid.column.key]:c.id},"auto")}</div>`
    })
    grid.levels.forEach((a,l)=>{
      const upTo = r => Object.fromEntries(grid.levels.slice(0,l+1).map(k=>[k.key,grid.rows[r][k.key]]))
      for (let r=0,n;r<grid.rows.length;r+=n) {
        n = 1
        while (grid.rows[r+n] && same(upTo(r),upTo(r+n))) n++
        html += head(a.key,a.values.find(v=>v.id===grid.rows[r][a.key]),upTo(r),`${2+r}/${l+1}/${2+r+n}/${l+2}`)
      }
    })
    grid.cells.forEach((row,r)=>row.forEach((items,x)=>{
      if (!items.length) return
      html += `<div class="tm-block${items.length>1 ? " tm-many" : ""}" style="grid-area:${2+r}/${H+1+x}">${items.map(i=>{
        const s = status(i), word = STATUSES.values.find(v=>v.id===s).name
        return `<button type="button" class="tm-cell ${s}${chosen.includes(i) ? " in" : ""}" data-n="${i.n}" ${i===current ? 'aria-current="true"' : ""} aria-label="${esc(i.name)}, ${word}" title="${esc(i.name)}">${s==="approved" ? icon("check",17) : i.n}</button>`
      }).join("")}</div>`
    }))
    return `<div class="tm-grid" style="--rows:${grid.rows.length};grid-template-columns:repeat(${H},minmax(64px,auto)) repeat(${grid.cols.length},minmax(var(--col),1fr))">${html}</div>`
  }
  function popHtml() {
    return test.axes.map(a=>{
      const on = view.on.includes(a.key)
      return `<div class="${tone(a.key)}"><button type="button" role="switch" aria-checked="${on}" data-axis="${esc(a.key)}">${esc(a.key)}<i></i></button>${on ? `<p>${a.values.map(v=>`<button type="button" data-of="${esc(a.key)}" data-value="${esc(v.id)}" aria-pressed="${!view.hide[a.key]?.includes(v.id)}">${esc(v.name)}</button>`).join("")}</p>` : ""}</div>`
    }).join("")
  }
  function stage() {
    const box = q(".tm-stage")
    if (box.dataset.src===current.id) return
    box.dataset.src = current.id
    if (current.file.kind==="video") {
      const playing = player && !player.paused
      if (!player) { box.replaceChildren(); const el = document.createElement("div"); box.append(el); player = createPlayer(el,{}) }
      player.load(current.file.src)
      playing ? player.play() : player.pause()
    } else {
      player?.destroy(); player = null
      box.innerHTML = `<img src="${esc(current.file.src)}" alt="${esc(current.name)}">`
    }
  }
  function draw() {
    if (!host.isConnected) return
    status = standing(p,store)
    const grid = arrange(test,view,status)
    if (!grid.items.includes(current)) current = grid.items[0]
    const chosen = picked(grid), group = chosen.length ? chosen : grid.items, at = group.indexOf(current)
    // what a button or a comment is about: the column, row or everything picked, else the cut
    const about = chosen.length ? chosen : [current], ready = about.every(i=>status(i)==="approved")
    setHtml(q(".tm-scroll"),gridHtml(grid))
    setHtml(q(".tm-pop"),popHtml())
    q(".tm-nav strong").textContent = current.name
    q('[data-step="-1"]').disabled = at<1
    q('[data-step="1"]').disabled = at<0 || at>=group.length-1
    const yes = q(".tm-approve")
    yes.hidden = !decides()
    yes.setAttribute("aria-pressed",ready)
    setHtml(yes,ready ? icon("check",16)+"Approved" : about.length>1 ? "Approve "+about.length : "Approve")
    const send = q(".tm-send")
    send.hidden = p.status==="draft"
    send.classList.toggle("tm-ready",decides() && store.notes.length>0)
    send.textContent = decides() && store.notes.length ? "Send feedback" : "Review"
    const notes = store.notes.filter(n=>!n.approved && (n.cuts ? n.cuts.includes(current.id) : n.file==null || n.file===current.id))
    setHtml(q(".tm-notes"),notes.map(n=>`<div><p>${n.file==null ? `<b>${esc(n.where || "Everything")}</b>` : n.t ? `<button type="button" data-time="${n.t}">${fmt(n.t)}</button>` : ""}${esc(n.text)}</p><button type="button" data-remove="${esc(n.id)}" aria-label="Delete comment" title="Delete comment">${icon("close",13)}</button></div>`).join(""))
    const say = q(".tm-say")
    say.hidden = !decides()
    say.firstElementChild.placeholder = "Comment on "+(!chosen.length ? current.name : Object.keys(scope).length ? nameOf(scope) : "everything")
    say.firstElementChild.setAttribute("aria-label",say.firstElementChild.placeholder)
    stage()
    return {grid,group,about}
  }
  const close = () => { if (open) { open = null; q(".tm-pop").hidden = true; q(".tm-filter")?.setAttribute("aria-expanded","false") } }
  const show = next => { view = next; views.set(p.id,view); if (scope && Object.keys(scope).some(k=>k!=="Status" && !view.on.includes(k))) scope = null; draw() }
  function flip(key) {
    const {[key]:_,...hide} = view.hide
    show({hide,on:test.axes.map(a=>a.key).filter(k=>k===key ? !view.on.includes(k) : view.on.includes(k))})
  }
  host.onclick = e=>{
    const b = e.target.closest("button")
    if (!b || !host.contains(b)) return
    const d = b.dataset
    if (b.classList.contains("tm-filter")) {
      if (open) return close()
      const r = b.getBoundingClientRect(), pop = q(".tm-pop"), box = host.getBoundingClientRect()
      open = b
      pop.hidden = false
      pop.style.left = Math.max(12,Math.min(r.left-box.left,box.width-pop.offsetWidth-12))+"px"
      pop.style.top = r.bottom-box.top+8+"px"
      pop.style.maxHeight = box.bottom-r.bottom-20+"px"
      b.setAttribute("aria-expanded","true")
    } else if (d.place) {
      const place = JSON.parse(d.place)
      scope = scope && same(scope,place) ? null : place
      const {group} = draw()
      if (scope && !group.includes(current)) { current = group[0]; draw() }
    } else if (d.n) {
      current = test.items[d.n-1]
      if (scope && !inside(current,scope,status)) scope = null
      draw()
    } else if (d.step) {
      const {group} = draw()
      current = group[group.indexOf(current)+Number(d.step)] ?? current
      draw()
    } else if (d.axis) flip(d.axis)
    else if (d.of) {
      const had = view.hide[d.of] ?? [], now = had.includes(d.value) ? had.filter(v=>v!==d.value) : [...had,d.value]
      const {[d.of]:_,...hide} = view.hide
      if (now.length===test.axes.find(a=>a.key===d.of).values.length) return flip(d.of)
      show({...view,hide:now.length ? {...hide,[d.of]:now} : hide})
    } else if (b.classList.contains("tm-approve")) {
      const {about} = draw()
      approve(test,store,about.map(i=>i.id),!about.every(i=>status(i)==="approved"))
      draw()
    } else if (d.remove) { store.remove(d.remove); draw() }
    else if (d.time) player?.seek(Number(d.time))
    else if (b.classList.contains("tm-send")) ctx.review(p,store.notes.length ? null : current.file.src)
  }
  host.ondblclick = e=>{ if (e.target.closest("[data-n]")) ctx.review(p,current.file.src) }
  q(".tm-say").onsubmit = e=>{
    e.preventDefault()
    const input = e.target.firstElementChild, text = input.value.trim()
    if (!text) return
    const {about} = draw()
    // asking for a change takes the approval back
    approve(test,store,about.map(i=>i.id),false)
    if (scope) {
      const where = Object.keys(scope).length ? nameOf(scope) : ""
      store.add(null,null,text,{cuts:about.map(i=>i.id),...(where && {where,place:where})})
    } else store.add(current.id,player?.time ?? 0,text)
    input.value = ""
    draw()
  }
  const away = e=>{ if (open && !e.target.closest?.(".tm-pop,.tm-filter")) close() }
  const keys = e=>{
    if (e.key==="Escape" && open) { e.preventDefault(); return close() }
    if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.("input,textarea,[role=slider],[role=menu],dialog") || !["ArrowLeft","ArrowRight"].includes(e.key)) return
    q(`[data-step="${e.key==="ArrowLeft" ? -1 : 1}"]`)?.click()
  }
  document.addEventListener("pointerdown",away)
  document.addEventListener("keydown",keys)
  draw()
  return {
    update(next) {
      const now = next && testOpens(next) && projectTest(ctx,next)
      // back at work, or a different round of cuts: opened again rather than changed under the person
      if (!now || reviewKey(next)!==reviewKey(p)) return ctx.redraw()
      p = next; test = now
      current = test.items.find(i=>i.id===current.id) ?? test.items[0]
      draw()
    },
    close() {
      document.removeEventListener("pointerdown",away)
      document.removeEventListener("keydown",keys)
      host.onclick = host.ondblclick = null
      player?.destroy()
    },
  }
}
