import { expect, test } from "bun:test"
import { inSpace, timeline, sections, projectRef, formRoute } from "../space-model.js"

const room = { tags: {clients:["c"]}, include:["outside"] }
const project = {id:"one", client:"c", status:"working", updated_at:10, title:"Title"}
test("spaces use the board filter, skip tests and archive, include deliberate references only", () => {
  const list = [project, {...project,id:"wrong",client:"x"}, {...project, id:"outside", client:null}, {...project,id:"hidden",cleared:{status:"working"}}, {...project,id:"test",mode:"test"}]
  expect(inSpace(room,list).map(p=>p.id)).toEqual(["one","outside"])
  expect(inSpace({...room,include:["wrong","test"]},list)).toEqual([project])
  expect(inSpace(room,[{...project,cleared:{status:"queued"}}])).toHaveLength(1)
})
test("only the matching project and latest event copy enter a conversation", () => {
  const event = {project:"one",at:24,id:"a"}
  const items = timeline([project],[event,event,{...event,id:"b",hidden:true},{...event,project:"outside",id:"c"}], [{at:5,asked:"Hi"}])
  expect(items.map(x=>x.at)).toEqual([5,24])
  expect(timeline([project],[],[])[0].project).toBe(project)
})
test("report indices survive grouping, including leftovers", () => {
  expect(sections([{},{},{}],{groups:[{title:"One",files:[2,1,2,7]}]})).toEqual([{title:"One",files:[2,1]},{title:"More results",files:[0]}])
})
test("project links match stable ids even for duplicate titles", () => {
  const projects = [project,{...project,id:"two"}]
  expect(projectRef("two",projects)?.id).toBe("two")
  expect(projectRef("Title",projects)).toBeUndefined()
})
test("client forms use the explicit workflow and client, other starts keep the native fire route", () => {
  expect(formRoute({id:"flow"},"c")).toEqual({path:"/v1/projects",fields:{client:"c",workflow:"flow",from:"dashboard"}})
  expect(formRoute({id:"flow",client:"c"},"c").path).toBe("/v1/triggers/flow/fire")
  expect(()=>formRoute({id:"flow",client:"z"},"c")).toThrow()
})
test("narrow space reviews stack notes below the selected media", async () => {
  const css = await Bun.file(new URL("../spaces.css", import.meta.url)).text()
  expect(css).toMatch(/@container.*[\s\S]*\.cv-fbody\s*\{[^}]*flex-direction:\s*column/)
  expect(css).toMatch(/\.cv-list\s*\{[^}]*width:\s*100%/)
})
import { listed } from "../contract.js"
test("the transport allows both form starts and space edits with their actual methods", () => {
  for (const client of ["c",null]) expect(listed("POST", formRoute({id:"flow"},client).path)).toBeTruthy()
  for (const [method, path] of [["PUT","/v1/boards/spaces"],["PUT","/v1/boards/spaces/p"],["POST","/v1/skills"],["PATCH","/v1/skills/k"],["PATCH","/v1/boards/b"]]) expect(listed(method,path)).toBeTruthy()
})
import { unreadHere, suggestedForm } from "../space-model.js"
test("pending read state belongs to visible waiting entries in this space", () => {
  const e = {project:"one"}
  expect(unreadHere([project],[e])).toBe(true)
  expect(unreadHere([project],[{...e,hidden:true},{...e,seen:true},{project:"other"}])).toBe(false)
})
test("a named workflow is an optional form, ambiguous names stay in chat", () => {
  const form = {id:"f", name:"Make selects"}
  expect(suggestedForm([form],"Can we make selects?")).toBe(form)
  expect(suggestedForm([form,{...form,id:"g"}],"Make selects")).toBeNull()
  expect(suggestedForm([form],"Status?")).toBeNull()
})
test("media titles wrap to keep the variant suffix visible",async()=>{
  const css = await Bun.file(new URL("../spaces.css", import.meta.url)).text()
  expect(css).not.toMatch(/\.sp-grid b\s*\{[^}]*line-clamp/)
  expect(css).toMatch(/\.sp-grid b\s*\{[^}]*overflow-wrap:anywhere/)
})
import { connectedSession } from "../inbox-event.js"
test("Activity only adds live jobs and available chat sessions alongside the project feed",()=>{
  const done = {status:"completed",updated_at:2}
  expect(connectedSession({...done,archived:true},1000)).toBe(false)
  expect(connectedSession({...done,via:"project",waiting:"checkpoint"},1000)).toBe(false)
  expect(connectedSession({...done,project:{id:"p"},waiting:"checkpoint"},1000)).toBe(false)
  expect(connectedSession({...done,via:"project",status:"in_progress"},1000)).toBe(true)
  expect(connectedSession({...done,via:"project",status:"in_progress"},3000)).toBe(false)
  expect(connectedSession({...done,via:"project",project:{id:"p"},status:"in_progress"},3000)).toBe(true)
  expect(connectedSession({...done,via:"chat",status:"in_progress"},3000)).toBe(true)
  expect(connectedSession({...done,via:"chat"},1000)).toBe(true)
  expect(connectedSession({...done,via:"chat"},3000)).toBe(false)
  expect(connectedSession({...done,via:"chat",waiting:true},3000)).toBe(true)
})

test("Space footage offers a single brief workflow without guessing between alternatives", () => {
  const form = { id: "a", name: "Brief" }
  const video = { id: "b", name: "Brief-to-Video" }
  const other = { id: "c", name: "Onboard" }
  expect(suggestedForm([form], "Cut this", true)).toBe(form)
  expect(suggestedForm([video,other], "Use this folder", true)).toBe(video)
  expect(suggestedForm([form,video], "Make a cut", true)).toBeNull()
  expect(suggestedForm([form,video], "Brief-to-Video", true)).toBe(video)
  expect(suggestedForm([other], "Cut this", true)).toBeNull()
  expect(suggestedForm([form], "Cut this")).toBeNull()
})
