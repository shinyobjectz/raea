// Where workspaces go with no raea.root set (host/workspace.ts defaultRoot, as raea's own default_root).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { defaultRoot } from "./workspace.ts"

const homes: string[] = []
const home = () => {
  const h = mkdtempSync(path.join(tmpdir(), "raea-home-"))
  homes.push(h)
  return h
}
afterEach(() => homes.splice(0).forEach((h) => rmSync(h, { recursive: true, force: true })))

describe("the workspaces' root with none set", () => {
  it("is ~/Documents/raea", () => {
    const h = home()
    expect(defaultRoot(h)).toBe(path.join(h, "Documents", "raea"))
  })
  it("is never ~/Studio, even with workspaces in it (Shane 11-14: \"no internal no studio\"; raea.root says otherwise)", () => {
    const h = home()
    mkdirSync(path.join(h, "Studio", "acme", ".raea"), { recursive: true })
    writeFileSync(path.join(h, "Studio", "acme", ".raea", "workspace"), "")
    expect(defaultRoot(h)).toBe(path.join(h, "Documents", "raea"))
  })
  it("is ~/raea when iCloud keeps the Documents folder", () => {
    const h = home()
    mkdirSync(path.join(h, "Library/Mobile Documents/com~apple~CloudDocs/Documents"), { recursive: true })
    expect(defaultRoot(h)).toBe(path.join(h, "raea"))
  })
})
