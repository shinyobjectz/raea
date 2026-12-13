// host/inbox.ts: what's sent on an outside poster's item, as lines in its inbox (raea docs/agents.feature A3b).
import { mkdtempSync, readFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterAll, beforeAll, describe, expect, test } from "vitest"
import { sendToInbox } from "./inbox.ts"

const dir = mkdtempSync(path.join(os.tmpdir(), "raea-inbox-"))
const was = process.env.RAEA_INBOX_DIR
beforeAll(() => void (process.env.RAEA_INBOX_DIR = path.join(dir, "inbox")))
afterAll(() => void (was === undefined ? delete process.env.RAEA_INBOX_DIR : (process.env.RAEA_INBOX_DIR = was)))

describe("an outside poster's inbox", () => {
  test("each send is one JSON line, appended, with when it was sent", () => {
    sendToInbox("film", { item: "i-1", kind: "note", text: "warmer" })
    const { file } = sendToInbox("film", { item: "i-1", kind: "edits", text: "1. a\n2. b", comments: [{ id: "c1", text: "a" }] })
    const lines = readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l) as { kind: string; text: string; when: string })
    expect(lines.map((l) => l.kind)).toEqual(["note", "edits"])
    expect(lines[1].text).toBe("1. a\n2. b")
    expect(Date.parse(lines[0].when)).not.toBeNaN()
    expect(path.basename(file)).toBe("film.jsonl")
  })

  test("an inbox is a file name and nothing else, and a line is an object", () => {
    for (const bad of ["../x", "a/b", "", ".hidden", "a..b", 7]) expect(() => sendToInbox(bad, { text: "x" })).toThrow(/not an inbox name/)
    expect(() => sendToInbox("film", "text")).toThrow(/a line is an object/)
  })
})
