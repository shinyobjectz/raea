import { textOf, available, components } from "./model.js"

const separator="\n\n[Project page] "
export const turnInput=(asked,page,context)=>asked+separator+JSON.stringify(page)+"\n"+context
export function turnText(input=""){
  const i=input.indexOf(separator)
  if(i>=0)try{return {asked:input.slice(0,i),page:JSON.parse(input.slice(i+separator.length).split("\n")[0])}}catch{return {asked:input.slice(0,i),page:""}}
  return {asked:input,page:""}
}

// Keep chat turns separate from both page revisions and collaborative margin notes.
export function conversation(s){
  const {host,esc,icon,btn,markdown}=s
  const dock=host.querySelector(".pd-talk")
  const canArtifact=available(components,s.enabled).includes("artifact")
  const wave='<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M3 10v4m4.5-8v12M12 3v18m4.5-14v10M21 10v4"/></svg>'
  const toggle=host.querySelector('[data-pd="ideas"]')
  dock.innerHTML=`${s.follow?`<div class="pd-route">
    ${btn("discuss","Chat","pd-link")}${btn("direct","Give direction","pd-link")}</div>`:""}
    ${s.follow?`<div class="pd-guidance-title" hidden><small>Current project</small><strong>${esc(s.project.title)}</strong></div>`:""}
    <div class="pd-turns" role="log"></div>
    ${s.follow?`<div class="pd-guidance" hidden>
      <small>Send a change to the running project. The current step may restart.</small>
      <textarea aria-label="Project direction" placeholder="What should change?" rows="3" maxlength="8000"></textarea>
      <div role="status"></div>${btn("sendDirection","Send direction","pd-link")}</div>`:""}
    <div class="pd-target" hidden></div>
    <small class="pd-voice-state" role="status"></small>
    <div class="pd-line"><span class="pd-face">${s.assistant("")}</span>
      <textarea rows="1" class="pd-ask" aria-label="Project message" placeholder="Ask about this project…"></textarea>
      ${btn("voice",wave,"","Start voice chat")}${btn("ask",icon("arrow",19),"","Send")}
      ${btn("stop",icon("stop"),"","Stop response")}</div>`
  const $=q=>dock.querySelector(q)
  const input=$(".pd-ask"),log=$(".pd-turns"),target=$(".pd-target")
  const button=k=>$('[data-pd="'+k+'"]')
  let turns=[],working=false,recording=false,state="",context=null,queued="",disposed=false,session=0
  const draftKey=s.storageKey+":message"
  let remember=!!s.storageKey
  if(remember)try{input.value=sessionStorage.getItem(draftKey)||""}catch{remember=false}
  const sync=()=>{
    button("stop").hidden=!working
    button("ask").hidden=working||!input.value.trim()
    button("voice").setAttribute("aria-pressed",String(recording))
    button("voice").title=recording?"End voice chat":"Start voice chat"
    button("voice").setAttribute("aria-label",button("voice").title)
    toggle.setAttribute("aria-expanded",String(!dock.hidden))
    const activity=working?"thinking":state
    const mark=(el,next,label="")=>{
      if((el.dataset.state||"")===next)return
      el.dataset.state=next
      el.innerHTML=(next==="open"?icon("close",18):s.assistant(next))+label
    }
    toggle.title=dock.hidden?"Project chat":"Close project chat"
    toggle.setAttribute("aria-label",toggle.title)
    mark(toggle,!dock.hidden?"open":working?(turns.at(-1)?.answer?"replying":"thinking"):"","<span>Chat</span>")
    mark($(".pd-face"),recording?activity:"")
    $(".pd-voice-state").textContent=recording?({connecting:"Connecting…",listening:"Listening",speaking:"Speaking",muted:"Muted",thinking:"Thinking…"})[activity]||"":""
    if(!dock.hidden){input.style.height="auto";input.style.height=input.scrollHeight+"px"}
    if(remember)try{if(input.value)sessionStorage.setItem(draftKey,input.value);else sessionStorage.removeItem(draftKey)}
    catch{remember=false;s.toast("Your unsent message will be lost on refresh.")}
  }
  const draw=()=>{
    const stick=log.scrollTop+log.clientHeight>=log.scrollHeight-36
    const acrossPages=turns.some(t=>t.page!==turns[0].page)
    const entries=turns.map(({asked,answer,error,page},i)=>`<div class="pd-question" title="${esc(page)}">${acrossPages&&page&&page!==turns[i-1]?.page?`<small>${esc(page)}</small>`:""}<p>${esc(asked)}</p></div>
      ${answer?`<div class="pd-answer">${s.assistant(!dock.hidden&&working&&!recording&&i===turns.length-1?"replying":"")}<div><div class="md">${markdown(answer)}</div>${i===turns.length-1&&!working&&!error?`<div class="pd-actions">
      ${btn("insertDraft","Insert text","pd-link")}${canArtifact?btn("draftArtifact","As artifact","pd-link"):""}
      ${s.stage?btn("stage","Suggest edit","pd-link"):""}</div>`:""}</div></div>`:""}
      ${error?`<div role="alert">${esc(error)} ${btn("retry:"+i,"Copy to composer","pd-link")}</div>`:""}`)
    log.innerHTML=entries.join("")+(!dock.hidden&&working&&!recording&&!turns.at(-1)?.answer?`<div class="pd-answer" role="status">${s.assistant("thinking")}<small>Thinking…</small></div>`:"")
    if(stick)log.scrollTop=log.scrollHeight
    target.hidden=!context||!!s.follow&&!$(".pd-guidance").hidden
    target.innerHTML=context?`<span>${esc(context.quote||context.task)}</span>${btn("detach",icon("close"),"","Remove context")}`:""
    sync()
  }
  const update=(turn,text)=>{
    if(disposed||turn!==turns.at(-1)||!text||text===turn.answer)return
    const body=turn.answer&&log.querySelector(".pd-answer:last-child .md")
    turn.answer=text
    if(dock.hidden)return sync()
    if(!body)return draw()
    const stick=log.scrollTop+log.clientHeight>=log.scrollHeight-36
    body.innerHTML=markdown(text)
    if(stick)log.scrollTop=log.scrollHeight
  }
  const open=()=>{
    if(!dock.hidden)return
    s.notes?.close();s.content?.close();host.classList?.remove("pd-show-pages")
    dock.hidden=false
    draw()
    log.scrollTop=log.scrollHeight
    const restored=s.restore?.(updates=>{
      if(disposed)return
      const latest=updates.at(-1)
      if(working&&latest?.running&&turns.length===updates.length)return update(turns.at(-1),latest.answer)
      turns=updates.map(t=>({...turnText(t.asked),answer:t.answer,error:t.error}))
      working=!!updates.at(-1)?.running
      draw()
    })
    if(restored){
      input.readOnly=button("voice").disabled=true
      restored.catch(e=>s.toast(e.message)).finally(()=>{input.readOnly=button("voice").disabled=false})
    }
  }
  const mute=()=>{
    recording=false;session++;s.stopVoice()
    if(queued){input.value=[input.value,queued].filter(Boolean).join("\n");queued=""}
    draw()
  }
  const fold=()=>{
    if(dock.hidden)return
    const returnFocus=dock.contains?.(host.ownerDocument?.activeElement)
    dock.hidden=true;mute()
    if(returnFocus)toggle.focus()
  }
  const prompt=(question,selection=null)=>{
    if(input.value.trim()&&question)return open(),s.toast("Finish your current message first.")
    if(s.follow)route(false)
    context=selection
    input.value=question
    open();draw();input.focus()
  }
  const send=async (words=null)=>{
    open()
    const asked=(words??input.value).trim()
    if(!asked||input.readOnly)return
    if(working){
      if(words)queued=(queued+" "+words).trim()
      return
    }
    const fromSpeech=words!==null,call=session
    const scope=fromSpeech?null:context
    const page=s.page.title
    let pages=""
    for(const p of [s.page,...s.book.pages.filter(p=>p!==s.page)]){
      pages+=(pages?"\n\n":"")+p.title+"\n"+textOf(p.doc,s.views.describe)
      if(pages.length>=22000){pages=pages.slice(0,22000);break}
    }
    const details=[s.project.title,s.project.id,s.context?.(),scope?.quote,scope?.task,pages].filter(Boolean).join("\n\n")
    const turn={asked,page,quote:scope?.quote}
    if(!fromSpeech){input.value="";context=null}
    turns.push(turn);working=true;draw();log.scrollTop=log.scrollHeight
    try{
      turn.answer=await s.ask(turnInput(asked,page,details),text=>update(turn,text),fromSpeech?"voice":"text")
      if(!turn.answer)turn.error="No reply received."
      else if(recording&&session===call&&!queued)s.speak(turn.answer)
    }catch(e){turn.error=e.message}
    finally{
      working=false
      if(!disposed){
        draw()
        if(recording&&queued){const next=queued;queued="";void send(next)}
      }
    }
  }
  const voice=async()=>{
    if(recording)return mute()
    open()
    recording=true;state="connecting";draw()
    const call=++session
    try{
      await s.dictate(words=>{if(recording&&session===call)void send(words)},status=>{
        if(session!==call)return
        if(status==="error"){mute();s.toast("Voice disconnected. Try again.");return}
        state=status
        sync()
      })
    }catch(e){if(call===session){mute();throw e}}
  }
  input.onfocus=open;input.oninput=sync
  dock.onkeydown=e=>{
    if(e.key==="Escape"){e.preventDefault();fold()}
    if(e.target===input&&e.key==="Enter"&&!e.shiftKey&&!e.isComposing){e.preventDefault();void send()}
  }
  const guidance=$(".pd-guidance")
  let directing=false, allowed=false
  const route=on=>{
    if(!s.follow)return
    directing=on
    guidance.hidden=!on
    $(".pd-guidance-title").hidden=!on
    log.hidden=on
    $(".pd-line").hidden=on
    target.hidden=on||!context
    button("direct").setAttribute("aria-pressed",String(on))
    button("discuss").setAttribute("aria-pressed",String(!on))
    if(on)guidance.querySelector("textarea").focus()
  }
  const canDirect=on=>{
    allowed=on
    button("sendDirection").disabled=!on||guidance.querySelector("textarea").readOnly
    if(!on)guidance.querySelector("small").textContent="Work is paused. Check the project before sending a change."
    $(".pd-route").hidden=!on&&!directing&&!guidance.querySelector("textarea").value
  }
  if(s.follow)route(false)
  const direct=()=>{
    if(recording)mute()
    open()
    route(true)
  }
  const sendDirection=async()=>{
    const field=guidance.querySelector("textarea"), feedback=guidance.querySelector('[role="status"]')
    const text=field.value.trim()
    if(!allowed||field.readOnly)return
    if(!text){field.focus();return}
    field.readOnly=true
    feedback.textContent="Sending direction…"
    try{
      const p=await s.direct(text)
      if(disposed)return
      if(p?.status!=="working")throw Error("Work paused. Check the review before sending again.")
      field.value=""
      feedback.textContent="Direction sent to this project."
      const sent=document.createElement("div")
      sent.className="pd-sent-direction"
      sent.textContent=text
      guidance.querySelector("small").before(sent)
    }catch(e){feedback.textContent=e.message}
    finally{field.readOnly=false;button("sendDirection").disabled=!allowed}
  }
  const last=()=>turns.at(-1)
  return {fold,prompt,sync,canDirect,dispose(){disposed=true;mute()},actions:{
    direct,discuss:()=>{route(false);input.focus()},sendDirection,
    ideas:()=>{if(!dock.hidden)return fold();open();input.focus()},fold,ask:()=>send(),voice,
    stop:()=>{queued="";return s.stop()},detach:()=>{context=null;draw()},
    retry:i=>prompt(turns[i].asked),
    draftArtifact:()=>s.content.edit("html",null,last().answer.replace(/^```(?:html)?\s*|\s*```$/gi,"")),
    insertDraft:()=>{
      s.prose.insert(last().answer)
      fold()
    },
    stage:()=>{
      const t=last()
      s.modal("Suggest a change",`<p>Add this edit to your private review draft? You decide when to send it.</p>
        ${t.quote?`<blockquote>${esc(t.quote)}</blockquote>`:""}<div class="pd-prose">${markdown(t.answer)}</div>`,"Add to review draft",()=>{
        s.stage(t.quote,t.answer).catch(e=>s.toast(e.message))
      })
    }
  }}
}
