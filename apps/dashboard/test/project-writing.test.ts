import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { page, serialize } from "../document/model.js"
import { editorDoc, textBlock } from "../document/inline.js"
import { writing } from "../document/save.js"

const source=(name:string)=>readFileSync(import.meta.dir+"/../"+name+".js","utf8")
const makeBook=()=>({pages:[page("First")],artifacts:[]})
function editor(put:Function){
  const draft=new Map<string,string>()
  const storage={getItem:(k:string)=>draft.get(k),setItem:(k:string,v:string)=>draft.set(k,v),removeItem:(k:string)=>draft.delete(k)}
  const contents=makeBook()
  const s={book:contents,page:contents.pages[0],version:1,dirty:false,storageKey:"test",put,load:async()=>({latest:4})}
  const io=writing(s,{latest:1},storage,()=>{})
  return {s,io,draft}
}
test("a pause and a comment can flush overlapping edits without losing the next revision",async()=>{
  const received:string[]=[]
  let release=()=>{}
  const wait=new Promise<void>(r=>{release=r})
  const {s,io,draft}=editor(async({book,version}:{book:ReturnType<typeof makeBook>,version:number})=>{
    received.push(version+" "+book.pages[0].title)
    await wait
    return {book,version:version+1}
  })
  io.changed()
  const saved=io.flush()
  s.page.title="Second"
  io.changed()
  const comment=io.flush()
  release()
  expect(await Promise.all([saved,comment])).toEqual([true,true])
  expect(received).toEqual(["1 First","2 Second"])
  expect(draft.size).toBe(0)
  expect(s.version).toBe(3)
})
test("a conflicting save keeps a recoverable draft and never retries over a teammate",async()=>{
  let writes=0
  const {s,io,draft}=editor(async()=>{writes++;throw Object.assign(Error("conflict"),{status:409})})
  io.changed()
  expect(await io.flush()).toBe(false)
  expect(io.latest()).toBe(4)
  s.page.title="Kept"
  io.changed()
  expect(await io.flush()).toBe(false)
  io.leave()
  expect(writes).toBe(1)
  expect(JSON.parse(draft.get("test")!).book.pages[0].title).toBe("Kept")
})
test("a book accepts only unique workspace reference IDs and retains older pages",()=>{
  const links={workflows:["bt-123"],identities:["c-321"]}
  expect(JSON.parse(serialize(makeBook())).connections).toBeUndefined()
  expect(JSON.parse(serialize({...makeBook(),connections:links})).connections).toEqual(links)
  for(const workflows of [["x","x"],["../other"],["https://example.org"],"f"])
    expect(()=>serialize({...makeBook(),connections:{...links,workflows}})).toThrow()
})
test("the trailing paragraph exists before a selection without editing the saved page",()=>{
  const doc={type:"doc",content:[{type:"projectBlock",attrs:{kind:"results",id:"cuts"}}]}
  const mounted=editorDoc(doc)
  expect(doc.content).toHaveLength(1)
  expect(mounted.content).toEqual([...doc.content,{type:"paragraph"}])
  expect(editorDoc(mounted)).toBe(mounted)
  expect(source("document/index")).toContain("content:editorDoc(s.page.doc)")
})
test("inline text choices survive the shared document parser and the toolbar stays contextual",()=>{
  const b=makeBook()
  for(const kind of ["text","heading","subheading","orderedList","bulletList","blockquote"])
    b.pages[0].doc.content.push(textBlock(kind))
  expect(JSON.parse(serialize(b)).pages[0].doc.content).toHaveLength(7)
  const app=source("document/index")
  expect(app).not.toMatch(/sp-format|sp-save|pd-history/)
  expect(app).toContain("inline.slash(view)")
})
test("the adjacent plus delegates to the same space project chooser as the list",()=>{
  const chat=source("space-chat")
  expect(chat).toMatch(/class="sp-project-buttons"[^]*?data-projects[^]*?data-start/)
  expect(source("spaces")).toContain('if ("start" in d) return startProject(ctx,s)')
})
