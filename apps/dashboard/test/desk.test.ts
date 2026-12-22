import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { currentVersions, feedbackCount } from "../deliver.js"
import { inSpace, defaultWorker, contextFor, identityKit } from "../space-model.js"
const source=(name:string)=>readFileSync(import.meta.dir+"/../"+name+".js","utf8")

test("space messages open a document or the current media, never a second report",()=>{
  const chat=source("space-chat")
  expect(chat).not.toMatch(/Original report|reviewURL|event\.action/)
  expect(chat).toContain("ctx.review(")
  expect(source("inbox-event")).not.toContain("Review questions")
  const files=["first_v1_9x16.mp4","second_v1_9x16.mp4","first_v3_9x16.mp4","first_v2_16x9.mp4"].map(name=>({name,type:"video"}))
  expect(currentVersions(files)).toEqual([files[2],files[1],files[3]])
  const distinct=[{name:"a.mp4"},{name:"a.mp4"}]
  expect(currentVersions(distinct)).toEqual(distinct)
})
test("send the review batch including notes even if there are no required edits",()=>{
  expect(feedbackCount({workspaceReview:true},0,2)).toBe(2)
  expect(feedbackCount({workspaceReview:true},1,2)).toBe(3)
  expect(feedbackCount({guest:true},0,2)).toBe(0)
  expect(feedbackCount({workspaceReview:true,guest:true},1,0)).toBe(0)
})
test("an empty new space can start with a purpose and a workspace default",()=>{
  const worker={id:"runtime"}
  expect(defaultWorker([{id:"scoped",client:"other",primary:true},worker],[])).toBe(worker)
  const project={id:"a"}
  const space={name:"Journal",purpose:"Try interview ideas",tags:{clients:[]},include:[],isolated:true}
  expect(inSpace(space,[project])).toEqual([])
  expect(inSpace({...space,include:["a"]},[project])).toEqual([project])
  expect(inSpace({...space,isolated:undefined},[project])).toEqual([project])
  expect(contextFor(space,[])).toContain("Try interview ideas")
  expect(source("space-settings")).not.toContain('label:"Primary agent"')
})

test("an identity accepts different kinds of source without using a publisher logo for an app or a creator",()=>{
  expect(identityKit("site.example")).toEqual({site:"site.example"})
  expect(identityKit("youtube.com/@example")).toEqual({accounts:{youtube:"@example"}})
  const link="https://play.google.com/store/apps/details?id=com.example"
  expect(identityKit(link)).toEqual({listing:link})
  expect(()=>identityKit("youtube.com/watch?v=abc")).toThrow()
  expect(()=>identityKit("https://play.google.com")).toThrow()
})

test("space info waits for skills before binding the contact menu",()=>{
  const panel=source("space-panels")
  const loading=panel.slice(panel.indexOf("if (pending)"),panel.indexOf("bindMenu("))
  expect(loading).toContain("return ctx.loadSkills()")
  expect(panel).not.toContain("loadCampaigns")
  expect(loading).toContain("ctx.alive() && message.isConnected")
})

test("Identity URLs route to the account, exact listing or website before filling the kit",()=>{
  expect(identityKit("instagram.com/nobs.routines/?utm_campaign=demo")).toEqual({accounts:{instagram:"nobs.routines"}})
  expect(identityKit("https://www.tiktok.com/@routines")).toEqual({accounts:{tiktok:"routines"}})
  expect(identityKit("facebook.com/routines")).toEqual({accounts:{facebook:"routines"}})
  expect(identityKit("https://apps.apple.com/us/app/brush/id1234?utm=ads")).toEqual({listing:"https://apps.apple.com/us/app/brush/id1234"})
  expect(identityKit("https://www.routines.example/products/brush")).toEqual({site:"routines.example"})
  for(const bad of ["instagram.com/reel/abc","instagram.com/p","tiktok.com/@x/video/123","facebook.com/groups/123","x.com/studio","apps.apple.com/us","play.google.com/store/apps/details","http://user:password@brand.example","file:///etc","127.0.0.1",""]){
    expect(()=>identityKit(bad)).toThrow()
  }
  const form = source("space-settings")
  expect(form).not.toContain('key:"about"')
  expect(form).toContain('/fill')
})
