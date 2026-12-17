import { test, expect } from "bun:test"
import { galleryFirst, reviewSections } from "../review-entry.js"

test("shared review starts with the gallery and keeps the selected cut on refresh",()=>{
  const s={ctx:{guest:true},p:{status:"needs_you"},files:[{}]}
  expect(galleryFirst(s)).toBe(true)
  expect(galleryFirst({...s,files:[{},{}]})).toBe(true)
  expect(galleryFirst({...s,autoCanvas:true})).toBe(false)
  expect(galleryFirst({...s,ctx:{guest:false}})).toBe(false)
  expect(galleryFirst({...s,files:[]})).toBe(false)
  expect(galleryFirst({...s,p:{status:"working"}})).toBe(false)
})
test("review groups follow visible files across documents, versions, sizes and rotated signatures",()=>{
  const report={links:["brief","a1?old","b","a2","master"],board:{groups:[
    {title:"B",files:[0,2,24]},{title:"A",files:[4,1,3,2]},{title:"Empty",files:[-1]}]}}
  const files=["a1?new","a2","b","extra","master"].map(src=>({src}))
  const stacks=[[0,1],[2],[3]].map(ids=>({versions:ids.map(n=>({items:[n],master:n===1?{1:4}:{}}))}))
  const key=(s:string)=>s.split("?")[0]
  expect(reviewSections(report,files,stacks,key)).toEqual([
    {title:"B",files:[1]},{title:"A",files:[0]},{title:"More results",files:[2]}])
  expect(reviewSections(null,files,stacks,key)).toEqual([{title:"",files:[0,1,2]}])
})
test("review links ship a guest gallery without importing a dashboard page",async()=>{
  const source=await Bun.file(new URL("../review.js",import.meta.url)).text()
  expect(source).toContain("if (galleryFirst(s))")
  expect(source).toContain("reviewSections(")
  expect(source).toContain("data-find-cut")
  expect(await Bun.file(new URL("../review-entry.js",import.meta.url)).text()).not.toMatch(/^import /m)
})

test("download-disabled links offer no file menu, package button or delivery download",async()=>{
  const source=await Bun.file(new URL("../review.js",import.meta.url)).text()
  expect(source).toContain('fileBtn = () => S.p.downloads === false ? ""')
  expect(source).toContain('allowDownload = S.p.downloads !== false')
  expect(source).toMatch(/allowDownload \? .<button [^>]*data-lb="dl"/)
  expect(source).toContain("allowDownload && d.packages")
})
