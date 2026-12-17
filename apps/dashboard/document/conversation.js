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
  const {host,esc,icon,btn}=s
  const dock=host.querySelector(".pd-talk")
  const canArtifact=available(components,s.enabled).includes("artifact")
  const wave='<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M3 10v4m4.5-8v12M12 3v18m4.5-14v10M21 10v4"/></svg>'
  dock.innerHTML=`<div class="pd-chat" hidden>
    <div class="pd-between"><strong>Project chat</strong><span class="pd-chat-page"></span>
      ${btn("fold",icon("close"),"","Minimize conversation")}</div>
    <div class="pd-turns" role="log"></div><div class="pd-target" hidden></div></div>
    <div class="pd-line">${btn("ideas",s.assistant(""),"","Conversation history")}
      <textarea rows="1" class="pd-ask" aria-label="Project message" placeholder="Ask about this project…"></textarea>
      ${btn("voice",wave,"","Start voice chat")}${btn("ask",icon("arrow",19),"","Send")}
      ${btn("stop",icon("stop"),"","Stop response")}</div>`
  const $=q=>dock.querySelector(q)
  const chat=$(".pd-chat"),input=$(".pd-ask"),log=$(".pd-turns"),target=$(".pd-target")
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
    button("ideas").setAttribute("aria-expanded",String(!chat.hidden))
    const activity=working?"thinking":state
    const mark=button("ideas"),next=recording?activity:chat.hidden&&working?"thinking":""
    if((mark.dataset.state||"")!==next){
      mark.dataset.state=next
      mark.innerHTML=s.assistant(next)
    }
    $(".pd-chat-page").textContent=recording?({connecting:"Connecting…",listening:"Listening",speaking:"Speaking",muted:"Muted",thinking:"Thinking…"})[activity]||"":s.page?.title||""
    input.style.height="auto";input.style.height=input.scrollHeight+"px"
    if(remember)try{if(input.value)sessionStorage.setItem(draftKey,input.value);else sessionStorage.removeItem(draftKey)}
    catch{remember=false;s.toast("Your unsent message will be lost on refresh.")}
  }
  const draw=()=>{
    const stick=log.scrollTop+log.clientHeight>=log.scrollHeight-36
    const entries=turns.map(({asked,answer,error,page},i)=>`<div class="pd-question"><small>${esc(page)}</small><p>${esc(asked)}</p></div>
      ${answer?`<div class="pd-answer">${s.assistant(working&&!recording&&i===turns.length-1?"replying":"")}<div><p>${esc(answer)}</p>${i===turns.length-1&&!working?`<div class="pd-actions">
      ${btn("insertDraft","Insert text","pd-link")}${canArtifact?btn("draftArtifact","As artifact","pd-link"):""}
      ${s.stage?btn("stage","Suggest edit","pd-link"):""}</div>`:""}</div></div>`:""}
      ${error?`<div role="alert">${esc(error)} ${btn("retry:"+i,"Copy to composer","pd-link")}</div>`:""}`)
    log.innerHTML=entries.join("")+(working&&!recording&&!turns.at(-1)?.answer?`<div class="pd-answer" role="status">${s.assistant("thinking")}<small>Thinking…</small></div>`:"")||"<small>Talk through an idea or ask for a draft using this project’s pages.</small>"
    if(stick)log.scrollTop=log.scrollHeight
    target.hidden=!context
    target.innerHTML=context?`<span>${esc(context.quote||context.task)}</span>${btn("detach",icon("close"),"","Remove context")}`:""
    sync()
  }
  const open=()=>{
    if(!chat.hidden)return
    chat.hidden=false
    draw()
    log.scrollTop=log.scrollHeight
    const restored=s.restore?.(updates=>{
      if(disposed)return
      turns=updates.map(t=>({...turnText(t.asked),answer:t.answer,error:t.error}))
      working=!!updates.at(-1)?.running
      draw()
    })
    if(restored){
      input.readOnly=true
      restored.catch(e=>s.toast(e.message)).finally(()=>{input.readOnly=false})
    }
  }
  const mute=()=>{
    recording=false;session++;s.stopVoice()
    if(queued){input.value=[input.value,queued].filter(Boolean).join("\n");queued=""}
    draw()
  }
  const fold=()=>{chat.hidden=true;mute()}
  const prompt=(question,selection=null)=>{
    if(input.value.trim()&&question)return open(),s.toast("Finish your current message first.")
    context=selection
    input.value=question
    open();draw();input.focus()
  }
  const send=async (words=null)=>{
    open()
    const asked=(words??input.value).trim()
    if(!asked)return
    if(working){
      if(words)queued=(queued+" "+words).trim()
      return
    }
    const fromSpeech=words!==null,call=session
    const scope=fromSpeech?null:context
    const page=s.page.title
    const pages=[s.page,...s.book.pages.filter(p=>p!==s.page)].map(p=>p.title+"\n"+textOf(p.doc,s.views.describe)).join("\n\n").slice(0,22000)
    const details=[s.project.title,s.project.id,s.context?.(),scope?.quote,scope?.task,pages].filter(Boolean).join("\n\n")
    const turn={asked,page,quote:scope?.quote}
    if(!fromSpeech){input.value="";context=null}
    turns.push(turn);working=true;draw();log.scrollTop=log.scrollHeight
    try{
      turn.answer=await s.ask(turnInput(asked,page,details))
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
    if(e.key==="Escape"){e.preventDefault();fold();input.blur()}
    if(e.target===input&&e.key==="Enter"&&!e.shiftKey&&!e.isComposing){e.preventDefault();void send()}
  }
  const last=()=>turns.at(-1)
  return {fold,prompt,sync,dispose(){disposed=true;mute()},actions:{
    ideas:()=>{if(!chat.hidden)return fold();open();input.focus()},fold,ask:()=>send(),voice,
    stop:()=>{queued="";return s.stop()},detach:()=>{context=null;draw()},
    retry:i=>prompt(turns[i].asked),
    draftArtifact:()=>s.content.edit("html",null,last().answer.replace(/^```(?:html)?\s*|\s*```$/gi,"")),
    insertDraft:()=>{
      const paragraphs=last().answer.split("\n").map(text=>text?{type:"paragraph",content:[{type:"text",text}]}:{type:"paragraph"})
      s.editor.chain().focus().insertContentAt(s.editor.state.selection.to,paragraphs).run()
      fold()
    },
    stage:()=>{
      const t=last()
      s.modal("Suggest a change",`<p>Add this edit to your private review draft? You decide when to send it.</p>
        ${t.quote?`<blockquote>${esc(t.quote)}</blockquote>`:""}<p>${esc(t.answer)}</p>`,"Add to review draft",()=>{
        s.stage(t.quote,t.answer).catch(e=>s.toast(e.message))
      })
    }
  }}
}
