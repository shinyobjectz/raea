import {expect,test} from "bun:test"
import {projectContext} from "../source-draft.js"
import {activity} from "../space-launch.js"
import {creative, draftCuts, playDraft} from "../document/production.js"

test("new observations animate a long-running project without revealing commands",()=>{
  const p={status:"working",updated_at:1000,activity:{at:340000,phase:"footage"}}
  expect(activity(p,null,350000)).toMatchObject({at:340000,animate:true,title:"Reviewing footage"})
  expect(activity({...p,activity:{...p.activity,phase:"secret text"}},null,350000)?.title).toBe("Work in progress")
  expect(activity({...p,status:"needs_you"},null,350000)).toBeNull()
})
test("a brief builds from actual decisions and groups repeated hooks without publishing the prompt",()=>{
  const p={input:"First size: 9:16  (the studio)\n\n## Metadata\nPrivate\n\nSent with it:\n- Project notes (override the brief): Use the two angles.\nStay vertical.\n- Another value: Private"}
  const initial=creative(projectContext(p.input),null)
  expect(JSON.stringify(initial)).not.toContain("Private")
  expect(initial.note).toBe("Use the two angles.\nStay vertical.")
  expect(initial.format).toBe("9:16")
  expect(initial.hooks).toEqual([])
  const card={logline:"Ask a question",cuts:[{hook:"Pick a side"},{hook:"Pick a side"},{hook:"Vote"}],plan:{notDoing:["No third angle"]}}
  expect(creative(projectContext(p.input),card)).toMatchObject({aim:"Ask a question",hooks:["Pick a side","Vote"],avoid:["No third angle"]})
})
test("preview counts use real cuts and never manufacture a thumbnail or a percentage",()=>{
  const v=draftCuts({cuts:[{file:"x",dur:32,proxy:null,cards:[{still:"x.jpg"}]}],rendering:[{done:0,frames:0}]})
  expect(v.cuts).toHaveLength(1)
  expect(v.cuts[0].poster).toBe("x.jpg")
  expect(v.percent).toBeNull()
  expect(draftCuts({rendering:[{done:1,frames:4}]}).percent).toBe(25)
})

import {followProject} from "../project-live.js"
test("a new run drops the old draft and a review stop cancels polling",async()=>{
  const prior=Object.getOwnPropertyDescriptor(globalThis,"document")
  Object.defineProperty(globalThis,"document",{value:new EventTarget(),configurable:true})
  const ctx:any={}, views:any[]=[], requests:AbortSignal[]=[]
  const project={id:"job",status:"working",responses:["first"]}
  const stop=followProject(ctx,project,(v:any)=>views.push(v),{
    current:()=>true,activity,statusWord:String,
    read:async(path:string,signal:AbortSignal)=>{
      requests.push(signal)
      return path ? {object:"project.brief",response:"first",brief:{logline:"Original"}} : {cuts:[{}]}
    },
  })
  try{
    await Promise.resolve()
    expect(views.at(-1).card.logline).toBe("Original")
    ctx.onProduction({...project,responses:["next"]})
    expect(views.at(-1).report).toBeNull()
    await Promise.resolve()
    expect(views.at(-1).card).toBeNull()
    ctx.onProduction({...project,status:"needs_you",responses:["next"]})
    expect(views.at(-1).ended).toBe(true)
    expect(requests.every(s=>s.aborted)).toBe(true)
    expect(requests.length).toBe(4)
  }finally{
    stop()
    if(prior)Object.defineProperty(globalThis,"document",prior)
    else Reflect.deleteProperty(globalThis,"document")
  }
  expect(ctx.onProduction).toBeUndefined()
})

test("the draft player scrolls into view once its dimensions are known",()=>{
  const events:string[]=[]
  const player:any={play:async()=>{},scrollIntoView:({block}:any)=>events.push(block)}
  playDraft(player,"blob:draft")
  expect(events).toEqual([])
  expect(player.src).toBe("blob:draft")
  player.onloadedmetadata()
  expect(events).toEqual(["nearest"])
})

test("a question opens on its saved draft and switches to live progress when answered",()=>{
  const prior=Object.getOwnPropertyDescriptor(globalThis,"document")
  Object.defineProperty(globalThis,"document",{value:new EventTarget(),configurable:true})
  const ctx:any={}, views:any[]=[]
  const project={id:"job",status:"needs_you",responses:["first"],reports:[{brief:{logline:"Saved"}}]}
  const stop=followProject(ctx,project,(v:any)=>views.push(v),{current:()=>true,activity,statusWord:String,read:async()=>({})})
  try{
    expect(views.at(-1).card?.logline).toBe("Saved")
    ctx.onProduction({...project,status:"working",responses:["next"]})
    expect(views.at(-1).ended).toBe(false)
    expect(views.at(-1).card).toBeNull()
  }finally{
    stop()
    if(prior)Object.defineProperty(globalThis,"document",prior)
    else Reflect.deleteProperty(globalThis,"document")
  }
})
