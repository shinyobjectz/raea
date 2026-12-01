// The seen pack's two looks (12-01): what happens, on the contact sheet, and how it looks, on frames at full size.
import { expect, test } from "bun:test"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { LOOKS, looks, looksFresh, stem } from "../src/media.ts"
import { SECOND, second, unjudged } from "../src/packs/look.ts"
import { CLIP, project, put, touch } from "./project.ts"

test("a video's frames at full size are made beside it, and again only after it changes", () => {
  const f = put(project({}), "out/cuts/acme_dog_hook1_v1_9x16.mp4", readFileSync(CLIP))
  touch(f, -60)
  expect(looksFresh(f)).toBe(false)
  const made = looks(f)
  expect(made.length).toBe(LOOKS)
  expect(made.every((p) => existsSync(p) && p.startsWith(`${stem(f)}.looks`))).toBe(true)
  expect(looksFresh(f)).toBe(true)
  writeFileSync(f, readFileSync(CLIP))
  touch(f, 60)
  expect(looksFresh(f)).toBe(false)
})

test("a look at the sheet alone doesn't pass: the design is judged at full size, in its own words", () => {
  expect(unjudged({})).toBe(true)
  expect(unjudged({ look: "looks good" })).toBe(true)
  expect(unjudged({ look: "Captions are 72 px bold with the spoken word in yellow, as the reference's; the offer is one pill, not three boxes." })).toBe(false)
})

test("the second opinion is asked once for a file as it is, the faults it found first, and again after it changes", () => {
  const f = put(project({}), "out/cuts/acme_dog_hook1_v1_9x16.mp4", readFileSync(CLIP))
  let asked = 0
  const ask = () => (asked++, SECOND.map((_, i) => ({ choice: i === 3 ? "yes" : "no", says: i === 3 ? "yes (0.81)" : "no (0.9)" })))
  const says = second(f, ask)!
  expect(says.split("\n")[0]).toBe(`  FOUND (yes (0.81)): ${SECOND[3]}`)
  expect(says.split("\n")[1]).toStartWith("  clear")
  expect(second(f, ask)).toBe(says)
  expect(asked).toBe(1)
  touch(f, 60)
  second(f, ask)
  expect(asked).toBe(2)
  expect(second(put(project({}), "out/a_b_c_v1_9x16.mp4", readFileSync(CLIP)), () => [])).toBeNull()
})
