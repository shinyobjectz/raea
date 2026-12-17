import { test, expect } from "bun:test"
import { workspacePath } from "../workspace-path.js"

const source = (file:string) => Bun.file(new URL("../"+file,import.meta.url)).text()
test("the first frame cannot show the rail or header while choosing a workspace",async()=>{
  const html=await source("index.html"), app=await source("app.js")
  expect(html).toContain("<body data-opening>")
  expect(html).toMatch(/body\[data-opening\] > \.rail, body\[data-opening\] > \.app > header\s*\{[^}]*display:\s*none/)
  expect(app).toContain("delete document.body.dataset.opening")
  expect(app.indexOf("if (workspaceMode)")).toBeLessThan(app.indexOf('said = "inbox"'))
  expect(await source("spaces.js")).toMatch(/initial \?\? api\("\/v1\/boards\/spaces"/)
})

test("workspace addresses, bookmarks and older navigation all stay in Spaces",async()=>{
  for (const [from,to] of Object.entries({
    "":"spaces", "/":"spaces","/spaces/a~b":"spaces/a~b", "/libraries":"library",
    "/libraries/effects":"library/effects", "/inbox":"activity", "/projects":"activity/projects",
    "/projects/t-abc?from=inbox":"review/t-abc?from=inbox", "/agents/a":"library/agents/a",
    "/workflows/agents":"library/agents", "/settings/clients":"library/clients",
    "/settings/client-cl-abc":"library/clients/cl-abc", "/workflows/w?edit":"library/workflows/w?edit",
    "/settings/models":"settings/models", "/chats/a~b":"activity/chats/a~b",
    "/plugins":"settings/connections","/unknown":"spaces","/publish":"activity/sharing",
  })) {
    expect(workspacePath("#"+from)).toBe(to)
    expect(workspacePath("#/"+to)).toBe(to)
  }
  const spaces=await source("spaces.js")
  expect(spaces).toContain('href="#/library"')
  expect(spaces).not.toContain('dropdown(q("[data-library]")')
})

test("leaving a review by navigation detaches its return handler before teardown",async()=>{
  const sourceText=await source("spaces.js")
  expect(sourceText).toMatch(/ctx\.reviewHost=null\s+closeReview\(/)
  expect(sourceText).toContain("if (ctx.reviewHost!==h) return")
})

test("late workflow content is scoped to its still mounted editor",async()=>{
  const extra=await source("workflow-extras.js")
  expect(extra).toContain("method?.isConnected && m.workflowMethod(method,id")
  expect(extra).toContain("notes?.isConnected && m.workflowNotes(notes,id)")
})

test("workspace tools draw their own lists instead of dashboard tiles",async()=>{
  for (const [name,list] of [["plugins","sw-connections"],["publish","sw-shares"],["admin","sw-admin"]]) {
    const js=await source(name+".js")
    expect(js).toContain('root.closest(".sp-work")')
    expect(js).toContain(list)
  }
})
