// What waits on the person in Fingerprint › Rules (rules-asks.ts): the "A standing rule?" cards no one answered in
// any project's feed, the notes the taste loop is still watching, and a note made a rule now, or let go.
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { beforeEach, describe, expect, it } from "vitest"
import { stubReader } from "./fixtures/taste-reader"
import { aboutOf } from "./rules-file"
import { dismiss, openAsks, promote, type ProjectRef, watched } from "./rules-asks"
import { ledger } from "./taste"

let home: string
const row = (id: string, when: string, settled?: string) => JSON.stringify({ id, when, project: "p-reel", item: "i-1", kind: "watch", by: "note", said: `1. [0:02.2 · 15%, 25%] note ${id}`, ...(settled ? { settled } : {}) })

beforeEach(() => {
  home = mkdtempSync(path.join(tmpdir(), "rules-asks-"))
  process.env.RAEA_TASTE = path.join(home, "taste")
  mkdirSync(process.env.RAEA_TASTE)
  const gc = path.join(home, "gitconfig")
  writeFileSync(gc, `[raea]\n\troot = ${path.join(home, "root")}\n`)
  process.env.GIT_CONFIG_GLOBAL = gc
  writeFileSync(path.join(process.env.RAEA_TASTE, "corrections.jsonl"), [row("c-1", "2026-11-14"), row("c-2", "2026-11-16"), row("c-3", "2026-11-15", "declined"), row("c-4", "2026-11-13", "accepted")].join("\n") + "\n")
})

describe("what waits on the person", () => {
  it("is every unanswered standing-rule card, newest first, and never one answered", () => {
    const dir = path.join(home, "reel")
    mkdirSync(path.join(dir, ".raea/feed"), { recursive: true })
    const card = (id: string, when: string, status: string) => writeFileSync(path.join(dir, ".raea/feed", `${id}.json`), JSON.stringify({ id, status, when, notes: [{ text: "You moved the caption up twice." }], taste: { line: "Captions sit high.", file: "motion" } }))
    card("i-taste-a", "2026-11-15T10:00:00Z", "posted")
    card("i-taste-b", "2026-11-16T10:00:00Z", "posted")
    card("i-taste-c", "2026-11-16T11:00:00Z", "done")
    writeFileSync(path.join(dir, ".raea/feed/i-other.json"), "{}")
    const index = new Map<string, ProjectRef>([["p-reel", { workspace: "Demo", ws: home, dir, title: "Reel" }]])
    expect(openAsks(index).map((a) => [a.item, a.title, a.line, a.file])).toEqual([
      ["i-taste-b", "Reel", "Captions sit high.", "motion"],
      ["i-taste-a", "Reel", "Captions sit high.", "motion"],
    ])
  })

  it("is the notes still watched, newest first, and apart from them the ones left as one-offs", () => {
    const w = watched(new Map([["p-reel", { workspace: "Demo", ws: home, dir: home, title: "Reel" }]]))
    expect(w.open.map((c) => [c.id, c.title])).toEqual([
      ["c-2", "Reel"],
      ["c-1", "Reel"],
    ])
    expect(w.oneOffs.map((c) => c.id)).toEqual(["c-3"])
  })
})

describe("a note made a rule, or let go", () => {
  it("writes the rule in the person's words where they put it, from that note, and settles the note into it", async () => {
    const out = await promote({ correction: "c-1", text: "Captions sit clear of the goose.", level: "yours", when: "a caption is on screen" }, stubReader)
    expect(out).toEqual({ file: path.join(process.env.RAEA_TASTE!, "motion.ts"), place: "Yours" })
    const src = readFileSync(out.file, "utf8")
    expect((await stubReader(out.file)).sections).toEqual([{ heading: "Always", rules: [{ text: "Captions sit clear of the goose." }] }])
    expect(aboutOf(src)["Captions sit clear of the goose."]).toMatchObject({ from: ["c-1"], kept: true, when: "a caption is on screen" })
    expect(ledger().find((c) => c.id === "c-1")?.settled).toBe("accepted")
    await expect(promote({ correction: "c-2", text: "Captions sit clear of the goose.", level: "yours", kind: "motion" }, stubReader)).rejects.toThrow("already a rule")
    await expect(promote({ correction: "c-2", text: "Captions sit clear of the goose.", level: "yours", check: "glow 2" }, stubReader)).rejects.toThrow("can't measure")
    await expect(promote({ correction: "gone", text: "x", level: "yours" }, stubReader)).rejects.toThrow("isn't in the log")
  })

  it("lets a note go as a one-off, and watches it again", () => {
    dismiss("c-2")
    expect(ledger().find((c) => c.id === "c-2")?.settled).toBe("declined")
    dismiss("c-2", true)
    expect(ledger().find((c) => c.id === "c-2")?.settled).toBeUndefined()
  })
})
