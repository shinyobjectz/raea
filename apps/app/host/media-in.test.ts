import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { inMedia, opsInMedia } from "./media-in"

const made: string[] = []
const project = () => {
  const dir = mkdtempSync(path.join(tmpdir(), "media-in-"))
  made.push(dir)
  mkdirSync(path.join(dir, "media", "takes"), { recursive: true })
  mkdirSync(path.join(dir, "attachments"), { recursive: true })
  return { dir, tsx: path.join(dir, "edit.tsx") }
}
afterEach(() => {
  for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true })
})

describe("a project's file named from its composition (TL3j)", () => {
  it("is its path in the media folder; one elsewhere is copied into media/added/ once, a different one by the same name beside it", () => {
    const { dir, tsx } = project()
    writeFileSync(path.join(dir, "media", "takes", "a.mp4"), "take")
    expect(inMedia(tsx, path.join(dir, "media", "takes", "a.mp4"))).toBe("takes/a.mp4")
    expect(inMedia(tsx, "takes/a.mp4")).toBe("takes/a.mp4")
    const b = path.join(dir, "attachments", "b.mp4")
    writeFileSync(b, "footage")
    expect(inMedia(tsx, b)).toBe("added/b.mp4")
    expect(readFileSync(path.join(dir, "media", "added", "b.mp4"), "utf8")).toBe("footage")
    // the same file again: the copy already there
    expect(inMedia(tsx, b)).toBe("added/b.mp4")
    // another file by that name (the same size, other bytes): beside it
    mkdirSync(path.join(dir, "refs"))
    const other = path.join(dir, "refs", "b.mp4")
    writeFileSync(other, "FOOTAGE")
    expect(inMedia(tsx, other)).toBe("added/b-2.mp4")
    expect(() => inMedia(tsx, path.join(dir, "attachments", "gone.mp4"))).toThrow("gone.mp4 isn't there to add")
  })

  it("names each added file in the operations, and refuses one a composition doesn't play", () => {
    const { dir, tsx } = project()
    writeFileSync(path.join(dir, "attachments", "card.png"), "png")
    expect(opsInMedia(tsx, [{ op: "delete", i: 3 }, { op: "media", at: 0, frames: 90, kind: "image", file: path.join(dir, "attachments", "card.png") }])).toEqual([{ op: "delete", i: 3 }, { op: "media", at: 0, frames: 90, kind: "image", file: "added/card.png" }])
    expect(() => opsInMedia(tsx, [{ op: "media", at: 0, frames: 90, kind: "video", file: path.join(dir, "attachments", "card.png") }])).toThrow("card.png isn't a piece of footage a composition plays")
  })

  it("copies a voice-over recorded on the timeline into the media folder and names it there, so the code never names this Mac's home folder (TL8b)", () => {
    const { dir, tsx } = project()
    const take = path.join(dir, "attachments", "voice-2026-11-14T08-00-00.wav")
    writeFileSync(take, "RIFF")
    const [voice] = opsInMedia(tsx, [{ op: "voice", at: 10, frames: 60, file: take }])
    expect(voice).toEqual({ op: "voice", at: 10, frames: 60, file: "added/voice-2026-11-14T08-00-00.wav" })
    expect(readFileSync(path.join(dir, "media", "added", "voice-2026-11-14T08-00-00.wav"), "utf8")).toBe("RIFF")
    // one in the media folder already is named as it is; a file that isn't a sound is refused
    expect(opsInMedia(tsx, [{ op: "voice", at: 0, frames: 10, file: "added/voice-2026-11-14T08-00-00.wav" }])[0]).toMatchObject({ file: "added/voice-2026-11-14T08-00-00.wav" })
    writeFileSync(path.join(dir, "attachments", "notes.txt"), "x")
    expect(() => opsInMedia(tsx, [{ op: "voice", at: 0, frames: 10, file: path.join(dir, "attachments", "notes.txt") }])).toThrow("notes.txt isn't a sound a composition plays")
  })
})
