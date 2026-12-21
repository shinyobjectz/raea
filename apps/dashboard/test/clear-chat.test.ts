import {test,expect} from "bun:test"
import { clearSpaceChat } from "../space-model.js"

function setup(){
  const room={id:"s",name:"Studio",mine:{bot:"agent",session:"thread",pinned:true},turn:{text:"old"}}
  const writes: unknown[]=[]
  const ctx={alive:()=>true,space:room,chat:{busy:()=>false},preference:async(s:typeof room,patch:object)=>{
    writes.push(patch)
    Object.assign(s.mine,patch)
  },redraw:async()=>{writes.push("redraw")}}
  return {ctx,room,writes}
}

test("clear chat detaches just my conversation and removes the old preview",async()=>{
  const {ctx,room,writes}=setup()
  await clearSpaceChat(ctx,room,async()=>true)
  expect(writes).toEqual([{bot:null,session:null},"redraw"])
  expect(room.mine.pinned).toBe(true)
  expect(room.turn).toBeUndefined()
})
test("cancel, an active turn or switching sessions keeps the conversation intact",async()=>{
  const {ctx,room,writes}=setup()
  await clearSpaceChat(ctx,room,async()=>false)
  await clearSpaceChat(ctx,room,async()=>{room.mine.session="new";return true})
  ctx.chat.busy=()=>true
  await clearSpaceChat(ctx,room,async()=>true)
  expect(room.turn.text).toBe("old")
  expect(writes).toEqual([])
})
test("a failed save keeps the old preview and chat",async()=>{
  const {ctx,room}=setup()
  ctx.preference=async()=>{throw Error("offline")}
  await expect(clearSpaceChat(ctx,room,async()=>true)).rejects.toThrow("offline")
  expect(room.mine.session).toBe("thread")
  expect(room.turn.text).toBe("old")
})
