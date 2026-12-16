import { STATUS } from "../status.js"
import { expect, test } from "bun:test"
import { chatState, eventMedia, inboxEvent } from "../inbox-event.js"
import { inboxGroups } from "../project-groups.js"

const clip = { type: "video", url: "/f/clip" }
const ready = { id: "a", kind: "check", band: "waiting", intent: "fyi", media: [clip, clip], summary: "Compare the endings." }

test("the same project can ask for a decision, show a cut, or record an answer", () => {
  const sign = { ...ready, intent: undefined, stage: { name: "Client sign-off" }, ask: { open: 2, countShort: true, count: "1 of 10 planned" } }
  expect(inboxEvent(sign)).toMatchObject({ title: "2 questions before client sign-off", detail: "1 of 10 planned cuts", action: "Review questions" })
  expect(inboxEvent(ready)).toMatchObject({ title: "2 videos ready for review", detail: ready.summary })
  expect(inboxEvent({ ...ready, kind: "round", version: 2, answer: "changes", note: "Hold the last frame" }).detail).toContain("Hold the last frame")
  expect(inboxEvent({ ...ready, kind: "round", answer: "approved", by: ["Ada@example.org"] }).detail).toBe("Approved by Ada")
})

test("only the event's own viewable files can be previews", () => {
  expect(eventMedia({ kind: "round", media: [], earlier: [ready] })).toEqual([])
  expect(eventMedia({ files: [clip, { type: "video", url: "out/local.mp4" }] })).toEqual([clip])
  expect(inboxEvent({ kind: "comments", comments: { count: 2, latest: [{ name: "Sam", body: "Tighter" }] } }).detail).toContain("Tighter")
})

test("decisions, live activity, previews and history use the same keyboard order", () => {
  const entries = [ready, { ...ready, id: "b", intent: undefined }, { id: "c", band: "working" }, { id: "d", band: "feed" }]
  expect(inboxGroups(entries, new Set(), String).visible.map(e => e.id)).toEqual(["b", "c", "a", "d"])
})

test("an old chat waiting to retry is history, a live one comes first, and a question stays visible", () => {
  const chat = { status: "in_progress", updated_at: 10 }
  expect(chatState(chat, 11000)).toBe("previous")
  expect(chatState(chat, 9000)).toBe("working")
  expect(chatState({ ...chat, status: "completed", waiting: "reply" }, 11000)).toBe("you")
})

test("status labels stay consistent between project cards and timed events", () => {
  for (const kind of ["failed", "stopped"]) expect(inboxEvent({ kind, text: "Run ended" })).toEqual({ title: STATUS[kind], detail: "Run ended" })
})
