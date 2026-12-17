import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { referencedCuts } from "../deliver.js"
import { embed, page, resultLocation } from "../document/model.js"

const files=[
  {id:"landscape",name:"Hook_v2_16x9.mp4",url:"/first"},
  {id:"portrait",name:"Hook_v3_9x16.mp4",src:"/next",aliases:new Set(["previous"])},
  {id:"image",name:"Text.png",url:"/logo?sig=new"},
]
const groups=[{files:[0]},{files:[1,2]}]
const results=embed("results"), writing=page("Writing"), final=page("Delivery")
final.doc.content.push(results)
test("the card header links to the project and thumbnails still open cuts",()=>{
  const chat=readFileSync(import.meta.dir+"/../space-chat.js","utf8")
  expect(chat).toContain('class="sp-card-link"')
  expect(chat).toContain("ctx.review(row.project")
})
test("a message selects current files, retaining the size and ignoring refreshed signatures",()=>{
  const links=[{url:"/old",name:"Hook_v1_9x16.mp4"},{src:"/logo?sig=old"},{url:"/unknown",name:"Unused.mp4"}]
  expect(referencedCuts(files,links,(x:string)=>x.split("?")[0])).toEqual([1,2])
})
test("a multi-group message lands at Results and a smaller one opens its matching group",()=>{
  const pages=[writing,final]
  expect(resultLocation(pages,files,groups,[0,1,2])).toEqual({page:final,block:results.attrs.id,group:-1})
  expect(resultLocation(pages,files,groups,[1])).toEqual({page:final,block:results.attrs.id,group:1})
  expect(resultLocation(pages,files,groups,[])).toMatchObject({page:final,group:-1})
})
test("a hand-picked collection follows a renamed page and prior version, with a safe fallback",()=>{
  const edit=page("New name")
  const group=embed("collection",{files:["previous"]})
  edit.doc.content.push(group)
  expect(resultLocation([final,edit],files,groups,[1])).toEqual({page:edit,block:group.attrs.id,group:0})
  expect(resultLocation([writing,edit],files,groups,[2])).toBeUndefined()
})
