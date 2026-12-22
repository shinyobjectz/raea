import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { formatted, stored } from "../document/prose.js"
import { markerRows, quoteStart } from "../document/discuss.js"
import { serialize } from "../document/model.js"

const documentSource=readFileSync(import.meta.dir+"/../document/index.js","utf8")
const style=readFileSync(import.meta.dir+"/../document.css","utf8")
test("the book keeps the original source of Markdown the editor cannot express",()=>{
  for(const md of ["  # A heading","**Important**","*One*","[Link](https://example.org)","|Time|\n|---|","1. Open"])
    expect(formatted(md)).toBe(true)
  for(const txt of ["A * B","file_1_2.mov","times 2", "An ordinary paragraph"])expect(formatted(txt)).toBe(false)
  const blocks=[{type:"paragraph",content:[{type:"text",text:"[Link](https://example.org)"}]}]
  const doc=stored({type:"doc",content:[{type:"sourceProse",attrs:{blocks}}]})
  expect(JSON.parse(serialize({pages:[{id:"page",title:"Copy",doc}],artifacts:[]})).pages[0].doc.content).toEqual(blocks)
  expect(documentSource).toContain("stored(editor.getJSON(),s.page.doc)")
})
test("resolve a passage only when unique and keep adjacent markers reachable",()=>{
  expect(quoteStart("An opening line","opening")).toBe(3)
  expect(quoteStart("A line, a line","line")).toBe(-1)
  expect(quoteStart("No longer here","removed")).toBe(-1)
  expect(quoteStart("Text","")).toBe(-1)
  expect(markerRows([130,15,15,21].map(at=>({at}))).map(p=>p.top)).toEqual([15,45,75,130])
  expect(documentSource).not.toContain("pd-margin")
  expect(documentSource).toContain('class="pd-pins"')
})
test("the compact page control uses the same outline as the top-left list",()=>{
  expect(documentSource).toContain('"pd-picker","Switch page"')
  expect(documentSource).toContain('$(".pd-picker span").textContent=s.page.title')
  expect(style).toContain(".pd.pd-no-pages .pd-picker")
  expect(style).toContain(".pd.pd-show-pages .pd-outline")
})
test("a failed mount restores a usable project route with Back and retry",()=>{
  const spaces=readFileSync(import.meta.dir+"/../spaces.js","utf8")
  expect(spaces).not.toContain("message.outerHTML")
  expect(spaces).toContain("host.replaceChildren(back)")
  expect(spaces).toContain('host.querySelector("[data-refresh]").onclick=()=>ctx.reload()')
})
