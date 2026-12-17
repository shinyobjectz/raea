import { esc, state } from "/base.js"
import { icon } from "/ui.js"
import { leave, visit } from "/app.js"
import { returnPath } from "/workspace-path.js"

export function backLink(parent,label) {
  const href=parent ? returnPath(state.ws,history.state,parent) : "#/spaces"
  const title=!parent ? "Spaces" : href===parent && label ? "Back to "+label : "Back"
  return `<a class="sw-back${parent?"":" sw-mobile"}" data-return href="${esc(href)}" aria-label="${esc(title)}" title="${esc(title)}">${icon("back",20)}</a>`
}

// Keep ordinary anchors for copying, new tabs and open-in-background.
export function follow(e) {
  if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return false
  const a=e.target.closest('a[href^="#/"]')
  if (!a || a.hasAttribute("download") || a.target && a.target!=="_self" || a.closest("[contenteditable]")) return false
  e.preventDefault()
  if (a.hasAttribute("data-return")) {
    if (a.classList.contains("sw-mobile")) spacesList()
    else leave(a.hash)
  } else if (location.hash!==a.hash) visit(a.hash)
  return true
}

export function spacesList() {
  leave("#/spaces",history.state?.under==="#/spaces")
}

// Remember view state only for this mounted workspace. No media, drafts or search terms in history.
export function remember(ctx,arg,panel) {
  const find=selector=>ctx.root.querySelector(selector)
  const positions=ctx.positions ??= new Map()
  const sections=()=>[...ctx.root.querySelectorAll(".sp-paper details")]
  if (ctx.position) {
    const stream=find(".sp-stream")
    positions.set(ctx.position,{
      room:ctx.space?.id,side:ctx.side,project:find(".sp-side input")?.value,
      query:find(".sp-work .sp-search input")?.value,
      top:find(".sw-scroll,.sp-paper")?.scrollTop,
      expanded:sections().map(el=>el.open),
      sideTop:find(".sp-tools,.sp-found")?.scrollTop,
      chat:stream && stream.scrollHeight-stream.clientHeight-stream.scrollTop,
    })
    if (positions.size>32) positions.delete(positions.keys().next().value)
  }
  const key=ctx.position=JSON.stringify([history.state?.i,arg])
  const at=positions.get(key)
  if (!at) return
  positions.delete(key)
  return ()=>{
    if (!ctx.alive() || key!==ctx.position || at.room!==ctx.space?.id) return
    if (at.side && ctx.chat) panel(ctx,at.side)
    sections().forEach((el,i)=>{if(at.expanded[i])el.open=true})
    for (const [selector,value] of [[".sp-side input",at.project],[".sp-work .sp-search input",at.query]]) {
      const input=find(selector)
      if (!value || !input || input.value===value) continue
      input.value=value
      input.dispatchEvent(new Event("input"))
    }
    const stream=find(".sp-stream")
    if (stream && at.chat>0) stream.scrollTop=stream.scrollHeight-stream.clientHeight-at.chat
    for(const [selector,top] of [[".sw-scroll,.sp-paper",at.top],[".sp-tools,.sp-found",at.sideTop]]) {
      const el=find(selector)
      if (top && el) el.scrollTop=top
    }
  }
}
