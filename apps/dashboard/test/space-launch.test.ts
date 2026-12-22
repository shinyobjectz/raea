import {expect,test} from "bun:test"
import {startInSpace, launches, activity, observeLaunch} from "../space-launch.js"

test("a Space sees its own pending submission immediately and can recover a rejected draft",async()=>{
  const changes:string[]=[]
  const stop=observeLaunch("space",()=>changes.push(launches("space")[0]?.error || "sending"))
  const draft={__title:"Interview"}
  let refuse!: (e:Error)=>void
  const save=new Promise((_,reject)=>{refuse=reject})
  const input={title:"Interview",draft}
  const sent=startInSpace("space",{id:"flow"},input,()=>save)
  expect(changes).toEqual(["sending"])
  expect(launches("other")).toEqual([])
  let attempts=1
  await startInSpace("space",{id:"flow"},input,()=>{attempts++})
  expect(attempts).toBe(1)
  refuse(Object.assign(Error("Missing field"),{status:422}))
  await sent
  expect(launches("space")[0].draft).toEqual(draft)
  expect(changes.at(-1)).toBe("Missing field")
  const p={id:"p",status:"working"}
  expect(await startInSpace("space",{id:"flow"},input,()=>p)).toEqual(p)
  expect(launches("space")).toEqual([])
  stop()
})
test("only a current running project animates, even when old working events remain",()=>{
  const now=Date.now(), p={status:"working",updated_at:now}
  expect(activity(p,{kind:"working"},now)?.animate).toBe(true)
  expect(activity(p,null,now+360000)?.animate).toBe(false)
  for(const status of ["failed","needs_you","delivered","stopped"])expect(activity({...p,status},{kind:"working"},now)).toBeNull()
  expect(activity(p,{kind:"round"},now)).toBeNull()
})
