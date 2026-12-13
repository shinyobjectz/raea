// The work folder's move (home.ts, #233): copied and counted before it is used, the original left, a bad choice refused.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { measure, moveIfAsked, refuse, workFolderSetting, workHome } from "./home.ts"

let dir: string
const was = { prefs: process.env.RAEA_APP_PREFS, cloud: process.env.RAEA_LOCAL_CLOUD, home: process.env.HOME, profile: process.env.USERPROFILE }
beforeEach(() => {
  // a name with a space and letters outside ASCII, as Windows user folders have
  dir = mkdtempSync(path.join(tmpdir(), "raea wörk "))
  process.env.RAEA_APP_PREFS = path.join(dir, "prefs.json")
  delete process.env.RAEA_LOCAL_CLOUD
  process.env.HOME = process.env.USERPROFILE = path.join(dir, "home")
  mkdirSync(path.join(dir, "home/.raea/local-cloud/work/p1"), { recursive: true })
  writeFileSync(path.join(dir, "home/.raea/local-cloud/work/p1/a.txt"), "hello")
  writeFileSync(path.join(dir, "home/.raea/local-cloud/db.sqlite"), Buffer.alloc(4096, 7))
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
  for (const [k, v] of [["RAEA_APP_PREFS", was.prefs], ["RAEA_LOCAL_CLOUD", was.cloud], ["HOME", was.home], ["USERPROFILE", was.profile]] as const) v === undefined ? delete process.env[k] : (process.env[k] = v)
})

describe("the work folder", () => {
  it("is the default until one is chosen, and a check's RAEA_LOCAL_CLOUD wins", () => {
    expect(workHome()).toBe(path.join(dir, "home/.raea/local-cloud"))
    expect(workFolderSetting().isDefault).toBe(true)
    expect(workHome({ RAEA_LOCAL_CLOUD: "/x/y" })).toBe("/x/y")
  })

  it("moves at the next start: copied whole, counted, the original left and named", () => {
    const to = path.join(dir, "D drive/raea")
    expect(workFolderSetting({ set: to }).next).toBe(to)
    // asked for, not made yet
    expect(workHome()).toBe(path.join(dir, "home/.raea/local-cloud"))
    const said: string[] = []
    moveIfAsked((l) => said.push(l))
    expect(workHome()).toBe(path.join(to, "local-cloud"))
    expect(readFileSync(path.join(to, "local-cloud/work/p1/a.txt"), "utf8")).toBe("hello")
    expect(measure(path.join(to, "local-cloud"))).toEqual({ files: 2, bytes: 4101 })
    expect(existsSync(path.join(dir, "home/.raea/local-cloud/db.sqlite"))).toBe(true)
    const s = workFolderSetting()
    expect(s).toMatchObject({ isDefault: false, next: undefined, error: undefined, was: { folder: path.join(dir, "home/.raea/local-cloud"), bytes: 4101 } })
    expect(said[0]).toContain("2 files")
    // the copy left behind goes only when the person says so
    expect(workFolderSetting({ forget: true }).was).toBeUndefined()
    expect(existsSync(path.join(dir, "home/.raea/local-cloud"))).toBe(false)
    expect(existsSync(path.join(to, "local-cloud/db.sqlite"))).toBe(true)
  })

  it("refuses a folder that already holds one, one inside the work, and a path that isn't whole", () => {
    const current = workHome()
    expect(refuse("relative/path", current)).toMatch(/full path/)
    expect(refuse(path.join(current, "work"), current)).toMatch(/already is/)
    mkdirSync(path.join(dir, "taken/local-cloud"), { recursive: true })
    writeFileSync(path.join(dir, "taken/local-cloud/x"), "")
    expect(() => workFolderSetting({ set: path.join(dir, "taken") })).toThrow(/already has things/)
    expect(workFolderSetting().next).toBeUndefined()
  })

  it("keeps the old folder and says why when the new one can't be used at the start", () => {
    const to = path.join(dir, "gone")
    workFolderSetting({ set: to })
    // between the ask and the start, something else took the place
    mkdirSync(path.join(to, "local-cloud"), { recursive: true })
    writeFileSync(path.join(to, "local-cloud/other"), "x")
    moveIfAsked()
    expect(workHome()).toBe(path.join(dir, "home/.raea/local-cloud"))
    const s = workFolderSetting()
    expect(s.error).toMatch(/already has things/)
    expect(s.next).toBeUndefined()
    expect(readFileSync(path.join(to, "local-cloud/other"), "utf8")).toBe("x")
  })
})
