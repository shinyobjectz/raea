import { expect, test } from "bun:test"
import { readdirSync, readFileSync } from "node:fs"
import { components, directions, embed, page, readBook, requirements, restoreThread, serialize, textOf } from "../document/model.js"
import { conversation } from "../document/conversation.js"
import { isolatedPage } from "../document/content.js"
import { requestedCut, sections } from "../review-entry.js"
import { canBrowseCanvas } from "../deliver.js"

test("opening legacy prose adds live references once and never copies source values",()=>{
  const text={type:"paragraph",content:[{type:"text",text:"Keep my writing",marks:[{type:"italic"}]}]}
  const v=readBook({doc:{type:"doc",content:[text]}})
  const written=JSON.parse(serialize(v))
  expect(written.pages[0].doc.content[0]).toEqual(text)
  expect(readBook({book:written})).toEqual(written)
  expect(textOf(written.pages[0].doc,a=>a.kind)).toBe("Keep my writing\nbrief\nresults")
  expect(requirements({input:"request",reports:[{brief:{rows:[{key:"a",group:"Cuts",text:"Source changes"}]}}]}).rows[0].text).toBe("Source changes")
  expect(serialize(v)).not.toContain("Source changes")
})
test("page and block references survive renames and cannot silently move to another page",()=>{
  const v=readBook({}),anchor={page:"overview",block:"brief"}
  v.pages[0].title="Shoot"
  v.pages.unshift(page("Another page"))
  expect(restoreThread(v,anchor)?.title).toBe("Shoot")
  v.pages.pop()
  expect(restoreThread(v,anchor)).toBeNull()
})
test("the allowed components can link a table twice without embedding code in the page",()=>{
  const artifact={id:"asset",kind:"table",title:"Table",source:"One\tTwo"}
  const value={pages:[page("Ideas")],artifacts:[artifact]}
  const doc=value.pages[0].doc
  for(const kind of Object.keys(components))doc.content.push(embed(kind,{ref:"asset",title:"Cuts",files:["file-1"],description:"My group",source:"forged"}))
  const json=serialize(value)
  expect(json).not.toContain("forged")
  expect(JSON.parse(json).artifacts).toHaveLength(1)
  doc.content.push(embed("unknown"))
  expect(()=>serialize(value)).toThrow()
})
test("group positions follow report links across other media and a changing signature",()=>{
  const files=[{position:1,src:"a?new"},{position:3,src:"b?new"}]
  const report={board:{groups:[{title:"Test · Dawn",files:[0,3]}]},summary:"Test · Is it light enough?"}
  const groups=directions(report,files,sections)
  expect(groups[0]).toMatchObject({files:[1],detail:"Is it light enough?"})
  expect(groups[1].files).toEqual([0])
  expect(requestedCut(files,"b?old",(s:string)=>s.split("?")[0])).toBe(1)
  expect(canBrowseCanvas({ctx:{workspaceReview:true}})).toBe(false)
  expect(canBrowseCanvas({ctx:{}})).toBe(true)
})
test("only the host reaches the transport and only the HTML viewer executes an attachment",()=>{
  const dir=import.meta.dir+"/../document/"
  for(const file of readdirSync(dir).filter(n=>n.endsWith(".js"))){
    const code=readFileSync(dir+file,"utf8")
    expect(code).not.toMatch(/(?:from|import\()\s*["'](?:\/|\.\.\/(?!\.\.\/\.\.\/sdk\/contract\/))|\b(?:fetch|eval)\(|\/v1\//)
    if(file!=="content.js")expect(code).not.toContain(".srcdoc")
  }
  const source=readFileSync(dir+"content.js","utf8")
  expect(source).toContain('sandbox="allow-scripts"')
  expect(source).not.toContain("allow-same-origin")
  expect(isolatedPage("<script>example</script>")).toMatch(/default-src 'none'.+<script>example/)
})


test("project conversation follows page changes without inserting an answer or editing the book",async()=>{
  const nodes=new Map()
  const node=(key:string)=>{
    if(!nodes.has(key))nodes.set(key,{hidden:true,value:"",style:{},dataset:{},focus(){},querySelector:node,setAttribute(){}})
    return nodes.get(key)
  }
  const current=page("Notes"),other=page("Storyboard")
  const book={pages:[current,other]},original=JSON.stringify(book),sent:string[]=[]
  const scope={host:node("host"),project:{title:"Sample"},page:current,book,views:{},
    icon:String,esc:String,btn:String,markdown:String,assistant:()=>"",stopVoice(){},ask:async(text:string)=>{sent.push(text);return "Opening line"}}
  const {actions}=conversation(scope)
  actions.ideas()
  node(".pd-ask").value="Draft an opening"
  await actions.ask()
  expect(node(".pd-turns").innerHTML).toContain("Opening line")
  actions.fold()
  scope.page=other
  actions.ideas()
  expect(node(".pd-turns").innerHTML).toContain("Opening line")
  node(".pd-ask").value="Another take"
  await actions.ask()
  expect(sent[1]).toContain('[Project page] "Storyboard"')
  expect(JSON.stringify(book)).toBe(original)
})
