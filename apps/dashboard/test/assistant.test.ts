import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { assistant, colourOf, replyActivity, spaceColor } from "../assistant/index.js"
import { conversation } from "../document/conversation.js"
import { page } from "../document/model.js"

test("a space keeps its color across renames and the standalone cat uses the original red",()=>{
  const space={id:"room-42",name:"Sketchbook"}
  expect(spaceColor(space)).toBe(colourOf({seed:space.id})[0])
  expect(spaceColor({...space,name:"Edited"})).toBe(spaceColor(space))
  expect(spaceColor({...space,color:"#12abCD"})).toBe("#12abCD")
  expect(spaceColor(null)).toBe("#f52e46")
  expect(assistant('red" onload="bad')).not.toContain("onload")
})

test("only a current reply has motion, never a tool in history, an emotion or a finished turn",()=>{
  const text={output:[{type:"message"}]}
  for (const status of ["completed","cancelled","failed","incomplete",undefined])
    expect(replyActivity({...text,status})).toBe("")
  expect(replyActivity({status:"queued"})).toBe("thinking")
  expect(replyActivity({status:"in_progress",output:[{type:"mcp_call"}]})).toBe("thinking")
  expect(replyActivity({...text,status:"in_progress"})).toBe("replying")
  for(const state of ["","muted","connecting","happy","off"])
    expect(assistant(null,32,state)).not.toContain("activity=")
})

test("streamed text updates the bubble independently of the conversation and its avatar",()=>{
  const chat=readFileSync(import.meta.dir+"/../space-chat.js","utf8")
  expect(chat).toContain("turn===turns.at(-1)")
  expect(chat).toContain('data-stream')
  expect(chat).toMatch(/setHtml\(stream,/)
})

test("the project composer avatar carries voice activity, returns to still on fold and ignores late microphone events",async()=>{
  const nodes=new Map()
  const node=(key:string)=>{
    if(!nodes.has(key))nodes.set(key,{hidden:true,value:"",style:{},dataset:{},focus(){},querySelector:node,setAttribute(){}})
    return nodes.get(key)
  }
  let heard:(s:string)=>void, status:(s:string)=>void, finish:(s:string)=>void
  const current=page("Ideas")
  const {actions}=conversation({host:node("host"),project:{title:"Sample"},page:current,book:{pages:[current]},views:{},
    icon:String,esc:String,btn:String,markdown:String,assistant:(activity:string)=>assistant(null,32,activity),
    dictate:(send:typeof heard,onState:typeof status)=>{heard=send;status=onState},
    ask:()=>new Promise<string>(resolve=>{finish=resolve}),speak(){},stopVoice(){}})
  await actions.voice()
  const mark=node(".pd-face"), log=node(".pd-turns")
  status!("listening")
  expect(mark.innerHTML).toContain('activity="listening"')
  heard!("Draft a title")
  expect(mark.innerHTML).toContain('activity="thinking"')
  expect(log.innerHTML).not.toContain("activity=")
  finish!("Cloud Atlas")
  await Promise.resolve()
  status!("speaking")
  expect(mark.innerHTML).toContain('activity="speaking"')
  expect(log.innerHTML).toContain("Cloud Atlas")
  expect(log.innerHTML).not.toContain("activity=")
  actions.fold()
  status!("listening")
  expect(mark.innerHTML).toBe(assistant(null,32))
})

test("space identity stays separate from the assistant in the conversation",()=>{
  const source=(file:string)=>readFileSync(import.meta.dir+"/../"+file+".js","utf8")
  const spaces=source("spaces"), chat=source("space-chat")
  expect(spaces).not.toContain("/assistant/index.js")
  expect(spaces).toContain("clientMark(s.client,size)")
  expect(spaces).toContain("sp-avatar sp-general")
  expect(chat).toMatch(/data-info[^>]*>\$\{ctx\.avatar\(/)
  expect(chat).toMatch(/class="sp-welcome">\$\{ctx\.avatar\(/)
  expect(source("space-panels")).toMatch(/class="sp-contact">\$\{ctx\.avatar\(/)
  expect(chat).toMatch(/class="sp-reply"[^>]*>\$\{assistant\(/)
})
