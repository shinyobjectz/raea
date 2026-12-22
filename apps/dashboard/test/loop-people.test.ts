import {expect,test} from "bun:test"
import {loopLines, loopPeople} from "../loop-people.js"

test("In the loop shows people and searchable email addresses, including outside recipients",()=>{
  const lines=loopLines(["agent:ag_1","mcp:tool:ana@example.org",{via:"agent",id:"ag_2"},{via:"email",id:"Ana@Example.org"},"ana@example.org","sam+ad@example.org","email:agent:bot@example.org"])
  expect(lines).toEqual(["email:ana@example.org","email:sam+ad@example.org"])
  const people=loopPeople([{email:"Ana@example.org",name:"Ana"},{name:"Reviewer",id:"ag_1"},{email:"B@example.org",name:"Bo"}],lines)
  expect(people.map(p=>[p.line,p.name,p.detail,p.kind])).toEqual([
    ["email:ana@example.org","Ana","ana@example.org","person"],
    ["email:b@example.org","Bo","b@example.org","person"],
    ["email:sam+ad@example.org","sam+ad@example.org","","person"],
  ])
})
