import { expect, test } from "bun:test"
import { projectPath, deletionReason, recentWork } from "../space-model.js"
import { workspacePath } from "../workspace-path.js"
const source = (name:string) => Bun.file(new URL("../"+name,import.meta.url)).text()
const project={id:"t-a",title:"Cut",updated_at:10}
const room={id:"s",name:"Studio",agent:"a",workflows:["w"],include:["t-a"],items:[project],mine:{hidden:false}}

test("a notice leads to a document even without a visible space",async()=>{
  const hidden={...room,id:"h",mine:{hidden:true}}
  expect(projectPath([hidden,room],project.id)).toBe("#/spaces/s~t-a")
  expect(workspacePath(projectPath([hidden],project.id))).toBe("activity/projects/t-a")
  expect(projectPath([room],"t-other")).toBe("#/activity/projects/t-other")
  const page=await source("workspace.js")
  expect(page).toContain("projectPath(ctx.rooms,e.project)")
  expect(page).not.toContain('"#/review/"+e.project')
})

test("personal visibility never gives permission to delete shared dependencies",()=>{
  const ctx={rooms:[{...room,mine:{hidden:true}}],admin:true,boards:[],agents:[],profiles:[],triggers:[]}
  for(const [key,id] of [["agents","a"],["workflows","w"],["projects","t-a"]]){
    expect(deletionReason(ctx,key,{id})).toContain("Studio")
    expect(deletionReason(ctx,key,{id:"unused"})).toBe("")
  }
  expect(deletionReason(ctx,"libraries",{id:"lb-main"})).toBeTruthy()
  expect(deletionReason(ctx,"projects",{status:"working"})).toBeTruthy()
  expect(deletionReason(ctx,"spaces",room)).toBe("")
  expect(deletionReason({...ctx,admin:false},"spaces",room)).toBeTruthy()
})

test("the menu button, keyboard and context click resolve the same actions",async()=>{
  const actions=await source("space-actions.js")
  expect(actions).toContain("Hide for me")
  expect(actions).toContain("Delete space for everyone")
  expect(actions).toContain("Restore project")
  expect(await source("spaces.js")).toContain("menu:actionsFor")
  expect(actions).toContain("dropdown(button,()=>actionsFor(button)")
})

test("Recent combines real dated work without manufactured examples or duplicate links",async()=>{
  const ctx={all:[project],triggers:[{id:"w",last_fired_at:8},{id:"unused"}]}
  const recent=recentWork(ctx,[{id:"g",updated:12,posts:5}])
  expect(recent.map(x=>x.item.id)).toEqual(["g","t-a","w"])
  expect(recentWork({all:[],triggers:[]},[])).toEqual([])
  expect((await source("spaces.css"))).toContain(".sw-category")
})

test("the dashboard contract admits every library write",async()=>{
  const {listed}=await import("../contract.js")
  for(const [key,methods] of Object.entries({
    library:["POST"],"library/item":["PATCH","DELETE"],"folders/id":["PATCH","DELETE"],
    "libraries/id":["PATCH","DELETE"],"swipe/id":["DELETE"],"clients/id":["PATCH","DELETE"],
    "skills/id":["PATCH","DELETE"],"agents/id":["PATCH","DELETE"],"triggers/id":["PATCH","DELETE"],
  })) for(const method of methods) expect(listed(method,"/v1/"+key)).toBeTruthy()
})

test("new and existing libraries accept a name alone",async()=>{
  expect(await source("library-actions.js")).toMatch(/key:"about"[^}]*required:false/)
})
