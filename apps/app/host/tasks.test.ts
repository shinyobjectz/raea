// host/tasks.ts: comment tasks marked from outside raea (`raea show --on ITEM --working ID`), saved on the item and
// kept for the page to read (docs/review.feature R3).
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterAll, describe, expect, test, vi } from "vitest"
import { saveItem } from "./feed-items.ts"

const tmp = mkdtempSync(path.join(os.tmpdir(), "raea-tasks-"))
vi.stubEnv("RAEA_FEED_MEDIA", path.join(tmp, "media"))
vi.stubEnv("RAEA_INBOX_DIR", path.join(tmp, "inbox"))
const { markTask, marksAfter } = await import("./tasks.ts")
afterAll(() => vi.unstubAllEnvs())

const dir = path.join(tmp, "Studio/raea/projects/launch")
mkdirSync(dir, { recursive: true })
const places = [{ workspace: "Raea", project: "launch", title: "Launch", dir }]
const by = { name: "Claude Code", inbox: "claude-1234" }
const person = { kind: "person", name: "Shane" }
saveItem(dir, { id: "i-show-1", project: "launch", type: "look", by, comments: [{ id: "cm-1", text: "warmer", author: person, when: "", kind: "edit", sent: "n-1" }, { id: "cm-2", text: "kept", author: person, when: "", kind: "note" }] })
const onDisk = () => JSON.parse(readFileSync(path.join(dir, ".raea/feed/i-show-1.json"), "utf8")) as { comments: { id: string; task?: Record<string, unknown> }[] }

describe("marking an outside session's comments", () => {
  test("working, then done with a note: saved on the item, and kept for the page in order", async () => {
    const before = marksAfter(0).seq
    expect(await markTask({ item: "i-show-1", comments: ["cm-1"], state: "working", by, sub: "grade" }, places)).toEqual({ item: "i-show-1", project: "launch", comments: ["cm-1"], state: "working" })
    expect(onDisk().comments[0].task).toMatchObject({ state: "working", by: "Claude Code", sub: "grade" })
    await markTask({ item: "i-show-1", comments: ["cm-1"], state: "done", by, note: "warmer by a stop" }, places)
    expect(onDisk().comments[0].task).toMatchObject({ state: "done", note: "warmer by a stop" })
    const { seq, marks } = marksAfter(before)
    expect(marks.map((m) => m.tasks["cm-1"].state)).toEqual(["working", "done"])
    expect(marksAfter(seq).marks).toEqual([])
    expect(marksAfter(seq + 99).marks.length).toBeGreaterThanOrEqual(2)
  })

  test("working with asks (raea show --working ID --ask TEXT): the comment read as asks is saved on it and kept for the page", async () => {
    const before = marksAfter(0).seq
    await markTask({ item: "i-show-1", comments: ["cm-1"], state: "working", by, asks: ["warmer by a stop", "keep the sky"] }, places)
    expect(onDisk().comments[0].task).toMatchObject({ state: "working", asks: ["warmer by a stop", "keep the sky"] })
    expect(marksAfter(before).marks[0].tasks["cm-1"].asks).toEqual(["warmer by a stop", "keep the sky"])
  })

  test("DR6: the note's state, each ask's and a clip to sign are saved and kept for the page; done on a note is refused", async () => {
    const render = "c".repeat(64)
    const before = marksAfter(0).seq
    await markTask({ item: "i-show-1", comments: ["cm-1"], state: "working", by, asks: ["warmer", "hold it longer"], status: "to sign", states: "passing,to sign", sign: { ask: 2, clip: "/tmp/hold.mp4", render, frames: [10, 40] } }, places)
    expect(onDisk().comments[0].task).toMatchObject({ status: "to sign", states: ["passing", "to sign"], clips: [{ ask: 2, clip: "/tmp/hold.mp4", render, frames: [10, 40] }] })
    expect(marksAfter(before).marks[0].tasks["cm-1"]).toMatchObject({ status: "to sign", clips: [{ ask: 2 }] })
    await expect(markTask({ item: "i-show-1", comments: ["cm-1"], state: "done", by, note: "done" }, places)).rejects.toThrow("raea show: cm-1 is a note: it closes when the person retires it, not when the agent marks it done")
    expect(onDisk().comments[0].task).toMatchObject({ state: "working", status: "to sign" })
    await expect(markTask({ item: "i-show-1", comments: ["cm-1"], state: "working", by, status: "done" }, places)).rejects.toThrow(/raea show: --status is one of/)
    await expect(markTask({ item: "i-show-1", comments: ["cm-1"], state: "working", by, sign: { ask: 2, clip: "hold.mp4", render } }, places)).rejects.toThrow(/--clip FILE: the clip's absolute path/)
  })

  test("refuses what can't be marked, saying why", async () => {
    await expect(markTask({ item: "i-none", comments: ["cm-1"], state: "done", by }, places)).rejects.toThrow(/no item i-none/)
    await expect(markTask({ item: "i-show-1", comments: ["cm-2"], state: "done", by }, places)).rejects.toThrow(/cm-2 isn't sent/)
    await expect(markTask({ item: "i-show-1", comments: ["cm-1"], state: "started", by }, places)).rejects.toThrow(/--working ID or --done ID/)
    await expect(markTask({ item: "i-show-1", comments: ["cm-1"], state: "done", by: {} }, places)).rejects.toThrow(/by.name/)
  })
})
