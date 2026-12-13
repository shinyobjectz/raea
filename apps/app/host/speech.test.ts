import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, test } from "vitest"
import { MOST, readAloud, speechPath } from "./speech.ts"

// A text's words read aloud (raea docs/timeline.feature TL7j): a sound file of the project's, made once.

let dir = ""
beforeEach(() => void (dir = mkdtempSync(path.join(tmpdir(), "raea-speech-"))))
afterEach(() => rmSync(dir, { recursive: true, force: true }))

test("the file is named by the words and their hash", () => {
  expect(speechPath("Hello, World!")).toMatch(/^media\/speech\/hello-world-[0-9a-f]{8}\.mp3$/)
  expect(speechPath("Hello, World!")).not.toBe(speechPath("Hello, world!"))
  expect(speechPath("¡¿?!")).toMatch(/^media\/speech\/speech-[0-9a-f]{8}\.mp3$/)
  expect(speechPath("a ".repeat(60)).length).toBeLessThan(70)
})

test("the words are made into a file in the project once: read again, nothing is made", async () => {
  const made: string[] = []
  const deps = {
    dirOf: async (w: string, p: string) => (w === "Raea" && p === "p1" ? dir : null),
    gen: async (text: string, out: string) => {
      made.push(text)
      const f = path.join(out, "x.mp3")
      writeFileSync(f, `voice:${text}`)
      return f
    },
    seconds: async () => 1.5,
  }
  const got = await readAloud({ workspace: "Raea", project: "p1", text: "  The tide\n is out.  " }, deps)
  expect(got.path).toBe(speechPath("The tide is out."))
  expect(got.file).toBe(path.join(dir, got.path))
  expect(got.seconds).toBe(1.5)
  expect(readFileSync(got.file, "utf8")).toBe("voice:The tide is out.")
  // again: the kept file, no second voice
  expect(await readAloud({ workspace: "Raea", project: "p1", text: "The tide is out." }, deps)).toEqual(got)
  expect(made).toEqual(["The tide is out."])
})

test("no words, too many, no project folder, or a voice with no length are said, and nothing is kept", async () => {
  const deps = { dirOf: async () => dir, gen: async () => "", seconds: async () => 1 }
  await expect(readAloud({ workspace: "Raea", project: "p1", text: "   " }, deps)).rejects.toThrow("no words")
  await expect(readAloud({ workspace: "Raea", project: "p1", text: "a".repeat(MOST + 1) }, deps)).rejects.toThrow(`at most ${MOST}`)
  await expect(readAloud({ workspace: "Raea", project: "p1", text: "hi" }, { ...deps, dirOf: async () => null })).rejects.toThrow("hasn't the project's folder")
  const silent = { dirOf: async () => dir, gen: async (_: string, out: string) => (writeFileSync(path.join(out, "s.mp3"), ""), path.join(out, "s.mp3")), seconds: async () => 0 }
  await expect(readAloud({ workspace: "Raea", project: "p1", text: "hush" }, silent)).rejects.toThrow("no length")
  expect(existsSync(path.join(dir, speechPath("hush")))).toBe(false)
})
