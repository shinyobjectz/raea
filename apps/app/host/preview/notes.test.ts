// host/preview/notes.ts: notes on a project's file, pinned to a part and a point (raea docs/preview.feature PV5a).
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { expect, it } from "vitest"
import { fileNotes, notesFile } from "./notes.ts"

it("keeps a model's notes in the project, pinned to a part and a point, and drops the file with the last one", async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "notes-"))
  mkdirSync(path.join(dir, "media"))
  writeFileSync(path.join(dir, "media/chair.glb"), "glb")
  const dirOf = async () => dir
  const at = { project: "p", path: "media/chair.glb" }
  const a = await fileNotes({ ...at, op: "add", note: { text: " The left arm is too thin ", pin: { name: "arm.L", point: [0.4, 1.1, 0.02] } } }, dirOf)
  expect(a.notes).toHaveLength(1)
  expect(a.notes[0]).toMatchObject({ text: "The left arm is too thin", by: "person", pin: { name: "arm.L", point: [0.4, 1.1, 0.02] } })
  await fileNotes({ ...at, op: "add", note: { text: "Seat colour is right" } }, dirOf)
  const listed = await fileNotes({ ...at, op: "list" }, dirOf)
  expect(listed.notes.map((n) => n.text)).toEqual(["The left arm is too thin", "Seat colour is right"])
  expect((await fileNotes({ ...at, op: "done", id: a.notes[0].id }, dirOf)).notes[0].done).toBe(true)
  await fileNotes({ ...at, op: "remove", id: listed.notes[0].id }, dirOf)
  expect(existsSync(notesFile(dir, at.path))).toBe(true)
  await fileNotes({ ...at, op: "remove", id: listed.notes[1].id }, dirOf)
  expect(existsSync(notesFile(dir, at.path))).toBe(false)
  await expect(fileNotes({ ...at, op: "add", note: { text: "  " } }, dirOf)).rejects.toThrow("needs words")
  await expect(fileNotes({ project: "p", path: "../outside.glb", op: "list" }, dirOf)).rejects.toThrow("no such file")
})
