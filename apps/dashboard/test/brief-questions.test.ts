import { expect, test } from "bun:test"
import { briefQuestion, replyToBrief, reviewAction } from "../brief-questions.js"
const scope = {asks:7,cuts:[{id:"a"},{id:"b"}]}
const report = {delivery:{scope:JSON.stringify(scope),state:"scope",files:[]},brief:{rows:[
  {key:"open:0",group:"Questions",text:"Which voice?",state:"open"},
  {key:"open:1",group:"Questions",text:"Which ending?",state:"open"},
  {key:"open:2",group:"Questions",text:"Settled",state:"met"},
]}}
const p = {status:"needs_you",waiting:{delivery_state:"scope",step:"Confirm scope"},reports:[{},report]}
test("a short plan is a question on the project before or after media, never a video approval",()=>{
  const q=briefQuestion(p)!
  expect(q.title).toContain("2 of 7")
  expect(q.fields.map(x=>x.text)).toEqual(["Which voice?","Which ending?"])
  expect(replyToBrief(q,true,"",{"open:0":"A"})).toEqual({report:1,approve:true,note:"",answers:{"brief:open:0":"A"}})
  expect(replyToBrief(q,false,"",{}).note).toContain("7")
  expect(replyToBrief(q,false,"I sent an updated brief",{}).note).toContain("updated brief")
  expect(reviewAction([])).toBe("")
  expect(reviewAction([{name:"a.mp4"},{name:"b.mp4"}])).toBe("Review all 2 videos")
  expect(briefQuestion({...p,reports:[{...report,delivery:{...report.delivery,files:[{id:"f"}]}}]}).title).toBe(q.title)
})
test("only a pending brief question has actions and a custom batch takes an answer",()=>{
  for (const status of ["working","done"]) expect(briefQuestion({...p,status})).toBeNull()
  for (const delivery_state of ["review","missing",undefined]) expect(briefQuestion({...p,waiting:{delivery_state}})).toBeNull()
  expect(briefQuestion({...p,private_review:true})).toBeNull()
  const q=briefQuestion({...p,waiting:{delivery_state:"questions"}})!
  expect(q.fields).toHaveLength(2)
  expect(()=>replyToBrief(q,true,"",{})).toThrow()
  expect(replyToBrief(q,true,"",{"open:1":"B"}).answers).toEqual({"brief:open:1":"B"})
  expect(briefQuestion({...p,reports:[]})).toBeNull()
  expect(briefQuestion({...p,reports:[{delivery:{scope:"invalid"}}]})).toBeNull()
})
