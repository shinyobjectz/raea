import { icon } from "/ui.js"
import { floating, tookEscape } from "/sheet.js"

// Notes are part of the draft as soon as they are typed. They never take part
// in the search for folders or replace an attached or pasted brief.
export function projectNotes(id, value, touch) {
  const button=document.createElement("button")
  button.type="button"
  button.className="sh-alt"
  button.setAttribute("aria-haspopup","dialog")
  button.setAttribute("aria-controls",id)
  button.setAttribute("aria-expanded","false")
  const panel=document.createElement("div")
  panel.id=id
  panel.className="brf-notes"
  panel.setAttribute("role","dialog")
  panel.setAttribute("aria-label","Project notes")
  panel.innerHTML=`<label for="${id}-text">Project notes</label><button type="button" class="sh-btn sm ghost">Done</button>
    <textarea id="${id}-text" class="sh-in" rows="5" placeholder="What should the agent change, skip or emphasize?"></textarea>
    <small>These notes take priority over the brief.</small>`
  const pop=floating(button,panel)
  const input=panel.querySelector("textarea")
  input.value=value || ""
  const get=()=>input.value.trim()
  const draw=()=>button.innerHTML=icon(get()?"edit":"plus",15)+(get()?"Edit notes":"Add notes")
  draw()
  input.oninput=()=>{draw();touch?.()}
  const close=(focus=false)=>{
    pop.hide()
    button.setAttribute("aria-expanded","false")
    if(focus)button.focus()
  }
  const outside=e=>{if(pop.on && !panel.contains(e.target) && !button.contains(e.target))close()}
  const listeners=new AbortController()
  for(const event of ["pointerdown","focusin"])document.addEventListener(event,outside,{capture:true,signal:listeners.signal})
  button.onclick=()=>{
    if(pop.on)return close()
    pop.show()
    button.setAttribute("aria-expanded","true")
    input.focus()
  }
  panel.querySelector("button").onclick=()=>close(true)
  panel.onkeydown=e=>{
    if(e.key==="Escape"){e.preventDefault();tookEscape();close(true)}
    if(e.key==="Tab" && !e.shiftKey && e.target===input){e.preventDefault();close(true)}
  }
  return {button,get,dispose(){listeners.abort();pop.remove()}}
}
