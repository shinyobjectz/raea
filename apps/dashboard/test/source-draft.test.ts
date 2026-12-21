import { expect, test } from "bun:test"
import { sourceDraft, sourceKey, sourceSelection } from "../source-draft.js"

const url = "https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOp"
const alias = url.replace("/folders/", "/u/2/folders/") + "?usp=sharing"
test("composer, form and voice share attachments without duplicating a shoot", () => {
  const doc = new File(["brief"],"Creative.pdf")
  const draft = sourceDraft("Make this vertical. " + url + " (" + alias + ")",[doc],[{url:alias,name:"Shoot"}])
  expect(draft.links).toHaveLength(1)
  expect(draft.links[0].name).toBe("Shoot")
  expect(draft.files).toEqual([doc])
  expect(sourceKey(alias)).toBe(sourceKey(url))
  expect(sourceKey(url)).not.toBe(sourceKey(url.replace("google.com","google.com.example.org")))
  expect(sourceDraft("https://other.test/drive.google.com/drive/folders/1AbCdEfGhIjKlMnOp").links).toHaveLength(0)
})
test("restored drafts preserve a narrow choice and its exact version", () => {
  const place={library:"l",folder:"f"}
  const rows=[{item:"take",revision:"hash",use:true,place:0},{item:"delivery",revision:"old",use:false,place:0}]
  expect(sourceSelection([place],rows)[0].picks).toEqual([{item:"take",revision:"hash"}])
  expect(sourceSelection([place],rows.map(r=>({...r,use:false})))[0].picks).toEqual([])
})

test("the footage picker requests search even for a short source list", async () => {
  const { footagePicker } = await import("../source-draft.js")
  for(const size of [0,1,4,5,6,13]) {
    const items = Array.from({length:size},(_,i)=>({value:String(i)}))
    const picker = footagePicker([],async()=>({items}))
    expect(picker.search).toBe(true)
    expect((await picker.load()).items).toEqual(items)
  }
})

test("filtering clips by filename, group or folder preserves the full source selection", async () => {
  const { matchesClip } = await import("../source-draft.js")
  const rows = [
    { name:"Interview3.mov", path:"Angle 2", group:"Interviews", place:0, item:"a", revision:"1", use:true },
    { name:"intro.mov", path:"Angle 2", group:"Host lines", place:0, item:"b", revision:"2", use:true },
    { name:"old.mov", path:"Other", group:"Excluded", place:0, item:"c", revision:"3", use:false },
  ]
  const picks = () => sourceSelection([{library:"shoot",folder:null}],rows)[0].picks
  const before = picks()
  for(const [query, count] of [["  INTERVIEW3.mov ",1],["intro host",1],["Angle 2",2],["absent",0],["",3]] as const)
    expect(rows.filter(r => matchesClip(r,query))).toHaveLength(count)
  expect(picks()).toEqual(before)
})
