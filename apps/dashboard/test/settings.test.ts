import { expect, test } from "bun:test"
import { workspacePath, preferences, pluginPages, pluginCatalog } from "../workspace-path.js"
const source = (file:string) => Bun.file(new URL("../"+file+".js",import.meta.url)).text()

test("Settings has one Plugins entry and covers personal, workspace, people, spaces and reusable skills",()=>{
  expect(Object.keys(preferences)).toEqual(["account","workspace","people","spaces","connections","skills","method"])
  expect(preferences.connections[0]).toBe("Plugins")
  expect(preferences.method[0]).not.toContain("agents")
  for(const key of Object.keys(preferences)) expect(workspacePath("#/settings/"+key)).toBe(key==="skills"?"library/skills":"settings/"+key)
  expect(workspacePath("#/settings/clients")).toBe("library/clients")
  expect(workspacePath("#/settings/invite")).toBe("settings/invite")
  expect(workspacePath("#/settings/plugins")).toBe("settings/connections")
})

test("existing and new destinations share plugin navigation without changing bookmark targets",()=>{
  expect(Object.keys(pluginPages)).toEqual(["connections","apps","ads","models","agents","paid-tools"])
  for(const key of Object.keys(pluginPages)) expect(workspacePath("#/settings/"+key+"?from=chat")).toBe("settings/"+key+"?from=chat")
  expect(workspacePath("#/plugins")).toBe("settings/connections")
  expect(workspacePath("#/settings/integrations")).toBe("settings/apps")
  expect(workspacePath("#/settings/ai")).toBe("settings/models")
  expect(workspacePath("#/settings/app/agents")).toBe("settings/models")
})

test("the plugin catalog separates apps and ads while retaining the combined view",()=>{
  const items=[{kind:"composio",id:1},{kind:"zernio",id:2}]
  expect(pluginCatalog("connections",items)).toEqual(items)
  expect(pluginCatalog("apps",items)).toEqual([items[0]])
  expect(pluginCatalog("ads",items)).toEqual([items[1]])
})

test("skill, agent and model scopes retain the linked identity even when its name is unavailable",async()=>{
  const {scopeOf}=await import("../settings-controls.js")
  const ctx={clients:[{id:"a",name:"North"}]}
  expect(scopeOf(ctx,{client:null})).toBe("Workspace")
  expect(scopeOf(ctx,{client:"a"})).toBe("North")
  expect(scopeOf(ctx,{client:"b"})).toBe("Identity")
})

test("people, owner and budget controls follow workspace roles and require a successful owner check",async()=>{
  const {settingsAccess}=await import("../settings-controls.js")
  const owner={role:"owner"}, admin={role:"admin"}, member={role:"member"}
  const members=[owner,admin,member]
  expect(settingsAccess(member,members)).toEqual({admin:false,canOwn:false})
  expect(settingsAccess(admin,members)).toEqual({admin:true,canOwn:false})
  expect(settingsAccess(owner,members)).toEqual({admin:true,canOwn:true})
  expect(settingsAccess(admin,undefined).canOwn).toBe(false)
  expect(settingsAccess(admin,[member,admin]).canOwn).toBe(true)
  expect(settingsAccess({...admin,kind:"key"},members).canOwn).toBe(true)
})

test("every settings area keeps its existing form or editor and staff-only administration stays separate",async()=>{
  const workspace=await source("workspace"), settings=await source("settings")
  expect(workspace).toContain("configure(ctx,rooms[")
  expect(workspace).toContain("ctx.admin && pick")
  expect(workspace).toContain("state.staff?{admin:")
  expect(workspace).toContain('aria-label="Plugins"')
  expect(workspace).toContain("plugins.mount(tool(),key)")
  for(const field of ["accountRows","workspaceRows","peopleRows","modelRows","paidTools","workspaceMethod"]) expect(settings).toContain(field)
  expect(settings).toContain("paused && !admin()")
  expect(settings).toContain("section.isConnected && admin()")
  expect(await source("settings-spend")).toContain("right: access.canOwn")
  expect(settings).not.toContain('title: "How agents work"')
})

test("the staff directory names the workspace being managed",async()=>{
  const admin=await source("admin")
  expect(admin).toContain('placeholder: "Search workspaces"')
  expect(admin).toContain('label: "Remove workspace"')
  expect(admin).not.toMatch(/Search clients|Remove client|No clients match|>Clients</)
})

test("identity forms use one name while retaining client IDs and API paths",async()=>{
  const form=await source("settings"), space=await source("space-settings")
  expect(form).toContain('title: "Remove identity"')
  expect(form).toContain('title: "Add an identity"')
  expect(form).toContain('"/v1/clients"')
  expect(form).not.toMatch(/Remove client|Add a client|No clients yet|A client needs a name|for this client|clients: "Clients"/)
  expect(space).not.toContain("previous client")
})
