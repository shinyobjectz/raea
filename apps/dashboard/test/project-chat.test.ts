import { expect, mock, test } from "bun:test"
import { readFileSync } from "node:fs"
import { conversation } from "../document/conversation.js"
import { page } from "../document/model.js"

import { timeTurn } from "../chat-timing.js"

mock.module("/base.js",()=>({esc:Bun.escapeHTML}))
const {mdx}=await import("../chat-markdown.js")

function setup(){
  const nodes=new Map()
  const node=(key:string)=>{
    if(!nodes.has(key))nodes.set(key,{hidden:true,value:"",style:{},dataset:{},innerHTML:"",focus(){},querySelector:node,setAttribute(){}})
    return nodes.get(key)
  }
  const current=page("Overview")
  let reply:(answer:string)=>void, finish:(text:string)=>void
  const chat=conversation({host:node("host"),project:{title:"Notes"},page:current,book:{pages:[current]},views:{},
    icon:String,esc:String,btn:String,assistant:String,markdown:mdx,stopVoice(){},
    ask:(_text:string,update:typeof reply)=>new Promise<string>(resolve=>{reply=update;finish=resolve})})
  return {chat,node,current,send(){
    chat.actions.ideas()
    node(".pd-ask").value="Which opening?"
    const done=chat.actions.ask()
    return {reply,finish,done}
  }}
}

test("the first formatted words appear before the agent finishes and survive closing the panel",async()=>{
  const {chat,node,send}=setup()
  const {reply,finish,done}=send()
  reply("**Morning**")
  const log=node(".pd-turns")
  expect(log.innerHTML).toContain("<strong>Morning</strong>")
  chat.fold()
  expect(node(".pd-talk").hidden).toBe(true)
  finish("**Morning** light")
  await done
  chat.actions.ideas()
  expect(log.innerHTML).toContain("<strong>Morning</strong> light")
  expect(node(".pd-talk").hidden).toBe(false)
})
test("one chat control opens and closes the conversation without another heading",async()=>{
  const {chat,node,current,send}=setup()
  const toggle=node('[data-pd="ideas"]'),dock=node(".pd-talk"),log=node(".pd-turns")
  const first=send()
  expect(dock.innerHTML).not.toMatch(/pd-between|pd-chat-page|Project chat|fold/)
  expect(toggle.title).toBe("Close project chat")
  first.finish("One")
  await first.done
  chat.actions.ideas()
  expect(dock.hidden).toBe(true)
  expect(toggle.title).toBe("Project chat")
  const next=send()
  next.finish("Two")
  await next.done
  expect(log.innerHTML).not.toContain("<small>Overview")
  current.title="Script"
  chat.actions.ideas()
  const third=send()
  third.finish("Three")
  await third.done
  expect(log.innerHTML).toContain("<small>Script</small>")
  expect(log.innerHTML.match(/<small>Overview/g)).toHaveLength(1)
  dock.onkeydown({key:"Escape",preventDefault(){}})
  expect(dock.hidden).toBe(true)
})
test("project chat and editor share the row with the other project panels",()=>{
  const source=readFileSync(import.meta.dir+"/../document/index.js","utf8")
  expect(source).toMatch(/<\/article><\/div><\/div>\s*<section class="pd-talk"[^>]*hidden/)
  expect(source).toContain('btn("ideas"')
  expect(readFileSync(import.meta.dir+"/../document.css","utf8")).not.toMatch(/\.pd-talk\s*\{[^}]*position:absolute/)
})
test("chat renders indented headings, tables and quoted prose and escapes raw HTML",()=>{
  const html=mdx("   # Title\n\n> Read [the notes](https://example.org)\n\n| Film | Day |\n| --- | --- |\n| 1 | Wed |\n\n<img src=x> [x](javascript:test)")
  expect(html).toContain("<h2>Title</h2>")
  expect(html).toContain('<blockquote><p>Read <a href="https://example.org"')
  expect(html).toContain("<td>Wed</td>")
  expect(html).not.toMatch(/<img|href="javascript/)
  expect(mdx(">".repeat(5000)+"<script>")).not.toContain("<script>")
})
test("turn timing omits message content, reasoning, hidden answers and acknowledgements",()=>{
  let frame:(()=>void)|undefined,now=0
  const measures:any[]=[]
  const clock={now:()=>now,measure:(name:string,entry:any)=>measures.push({name,...entry.detail})}
  const body={isConnected:true,textContent:"Private",closest:()=>null,getBoundingClientRect:()=>({height:16,top:10,bottom:26})}
  const browser={document:{hidden:false,removeEventListener(){}},performance:clock,innerHeight:40,
    requestAnimationFrame:(f:()=>void)=>{frame=f;return 1}}
  const timing=timeTurn("project","voice",()=>body,browser)
  now=10
  const item={type:"message",content:[{text:"Private"}]}
  const turn={id:"r",status:"in_progress",output:[{...item,type:"reasoning"},{...item,phase:"commentary"}]}
  timing.observe(turn)
  expect(frame).toBeUndefined()
  now=20
  turn.output.push({...item,phase:"final_answer"})
  timing.observe(turn)
  frame!()
  now=35
  turn.status="completed"
  timing.finish(turn)
  timing.finish(turn)
  expect(measures).toEqual([{name:"raea.chat.turn",surface:"project",mode:"voice",responseId:"r",createdMs:10,firstVisibleMs:20,totalMs:35,status:"completed"}])
  browser.document.hidden=true
  timeTurn("project","text",()=>body,browser).finish(turn)
  expect(measures[1].firstVisibleMs).toBeNull()
})
