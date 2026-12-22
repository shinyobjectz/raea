import { expect, test } from "bun:test"
import { workspacePath } from "../workspace-path.js"
const source = (file:string) => Bun.file(new URL("../"+file,import.meta.url)).text()

test("one status stays outside the changing view until there is a page or an error",async()=>{
  const html=await source("index.html"), spaces=await source("spaces.js")
  expect(html).toContain('<main id="view"></main><div class="opening" role="status">')
  expect(html).toContain("#view:empty + .opening")
  expect(spaces).not.toContain("Loading spaces")
  expect(spaces).toContain("root.replaceChildren()")
})

test("older links keep their destination and malformed sections have a safe parent",()=>{
  for (const [from,to] of Object.entries({
    "/library/assets/lb-a?folder=fo-b&file=it-c":"library/assets/lb-a?folder=fo-b&file=it-c",
    "/projects?client=cl-x":"activity/projects?client=cl-x",
    "/settings/ai":"settings/models", "/libraries/swipe:g":"library/research/g",
    "/libraries/workflows":"library/workflows", "/workflows/agents/a":"library/agents/a",
    "/workflows/campaigns?profile=x":"library/campaigns?profile=x",
    "/library/typo":"library", "/settings/missing":"settings", "/activity/nope":"activity",
    "/activity/chats/%zz":"activity/chats", "/library/clients/%E0%A4":"library/clients",
    "/review":"activity/projects", "/library/clients/":"library/clients",
  })) {
    expect(workspacePath("#"+from)).toBe(to)
    expect(workspacePath("#/"+to)).toBe(to)
  }
})

test("a workspace only honors return addresses it owns",async()=>{
  const {workspaceEntry,returnPath}=await import("../workspace-path.js")
  const entry={i:8,workspace:"a",under:"#/activity/projects"}
  const link="#/spaces/room~t-a"
  expect(workspaceEntry("a",link,entry)).toEqual({path:"spaces/room~t-a",entry})
  expect(workspaceEntry("b",link,entry)).toEqual({path:"spaces",entry:{i:8,workspace:"b"}})
  expect(returnPath("a",entry,"#/spaces/room")).toBe("#/activity/projects")
  for(const other of [null,{...entry,workspace:"b"},{...entry,under:"//external"}])
    expect(returnPath("a",other,"#/spaces/room")).toBe("#/spaces/room")
})

test("the workspace owns back navigation through documents, reviews and embedded tools",async()=>{
  const nav=await source("space-navigation.js")
  expect(nav).toContain("leave(")
  expect(nav).toContain("visit(")
  expect(nav).toContain("e.defaultPrevented")
  const doc=await source("space-document.js")
  expect(doc).toContain("backLink(")
  expect(doc.match(/reviewURL\(project\)/g)).toHaveLength(1)
  expect(await source("spaces.js")).toContain("fileKey(url)")
  expect(await source("wfpage.js")).toContain('history.replaceState(history.state, "", want)')
  for(const editor of ["agentpage","wfpage"]) expect(await source(editor+".js")).toContain("S.back ||")
})


test("Back closes workspace reviews and the canvas stays a separate view",async()=>{
  const review=await source("review.js")
  expect(review).toContain("!S.ctx.workspaceReview && inOneOfMany()")
  expect(review).toContain("ctx.guest || ctx.workspaceReview")
  expect(await source("spaces.js")).toContain("workspaceReview:true")
})

test("a new project by chat reaches a composer, including from an older URL",()=>{
  expect(workspacePath("#/chats/new?ask=Start%20here")).toBe("spaces?compose=1&ask=Start%20here")
  expect(workspacePath("#/chats/@ab")).toBe("spaces?agent=ab")
  expect(workspacePath("#/chats/outside~t-a")).toBe("review/t-a")
  expect(workspacePath("#/settings/integrations")).toBe("settings/apps")
  expect(workspacePath("#/settings/app/agents")).toBe("settings/models")
})

test("opening history loads the thread and cancelled creation leaves the current view intact",async()=>{
  expect(await source("workspace.js")).toContain("return session.load()")
  const creation=await source("space-settings.js")
  expect(creation).not.toContain("await newAgent(); return ctx.reload()")
  expect(creation).not.toContain("await B.newBoard(); return ctx.reload()")
  expect(await source("space-chat.js")).toContain("s.attachments=selected")
})

test("Ideate can call the prompt renderer after mounting its composer",async()=>{
  const ideate=await source("voicebox.js")
  expect(ideate).toContain('import { say } from "/prompts.js"')
  expect(ideate).not.toMatch(/\b(?:const|let|var|function)\s+say\b/)
  expect(ideate).toContain('say("ideate.heard.started"')
})

test("campaign history still opens by bookmark without an App kits section", async () => {
  const {sections, workspacePath} = await import("../workspace-path.js")
  expect(Object.keys(sections)).not.toContain("campaigns")
  expect(workspacePath("#/workflows/campaigns?profile=x")).toBe("library/campaigns?profile=x")
})
