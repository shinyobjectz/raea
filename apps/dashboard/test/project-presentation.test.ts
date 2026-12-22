import { expect, test } from "bun:test"
import { projectCredit } from "../space-model.js"
import { editorDoc } from "../document/inline.js"
import { stored } from "../document/prose.js"
import { embed, readBook, requirements, serialize } from "../document/model.js"
import { briefDetails } from "../document/info.js"

test("project credit uses the Space or an outside poster, including older projects with a worker", async () => {
  const project = { agent: "a-1", agent_name: "Creative Strategist" }
  const space = { name: "NOBS", primary: { name: project.agent_name } }
  expect(projectCredit(project, space)).toBe("NOBS")
  expect(projectCredit({ ...project, poster: "Claude Code" }, space)).toBe("Claude Code")
  expect(projectCredit(project)).toBe("RAEA")
  const chat = await Bun.file(new URL("../space-chat.js", import.meta.url)).text()
  expect(chat).toContain("projectCredit(p,ctx.space)")
  expect(chat).not.toContain(".agent_name")
  const history = await Bun.file(new URL("../workspace.js", import.meta.url)).text()
  expect(history).not.toContain(".bot_name")
})

test("brief details leave the automatic anchor in storage and explicit blocks in the editor", () => {
  const book = readBook({})
  const page = book.pages[0]
  const manual = embed("brief")
  page.doc.content.push(manual)
  const visible = editorDoc(page.doc)
  expect(visible.content.filter(n=>n.attrs).map(n=>n.attrs.id)).toEqual(["results",manual.attrs.id])
  visible.content.unshift({type:"paragraph",content:[{type:"text",text:"Direction"}]})
  page.doc = stored(visible,page.doc)
  const saved = JSON.parse(serialize(book)).pages[0].doc
  expect(saved.content.filter(n=>n.attrs).map(n=>n.attrs.id)).toEqual(["brief","results",manual.attrs.id])
  expect(editorDoc(saved)).toEqual(visible)
})

test("brief details group repeated cuts in a closed disclosure and preserve the full brief", () => {
  const rows = ["Interview","Interview","Interview · mashup","Which angles?"].map((text,i)=>({key:String(i),group:i===3?"Questions":"Cuts",text}))
  const brief = requirements({reports:[{brief:{rows}}]})
  const render = brief => briefDetails({brief,esc:Bun.escapeHTML,markdown:Bun.escapeHTML})
  const html = render(brief)
  expect(html).toContain('<details class="pd-requirements"><summary>Brief requirements</summary>')
  expect(html.match(/<h4>Cuts/g)).toHaveLength(1)
  expect(html).toContain("×2")
  expect(html).toContain("Interview · mashup")
  expect(html).toContain("Which angles?")
  expect(brief.rows).toHaveLength(4)
  expect(render(requirements({input:"Keep this"}))).toContain("Project request")
  expect(render(requirements({}))).toBe("")
})

