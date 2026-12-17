import { test, expect } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { browserPage } from "../browser-build"

const source = (file:string) => Bun.file(new URL("../"+file,import.meta.url)).text()

test("the cloud page preloads versioned scripts, shares the first read and leaves lazy code out",async()=>{
  const dir=mkdtempSync(tmpdir()+"/dashboard-")
  try {
    const put=(name:string,js:string)=>writeFileSync(dir+"/"+name+".js",js)
    put("startup",await source("startup.js"))
    put("base",`export const state={ws:"one"},LOCAL=false,DESKTOP=false,authHeader=()=>"Bearer key"
      export const request=()=>{throw Error("unexpected session")}
      export const api=async(path,{ws})=>({path,ws})`)
    put("app",'export { firstOpen } from "/startup.js";export const later=()=>import("/later.js")')
    put("later",'export const value=42')
    put("chats",'export * from "/app.js"')
    put("console",'export { firstOpen } from "/startup.js"')
    const html=await browserPage(dir,await source("index.html"))
    const boot=[...html.matchAll(/rel="modulepreload" href="([^"]+)"/g)].map(m=>m[1])
    const entry=(name:string)=>boot.find(path=>path.startsWith("/boot/"+name+"-"))!
    expect(boot.length).toBeLessThan(8)
    for(const name of ["startup","app","console"]) {
      expect(entry(name)).toMatch(/-[a-z0-9]+\.js$/)
      expect(html).toContain('src="'+entry(name)+'"')
    }
    expect(html).toContain('"/chats.js":"/boot/chats-')
    const early=await import(dir+entry("startup")), app=await import(dir+entry("app"))
    expect(early.firstOpen).toBe(app.firstOpen)
    expect(await app.firstOpen).toMatchObject({ws:"one",directory:{ws:"one",path:"/v1/workspaces"},home:{ws:"one",path:"/v1/boards/spaces"}})
    expect((await app.later()).value).toBe(42)
    expect(await source("build.ts")).toMatch(/\/boot\/\*.*immutable/)
  } finally {rmSync(dir,{recursive:true,force:true})}
})

test("the first chat reads settings once and needs neither a logo nor the management lists",async()=>{
  const spaces=await source("spaces.js"),app=await source("app.js")
  const initial=spaces.slice(spaces.indexOf("async function load(ctx"),spaces.indexOf("function mount("))
  expect(initial.match(/\/v1\/settings/g)).toHaveLength(1)
  expect(initial).not.toMatch(/loadWsLogos|\/skills|\/apps\/campaigns|loadSkills|loadKits/)
  expect(app).toMatch(/if \(!workspaceMode\) \{[^}]*loadSettings\(\)/)
  expect(app).toContain("if (!workspaceMode) loadSettings()")
})
