import { test, expect } from "bun:test"
import { activityGroups, inboxGroups, projectGroups, previewable } from "../project-groups.js"

const one = { id: "a", title: "One · First", from: "flow", agent: "helper", client: "client", input: "This brief", status: "stopped" }
const two = { ...one, id: "b", title: "One · Second" }
const ids = (rows: { id: string }[]) => rows.map(x => x.id)
test("matching submissions and explicit forks expand without changing records", () => {
  for (const next of [two, { ...two, from: one.id, input: "Different" }]) {
    const list = [next, one]
    expect(ids(projectGroups(list, new Set()).visible)).toEqual(["b"])
    expect(ids(projectGroups(list, new Set(["b"])).visible)).toEqual(["b","a"])
    expect(projectGroups(list, new Set(), true).visible).toEqual(list)
    expect(list.length).toBe(2)
  }
})
test("different briefs, clients, test mode, files, workflows, owners, active work and failures stay separate", () => {
  for (const diff of [{input: "other"}, {client: null}, {mode: "test"}, {attachments: [{}]}, {from: "other"}, {assignee: "person"}]) {
    expect(projectGroups([one, {...two,...diff}],new Set()).visible.length).toBe(2)
  }
  for (const status of ["failed","working","queued","needs_info"]) expect(projectGroups([{...one,status},{...two,status}],new Set()).visible.length).toBe(2)
})
const notice = { ...one, project: "p", band: "waiting", kind: "check", intent: "fyi" }
const other = { ...notice, project: "q", id: "b" }
test("only visible notifications participate in navigation and read receipts, decisions come first", () => {
  const decision = { ...other, intent: "approve", id: "c" }
  const list = [notice, other, decision]
  const result = inboxGroups(list, new Set(), String)
  expect(ids(result.visible)).toEqual(["c","a"])
  expect(result.attention).toBe(1)
  expect(result.updates).toBe(2)
  expect(result.folds.get("a")).toMatchObject({ related: true, count: 1 })
  expect(ids(inboxGroups(list, new Set(["a"]), String).visible)).toEqual(["c","a","b"])
  expect(inboxGroups(list, new Set(), String, true).visible.length).toBe(3)
  for (const diff of [{comments:{count:1}},{hidden:true},{agent:"other"},{client:"other"},{title:"One"}]) expect(inboxGroups([notice,{...other,...diff}],new Set(),String).visible.length).toBe(2)
})

test("board history preserves report links and expands only one project", () => {
  const rows = [{p:"a",r:"3"}, {p:"b",r:"5"}, {p:"a",r:"2"}, {p:"b",r:"4"}]
  expect(activityGroups(rows, new Set()).map(r => r.r)).toEqual(["3","5"])
  expect(activityGroups(rows, new Set(["a"])).map(r => r.r)).toEqual(["3","5","2"])
})

test("only informational uploads and private tests use related titles, never live decisions", () => {
  const uploads = [one,two].map(p => ({...p, from:"outside", status:"needs_you", waiting:{decides:"approve"}}))
  expect(projectGroups(uploads, new Set()).visible.length).toBe(2)
  const tests = uploads.map(p => ({...p, mode:"test", private_review:true}))
  expect(projectGroups(tests, new Set()).visible.length).toBe(1)
  const rows = tests.map(p => ({p:p.id}))
  expect(activityGroups(rows, new Set(), tests).length).toBe(1)
  expect(activityGroups(rows, new Set(["a"]), tests).length).toBe(2)
})

test("private worker paths cannot stand in for a playable preview", () => {
  expect(previewable("out/cuts/movie.mp4")).toBe(false)
  expect(previewable("https://media.example/f/video")).toBe(true)
  expect(previewable("/f/movie.mp4")).toBe(true)
})
