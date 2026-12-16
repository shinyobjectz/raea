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
