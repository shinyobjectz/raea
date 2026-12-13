import { describe, expect, test } from "vitest"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { PLAY_CSP, playableFile } from "./playable.ts"
import { typeOf } from "./show.ts"

describe("a playable's page (PA16)", () => {
  const root = mkdtempSync(path.join(tmpdir(), "playable-"))
  mkdirSync(path.join(root, "renders"))
  writeFileSync(path.join(root, "renders", "acana.html"), "<!doctype html>")
  writeFileSync(path.join(root, "renders", "a.mp4"), "")
  writeFileSync(path.join(root, "secret.html"), "")

  test("is an .html under renders/, nowhere else", () => {
    expect(playableFile("renders/acana.html", root)).toBe(path.join(root, "renders", "acana.html"))
    expect(playableFile("/media/renders/acana.html", root)).toBe(path.join(root, "renders", "acana.html"))
    expect(() => playableFile("renders/a.mp4", root)).toThrow(/html/)
    expect(() => playableFile("secret.html", root)).toThrow(/isn't on this machine/)
    expect(() => playableFile("renders/../secret.html", root)).toThrow(/isn't on this machine/)
    expect(() => playableFile("../../etc/x.html", root)).toThrow(/isn't on this machine/)
  })

  test("runs its own script, reaches nothing, in an opaque origin", () => {
    expect(PLAY_CSP).toContain("sandbox allow-scripts")
    expect(PLAY_CSP).not.toContain("allow-same-origin")
    expect(PLAY_CSP).toContain("connect-src 'none'")
    expect(PLAY_CSP).toContain("default-src 'none'")
  })

  test("raea show takes an exported page as a play item", () => {
    expect(typeOf(["/x/acana-preview.html"], false)).toBe("play")
  })
})
