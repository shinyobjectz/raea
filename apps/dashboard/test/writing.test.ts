import { test, expect } from "bun:test"
import { readFileSync } from "node:fs"
import { cutMeta, aspect, groupMeta, cutHistory, currentVersions } from "../deliver.js"
import { matches } from "../document/content.js"
import { turnText, turnInput } from "../document/conversation.js"

test("project messages keep the chosen page and separate the question from the context",()=>{
  const asked="Make this shorter\n\nKeep the joke"
  const value=turnInput(asked,"Story","Title\n\nSecret context")
  expect(turnText(value)).toEqual({asked,page:"Story"})
  expect(value).toContain("Secret context")
  expect(matches({name:"Shoot",tags:["street interview"]},"INTERVIEW")).toBe(true)
  expect(matches({name:"Shoot",tags:["street interview"]},"desk")).toBe(false)
})
test("the workspace uses one review without a second conversation",()=>{
  const read=(file:string)=>readFileSync(import.meta.dir+"/../"+file,"utf8")
  expect(read("review.js")).toMatch(/const chatAt = .*?!S.ctx.workspaceReview/)
  expect(read("spaces.css")).toContain("@container review (min-width:720px)")
})
test("names are separate from a cut's role, format and test labels",()=>{
  const row=cutMeta({name:"Friday_shoots_hookA_v2_1080x1920.mp4"})
  expect(row).toMatchObject({name:"Friday shoots",badge:"V2",ratio:"9:16",tags:["Hook A"]})
  expect(cutMeta({name:"Friday_shoots_hookB_v1_16x9.mp4"}).ratio).toBe("16:9")
  expect(cutMeta({name:"Friday_shoots_final.mp4"}).badge).toBe("Final")
  expect(cutMeta({name:"rough_cut.mp4"}).badge).toBe("Rough")
  expect(cutMeta({name:"Friday.mp4"}).ratio).toBe("")
  expect(aspect(405,720)).toBe("9:16")
  expect(aspect(0,0)).toBe("")
  expect(groupMeta("Friday shoots #CTA",[row,row])).toEqual({name:"Friday shoots",tags:["CTA","Hook A"]})
  expect(groupMeta("Friday shoots",[row,{tags:["Hook B"]}]).tags).toEqual([])
})

test("a format retains its own history and never inherits another format's new edit",()=>{
  const row=(name:string)=>({name,src:name})
  const latest=[row("Intro_v3_9x16.mp4"),row("Intro_v2_16x9.mp4")]
  const prior=[row("Intro_v1_9x16.mp4"),row("Intro_v1_16x9.mp4")]
  const history=cutHistory(latest,[...prior,row("other_v1.mp4"),row("Intro_v4_9x16.mp4"),...latest])
  expect(history).toEqual([...latest,...prior])
  expect(currentVersions(history)).toEqual(latest)
  expect(cutMeta(row("D2_03_SummerRain_H50_Win.mp4"))).toMatchObject({name:"Summer Rain",tags:["D2","Hero · 50s","Win"]})
})

import { readBook } from "../document/model.js"
import { statusWord } from "../status.js"
test("a document draft starts blank and a saved draft keeps the author's pages",()=>{
  const book=readBook({},true)
  expect(book.pages[0].doc.content).toEqual([{type:"paragraph"}])
  book.pages[0].title="My idea"
  expect(readBook({book},true).pages[0].title).toBe("My idea")
  expect(statusWord("draft")).toBe("Draft")
  const read=(name:string)=>readFileSync(import.meta.dir+"/../"+name+".js","utf8")
  expect(read("space-settings")).toContain("document:true")
  expect(read("wfpage")).not.toContain("wfs-agent")
})

import { eventMedia } from "../inbox-event.js"
test("a report can identify an opaque signed file without an inbox event",()=>{
  const url="https://example.org/f/test/file-123?sig=test"
  const files=[{url,name:"Intro_v3_9x16.mp4"},{url,name:"brief.md"},{url:"javascript:void(0)",name:"clip.mp4"}]
  expect(eventMedia({files}).map(f=>f.name)).toEqual(["Intro_v3_9x16.mp4"])
})
