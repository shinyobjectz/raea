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
