import { test, expect } from "bun:test"
import { readFileSync } from "node:fs"
import * as forms from "../source-draft.js"

const brief = { key: "brief", type: "long", label: "What do you need?", required: true }
const size = { key: "first_size", type: "choice" }
const flow = { name: "Brief-to-Video", fields: [brief, size] }
const url = "https://drive.google.com/drive/folders/12345678901234"
test("Project name is separate from the brief, including drafts started in a Space", () => {
  const layout = forms.projectFields(flow)
  expect(layout.named).toBe(true)
  expect(layout.doc).toBe(brief)
  expect(layout.rest).toEqual([size])
  expect(layout.lead).toBeUndefined()
  expect(forms.briefText(flow, "Lead with the guest.\n" + url)).toBe("Lead with the guest.")
  expect(forms.briefText(flow, flow.name + " " + url)).toBe("")
  expect(forms.briefText(flow, "Keep the brand URL https://example.com")).toBe("Keep the brand URL https://example.com")
  const other = forms.projectFields({ name: "Custom intake", fields: [brief, size] })
  expect(other.named).toBe(false)
  expect(other.lead).toBe(brief)
  const doc = { key: "brief", type: "document", required: true }
  expect(forms.projectFields({ ...flow, fields: [doc, size] }).doc).toBe(doc)
})
test("Project name alone or with footage cannot stand in for a required brief", () => {
  const linked = { name: "External.pdf", url: "https://example.org/external.pdf" }
  expect(forms.briefAnswer(brief, { text:"", links:[{ name:"Shoot", url }, { url:"https://example.org/raw", saved:"clip" }] })).toBe("")
  expect(forms.briefAnswer(brief, { text:"", links:[linked] })).toBe("External.pdf")
  expect(forms.briefAnswer(brief, { text:"Caption this.", links:[linked] })).toBe("Caption this.")
  expect(forms.briefAnswer({ type:"document" }, { text:"", links:[linked] })).toBe("")
})
test("Developer runs cannot be started or selected on the board, project form or campaigns page", () => {
  const src = (file: string) => readFileSync(new URL("../" + file, import.meta.url), "utf8")
  for (const name of ["newproject.js", "projects.js", "project-mode.js", "views.js", "campaigns.js", "ai/src/pages/board.tsx"]) {
    expect(src(name)).not.toMatch(/Test project|View private tests|New test|mode=test|testOption|showTests|mode:\s*"test"|option\("test"/)
  }
})
