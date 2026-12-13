import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { expect, test, vi } from "vitest"
import { beatFor, wordsFor } from "./analyse"

const render = () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "raea-analyse-"))
  const file = path.join(dir, "cut.mp4")
  writeFileSync(file, "")
  return file
}

test("the words said are heard once, kept beside the render as NAME.words.json, and read from there after", async () => {
  const file = render()
  const heard = vi.fn(async () => [{ i: 0, start: 0, end: 1.2, text: "Hold it.", words: [{ text: " Hold", start: 0, end: 0.4 }, { text: " it.", start: 0.5, end: 1.2 }] }])
  expect(await wordsFor(file, heard)).toEqual([{ text: "Hold", start: 0, end: 0.4 }, { text: "it.", start: 0.5, end: 1.2 }])
  expect(JSON.parse(readFileSync(file.replace(/\.mp4$/, ".words.json"), "utf8"))).toHaveLength(2)
  await wordsFor(file, heard)
  expect(heard).toHaveBeenCalledTimes(1)
})

test("the beat is found once and kept beside the render as NAME.beats.json", async () => {
  const file = render()
  const beat = vi.fn(async () => ({ tempo: 120, perBar: 4, beats: [0, 0.5, 1] }))
  expect(await beatFor(file, beat)).toEqual({ tempo: 120, perBar: 4, beats: [0, 0.5, 1] })
  await beatFor(file, beat)
  expect(beat).toHaveBeenCalledTimes(1)
})
