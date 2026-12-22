import { expect, test } from "bun:test"
import { footageApp, footagePicker, footageDestination, pickedSource, sourceSelection } from "../source-draft.js"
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

test("source logos follow Drive syncs, nested folders, linked folders and restored drafts",()=>{
  const ref="AbCdef_12345678"
  const angle={library:"main",folder:"angle-1",name:"Raw footage - Angle 1",files:8}
  const root={...angle,folder:"root",synced:"drive"}
  const nested={...angle,driveFolder:ref}
  for(const option of [root,nested]){
    expect(footageApp(option)).toBe("drive")
    const saved=JSON.parse(JSON.stringify(pickedSource(option)))
    expect(footageApp(saved)).toBe("drive")
    expect(sourceSelection([saved],null)).toEqual([{library:"main",folder:option.folder}])
  }
  const url="https://drive.google.com/drive/folders/"+ref
  expect(footageApp({...angle,url,kind:"sync"})).toBe("drive")
  expect(footageApp({...angle,url,kind:"file"})).toBeNull()
  const catalog=[{id:"main",sources:[{app:"drive",status:"synced",folders:{[ref]:angle.folder}}]}]
  expect(footageApp(angle,catalog)).toBe("drive")
  expect(footageApp({...angle,library:"other"},catalog)).toBeNull()
  expect(footageApp({...angle,folder:"local"},catalog)).toBeNull()
  expect(footageApp({...angle,folder:null},catalog)).toBeNull()
  expect(footageApp(pickedSource({...angle,synced:"box"}))).toBe("box")
})

test("Drive source logos load without a third-party image request",async()=>{
  const {driveLogo}=await import("../drive-logo.js")
  expect(driveLogo.startsWith("data:image/svg+xml,")).toBe(true)
  expect(decodeURIComponent(driveLogo)).toContain("<svg ")
})

test("folder browser restricts search to one source, keeping the project's selected revisions",async()=>{
  const {sourceRows}=await import("../source-draft.js")
  const clips=[0,1].map(place=>({place,item:"clip"+place,name:"Host interview",group:"Host lines",path:"Angle "+(place+1),use:true,revision:"v"+place}))
  expect(sourceRows(clips,1,"host Angle 2")).toEqual([clips[1]])
  expect(sourceRows(clips,0,"Angle 2")).toEqual([])
  sourceRows(clips,1,"")[0].use=false
  expect(sourceSelection([{library:"l",folder:"1"},{library:"l",folder:"2"}],clips).map(p=>p.picks)).toEqual([[{item:"clip0",revision:"v0"}],[]])
})

test("identity sources show shortcuts and reasons, preserve the identity while browsing and never select a project",async()=>{
  const {identitySources,sourceHint,sourceShortcut}=await import("../source-draft.js")
  const {sourceURL}=await import("../space-model.js")
  const r12={library:"lb-main",folder:"fd-r12",folderKey:"src-drive/remote",name:"Main › Demo › 4. Fernbrook (R12)",client:null,files:5,match:"name",saved:false}
  const neutral={...r12,folder:"fd-other",name:"Main › Unrelated",match:undefined}
  const own={library:"lb-fernbrook",folder:null,client:"Fernbrook",files:2,name:"Private"}
  const saved={...neutral,saved:true}
  const choices=[{library:"lb-main",folder:null,client:null},r12,neutral,own]
  expect(identitySources(choices)).toEqual([r12,own])
  expect(identitySources([saved,neutral])).toEqual([saved])
  expect(sourceHint(r12)).toContain("name")
  expect(sourceHint(saved)).toContain("Saved")
  expect(sourceHint({...r12,ambiguous:true,driveFolder:"DriveRef"})).toContain("DriveRef")
  expect(sourceShortcut("cl-fernbrook",r12)).toEqual({client:"cl-fernbrook",rememberFolder:{library:"lb-main",folder:"fd-r12",key:"src-drive/remote",saved:true}})
  expect(sourceShortcut("cl-fernbrook",saved).rememberFolder.saved).toBe(false)
  expect(()=>sourceShortcut("cl-fernbrook",own)).toThrow()
  expect(sourceURL("lb-main","fd-r12","cl-fernbrook")).toBe("#/library/assets/lb-main?folder=fd-r12&client=cl-fernbrook")
  expect(sourceURL("lb-main",null,"cl-fernbrook")).toBe("#/library/assets/lb-main?client=cl-fernbrook")
  expect(sourceURL("lb-main","fd-r12")).toBe("#/library/assets/lb-main?folder=fd-r12")
  expect(r12).not.toHaveProperty("picks")
})

test("workflow sources send the same context to discovery, inspection and review without using the write destination",async()=>{
  const {sourceContext,startingSources}=await import("../source-draft.js")
  const keep={client:"cl-fernbrook",workflow:"in-r12",library:"lb-own",catalog:[{id:"lb-main"}]}
  expect(sourceContext(keep)).toEqual({client:"cl-fernbrook",workflow:"in-r12"})
  expect(sourceContext({...keep,client:null})).toEqual({workflow:"in-r12"})
  expect(startingSources(null)).toEqual([])
  const input={footage:[{library:"lb-main",folder:"fd-r12",picks:[{item:"it-a",revision:"v1"}]}]}
  expect(startingSources(input)).toEqual(input.footage)
  expect(startingSources(input)[0]).not.toBe(input.footage[0])
})

test("shortcut access is distinct from source selection and a workspace draft stays shared",async()=>{
  const {sourceHint,sourceContext,sourceShortcut}=await import("../source-draft.js")
  const folder={library:"lb-main",folder:"fd-demo",saved:true,folderKey:"src-demo/demo"}
  expect(sourceHint(folder)).toContain("shortcut")
  expect(sourceHint({...folder,saved:false,folderKey:undefined,unverified:true})).toContain("unavailable")
  expect(()=>sourceShortcut("cl-one",{...folder,unverified:true})).toThrow()
  expect(sourceContext({client:null})).toEqual({client:"none"})
  expect(footageDestination({client:null,libraries:[{id:"lb-main"}]},"lb-private")).toBe("lb-main")
})
