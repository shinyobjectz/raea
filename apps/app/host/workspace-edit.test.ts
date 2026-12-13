// A workspace renamed or deleted from the app (workspace-edit.ts): the name goes into its file and its folder moves to
// match, a shared clone's name stays this computer's, a name taken is refused, and deleting puts the folder in a Trash.
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { deleteWorkspace, renameWorkspace } from "./workspace-edit.ts"

const home = mkdtempSync(path.join(tmpdir(), "raea-ws-edit-"))
const base = path.join(home, "root")
const bin = path.join(home, "Trash")
const saved = process.env.GIT_CONFIG_GLOBAL
const get = (file: string, key: string) => execFileSync("git", ["config", "--file", file, "--get", key], { encoding: "utf8" }).trim()

/** a workspace folder as raea makes one: its .raea/workspace naming it */
function made(name: string, folder: string) {
  const dir = path.join(base, folder)
  mkdirSync(path.join(dir, ".raea"), { recursive: true })
  writeFileSync(path.join(dir, ".raea/workspace"), `[workspace]\n\tid = ws_${folder}\n\tname = ${name}\n`)
  return dir
}

beforeAll(() => {
  mkdirSync(base, { recursive: true })
  writeFileSync(path.join(home, "gitconfig"), `[raea]\n\troot = ${base}\n`)
  process.env.GIT_CONFIG_GLOBAL = path.join(home, "gitconfig")
})
afterAll(() => {
  if (saved === undefined) delete process.env.GIT_CONFIG_GLOBAL
  else process.env.GIT_CONFIG_GLOBAL = saved
})

describe("renaming a workspace", () => {
  it("writes the new name and moves the folder to its slug", async () => {
    made("Acme", "acme")
    const r = await renameWorkspace("Acme", "Acme Films")
    expect(r).toEqual({ name: "Acme Films", folder: path.join(base, "acme-films") })
    expect(existsSync(path.join(base, "acme"))).toBe(false)
    expect(get(path.join(base, "acme-films/.raea/workspace"), "workspace.name")).toBe("Acme Films")
  })

  it("keeps the folder when only the case changes", async () => {
    made("Zeta", "zeta")
    expect((await renameWorkspace("Zeta", "ZETA")).folder).toBe(path.join(base, "zeta"))
    expect(get(path.join(base, "zeta/.raea/workspace"), "workspace.name")).toBe("ZETA")
  })

  it("names a shared clone on this Mac, leaving the owner's name as theirs", async () => {
    const dir = made("Studio", "studio-sam")
    execFileSync("git", ["init", "-q", dir])
    execFileSync("git", ["config", "--file", path.join(dir, ".git/config"), "raea.name", "Studio (sam)"])
    await renameWorkspace("Studio (sam)", "Sam's studio")
    expect(get(path.join(base, "sam-s-studio/.git/config"), "raea.name")).toBe("Sam's studio")
    expect(get(path.join(base, "sam-s-studio/.raea/workspace"), "workspace.name")).toBe("Studio")
  })

  it("refuses a name another workspace has", async () => {
    made("One", "one")
    made("Two", "two")
    await expect(renameWorkspace("One", "two")).rejects.toThrow(/a workspace called two already/)
    expect(existsSync(path.join(base, "one/.raea/workspace"))).toBe(true)
  })

  it("refuses a name with no letter or number, and passes one with no folder yet", async () => {
    await expect(renameWorkspace("One", " -- ")).rejects.toThrow(/letter or a number/)
    expect(await renameWorkspace("Made here", "Still here")).toEqual({ name: "Still here", folder: null })
  })
})

describe("deleting a workspace", () => {
  it("puts its folder in the Trash, under a new name when the Trash has one", async () => {
    made("Gone", "gone")
    expect(await deleteWorkspace("Gone", bin)).toEqual({ trashed: path.join(bin, "gone") })
    made("Gone", "gone")
    const again = await deleteWorkspace("Gone", bin)
    expect(again.trashed).toMatch(/Trash\/gone \d+$/)
    expect(existsSync(path.join(base, "gone"))).toBe(false)
    expect(existsSync(path.join(again.trashed!, ".raea/workspace"))).toBe(true)
  })

  it("moves nothing that isn't a workspace's folder", async () => {
    mkdirSync(path.join(base, "photos"))
    expect(await deleteWorkspace("Photos", bin)).toEqual({ trashed: null })
    expect(existsSync(path.join(base, "photos"))).toBe(true)
    await expect(deleteWorkspace("../..", bin)).rejects.toThrow(/which workspace/)
  })
})
