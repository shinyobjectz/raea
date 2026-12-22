import { expect, test } from "bun:test"
import { footagePicker, footageDestination } from "../source-draft.js"
import { identityFeedback } from "../space-model.js"

test("Drive links match only their exact folder, while uploads keep the original identity",()=>{
  const picker=footagePicker([],async()=>({items:[]}))
  const folder={driveFolder:"AbCdef_12345678"}
  const link="https://drive.google.com/drive/u/1/folders/AbCdef_12345678?usp=sharing"
  expect(picker.filter([{},folder,{driveFolder:folder.driveFolder.toLowerCase()}],link)).toEqual([folder])
  const parent={...folder,label:"4. NOBS (R12)",group:"Main"}
  const child={label:"Interview",hint:"Main · 4. NOBS (R12) · Angle 2"}
  expect(picker.filter([child,{label:"NOBS (R11)"},parent],"nobs R12")).toEqual([parent,child])
  expect(picker.filter([parent,child],"nobs interview main")).toEqual([child])
  expect(picker.empty).toContain("folder")
  const keep={client:"nobs",library:"own",libraries:[{id:"own"}]}
  expect(footageDestination(keep,"lb-main")).toBe("own")
  expect(footageDestination({...keep,library:null,libraries:[]},"lb-main")).toBeNull()
  expect(footageDestination({client:null},"lb-main")).toBe("lb-main")
})

test("identity feedback describes partial results and flags an empty description",()=>{
  const result={client:{name:"NOBS",kit:{site:"example.org",colors:["#123456"],about:""}},filled:[]}
  expect(identityFeedback(result)).toContain("What it does")
  expect(identityFeedback(result)).not.toContain("No additional details")
  expect(identityFeedback({...result,client:{...result.client,kit:{about:"Oral care"}}})).not.toContain("blank")
})
