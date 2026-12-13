import { mkdtempSync, readdirSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { draftKey, draftsClear, draftsKept, prune } from "./draft"

describe("editor drafts", () => {
  it("are keyed by the file and the source the edit makes, so the same edit plays from the cache", () => {
    expect(draftKey("/a/promo.tsx", "x")).toBe(draftKey("/a/promo.tsx", "x"))
    expect(draftKey("/a/promo.tsx", "x")).not.toBe(draftKey("/a/promo.tsx", "y"))
    expect(draftKey("/a/promo.tsx", "x")).not.toBe(draftKey("/b/promo.tsx", "x"))
  })

  it("keep only the newest", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "raea-drafts-"))
    for (let i = 0; i < 5; i++) {
      const f = path.join(dir, `${i}.mp4`)
      writeFileSync(f, "")
      utimesSync(f, 1000 + i, 1000 + i)
    }
    writeFileSync(path.join(dir, "note.txt"), "")
    prune(dir, 2)
    expect(readdirSync(dir).sort()).toEqual(["3.mp4", "4.mp4", "note.txt"])
  })

  it("keep under a size, the least recently played going first, the newest always staying", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "raea-drafts-"))
    for (let i = 0; i < 5; i++) {
      const f = path.join(dir, `${i}.mp4`)
      writeFileSync(f, "x".repeat(100))
      utimesSync(f, 1000 + i, 1000 + i)
    }
    // one played again is the most recent
    utimesSync(path.join(dir, "0.mp4"), 2000, 2000)
    prune(dir, 200, 250)
    expect(readdirSync(dir).sort()).toEqual(["0.mp4", "4.mp4"])
    // a single draft larger than the limit stays: there is always the one just made
    prune(dir, 200, 10)
    expect(readdirSync(dir)).toEqual(["0.mp4"])
  })

  it("say what they take, and are cleared when asked", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "drafts-kept-"))
    for (const n of ["a", "b", "c"]) writeFileSync(path.join(dir, `${n}.mp4`), Buffer.alloc(1000))
    writeFileSync(path.join(dir, "notes.txt"), "x")
    expect(draftsKept(dir)).toEqual({ bytes: 3000, count: 3 })
    expect(draftsClear(dir)).toEqual({ cleared: 3 })
    expect(draftsKept(dir)).toEqual({ bytes: 0, count: 0 })
    expect(draftsKept(path.join(dir, "none"))).toEqual({ bytes: 0, count: 0 })
  })
})

describe("a file's drafts (raea docs/timeline.feature TL10e)", () => {
  it("go at once when its sitting is discarded or finished: another file's stay", async () => {
    const { createHash } = await import("node:crypto")
    const { draftsForget } = await import("./draft")
    const dir = mkdtempSync(path.join(tmpdir(), "drafts-forget-"))
    const head = (f: string) => createHash("sha1").update(f).digest("hex").slice(0, 12)
    const promo = path.join(dir, "promo.tsx")
    const other = path.join(dir, "other.tsx")
    for (const n of [`${head(promo)}-1`, `${head(promo)}-2`, `${head(other)}-1`]) writeFileSync(path.join(dir, `${n}.mp4`), "")
    expect(draftsForget(promo, dir)).toEqual({ forgot: 2 })
    expect(readdirSync(dir)).toEqual([`${head(other)}-1.mp4`])
    expect(draftsForget(path.join(dir, "none.tsx"), dir)).toEqual({ forgot: 0 })
    expect(draftsForget(promo, path.join(dir, "no-folder"))).toEqual({ forgot: 0 })
  })
})
