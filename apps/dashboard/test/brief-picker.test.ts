import {expect, test} from "bun:test"
import {briefRows, briefValues, sourceKey} from "../source-draft.js"

test("documents in Main and other identities remain selectable without broadening the footage scope", () => {
  const url="https://drive.google.com/file/d/abcdefghi1234/view"
  const doc={id:"n",type:"doc",client:"nobs",name:"Brief — NOBS R12.pdf",library:"main",url}
  const other={...doc,client:"other",library:"other",id:"o",url:url.replace("1234","5678")}
  const items=[{...other,id:"video",type:"video",url:"https://example.com/clip"},other,{...doc,id:"duplicate",client:"other"},doc]
  expect(briefRows(items,"nobs",["shoot"]).map(i=>i.id)).toEqual(["n","o"])
  expect(sourceKey(url+"?usp=sharing")).toBe(sourceKey(url))
  expect(sourceKey(url)).not.toBe(sourceKey(url.replace(".com/",".com.example/")))
})
test("notes accompany the attachment or inline text and never replace the brief", () => {
  const doc={type:"long",key:"brief"}
  const notes="No discounts.\nOpen on the interview."
  const links=[{name:"Brief.docx",url:"https://example.com/file"}]
  const extra={"Project notes (override the brief)":notes}
  expect(briefValues(doc,{text:"",links,notes})).toEqual({brief:"Brief.docx",...extra})
  expect(briefValues(doc,{text:"Pasted brief",links,notes})).toEqual({brief:"Pasted brief",...extra})
  expect(briefValues(doc,{text:"",links,notes:""})).toEqual({brief:"Brief.docx"})
})
