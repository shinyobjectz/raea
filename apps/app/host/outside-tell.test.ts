import { mkdtempSync, readFileSync, writeFileSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { outsideInbox, tell, told } from "./outside-tell.ts"

describe("a message for a session open in its terminal", () => {
  let dir = ""
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "raea-tell-"))
    process.env.RAEA_INBOX_DIR = dir
  })
  afterEach(() => delete process.env.RAEA_INBOX_DIR)

  it("goes to its own inbox, never a copy, and reads as read once the hook's mark passes it", () => {
    const id = "15cd6bb0-8829-466f-a28a-bbca3d35be92"
    expect(outsideInbox(id)).toBe("claude-code-15cd6bb0")
    expect(tell({ id, text: "more epic", message: "m-1", project: "p" }, () => true)).toEqual({ sent: true, inbox: "claude-code-15cd6bb0", open: true })
    const file = path.join(dir, "claude-code-15cd6bb0.jsonl")
    const line = JSON.parse(readFileSync(file, "utf8").trim())
    expect(line).toMatchObject({ kind: "message", text: "more epic", message: "m-1", project: "p" })
    expect(told({ inbox: "claude-code-15cd6bb0", message: "m-1" })).toEqual({ told: true, read: false })
    writeFileSync(path.join(dir, "claude-code-15cd6bb0.read"), String(statSync(file).size))
    expect(told({ inbox: "claude-code-15cd6bb0", message: "m-1" })).toEqual({ told: true, read: true })
    expect(told({ inbox: "claude-code-15cd6bb0", message: "m-2" })).toEqual({ told: false, read: false })
  })

  it("isn't written when the terminal has closed: the chat takes the session up instead", () => {
    expect(tell({ id: "abc", text: "hi" }, () => false)).toEqual({ sent: false })
    expect(() => tell({ id: "", text: "hi" }, () => true)).toThrow()
  })

  it("with queue, a closed session's inbox takes it all the same, for its hook to hand over when it next starts", () => {
    expect(tell({ id: "77aa88bb-1", text: "warmer", queue: true }, () => false)).toEqual({ sent: true, inbox: "claude-code-77aa88bb", open: false })
    expect(readFileSync(path.join(dir, "claude-code-77aa88bb.jsonl"), "utf8")).toContain('"text":"warmer"')
  })
})
