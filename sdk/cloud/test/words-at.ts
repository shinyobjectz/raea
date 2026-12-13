// raea words FILE --at A-B: a take's words over a span, from its words.json, without hearing it again: node test/words-at.ts
import assert from "node:assert/strict"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { main, readWords, split, wordsAt } from "../server/words.ts"

// two words the farm handed back as one are one each, sharing its time by their lengths
assert.deepEqual(split([{ text: "for $60", start: 1, end: 2 }]), [{ text: "for", start: 1, end: 1.5 }, { text: "$60", start: 1.5, end: 2 }])

const dir = mkdtempSync(path.join(os.tmpdir(), "words-at-"))
try {
  // raea's own shape, and seconds under {words}
  const take = path.join(dir, "Take.mp4")
  writeFileSync(take, "not sound: --at never hears a take with words")
  writeFileSync(path.join(dir, "Take.words.json"), JSON.stringify([
    { text: "Alright,", start_ms: 2610, end_ms: 2900 },
    { text: "so", start_ms: 2950, end_ms: 3100 },
    { text: "lady.", start_ms: 39280, end_ms: 40100 },
  ]))
  const ws = readWords(path.join(dir, "Take.words.json"))
  assert.deepEqual(ws[0], { text: "Alright,", start: 2.61, end: 2.9 })
  writeFileSync(path.join(dir, "s.json"), JSON.stringify({ words: [{ text: "hi", start: 1, end: 1.5 }] }))
  assert.deepEqual(readWords(path.join(dir, "s.json")), [{ text: "hi", start: 1, end: 1.5 }])

  // a word overlapping either edge is in the span
  assert.deepEqual(wordsAt(ws, 2.8, 3.0), ["2.61-2.90 Alright,", "2.95-3.10 so"])
  assert.deepEqual(wordsAt(ws, 5, 30), [])

  // the command: by the take, by its words.json, by the take's bare name; a bad span refused
  const said: string[] = []
  const log = console.log
  console.log = (s: string) => said.push(s)
  try {
    assert.equal(await main([take, "--at", "39-41"]), 0)
    assert.equal(await main([path.join(dir, "Take.words.json"), "--at", "2.5-3"]), 0)
    assert.equal(await main([path.join(dir, "Take"), "--at", "0-1"]), 0)
    // a start before the take's (a clip's in less a margin) reads from 0
    assert.equal(await main([take, "--at", "-2.1-3"]), 0)
  } finally {
    console.log = log
  }
  assert.deepEqual(said, ["39.28-40.10 lady.", "2.61-2.90 Alright,\n2.95-3.10 so", `no words between 0 and 1 s in ${path.join(dir, "Take.words.json")}`, "2.61-2.90 Alright,\n2.95-3.10 so"])
  const err = console.error
  console.error = () => {}
  try {
    assert.equal(await main([take, "--at", "9-3"]), 2)
    assert.equal(await main([take, "--at", "soon"]), 2)
  } finally {
    console.error = err
  }
  console.log("ok raea words --at reads a take's words over a span, a line each, without hearing it")
} finally {
  rmSync(dir, { recursive: true, force: true })
}
